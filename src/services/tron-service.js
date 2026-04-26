import { TronWeb } from 'tronweb';
import { config } from '../config.js';

const TRX_SUN_DECIMALS = 6;

function buildHeaders() {
  const headers = {
    'Content-Type': 'application/json',
  };

  if (config.tron.apiKey) {
    headers['TRON-PRO-API-KEY'] = config.tron.apiKey;
  }

  return headers;
}

function buildTronWeb() {
  return new TronWeb({
    fullHost: config.tron.fullHost,
    headers: buildHeaders(),
    privateKey: config.tron.privateKey,
  });
}

export const tronWeb = buildTronWeb();

function toBase58FromHex(hexValue) {
  if (!hexValue) {
    return '';
  }

  return tronWeb.address.fromHex(hexValue);
}

export function normalizeAddress(address) {
  return tronWeb.address.fromHex(tronWeb.address.toHex(address));
}

const hotWalletAddress = tronWeb.address.fromPrivateKey(config.tron.privateKey);

if (normalizeAddress(hotWalletAddress) !== normalizeAddress(config.tron.merchantAddress)) {
  throw new Error('TRON_PRIVATE_KEY does not match MERCHANT_TRON_ADDRESS for single-address auto exchange');
}

function assertAddress(address) {
  if (!TronWeb.isAddress(address)) {
    throw new Error('Invalid TRON address');
  }
}

function amountToBaseUnits(amount, decimals) {
  return BigInt(Math.round(Number(amount) * 10 ** decimals));
}

function baseUnitsToAmount(value, decimals) {
  return Number(value) / 10 ** decimals;
}

function calculateConfirmations(currentBlockNumber, txBlockNumber) {
  if (!txBlockNumber || !currentBlockNumber) {
    return 0;
  }

  return Math.max(currentBlockNumber - txBlockNumber + 1, 0);
}

async function fetchTronGridJson(url) {
  const response = await fetch(url, {
    headers: buildHeaders(),
  });

  if (!response.ok) {
    throw new Error(`TronGrid HTTP ${response.status}`);
  }

  return response.json();
}

async function fetchTransactionBundle(txHash) {
  const [tx, txInfo, currentBlock] = await Promise.all([
    tronWeb.trx.getTransaction(txHash),
    tronWeb.trx.getTransactionInfo(txHash),
    tronWeb.trx.getCurrentBlock(),
  ]);

  const currentBlockNumber = currentBlock?.block_header?.raw_data?.number ?? 0;
  const txBlockNumber = txInfo?.blockNumber ?? 0;
  const confirmations = calculateConfirmations(currentBlockNumber, txBlockNumber);
  const receiptResult = txInfo?.receipt?.result ?? 'SUCCESS';

  if (receiptResult !== 'SUCCESS') {
    throw new Error(`Transaction execution failed: ${receiptResult}`);
  }

  return {
    tx,
    txInfo,
    confirmations,
    blockNumber: txBlockNumber,
    timestamp: tx?.raw_data?.timestamp ?? txInfo?.blockTimeStamp ?? Date.now(),
  };
}

async function parseIncomingTrxTransfer(txHash) {
  const { tx, confirmations, blockNumber, timestamp } = await fetchTransactionBundle(txHash);
  const contract = tx?.raw_data?.contract?.[0];

  if (!contract || contract.type !== 'TransferContract') {
    throw new Error('Transaction is not a native TRX transfer');
  }

  const value = contract.parameter.value;
  const fromAddress = toBase58FromHex(value.owner_address);
  const toAddress = toBase58FromHex(value.to_address);
  const amount = baseUnitsToAmount(BigInt(value.amount), TRX_SUN_DECIMALS);

  return {
    txHash,
    confirmations,
    blockNumber,
    timestamp,
    fromAddress,
    toAddress,
    amount,
    asset: 'TRX',
  };
}

async function parseIncomingUsdtTransfer(txHash) {
  const { tx, txInfo, confirmations, blockNumber, timestamp } = await fetchTransactionBundle(txHash);
  const events = await tronWeb.getEventByTransactionID(txHash, {
    only_confirmed: true,
  });
  const transferEvent =
    events?.find(
      (event) =>
        event?.event_name === 'Transfer' &&
        normalizeAddress(event?.contract_address) === normalizeAddress(config.tron.usdtContractAddress),
    ) ?? null;

  if (!transferEvent) {
    throw new Error('USDT transfer event not found');
  }

  const result = transferEvent.result ?? {};
  const fromAddress = result.from ? toBase58FromHex(result.from) : toBase58FromHex(tx?.raw_data?.contract?.[0]?.parameter?.value?.owner_address);
  const toAddress = result.to ? toBase58FromHex(result.to) : '';
  const valueRaw = result.value ?? '0';
  const amount = baseUnitsToAmount(BigInt(valueRaw), config.order.usdtDecimals);

  if (!toAddress) {
    throw new Error('USDT transfer destination is missing');
  }

  return {
    txHash,
    confirmations,
    blockNumber,
    timestamp: txInfo?.blockTimeStamp ?? timestamp,
    fromAddress,
    toAddress,
    amount,
    asset: 'USDT',
  };
}

