import { config } from '../config.js';
import { roundAmount } from '../utils/format.js';

let rateCache = null;

function applyPremium(rawPrice, premiumPercent) {
  const factor = 1 + premiumPercent / 100;

  return {
    factor,
    trxToUsdt: roundAmount(rawPrice / factor, config.order.usdtDecimals),
    usdtToTrx: roundAmount((1 / rawPrice) / factor, config.order.trxDecimals),
  };
}

function buildFallbackRates(errorMessage = '') {
  const adjusted = applyPremium(config.rates.fallbackMarketPrice, config.rates.premiumPercent);

  return {
    source: 'fallback',
    marketPrice: roundAmount(config.rates.fallbackMarketPrice, config.order.usdtDecimals),
    premiumPercent: config.rates.premiumPercent,
    premiumFactor: adjusted.factor,
    trxToUsdt: adjusted.trxToUsdt,
    usdtToTrx: adjusted.usdtToTrx,
    errorMessage,
  };
}

async function fetchOkxTicker() {
  const response = await fetch(
    `https://www.okx.com/api/v5/market/ticker?instId=${encodeURIComponent(config.rates.okxInstId)}`,
  );

  if (!response.ok) {
    throw new Error(`OKX HTTP ${response.status}`);
  }

  const payload = await response.json();
  const ticker = payload?.data?.[0];
  const lastPrice = Number(ticker?.last);

  if (!ticker || !Number.isFinite(lastPrice) || lastPrice <= 0) {
    throw new Error('OKX ticker response is invalid');
  }

  return lastPrice;
}

export async function getEffectiveRates(options = {}) {
  const forceRefresh = options.forceRefresh ?? false;
  const now = Date.now();

  if (!forceRefresh && rateCache && rateCache.expiresAt > now) {
    return rateCache.value;
  }

  try {
    const marketPrice = await fetchOkxTicker();
    const adjusted = applyPremium(marketPrice, config.rates.premiumPercent);
    const value = {
      source: 'okx',
      marketPrice: roundAmount(marketPrice, config.order.usdtDecimals),
      premiumPercent: config.rates.premiumPercent,
      premiumFactor: adjusted.factor,
      trxToUsdt: adjusted.trxToUsdt,
      usdtToTrx: adjusted.usdtToTrx,
      errorMessage: '',
    };

    rateCache = {
      value,
      expiresAt: now + config.rates.cacheMs,
    };

    return value;
  } catch (error) {
    const value = buildFallbackRates(error.message);

    rateCache = {
      value,
      expiresAt: now + config.rates.cacheMs,
    };

    return value;
  }
}
