const path = require('path');
const express = require('express');
const cfg = require('./config');
const db = require('./db');
const seed = require('./seed');
const twopc = require('./twopc');
const saga = require('./saga');
const { sleep } = require('./util');

const app = express();
app.disable('x-powered-by');
app.disable('etag');
app.use(express.json());

// Browser -> dashboard web; curl/skrip -> daftar endpoint JSON
const UI = path.join(__dirname, 'public', 'index.html');
app.get(['/ui', '/dashboard'], (req, res) => res.sendFile(UI));
app.get('/', (req, res, next) => (req.accepts(['json', 'html']) === 'html' ? res.sendFile(UI) : next()));
app.get(['/', '/api'], (req, res) => res.json({
  app: 'TokoKita - e-commerce dengan database terdistribusi',
  shardCount: cfg.shardCount,
  endpoints: [
    'GET  /health',
    'GET  /customers/:id            (single-shard)',
    'GET  /customers?limit&after&city&consistency=strict  (scatter-gather)',
    'POST /customers',
    'GET  /products                 (tabel replikasi, round-robin + failover)',
    'GET  /products/:id/stock       (single-shard)',
    'POST /products                 (write-all via 2PC)',
    'GET  /products/replica-check',
    'GET  /stats/summary | /stats/revenue-by-city | /stats/top-customers | /stats/top-products  (agregasi lintas shard)',
    'POST /transfer                 (2PC)  ?fail=participant_abort|crash_after_prepare|crash_after_commit_decision',
    'POST /checkout                 (Saga) ?fail=after_reserve|after_payment',
    'GET  /admin/distribution | /admin/2pc | /admin/saga',
    'POST /admin/2pc/recover | /admin/saga/recover | /admin/reseed',
  ],
}));

app.get('/health', async (req, res) => {
  const shards = await db.health();
  const ok = shards.every((s) => s.up);
  res.status(ok ? 200 : 207).json({ ok, shardCount: cfg.shardCount, shards });
});

app.use('/customers', require('./routes/customers'));
app.use('/products', require('./routes/products'));
app.use('/stats', require('./routes/stats'));
app.use('/admin', require('./routes/admin'));
app.use('/', require('./routes/tx'));

// Error handler terpusat
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || (db.isConnectionError(err) ? 503 : 500);
  res.status(status).json({ error: err.message, ...(err.shard && { shard: err.shard }), ...(err.failed && { failedShards: err.failed }), ...(err.details || {}) });
});

process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));

async function start() {
  for (let attempt = 1; ; attempt++) {
    try {
      await seed.init();
      break;
    } catch (e) {
      if (attempt >= 30) throw e;
      console.log(`[startup] menunggu shard siap (${attempt}): ${e.message}`);
      await sleep(2000);
    }
  }
  const rec = await twopc.recover({ graceMs: 0 }); // saat start: koordinator lama pasti sudah mati
  if (rec.length) console.log('[startup] 2PC recovery:', JSON.stringify(rec));
  twopc.startRecoveryLoop();
  saga.startRecoveryLoop();
  app.listen(cfg.port, () => console.log(`[tokokita] listen :${cfg.port} dengan ${cfg.shardCount} shard`));
}

start().catch((e) => { console.error(e); process.exit(1); });
