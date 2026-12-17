// Saga (orkestrasi) untuk checkout lintas shard.
//
//   T1  reserve_stock   @ shard(product_id)  : stok -= qty, catat reservasi RESERVED
//   T2  pay_and_order   @ shard(customer_id) : saldo -= total, buat order PAID
//   T3  confirm_stock   @ shard(product_id)  : reservasi -> CONFIRMED
//
//   Kompensasi (urutan terbalik, idempoten):
//   C2  refund_order    : order -> CANCELLED, saldo += total
//   C1  release_stock   : reservasi -> RELEASED, stok += qty
//
// Setiap langkah adalah transaksi LOKAL di satu shard. Status saga dicatat di log (fsync);
// kompensasi yang gagal (shard down) diulang oleh recovery loop sampai tuntas.
const cfg = require('./config');
const { shardFor, readReplicated } = require('./db');
const { DurableLog, nextId, sleep } = require('./util');

const log = new DurableLog('saga.log');

async function localTx(shard, fn) {
  const c = await shard.pool.connect();
  let broken = false;
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    broken = true;
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release(broken ? true : undefined);
  }
}

function bizError(msg) {
  const e = new Error(msg);
  e.status = 409;
  e.business = true;
  return e;
}

// ---------------- langkah & kompensasi ----------------
const steps = {
  async reserveStock(s) {
    return localTx(shardFor(s.productId), async (c) => {
      const r = await c.query('UPDATE stock SET qty = qty - $1 WHERE product_id = $2 AND qty >= $1', [s.qty, s.productId]);
      if (r.rowCount === 0) throw bizError('stok tidak mencukupi');
      await c.query(
        "INSERT INTO stock_reservations (saga_id, product_id, qty, status) VALUES ($1, $2, $3, 'RESERVED')",
        [s.sagaId, s.productId, s.qty]
      );
    });
  },
  async payAndOrder(s) {
    return localTx(shardFor(s.customerId), async (c) => {
      const r = await c.query('UPDATE customers SET balance = balance - $1 WHERE id = $2 AND balance >= $1', [s.total, s.customerId]);
      if (r.rowCount === 0) throw bizError('saldo tidak mencukupi atau customer tidak ditemukan');
      await c.query(
        "INSERT INTO orders (id, customer_id, product_id, qty, total, status, saga_id) VALUES ($1, $2, $3, $4, $5, 'PAID', $6)",
        [s.orderId, s.customerId, s.productId, s.qty, s.total, s.sagaId]
      );
    });
  },
  async confirmStock(s) {
    return localTx(shardFor(s.productId), (c) =>
      c.query("UPDATE stock_reservations SET status = 'CONFIRMED', updated_at = now() WHERE saga_id = $1 AND status = 'RESERVED'", [s.sagaId])
    );
  },
};

const compensations = {
  async refundOrder(s) {
    return localTx(shardFor(s.customerId), async (c) => {
      const r = await c.query(
        "UPDATE orders SET status = 'CANCELLED' WHERE saga_id = $1 AND status = 'PAID' RETURNING total, customer_id",
        [s.sagaId]
      );
      if (r.rowCount) await c.query('UPDATE customers SET balance = balance + $1 WHERE id = $2', [r.rows[0].total, r.rows[0].customer_id]);
    });
  },
  async releaseStock(s) {
    return localTx(shardFor(s.productId), async (c) => {
      const r = await c.query(
        "UPDATE stock_reservations SET status = 'RELEASED', updated_at = now() WHERE saga_id = $1 AND status = 'RESERVED' RETURNING qty, product_id",
        [s.sagaId]
      );
      if (r.rowCount) await c.query('UPDATE stock SET qty = qty + $1 WHERE product_id = $2', [r.rows[0].qty, r.rows[0].product_id]);
    });
  },
};

const COMP_FOR = { reserveStock: 'releaseStock', payAndOrder: 'refundOrder' };

