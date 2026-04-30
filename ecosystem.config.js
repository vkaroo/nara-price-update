module.exports = {
  apps: [
    {
      name: 'nara-autoswap',
      script: '/root/.hermes/agents/nara-autoswap/agent.js',
      cwd: '/root/.hermes/agents/nara-autoswap',
      interpreter: '/usr/bin/node',
      env: {
        NODE_ENV: 'production',
        NARA_RPC_URL: 'https://mainnet-api.nara.build/',
        SMART_ROUTER_URL: 'https://smart-router.nara.build',
        NODE_PATH: '/root/.hermes/agents/nara-autoswap/node_modules',
      NARA_WALLET: '/root/.config/nara/id.json',
        BUY_NARA_AMOUNT: '76',      // 1 USDC → ≥70 NARA (NARA ≤ 0.0143 USDC)
        SELL_NARA_PRICE: '0.015',   // 1 NARA → ≥0.015 USDC (NARA ≥ 0.015 USDC)
        BUY_AMOUNT_USDC: '5',
        SELL_AMOUNT_NARA: '20',
        SLIPPAGE: '1',
        INTERVAL: '30',
        DRY_RUN: 'false',  // SET TO 'true' untuk dry-run dulu
        TELEGRAM_ENABLED: 'true',
        TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN || '',  // set via PM2 env or system
        TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID || '',  // set via PM2 env or system  // user chat ID
      },
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
      out_file: '/root/.hermes/logs/nara-autoswap-out.log',
      error_file: '/root/.hermes/logs/nara-autoswap-err.log',
      merge_logs: true,
      autorestart: true,
      max_restarts: 10,
      min_uptime: '10s',
      watch: false,
    },
  ],
};