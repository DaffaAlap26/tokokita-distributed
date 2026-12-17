// Transaksi lintas shard: transfer saldo (2PC) dan checkout (Saga).
const express = require('express');
const { shardFor } = require('../db');
const { run2PC } = require('../twopc');
const saga = require('../saga');
const { nextId } = require('../util');
const { wrap } = require('./_wrap');

const r = express.Router();

function bizError(msg) {
  const e = new Error(msg);
  e.business = true;
  e.status = 409;
  return e;
}

// POST /transfer {from, to, amount}  ?fail=participant_abort|crash_after_prepare|crash_after_commit_decision
r.post('/transfer', wrap(async (req, res) => {
  const { from, to } = req.body || {};
  const amount = Number((req.body || {}).amount);
  if (!from || !to || !(amount > 0) || String(from) === String(to)) {
    return res.status(400).json({ error: 'from, to (berbeda) dan amount > 0 wajib diisi' });
  }
  const transferId = nextId();
  const sFrom = shardFor(from);
  const sTo = shardFor(to);

  const debit = async (c) => {
    const x = await c.query('UPDATE customers SET balance = balance - $1 WHERE id = $2 AND balance >= $1', [amount, from]);
    if (x.rowCount === 0) throw bizError(`saldo customer ${from} tidak cukup / tidak ditemukan`);
    await c.query('INSERT INTO transfers (transfer_id, customer_id, delta) VALUES ($1, $2, $3)', [transferId, from, -amount]);
  };
  const credit = async (c) => {
    const x = await c.query('UPDATE customers SET balance = balance + $1 WHERE id = $2', [amount, to]);
    if (x.rowCount === 0) throw bizError(`customer tujuan ${to} tidak ditemukan`);
    await c.query('INSERT INTO transfers (transfer_id, customer_id, delta) VALUES ($1, $2, $3)', [transferId, to, amount]);
  };

  if (sFrom === sTo) {
    // Optimasi: kedua akun di shard yang sama -> transaksi lokal biasa, tanpa 2PC.
    const c = await sFrom.pool.connect();
    try {
      await c.query('BEGIN');
      await debit(c);
      await credit(c);
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      c.release();
    }
    return res.json({ transferId, mode: 'LOCAL', shard: sFrom.name, status: 'COMMITTED' });
  }

  const result = await run2PC(`tk_tr_${transferId}`, [
    { shard: sFrom, label: `debit ${from}`, work: debit },
    { shard: sTo, label: `kredit ${to}`, work: credit },
  ], { fail: req.query.fail });
  res.status(result.status === 'COMMITTED' ? 200 : 202).json({ transferId, mode: '2PC', ...result });
}));

// POST /checkout {customerId, productId, qty}  ?fail=after_reserve|after_payment
r.post('/checkout', wrap(async (req, res) => {
  const { customerId, productId, qty = 1 } = req.body || {};
  if (!customerId || !productId || !(Number(qty) > 0)) {
    return res.status(400).json({ error: 'customerId, productId, qty > 0 wajib diisi' });
  }
  const out = await saga.checkout({ customerId, productId, qty, fail: req.query.fail });
  res.status(201).json(out);
}));

module.exports = r;
