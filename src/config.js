import dotenv from 'dotenv';

dotenv.config();

const OFFICIAL_TRON_USDT_CONTRACT_ADDRESS = 'TXLAQ63Xg1NAzckPwKHvzw7CSEmLMEqcdj';

function requireEnv(name) {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing required env: ${name}`);
  }

  return value;
}

function requireConfiguredEnv(name, validator, hint) {
  const value = requireEnv(name);

  if (!validator(value)) {
    throw new Error(`${name} is not configured correctly. ${hint}`);
  }

  return value;
}

function readNumber(name, fallback) {
  const raw = process.env[name];

  if (!raw) {
    return fallback;
  }

  const parsed = Number(raw);

  if (Number.isNaN(parsed)) {
    throw new Error(`Invalid numeric env: ${name}`);
  }

  return parsed;
}

export const config = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: readNumber('PORT', 3000),
  telegramBotToken: requireConfiguredEnv(
    'TELEGRAM_BOT_TOKEN',
    (value) => value !== 'your_telegram_bot_token' && /^\d+:[A-Za-z0-9_-]{20,}$/.test(value),
    'Set the real token from @BotFather, for example 123456789:AA....',
  ),
  adminChatId: process.env.ADMIN_CHAT_ID ?? '',
  tron: {
    fullHost: process.env.TRON_FULL_HOST ?? 'https://api.trongrid.io',
    apiKey: process.env.TRON_API_KEY ?? '',
    privateKey: requireEnv('TRON_PRIVATE_KEY'),
    merchantAddress: requireEnv('MERCHANT_TRON_ADDRESS'),
    usdtContractAddress: OFFICIAL_TRON_USDT_CONTRACT_ADDRESS,
  },
  rates: {
    okxInstId: process.env.OKX_INST_ID ?? 'TRX-USDT',
    premiumPercent: readNumber('RATE_PREMIUM_PERCENT', 0),
    cacheMs: readNumber('RATE_CACHE_MS', 30000),
    fallbackMarketPrice: readNumber('FALLBACK_TRX_USDT_PRICE', 0.142857),
  },
  order: {
    trxDecimals: readNumber('TRX_DECIMALS', 6),
    usdtDecimals: readNumber('USDT_DECIMALS', 6),
    minConfirmations: readNumber('MIN_CONFIRMATIONS', 1),
    expireMinutes: readNumber('ORDER_EXPIRE_MINUTES', 30),
    feeBufferTrx: readNumber('FEE_BUFFER_TRX', 2),
    checkPendingIntervalMs: readNumber('CHECK_PENDING_INTERVAL_MS', 30000),
  },
  monitor: {
    scanLimit: readNumber('SCAN_LIMIT', 50),
    scanOverlapMs: readNumber('SCAN_OVERLAP_MS', 120000),
  },
};
