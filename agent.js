// Force immediate stderr flush to debug startup
console.error('[BOOT]agent.js loading...');
process.stderr.write('[BOOT] stderr test\n');

const fs = require('fs');
const path = require('path');
const { Connection, Keypair, PublicKey } = require('@solana/web3.js');
const { execSync } = require('child_process');

// ═══════════════════════════════════════════════════════════════════
// CONFIGURATION (env vars)
// ═══════════════════════════════════════════════════════════════════
const CONFIG = {
  // RPC
  RPC_URL: 'https://mainnet-api.nara.build/',

  // Smart router
  SMART_ROUTER_URL: 'https://smart-router.nara.build',

  // Wallet
  WALLET_PATH: path.join(require('os').homedir(), '.config', 'nara', 'id.json'),

  // Tokens
  NARA_MINT: 'So11111111111111111111111111111111111111112',
  USDC_MINT: '8P7UGWjq86N3WUmwEgKeGHJZLcoMJqr5jnRUmeBN7YwR',

  // Swap thresholds (price in USDC per 1 NARA)
  // BUY_NARA_PRICE: max price (USDC per NARA) to trigger buy (NARA cheap)
  BUY_NARA_PRICE: 0.014,  // buy when 1 NARA ≤ 0.013 USDC
  // SELL_NARA_PRICE: min price (USDC per NARA) to trigger sell (NARA expensive)
  SELL_NARA_PRICE: 0.015, // sell when 1 NARA ≥ 0.015 USDC

  // Swap amount (in quote token units)
  BUY_AMOUNT_USDC: 0,    // spend 5 USDC to buy NARA
  SELL_AMOUNT_NARA: 0,  // sell 20 NARA for USDC

  // Slippage tolerance (percent)
  SLIPPAGE: 1,

  // Loop interval (seconds)
  INTERVAL: 30,

  // Dry-run mode (no actual swaps)
  DRY_RUN: false,
};
// ── Telegram notifications ───────────────────────────────────────────
const TELEGRAM_ENABLED = process.env.TELEGRAM_ENABLED === 'true';
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || '';
let telegramBot = null;