async function compensate(s, done, timeline) {
  log.append({ sagaId: s.sagaId, state: 'COMPENSATING', done, saga: s });
  for (const stepName of [...done].reverse()) {
    const comp = COMP_FOR[stepName];
    if (!comp) continue;
    let ok = false;
    for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
      try {
        await compensations[comp](s);
        ok = true;
        timeline.push(`kompensasi ${comp} OK`);
      } catch (e) {
        timeline.push(`kompensasi ${comp} gagal (percobaan ${attempt}): ${e.message}`);
        await sleep(200 * attempt);
      }
    }
    if (!ok) {
      log.append({ sagaId: s.sagaId, state: 'COMPENSATION_PENDING', done, saga: s });
      return false; // akan diulang recovery loop
    }
  }
  log.append({ sagaId: s.sagaId, state: 'COMPENSATED' });
  return true;
}

/**
 * fail (injeksi kegagalan):
 *   'after_reserve' -> gagal setelah T1 (mis. layanan pembayaran down) -> C1
 *   'after_payment' -> gagal setelah T2 (mis. konfirmasi gudang gagal) -> C2, C1
 */
async function checkout({ customerId, productId, qty, fail }) {
  const prod = await readReplicated('SELECT id, name, price FROM products WHERE id = $1', [productId]);
  if (!prod.rows.length) throw bizError('produk tidak ditemukan');
  const s = {
    sagaId: nextId(),
    orderId: nextId(),
    customerId: String(customerId),
    productId: Number(productId),
    qty: Number(qty),
    total: (Number(prod.rows[0].price) * Number(qty)).toFixed(2),
  };
  const timeline = [];
  const done = [];
  log.append({ sagaId: s.sagaId, state: 'STARTED', saga: s });

  const plan = [
    ['reserveStock', `T1 reserve stok @ ${shardFor(s.productId).name}`],
    ['payAndOrder', `T2 bayar + buat order @ ${shardFor(s.customerId).name}`],
    ['confirmStock', `T3 konfirmasi stok @ ${shardFor(s.productId).name}`],
  ];
  try {
    for (const [name, label] of plan) {
      if (fail === 'after_reserve' && name === 'payAndOrder') throw new Error('injeksi kegagalan: layanan pembayaran tidak merespons');
      if (fail === 'after_payment' && name === 'confirmStock') throw new Error('injeksi kegagalan: konfirmasi gudang gagal');
      await steps[name](s);
      done.push(name);
      timeline.push(`${label} OK`);
      log.append({ sagaId: s.sagaId, state: `DONE_${name}` });
    }
    log.append({ sagaId: s.sagaId, state: 'COMPLETED' });
    return { sagaId: s.sagaId, orderId: s.orderId, status: 'COMPLETED', total: s.total, timeline };
  } catch (err) {
    timeline.push(`GAGAL: ${err.message}`);
    const compensated = done.length === 0 ? true : await compensate(s, done, timeline);
    if (done.length === 0) log.append({ sagaId: s.sagaId, state: 'FAILED_NO_EFFECT', reason: err.message });
    const e = new Error(err.message);
    e.status = err.business ? 409 : err.message.startsWith('injeksi') ? 500 : 503;
    e.details = {
      sagaId: s.sagaId,
      status: done.length === 0 ? 'FAILED_NO_EFFECT' : compensated ? 'COMPENSATED' : 'COMPENSATION_PENDING',
      timeline,
    };
    throw e;
  }
}

/** Ulangi kompensasi yang tertunda (mis. shard sempat down). Aman diulang karena idempoten. */
async function recover() {
  const last = new Map();
  for (const r of log.readAll()) last.set(r.sagaId, r);
  const results = [];
  for (const [sagaId, r] of last) {
    if (r.state !== 'COMPENSATION_PENDING' && r.state !== 'COMPENSATING') continue;
    const timeline = [];
    const ok = await compensate(r.saga, r.done, timeline);
    results.push({ sagaId, ok, timeline });
  }
  return results;
}

function startRecoveryLoop() {
  const t = setInterval(() => {
    recover()
      .then((r) => r.length && console.log('[saga-recovery]', JSON.stringify(r)))
      .catch((e) => console.warn('[saga-recovery] error', e.message));
  }, cfg.recoveryIntervalMs);
  t.unref();
}

module.exports = { checkout, recover, startRecoveryLoop, log };