function buildTronGridUrl(path, params) {
  const baseUrl = new URL(path, config.tron.fullHost.endsWith('/') ? config.tron.fullHost : `${config.tron.fullHost}/`);

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      baseUrl.searchParams.set(key, String(value));
    }
  }

  return baseUrl.toString();
}

function extractTransactionHash(item) {
  return item?.txID ?? item?.transaction_id ?? item?.tx_id ?? '';
}

function extractTimestamp(item) {
  return Number(item?.block_timestamp ?? item?.timestamp ?? item?.blockTimeStamp ?? 0);
}

export async function listIncomingTrxTransfers(minTimestamp = 0) {
  const url = buildTronGridUrl(`/v1/accounts/${config.tron.merchantAddress}/transactions`, {
    only_to: true,
    only_confirmed: true,
    limit: config.monitor.scanLimit,
    order_by: 'block_timestamp,desc',
    min_timestamp: minTimestamp,
  });
  const payload = await fetchTronGridJson(url);

  return (payload?.data ?? [])
    .map((item) => ({
      txHash: extractTransactionHash(item),
      timestamp: extractTimestamp(item),
    }))
    .filter((item) => item.txHash);
}

export async function listIncomingUsdtTransfers(minTimestamp = 0) {
  const url = buildTronGridUrl(`/v1/accounts/${config.tron.merchantAddress}/transactions/trc20`, {
    only_to: true,
    only_confirmed: true,
    contract_address: config.tron.usdtContractAddress,
    limit: config.monitor.scanLimit,
    order_by: 'block_timestamp,desc',
    min_timestamp: minTimestamp,
  });
  const payload = await fetchTronGridJson(url);

  return (payload?.data ?? [])
    .map((item) => ({
      txHash: extractTransactionHash(item),
      timestamp: extractTimestamp(item),
    }))
    .filter((item) => item.txHash);
}

export async function getIncomingTransferDetails(asset, txHash) {
  const transfer = asset === 'USDT' ? await parseIncomingUsdtTransfer(txHash) : await parseIncomingTrxTransfer(txHash);

  if (normalizeAddress(transfer.toAddress) !== normalizeAddress(config.tron.merchantAddress)) {
    throw new Error('Incoming transfer destination does not match merchant address');
  }

  return transfer;
}

export async function payoutAssetToAddress(asset, receiveAddress, amount) {
  assertAddress(receiveAddress);

  if (asset === 'TRX') {
    const amountSun = Number(amountToBaseUnits(amount, config.order.trxDecimals));
    const result = await tronWeb.trx.sendTransaction(receiveAddress, amountSun);

    if (!result?.result || !result?.txid) {
      throw new Error('Failed to broadcast TRX payout transaction');
    }

    return {
      txHash: result.txid,
      asset: 'TRX',
      amount,
    };
  }

  const contract = await tronWeb.contract().at(config.tron.usdtContractAddress);
  const amountBaseUnits = amountToBaseUnits(amount, config.order.usdtDecimals).toString();
  const txHash = await contract.transfer(receiveAddress, amountBaseUnits).send({
    feeLimit: 100_000_000,
  });

  if (!txHash) {
    throw new Error('Failed to broadcast USDT payout transaction');
  }

  return {
    txHash,
    asset: 'USDT',
    amount,
  };
}

export async function getHotWalletBalances() {
  const trxBalanceSun = await tronWeb.trx.getBalance(config.tron.merchantAddress);
  const contract = await tronWeb.contract().at(config.tron.usdtContractAddress);
  const usdtBalanceRaw = await contract.balanceOf(config.tron.merchantAddress).call();

  return {
    address: config.tron.merchantAddress,
    trx: baseUnitsToAmount(BigInt(trxBalanceSun), config.order.trxDecimals),
    usdt: baseUnitsToAmount(BigInt(usdtBalanceRaw.toString()), config.order.usdtDecimals),
  };
}

export async function ensurePayoutLiquidity(asset, amount) {
  const balances = await getHotWalletBalances();

  if (asset === 'TRX') {
    const required = Number(amount) + config.order.feeBufferTrx;

    if (balances.trx < required) {
      throw new Error(`Hot wallet TRX balance is insufficient. Need at least ${required} TRX`);
    }
  }

  if (asset === 'USDT') {
    if (balances.usdt < Number(amount)) {
      throw new Error(`Hot wallet USDT balance is insufficient. Need ${amount} USDT`);
    }

    if (balances.trx < config.order.feeBufferTrx) {
      throw new Error(`Hot wallet TRX fee balance is insufficient. Need ${config.order.feeBufferTrx} TRX`);
    }
  }

  return balances;
}

export function validateTronAddress(address) {
  return TronWeb.isAddress(address);
}