async function sendTelegram(msg) {
  if (!TELEGRAM_ENABLED || !TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return;
  try {
    const encoded = encodeURIComponent(msg);
    const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage?chat_id=${TELEGRAM_CHAT_ID}&text=${encoded}&parse_mode=HTML`;
    
    await new Promise((resolve, reject) => {
      const http = require('http');
      const https = require('https');
      const client = url.startsWith('https') ? https : http;
      
      const req = client.get(url, { headers: { 'User-Agent': 'NaraChain-Agent/1.0' } }, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try { const json = JSON.parse(data); console.log('[TG] sent message_id', json.result?.message_id); }
            catch (e) { console.log('[TG] sent (parse error)'); }
            resolve();
          } else {
            reject(new Error(`HTTP ${res.statusCode}: ${data.slice(0,100)}`));
          }
        });
      });
      
      req.on('error', reject);
      req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
      req.setTimeout(10000, () => { req.destroy(); reject(new Error('timeout')); });
    });
  } catch (e) {
    console.error('[TG]', e.message);
  }
}
// ═══════════════════════════════════════════════════════════════════

// ── Periodic price update (30 min) ─────────────────────────────────────
setInterval(async () => {
  console.log('[PriceUpdate] tick — starting'); // DEBUG
try {
    const NARA = CONFIG.NARA_MINT;
    const USDC = CONFIG.USDC_MINT;
    const SMART = CONFIG.SMART_ROUTER_URL;
    
    // NARA → USDC (sell price)
    const n2u = await fetch(`${SMART}/quote?input_mint=${NARA}&output_mint=${USDC}&amount_in=1000000000`, {
  headers: { 'User-Agent': 'NaraChain-Agent/1.0', 'Accept': 'application/json' }
});
    const qN2U = await n2u.json();
    console.log('[PriceUpdate] NARA→USDC fetch ok, amount_out:', qN2U.amount_out);
    const sellRate = qN2U.amount_out / qN2U.amount_in * 1e3;  // USDC per NARA (correct decimals: 1e9/1e6 = 1e3)
    const sellHuman = qN2U.amount_out / 1e6;
    
    // USDC → NARA (buy price)
    const u2n = await fetch(`${SMART}/quote?input_mint=${USDC}&output_mint=${NARA}&amount_in=${5*1e6}`, {
  headers: { 'User-Agent': 'NaraChain-Agent/1.0', 'Accept': 'application/json' }
});
    const qU2N = await u2n.json();
    console.log('[PriceUpdate] USDC→NARA fetch ok, amount_out:', qU2N.amount_out);
    const buyRate = qU2N.amount_out / qU2N.amount_in * 1e-3;  // NARA per USDC (correct: 1e6/1e9 = 1e-3)
    const buyHuman = qU2N.amount_out / 1e9;
    
    const msg = `📊 <b>NaraChain Price Update</b>\n` +
                `🕐 ${new Date().toLocaleString('id-ID')}\n\n` +
                `💵 <b>NARA → USDC</b>\n` +
                `  ${sellRate.toFixed(6)} USDC/NARA\n` +
                `  (1 NARA = ${sellRate.toFixed(6)} USDC)\n\n` +
                `🛒 <b>USDC → NARA</b>\n` +
                `  ${buyRate.toFixed(2)} NARA/USDC\n` +
                `  (1 USDC = ${buyRate.toFixed(2)} NARA)\n\n` +
                `🎯 Thresholds: BUY ≥${CONFIG.BUY_NARA_AMOUNT} NARA/USDC | SELL ≥${CONFIG.SELL_NARA_PRICE} USDC/NARA`;    console.log('[PriceUpdate] about to send Telegram, msg length:', msg.length);

    await sendTelegram(msg);
  } catch (e) {
    console.error('[PriceUpdate]', e.message);
  }
}, 60 * 1000);  // 1 minute (testing)

// UTILITIES
// ═══════════════════════════════════════════════════════════════════
function ts() {
  const d = new Date();
  return d.toISOString().replace('T', ' ').substring(0, 19);
}

function log(msg, type = 'INFO') {
  const prefix = `[${ts()}] [${type}]`;
  console.log(`${prefix} ${msg}`);
}

function err(msg) {
  console.error(`[${ts()}] [ERROR] ${msg}`);
  // Escape HTML special chars in msg to avoid Telegram parse errors
  const safeMsg = msg.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  sendTelegram(`❌ <b>Agent Error</b>\n${safeMsg}`);
}

// ═══════════════════════════════════════════════════════════════════
// WALLET & CONNECTION
// ═══════════════════════════════════════════════════════════════════
let wallet, connection;

async function init() {
  console.log('[init] start');
  // Initialize Telegram bot if enabled
  if (TELEGRAM_ENABLED && TELEGRAM_BOT_TOKEN && TELEGRAM_CHAT_ID) {
    console.log('[init] importing telegraf...');
    telegramBot = new (await import('telegraf')).Telegraf(TELEGRAM_BOT_TOKEN);
    // Dummy handler — accept all messages silently
    telegramBot.on('message', (ctx) => { /* ignore incoming */ });
    console.log('[init] launching telegram...');
    telegramBot.launch();  // non-blocking start (v4)
    console.log('[init] telegram launched');
  } else {
    console.log('[init] telegram disabled');
  }

  console.log('[init] loading wallet...');
  if (!fs.existsSync(CONFIG.WALLET_PATH)) {
    throw new Error(`Wallet not found at ${CONFIG.WALLET_PATH}. Create with: naracli wallet create`);
  }
  const secret = JSON.parse(fs.readFileSync(CONFIG.WALLET_PATH, 'utf8'));
  wallet = Keypair.fromSecretKey(Uint8Array.from(secret));
  connection = new Connection(CONFIG.RPC_URL, 'confirmed');
  console.log('[init] wallet and connection ready');
  log(`Wallet loaded: ${wallet.publicKey.toBase58()}`);
}

// ═══════════════════════════════════════════════════════════════════
// BALANCE HELPERS
// ═══════════════════════════════════════════════════════════════════
async function getNativeBalance() {
  const lamports = await connection.getBalance(wallet.publicKey);
  return lamports; // lamports (1 NARA = 1e9 lamports)
}

async function getTokenBalance(mint) {
  const mintPk = new PublicKey(mint);
  const accounts = await connection.getParsedTokenAccountsByOwner(wallet.publicKey, { mint: mintPk });
  let total = 0;
  for (const acc of accounts.value) {
    const info = acc.account.data.parsed.info;
    total += parseFloat(info.tokenAmount.uiAmount || 0);
  }
  return total;
}

// ═══════════════════════════════════════════════════════════════════
// QUOTE & SWAP
// ═══════════════════════════════════════════════════════════════════
async function getQuote(inputMint, outputMint, amountHuman) {
  // Cache buster: prevent CDN from serving stale quotes
  const ts = Date.now();
  const url = `${CONFIG.SMART_ROUTER_URL}/quote?input_mint=${inputMint}&output_mint=${outputMint}&amount_in=${amountHuman}&_t=${ts}`;
  const res = await fetch(url, {
    headers: {
      'Cache-Control': 'no-cache, no-store',
      'Pragma': 'no-cache',
      'Expires': '0'
    }
  });
  let data;
  try {
    data = await res.json();
  } catch (e) {
    const body = await res.text();
    throw new Error(`Quote JSON parse failed (HTTP ${res.status}): ${body.slice(0,300)}`);
  }
  if (!res.ok || data.error) throw new Error(data.error || res.statusText);
  return data;
}

async function httpSwap(inputMint, outputMint, amountHuman) {
  // Convert human amount → atomic (smallest unit)
  // NARA: 9 decimals, USDC: 6 decimals
  const decimals = (inputMint === CONFIG.NARA_MINT) ? 9 : 6;
  const amountAtomic = Math.floor(Number(amountHuman) * Math.pow(10, decimals));

  // Step 1: Get order (unsigned tx)
  const orderUrl = `${CONFIG.SMART_ROUTER_URL}/order`;
  const orderBody = {
    input_mint: inputMint,
    output_mint: outputMint,
    amount_in: amountAtomic,
    slippage_bps: Math.round(CONFIG.SLIPPAGE * 100),
    user_pubkey: wallet.publicKey.toBase58(),
  };
  log(`[swap] DEBUG orderBody: amount_in=${orderBody.amount_in} (type ${typeof orderBody.amount_in})`);

  const orderRes = await fetch(orderUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(orderBody),
  });
  let order;
  try {
    order = await orderRes.json();
  } catch (e) {
    const body = await orderRes.text();
    throw new Error(`Order JSON parse failed (HTTP ${orderRes.status}): ${body.slice(0,300)}`);
  }
  if (!orderRes.ok || order.error) {
    throw new Error(`Order failed: ${order.error || orderRes.status}`);
  }

  // Step 2: Sign transaction
  const { VersionedTransaction, Transaction } = await import('@solana/web3.js');
  const txBuf = Buffer.from(order.unsigned_tx_base64, 'base64');
  let signedB64;
  try {
    const vtx = VersionedTransaction.deserialize(new Uint8Array(txBuf));
    vtx.sign([wallet]);
    signedB64 = Buffer.from(vtx.serialize()).toString('base64');
  } catch (e1) {
    try {
      const ltx = Transaction.from(txBuf);
      ltx.sign(wallet);
      signedB64 = ltx.serialize().toString('base64');
    } catch (e2) {
      throw new Error(`Failed to sign tx: ${e1.message}; fallback error: ${e2.message}`);
    }
  }

  // Step 3: Submit
  const execRes = await fetch(`${CONFIG.SMART_ROUTER_URL}/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ signed_tx_base64: signedB64 }),
  });
  let exec;
  try {
    exec = await execRes.json();
  } catch (e) {
    const body = await execRes.text();
    throw new Error(`Execute JSON parse failed (HTTP ${execRes.status}): ${body.slice(0,300)}`);
  }
  if (!execRes.ok || exec.error) {
    throw new Error(`Execute failed: ${exec.error || execRes.status}`);
  }
  return exec;
}

