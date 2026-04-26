import { config } from '../config.js';
import { createEntityId, nowIso, roundAmount } from '../utils/format.js';

export const SwapStatus = {
  DETECTED: 'DETECTED',
  AWAITING_CONFIRMATION: 'AWAITING_CONFIRMATION',
  PAYOUT_PENDING: 'PAYOUT_PENDING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
};

function buildPayout(incomingAsset, incomingAmount, rates) {
  if (incomingAsset === 'TRX') {
    return {
      payoutAsset: 'USDT',
      payoutAmount: roundAmount(Number(incomingAmount) * Number(rates.trxToUsdt), config.order.usdtDecimals),
    };
  }

  return {
    payoutAsset: 'TRX',
    payoutAmount: roundAmount(Number(incomingAmount) * Number(rates.usdtToTrx), config.order.trxDecimals),
  };
}

export function createSwapRecord(transfer, rates) {
  const payout = buildPayout(transfer.asset, transfer.amount, rates);
  const now = nowIso();

  return {
    id: createEntityId('SWAP'),
    incoming_tx_hash: transfer.txHash,
    incoming_asset: transfer.asset,
    incoming_amount: transfer.amount,
    sender_address: transfer.fromAddress,
    merchant_address: transfer.toAddress,
    payout_asset: payout.payoutAsset,
    payout_amount: payout.payoutAmount,
    market_price: rates.marketPrice,
    applied_trx_to_usdt: rates.trxToUsdt,
    applied_usdt_to_trx: rates.usdtToTrx,
    premium_percent: rates.premiumPercent,
    rate_source: rates.source,
    incoming_timestamp: transfer.timestamp,
    incoming_block_number: transfer.blockNumber ?? null,
    incoming_confirmations: transfer.confirmations ?? 0,
    payout_tx_hash: null,
    status:
      (transfer.confirmations ?? 0) >= config.order.minConfirmations
        ? SwapStatus.PAYOUT_PENDING
        : SwapStatus.AWAITING_CONFIRMATION,
    notes: null,
    created_at: now,
    updated_at: now,
  };
}

export async function insertSwap(db, swap) {
  await db.run(
    `
      INSERT INTO swaps (
        id, incoming_tx_hash, incoming_asset, incoming_amount,
        sender_address, merchant_address, payout_asset, payout_amount,
        market_price, applied_trx_to_usdt, applied_usdt_to_trx,
        premium_percent, rate_source, incoming_timestamp,
        incoming_block_number, incoming_confirmations, payout_tx_hash,
        status, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      swap.id,
      swap.incoming_tx_hash,
      swap.incoming_asset,
      swap.incoming_amount,
      swap.sender_address,
      swap.merchant_address,
      swap.payout_asset,
      swap.payout_amount,
      swap.market_price,
      swap.applied_trx_to_usdt,
      swap.applied_usdt_to_trx,
      swap.premium_percent,
      swap.rate_source,
      swap.incoming_timestamp,
      swap.incoming_block_number,
      swap.incoming_confirmations,
      swap.payout_tx_hash,
      swap.status,
      swap.notes,
      swap.created_at,
      swap.updated_at,
    ],
  );

  return swap;
}

export async function getSwapByIncomingHash(db, txHash) {
  return db.get(`SELECT * FROM swaps WHERE incoming_tx_hash = ?`, [txHash]);
}

export async function getPendingSwaps(db) {
  return db.all(
    `
      SELECT * FROM swaps
      WHERE status IN (?, ?, ?)
      ORDER BY incoming_timestamp ASC
    `,
    [SwapStatus.DETECTED, SwapStatus.AWAITING_CONFIRMATION, SwapStatus.PAYOUT_PENDING],
  );
}

export async function updateSwap(db, swapId, updates) {
  const current = await db.get(`SELECT * FROM swaps WHERE id = ?`, [swapId]);

  if (!current) {
    return null;
  }

  const next = {
    ...current,
    ...updates,
    updated_at: nowIso(),
  };

  await db.run(
    `
      UPDATE swaps SET
        incoming_tx_hash = ?,
        incoming_asset = ?,
        incoming_amount = ?,
        sender_address = ?,
        merchant_address = ?,
        payout_asset = ?,
        payout_amount = ?,
        market_price = ?,
        applied_trx_to_usdt = ?,
        applied_usdt_to_trx = ?,
        premium_percent = ?,
        rate_source = ?,
        incoming_timestamp = ?,
        incoming_block_number = ?,
        incoming_confirmations = ?,
        payout_tx_hash = ?,
        status = ?,
        notes = ?,
        created_at = ?,
        updated_at = ?
      WHERE id = ?
    `,
    [
      next.incoming_tx_hash,
      next.incoming_asset,
      next.incoming_amount,
      next.sender_address,
      next.merchant_address,
      next.payout_asset,
      next.payout_amount,
      next.market_price,
      next.applied_trx_to_usdt,
      next.applied_usdt_to_trx,
      next.premium_percent,
      next.rate_source,
      next.incoming_timestamp,
      next.incoming_block_number,
      next.incoming_confirmations,
      next.payout_tx_hash,
      next.status,
      next.notes,
      next.created_at,
      next.updated_at,
      swapId,
    ],
  );

  return next;
}

export async function getStateValue(db, key, fallback = '0') {
  const row = await db.get(`SELECT value FROM app_state WHERE key = ?`, [key]);
  return row?.value ?? fallback;
}

export async function setStateValue(db, key, value) {
  await db.run(
    `
      INSERT INTO app_state (key, value)
      VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `,
    [key, String(value)],
  );
}
