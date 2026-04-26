# TRX 兑换机器人

基于 Node.js、Telegram、TronWeb、SQLite 的 `TRX <-> USDT(TRC20)` 双向自动兑换机器人。

## 联系方式

- Telegram: [https://t.me/yxxzsKf](https://t.me/yxxzsKf)

## 功能

- 支持 `USDT -> TRX`
- 支持 `TRX -> USDT`
- 单地址自动收款
- 自动扫描 TRX / USDT(TRC20) 入账
- 达到确认数后自动按汇率原路返币
- SQLite 本地存储兑换记录和扫描状态
- 管理员接收入账、失败和完成通知

## 技术栈

- Node.js 18+
- Telegraf
- TronWeb
- SQLite

## 安装

```bash
npm install
```

复制环境变量文件：

```bash
copy .env.example .env
```

然后按实际业务修改 `.env`：

- `TELEGRAM_BOT_TOKEN`: Telegram 机器人 token
- `ADMIN_CHAT_ID`: 管理员 Telegram chat id
- `TRON_PRIVATE_KEY`: 热钱包私钥
- `MERCHANT_TRON_ADDRESS`: 商户收款地址
- `FALLBACK_TRX_USDT_PRICE`: OKX 不可用时的备用市场价, 含义为 `1 TRX = ? USDT`
- `MIN_CONFIRMATIONS`: 最少确认数
- `SCAN_LIMIT`: 每次扫描最多读取多少条入账
- `SCAN_OVERLAP_MS`: 扫描回看时间窗口

## 启动

```bash
npm start
```

## Telegram 指令

```text
/start
/rate
/balance
/help
```

## 业务流程

1. 用户查看 `/start` 获取唯一收款地址和当前汇率
2. 用户把 `TRX` 或 `USDT(TRC20)` 转到商户唯一地址
3. 后台轮询链上入账, 自动识别转入资产和来源地址
4. 达到确认数后, 按当前汇率自动反向兑换
5. 系统把对应资产原路返回到转入地址
6. 管理员收到检测、失败和完成通知

## 重要提醒

- 当前版本默认单地址自动兑换，生产环境建议补充限额、黑名单和人工复核开关
- 自动放币依赖热钱包私钥，生产环境建议加白名单、风控、限额、审计日志
- USDT 固定使用波场官方 `TRC20` 合约地址
- 启动前请确保热钱包有足够的 `TRX` 能量手续费和库存资产