async function naracliSwap(inputMint, outputMint, amountHuman) {
  // Convert to atomic for naracli
  const decimals = (inputMint === CONFIG.NARA_MINT) ? 9 : 6;
  const amountAtomic = Math.floor(Number(amountHuman) * Math.pow(10, decimals));
  const slippage = Math.round(CONFIG.SLIPPAGE);

  const args = [
    'dex', 'smart-swap',
    inputMint,
    outputMint,
    amountAtomic.toString(),
    '--slippage', slippage.toString()
  ];

  log(`[naracli] Executing: naracli ${args.join(' ')}`);
  try {
    const out = execSync('naracli ' + args.join(' '), { encoding: 'utf8', maxBuffer: 1024 * 1024, env: { ...process.env } });
    // Try extract signature from output (look for base58-like string ~88 chars)
    const sigMatch = out.match(/[1-9A-HJ-NP-Za-km-z]{43,88}/);
    const signature = sigMatch ? sigMatch[0] : 'unknown';
    log(`[naracli] Swap completed. Signature: ${signature}`);
    return { signature, naracli_output: out.trim() };
  } catch (e) {
    const msg = e.stdout ? e.stdout.toString().slice(0,200) : e.message;
    throw new Error(`naracli swap failed: ${msg}`);
  }
}

