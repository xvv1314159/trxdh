import crypto from 'node:crypto';

export function createEntityId(prefix = 'ID') {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

export function createOrderId() {
  return createEntityId('ORD');
}

export function roundAmount(value, decimals = 6) {
  return Number(Number(value).toFixed(decimals));
}

export function formatAmount(value, decimals = 6) {
  return Number(value).toFixed(decimals).replace(/\.?0+$/, '');
}

export function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60 * 1000);
}

export function nowIso() {
  return new Date().toISOString();
}
