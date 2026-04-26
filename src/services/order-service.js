import { config } from '../config.js';
import { addMinutes, createOrderId, nowIso, roundAmount } from '../utils/format.js';

export const OrderSide = {
  BUY_TRX: 'BUY_TRX',
  BUY_USDT: 'BUY_USDT',
};

export const OrderStatus = {
  AWAITING_PAYMENT: 'AWAITING_PAYMENT',
  PAYMENT_PENDING_CONFIRMATION: 'PAYMENT_PENDING_CONFIRMATION',
  PAYOUT_PENDING: 'PAYOUT_PENDING',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
  FAILED: 'FAILED',
};

function ensurePositiveNumber(value, name) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive number`);
  }

  return parsed;
}

export function buildBuyTrxOrder({ telegramUser, trxAmount, receiveAddress, rates = config.rates }) {
  const desiredTrxAmount = ensurePositiveNumber(trxAmount, 'TRX amount');
  const expectedPaymentAmount = roundAmount(
    desiredTrxAmount / rates.usdtToTrx,
    config.order.usdtDecimals,
  );
  const now = new Date();

  return {
    id: createOrderId(),
    telegram_user_id: String(telegramUser.id),
    telegram_username: telegramUser.username ?? '',
    side: OrderSide.BUY_TRX,
    status: OrderStatus.AWAITING_PAYMENT,
    receive_address: receiveAddress,
    payment_address: config.tron.merchantAddress,
    expected_payment_asset: 'USDT',
    expected_payment_amount: expectedPaymentAmount,
    payout_asset: 'TRX',
    payout_amount: roundAmount(desiredTrxAmount, config.order.trxDecimals),
    submitted_tx_hash: null,
    payout_tx_hash: null,
    notes: null,
    expires_at: addMinutes(now, config.order.expireMinutes).toISOString(),
    created_at: nowIso(),
    updated_at: nowIso(),
  };
}

export function buildBuyUsdtOrder({ telegramUser, usdtAmount, receiveAddress, rates = config.rates }) {
  const desiredUsdtAmount = ensurePositiveNumber(usdtAmount, 'USDT amount');
  const expectedPaymentAmount = roundAmount(
    desiredUsdtAmount / rates.trxToUsdt,
    config.order.trxDecimals,
  );
  const now = new Date();

  return {
    id: createOrderId(),
    telegram_user_id: String(telegramUser.id),
    telegram_username: telegramUser.username ?? '',
    side: OrderSide.BUY_USDT,
    status: OrderStatus.AWAITING_PAYMENT,
    receive_address: receiveAddress,
    payment_address: config.tron.merchantAddress,
    expected_payment_asset: 'TRX',
    expected_payment_amount: expectedPaymentAmount,
    payout_asset: 'USDT',
    payout_amount: roundAmount(desiredUsdtAmount, config.order.usdtDecimals),
    submitted_tx_hash: null,
    payout_tx_hash: null,
    notes: null,
    expires_at: addMinutes(now, config.order.expireMinutes).toISOString(),
    created_at: nowIso(),
    updated_at: nowIso(),
  };
}

export async function insertOrder(db, order) {
  await db.run(
    `
      INSERT INTO orders (
        id, telegram_user_id, telegram_username, side, status,
        receive_address, payment_address, expected_payment_asset,
        expected_payment_amount, payout_asset, payout_amount,
        submitted_tx_hash, payout_tx_hash, notes, expires_at,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      order.id,
      order.telegram_user_id,
      order.telegram_username,
      order.side,
      order.status,
      order.receive_address,
      order.payment_address,
      order.expected_payment_asset,
      order.expected_payment_amount,
      order.payout_asset,
      order.payout_amount,
      order.submitted_tx_hash,
      order.payout_tx_hash,
      order.notes,
      order.expires_at,
      order.created_at,
      order.updated_at,
    ],
  );

  return order;
}

export async function getOrderById(db, orderId) {
  return db.get(`SELECT * FROM orders WHERE id = ?`, [orderId]);
}

export async function getActiveOrdersByUser(db, telegramUserId) {
  return db.all(
    `
      SELECT * FROM orders
      WHERE telegram_user_id = ?
      AND status IN (?, ?, ?)
      ORDER BY created_at DESC
    `,
    [
      String(telegramUserId),
      OrderStatus.AWAITING_PAYMENT,
      OrderStatus.PAYMENT_PENDING_CONFIRMATION,
      OrderStatus.PAYOUT_PENDING,
    ],
  );
}

export async function getPendingOrders(db) {
  return db.all(
    `
      SELECT * FROM orders
      WHERE status IN (?, ?)
      ORDER BY created_at ASC
    `,
    [OrderStatus.PAYMENT_PENDING_CONFIRMATION, OrderStatus.PAYOUT_PENDING],
  );
}

export async function updateOrder(db, orderId, updates) {
  const current = await getOrderById(db, orderId);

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
      UPDATE orders SET
        telegram_user_id = ?,
        telegram_username = ?,
        side = ?,
        status = ?,
        receive_address = ?,
        payment_address = ?,
        expected_payment_asset = ?,
        expected_payment_amount = ?,
        payout_asset = ?,
        payout_amount = ?,
        submitted_tx_hash = ?,
        payout_tx_hash = ?,
        notes = ?,
        expires_at = ?,
        created_at = ?,
        updated_at = ?
      WHERE id = ?
    `,
    [
      next.telegram_user_id,
      next.telegram_username,
      next.side,
      next.status,
      next.receive_address,
      next.payment_address,
      next.expected_payment_asset,
      next.expected_payment_amount,
      next.payout_asset,
      next.payout_amount,
      next.submitted_tx_hash,
      next.payout_tx_hash,
      next.notes,
      next.expires_at,
      next.created_at,
      next.updated_at,
      orderId,
    ],
  );

  return next;
}

export async function expireOrders(db) {
  const now = nowIso();

  await db.run(
    `
      UPDATE orders
      SET status = ?, updated_at = ?
      WHERE status = ?
      AND expires_at < ?
    `,
    [OrderStatus.EXPIRED, now, OrderStatus.AWAITING_PAYMENT, now],
  );
}