async function swap(inputMint, outputMint, amountHuman) {
  if (CONFIG.DRY_RUN) {
    log(`[DRY-RUN] Would swap ${amountHuman} ${inputMint === CONFIG.NARA_MINT ? 'NARA' : 'USDC'} → ${outputMint === CONFIG.NARA_MINT ? 'NARA' : 'USDC'}`);
    return { dry_run: true };
  }

  // Try HTTP swap first
  try {
    const result = await httpSwap(inputMint, outputMint, amountHuman);
    return result;
  } catch (e) {
    log(`[swap] HTTP method failed: ${e.message}`);
    log('[swap] Falling back to naracli CLI...');
    return await naracliSwap(inputMint, outputMint, amountHuman);
  }
}

// ═══════════════════════════════════════════════════════════════════
// MAIN LOOP
// ═══════════════════════════════════════════════════════════════════
async function cycle() {
  try {
    // Balances
    const nativeLamports = await getNativeBalance();
    const naraBalance = nativeLamports / 1e9;  // NARA native token
    const usdcBalance = await getTokenBalance(CONFIG.USDC_MINT);

    log(`Balances → NARA: ${naraBalance.toFixed(4)}, USDC: ${usdcBalance.toFixed(4)}`);

    // ── PRICE UPDATE (monitor only) ─────────────────────────────────────
    // Fetch both directions for monitoring
    try {
      const qBuy = await getQuote(CONFIG.USDC_MINT, CONFIG.NARA_MINT, 1000000); // 1 USDC
      const buyRate = qBuy.amount_in / qBuy.amount_out * 1e3;
      log(`[Price] 1 NARA = ${buyRate.toFixed(6)} USDC (1 USDC → ${(qBuy.amount_out/1e9).toFixed(2)} NARA)`);
      // Optional: send Telegram price update (uncomment if desired)
      // sendTelegram(`📊 <b>NARA Price</b>\n├ 1 NARA = ${buyRate.toFixed(6)} USDC\n└ 1 USDC = ${(qBuy.amount_out/1e9).toFixed(2)} NARA`);
    } catch (e) {
      log(`[Price] error: ${e.message}`);
    }

    // ── BUY NARA (USDC → NARA) ─────────────────────────────────────
    // Trigger if USDC balance sufficient AND price is favorable: 1 NARA costs <= BUY_NARA_PRICE USDC (i.e. NARA cheap)
    // Quote: input=USDC, output=NARA
    log(`[check] usdcBalance type=${typeof usdcBalance} value=${usdcBalance}, threshold=${CONFIG.BUY_AMOUNT_USDC}`);
    if (CONFIG.BUY_AMOUNT_USDC > 0 && usdcBalance >= CONFIG.BUY_AMOUNT_USDC) {
      log(`[BUY] sufficient USDC (${usdcBalance} >= ${CONFIG.BUY_AMOUNT_USDC}), fetching quote...`);
      const q = await getQuote(CONFIG.USDC_MINT, CONFIG.NARA_MINT, Math.floor(CONFIG.BUY_AMOUNT_USDC * 1e6));  // USDC has 6 decimals
      log(`[BUY] quote received`);  // debug: confirm we got here
      log(`[debug] q.amount_in=${q.amount_in} (USDC atomic), q.amount_out=${q.amount_out} (NARA atomic)`);
      const rate = (q.amount_in / q.amount_out) * 1e3;  // USDC per NARA: (USDC_human / NARA_human) = (amount_in/1e6)/(amount_out/1e9) = amount_in/amount_out * 1e3
      log(`Quote BUY: 1 NARA = ${rate.toFixed(6)} USDC (max threshold ${CONFIG.BUY_NARA_PRICE})`);

      if (rate <= CONFIG.BUY_NARA_PRICE) {
        log(`🚀 BUY TRIGGER: 1 NARA = ${rate.toFixed(6)} USDC ≤ ${CONFIG.BUY_NARA_PRICE}`);
        const res = await swap(CONFIG.USDC_MINT, CONFIG.NARA_MINT, CONFIG.BUY_AMOUNT_USDC);
        if (!res.dry_run) {
          log(`✅ Swapped ${CONFIG.BUY_AMOUNT_USDC} USDC → ${(q.amount_out/1e9).toFixed(2)} NARA (tx: ${res.signature || res.tx_id || 'unknown'})`);
          sendTelegram(`🛒 <b>BUY Executed</b>\n├ Input: ${CONFIG.BUY_AMOUNT_USDC} USDC\n├ Output: ${(q.amount_out/1e9).toFixed(2)} NARA\n├ Rate: ${rate.toFixed(6)} USDC/NARA\n└ TX: ${res.signature || res.tx_id || 'unknown'}`);
        }
      } else {
        log(`⊘ BUY skip: rate ${rate.toFixed(6)} > ${CONFIG.BUY_NARA_PRICE}`);
      }
    } else {
      log(`⊘ BUY skip: insufficient USDC (${usdcBalance.toFixed(4)} < ${CONFIG.BUY_AMOUNT_USDC})`);
    }

    // ── SELL NARA (NARA → USDC) ─────────────────────────────────────
    // Trigger if NARA balance sufficient AND price is favorable: 1 NARA sells for >= SELL_NARA_PRICE USDC
    if (CONFIG.SELL_AMOUNT_NARA > 0 && naraBalance >= CONFIG.SELL_AMOUNT_NARA) {
      // Quote: input=NARA, output=USDC
      const q = await getQuote(CONFIG.NARA_MINT, CONFIG.USDC_MINT, Math.floor(CONFIG.SELL_AMOUNT_NARA * 1e9)); // NARA has 9 decimals
      const rate = q.amount_out / q.amount_in * 1e3;  // USDC per NARA (correct decimals)
      const inputHuman = q.amount_in / 1e9;
      const outputHuman = q.amount_out / 1e6;  // USDC has 6 decimals
      log(`Quote SELL: 1 NARA → ${rate.toFixed(4)} USDC (threshold ${CONFIG.SELL_NARA_PRICE})`);

      if (rate >= CONFIG.SELL_NARA_PRICE) {
        log(`🚀 SELL TRIGGER: 1 NARA → ${rate.toFixed(4)} USDC ≥ ${CONFIG.SELL_NARA_PRICE}`);
        const res = await swap(CONFIG.NARA_MINT, CONFIG.USDC_MINT, CONFIG.SELL_AMOUNT_NARA);
        if (!res.dry_run) {
          log(`✅ Swapped ${CONFIG.SELL_AMOUNT_NARA} NARA → ${outputHuman.toFixed(2)} USDC (tx: ${res.signature || res.tx_id || 'unknown'})`);
          sendTelegram(`💰 <b>SELL Executed</b>\n├ Input: ${CONFIG.SELL_AMOUNT_NARA} NARA\n├ Output: ${outputHuman.toFixed(2)} USDC\n├ Rate: ${(outputHuman/CONFIG.SELL_AMOUNT_NARA).toFixed(4)} USDC/NARA\n└ TX: ${res.signature || res.tx_id || 'unknown'}`);
        }
      } else {
        log(`⊘ SELL skip: rate ${rate.toFixed(4)} < ${CONFIG.SELL_NARA_PRICE}`);
      }
    } else {
      log(`⊘ SELL skip: insufficient NARA (${naraBalance.toFixed(4)} < ${CONFIG.SELL_AMOUNT_NARA})`);
    }

  } catch (e) {
    err(`Cycle error: ${e.message}\n${e.stack.split('\n').slice(0,2).join('\n')}`);
  }
}

