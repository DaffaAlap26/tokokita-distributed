// Lapisan akses shard: pool koneksi per shard, routing berdasarkan kunci shard,
// scatter-gather, dan pembacaan tabel replikasi dengan failover.
const { Pool } = require('pg');
const cfg = require('./config');

const shards = cfg.shardUrls.map((url, index) => {
  const pool = new Pool({
    connectionString: url,
    max: cfg.poolMax,
    connectionTimeoutMillis: 2000,
    idleTimeoutMillis: 30000,
    statement_timeout: cfg.queryTimeoutMs,
    query_timeout: cfg.queryTimeoutMs + 500,
  });
  // Tanpa handler ini, proses Node akan crash ketika sebuah shard mati.
  pool.on('error', (err) => console.warn(`[shard${index + 1}] koneksi idle error: ${err.message}`));
  return { index, name: `shard${index + 1}`, pool };
});

const N = BigInt(shards.length);

/** Kunci shard -> shard. Fungsi partisi: hash(key) = key mod N. */
function shardFor(key) {
  const k = BigInt(key);
  return shards[Number(((k % N) + N) % N)];
}

async function q(shard, text, values) {
  return shard.pool.query(text, values);
}

class ShardUnavailableError extends Error {
  constructor(shard, cause) {
    super(`${shard.name} tidak tersedia: ${cause.message}`);
    this.shard = shard.name;
    this.status = 503;
  }
}

/** Query satu shard; error koneksi dibungkus jadi 503. */
async function queryOne(shard, text, values) {
  try {
    return await q(shard, text, values);
  } catch (err) {
    if (isConnectionError(err)) throw new ShardUnavailableError(shard, err);
    throw err;
  }
}

/**
 * Scatter-gather: kirim query yang sama ke semua shard secara paralel.
 * strict=true  -> gagal (503) jika ada shard yang down (pilih Konsistensi).
 * strict=false -> kembalikan hasil parsial + daftar shard gagal (pilih Availability).
 */
async function scatter(text, values, { strict = false } = {}) {
  const settled = await Promise.allSettled(shards.map((s) => q(s, text, values)));
  const ok = [];
  const failed = [];
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') ok.push({ shard: shards[i].name, rows: r.value.rows });
    else failed.push({ shard: shards[i].name, error: r.reason.message });
  });
  if (failed.length && strict) {
    const e = new Error(`scatter-gather strict gagal: ${failed.map((f) => f.shard).join(', ')} down`);
    e.status = 503;
    e.failed = failed;
    throw e;
  }
  if (ok.length === 0) {
    const e = new Error('semua shard tidak tersedia');
    e.status = 503;
    e.failed = failed;
    throw e;
  }
  return { ok, failed, partial: failed.length > 0 };
}

let rr = 0;
/** Baca tabel yang direplikasi penuh: round-robin, failover ke shard berikutnya bila gagal. */
async function readReplicated(text, values) {
  const start = rr++ % shards.length;
  let lastErr;
  for (let i = 0; i < shards.length; i++) {
    const s = shards[(start + i) % shards.length];
    try {
      const r = await q(s, text, values);
      return { rows: r.rows, servedBy: s.name, failovers: i };
    } catch (err) {
      lastErr = err;
    }
  }
  const e = new Error(`semua replika tidak tersedia: ${lastErr && lastErr.message}`);
  e.status = 503;
  throw e;
}

function isConnectionError(err) {
  const codes = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'ECONNRESET', 'EHOSTUNREACH', '57P01', '57P03'];
  return (
    codes.includes(err.code) ||
    /timeout|terminat|Connection|connect/i.test(err.message || '')
  );
}

async function health() {
  return Promise.all(
    shards.map(async (s) => {
      const t0 = Date.now();
      try {
        await s.pool.query({ text: 'SELECT 1', query_timeout: 1000 });
        return { shard: s.name, up: true, ms: Date.now() - t0 };
      } catch (err) {
        return { shard: s.name, up: false, error: err.message };
      }
    })
  );
}

module.exports = { shards, shardFor, queryOne, scatter, readReplicated, health, ShardUnavailableError, isConnectionError };
