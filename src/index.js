import { Telegraf } from 'telegraf';
import { createDatabase } from './db/database.js';
import { config } from './config.js';
import { getEffectiveRates } from './services/rate-service.js';
import {
  createSwapRecord,
  getPendingSwaps,
  getStateValue,
  getSwapByIncomingHash,
  insertSwap,
  setStateValue,
  SwapStatus,
  updateSwap,
} from './services/swap-service.js';
import {
  ensurePayoutLiquidity,
  getHotWalletBalances,
  getIncomingTransferDetails,
  listIncomingTrxTransfers,
  listIncomingUsdtTransfers,
  payoutAssetToAddress,
} from './services/tron-service.js';
import { formatAmount } from './utils/format.js';

const db = await createDatabase();
const bot = new Telegraf(config.telegramBotToken);
const processingSwaps = new Set();

const scanStateKeys = {
  TRX: 'scan:last_trx_timestamp',
  USDT: 'scan:last_usdt_timestamp',
};

async function startText() {
  const rates = await getEffectiveRates();

  return [
    '欢迎使用 TRX 自动兑换机器人',
    '',
    `转入地址: ${config.tron.merchantAddress}`,
    '',
    '转入 TRX 自动兑换 USDT',
    '转入 USDT 自动兑换 TRX',
    '系统按转入地址原路返回',
    '',
    `当前汇率: 1 USDT = ${formatAmount(rates.usdtToTrx)} TRX`,
    `当前汇率: 1 TRX = ${formatAmount(rates.trxToUsdt)} USDT`,
    `价格来源: ${rates.source === 'okx' ? 'OKX' : '本地备用汇率'}`,
    `上浮差价: ${formatAmount(rates.premiumPercent, 2)}%`,
    `最少确认数: ${config.order.minConfirmations}`,
  ].join('\n');
}

function renderSwap(swap) {
  return [
    `编号: ${swap.id}`,
    `状态: ${swap.status}`,
    `转入哈希: ${swap.incoming_tx_hash}`,
    `转入资产: ${formatAmount(swap.incoming_amount)} ${swap.incoming_asset}`,
    `转入地址: ${swap.sender_address}`,
    `返还资产: ${formatAmount(swap.payout_amount)} ${swap.payout_asset}`,
    `返还地址: ${swap.sender_address}`,
    `返还哈希: ${swap.payout_tx_hash ?? '未打币'}`,
    `确认数: ${swap.incoming_confirmations}/${config.order.minConfirmations}`,
    `汇率来源: ${swap.rate_source}`,
    `上浮差价: ${formatAmount(swap.premium_percent, 2)}%`,
  ].join('\n');
}

async function notifyAdmin(message) {
  if (!config.adminChatId) {
    return;
  }

  try {
    await bot.telegram.sendMessage(config.adminChatId, message);
  } catch (error) {
    console.error('Notify admin failed:', error);
  }
}

async function detectIncomingTransfers(asset) {
  const stateKey = scanStateKeys[asset];
  const lastSeenTimestamp = Number(await getStateValue(db, stateKey, '0'));
  const minTimestamp = Math.max(0, lastSeenTimestamp - config.monitor.scanOverlapMs);
  const candidates =
    asset === 'USDT'
      ? await listIncomingUsdtTransfers(minTimestamp)
      : await listIncomingTrxTransfers(minTimestamp);
  candidates.sort((left, right) => Number(left.timestamp || 0) - Number(right.timestamp || 0));

  let maxTimestamp = lastSeenTimestamp;

  for (const candidate of candidates) {
    maxTimestamp = Math.max(maxTimestamp, Number(candidate.timestamp || 0));

    if (await getSwapByIncomingHash(db, candidate.txHash)) {
      continue;
    }

    try {
      const transfer = await getIncomingTransferDetails(asset, candidate.txHash);
      const rates = await getEffectiveRates();
      const swap = createSwapRecord(transfer, rates);

      await insertSwap(db, swap);
      await notifyAdmin(['检测到新的自动兑换入账。', renderSwap(swap)].join('\n\n'));
    } catch (error) {
      console.error(`Detect ${asset} transfer failed:`, error);
      await notifyAdmin(
        [
          `检测 ${asset} 入账失败。`,
          `交易哈希: ${candidate.txHash}`,
          `错误: ${error.message}`,
        ].join('\n'),
      );
    }
  }

  await setStateValue(db, stateKey, Math.max(maxTimestamp, Date.now() - config.monitor.scanOverlapMs));
}