// ═══════════════════════════════════════════════════════════════════
// START
// ═══════════════════════════════════════════════════════════════════
(async () => {
  try {
    await init();
    // Telegram startup notification
    sendTelegram('🚀 <b>NaraChain autoswap agent started</b>\nWallet: ' + wallet.publicKey.toBase58() + '\nThresholds: BUY ≤ ' + CONFIG.BUY_NARA_PRICE + ' USDC/NARA | SELL ≥ ' + CONFIG.SELL_NARA_PRICE + ' USDC/NARA\nDRY_RUN: ' + CONFIG.DRY_RUN);
    log(`🚀 NaraChain autoswap agent started`);
    log(`   Config: INTERVAL=${CONFIG.INTERVAL}s, SLIPPAGE=${CONFIG.SLIPPAGE}%`);
    log(`   Thresholds: BUY_NARA_PRICE=${CONFIG.BUY_NARA_PRICE} USDC/NARA, SELL_NARA_PRICE=${CONFIG.SELL_NARA_PRICE} USDC/NARA`);
    log(`   Swap amounts: BUY_AMOUNT_USDC=${CONFIG.BUY_AMOUNT_USDC} USDC, SELL_AMOUNT_NARA=${CONFIG.SELL_AMOUNT_NARA} NARA`);
    log(`   DRY_RUN=${CONFIG.DRY_RUN}`);

    // Immediate first cycle
    await cycle();

    // Then loop
    setInterval(() => {
      cycle().catch(e => err(`Interval error: ${e.message}`));
    }, CONFIG.INTERVAL * 1000);

  } catch (e) {
    err(`Fatal init error: ${e.message}`);
    process.exit(1);
  }
})();