async function processSwapPayout(swap) {
  if (processingSwaps.has(swap.id)) {
    return;
  }

  processingSwaps.add(swap.id);

  try {
    const transfer = await getIncomingTransferDetails(swap.incoming_asset, swap.incoming_tx_hash);
    const pendingSwap = await updateSwap(db, swap.id, {
      incoming_confirmations: transfer.confirmations,
      incoming_block_number: transfer.blockNumber ?? null,
      status:
        transfer.confirmations >= config.order.minConfirmations
          ? SwapStatus.PAYOUT_PENDING
          : SwapStatus.AWAITING_CONFIRMATION,
      notes: `确认数 ${transfer.confirmations}/${config.order.minConfirmations}`,
    });

    if (transfer.confirmations < config.order.minConfirmations) {
      return;
    }

    await ensurePayoutLiquidity(pendingSwap.payout_asset, pendingSwap.payout_amount);

    const payout = await payoutAssetToAddress(
      pendingSwap.payout_asset,
      pendingSwap.sender_address,
      pendingSwap.payout_amount,
    );

    const completedSwap = await updateSwap(db, swap.id, {
      status: SwapStatus.COMPLETED,
      payout_tx_hash: payout.txHash,
      notes: `已原路返回 ${payout.amount} ${payout.asset}`,
    });

    await notifyAdmin(['自动兑换完成。', renderSwap(completedSwap)].join('\n\n'));
  } catch (error) {
    const failedSwap = await updateSwap(db, swap.id, {
      status: SwapStatus.FAILED,
      notes: error.message,
    });

    await notifyAdmin(
      [
        '自动兑换失败。',
        renderSwap(failedSwap ?? swap),
        `错误: ${error.message}`,
      ].join('\n\n'),
    );
  } finally {
    processingSwaps.delete(swap.id);
  }
}

async function processSwapQueue() {
  try {
    await detectIncomingTransfers('TRX');
    await detectIncomingTransfers('USDT');

    const swaps = await getPendingSwaps(db);

    for (const swap of swaps) {
      await processSwapPayout(swap);
    }
  } catch (error) {
    console.error('Swap worker failed:', error);
  }
}

bot.start(async (ctx) => {
  await ctx.reply(await startText());
});

bot.command('help', async (ctx) => {
  await ctx.reply(await startText());
});

bot.command('rate', async (ctx) => {
  const rates = await getEffectiveRates({ forceRefresh: true });

  await ctx.reply(
    [
      `转入地址: ${config.tron.merchantAddress}`,
      `1 USDT = ${formatAmount(rates.usdtToTrx)} TRX`,
      `1 TRX = ${formatAmount(rates.trxToUsdt)} USDT`,
      `价格来源: ${rates.source === 'okx' ? 'OKX' : '本地备用汇率'}`,
      `上浮差价: ${formatAmount(rates.premiumPercent, 2)}%`,
    ].join('\n'),
  );
});

bot.command('balance', async (ctx) => {
  try {
    const balance = await getHotWalletBalances();
    await ctx.reply(
      [
        `热钱包地址: ${balance.address}`,
        `TRX 余额: ${formatAmount(balance.trx)} TRX`,
        `USDT 余额: ${formatAmount(balance.usdt)} USDT`,
      ].join('\n'),
    );
  } catch (error) {
    await ctx.reply(`查询余额失败: ${error.message}`);
  }
});

bot.catch(async (error, ctx) => {
  console.error('Bot error:', error);

  try {
    await ctx.reply(`系统处理失败: ${error.message}`);
  } catch (replyError) {
    console.error('Reply error:', replyError);
  }
});

await bot.launch();
setInterval(processSwapQueue, config.order.checkPendingIntervalMs);
await processSwapQueue();

console.log('TRX auto exchange bot is running.');

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    await bot.stop(signal);
    await db.close();
    process.exit(0);
  });
}
