const express = require('express');
const { shards, shardFor, queryOne, scatter } = require('../db');
const { wrap } = require('./_wrap');

const r = express.Router();
let insertRR = 0;

// [SINGLE-SHARD] GET /customers/:id  -> routing langsung ke shard = id mod N
r.get('/:id(\\d+)', wrap(async (req, res) => {
  const id = req.params.id;
  const shard = shardFor(id);
  const c = await queryOne(shard, 'SELECT id, name, email, city, balance FROM customers WHERE id = $1', [id]);
  if (!c.rowCount) return res.status(404).json({ error: 'customer tidak ditemukan', shard: shard.name });
  const out = { shard: shard.name, customer: c.rows[0] };
  if (req.query.withOrders) {
    // JOIN lokal: order co-located di shard yang sama
    const o = await queryOne(shard,
      `SELECT o.id, o.product_id, p.name AS product, o.qty, o.total, o.status, o.created_at
       FROM orders o JOIN products p ON p.id = o.product_id
       WHERE o.customer_id = $1 ORDER BY o.created_at DESC LIMIT 10`, [id]);
    out.orders = o.rows;
  }
  res.json(out);
}));

// [SCATTER-GATHER] GET /customers?limit=20&after=0&city=Bandung&consistency=strict
// Tiap shard mengembalikan <= limit baris terurut id, router melakukan merge lalu memotong ke limit.
r.get('/', wrap(async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit || '20', 10), 200);
  const after = req.query.after || '0';
  const strict = req.query.consistency === 'strict';
  const params = [after, limit];
  let where = 'id > $1';
  if (req.query.city) { params.push(req.query.city); where += ' AND city = $3'; }
  const result = await scatter(
    `SELECT id, name, city, balance FROM customers WHERE ${where} ORDER BY id LIMIT $2`, params, { strict });
  const merged = result.ok
    .flatMap((x) => x.rows.map((row) => ({ ...row, shard: x.shard })))
    .sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1))
    .slice(0, limit);
  res.json({
    count: merged.length,
    nextAfter: merged.length ? merged[merged.length - 1].id : null,
    partial: result.partial,
    failedShards: result.failed.map((f) => f.shard),
    data: merged,
  });
}));

// POST /customers {name,email,city,balance} -> shard dipilih round-robin, id dari sequence ber-stride
r.post('/', wrap(async (req, res) => {
  const { name, email, city, balance = 0 } = req.body || {};
  if (!name || !email || !city) return res.status(400).json({ error: 'name, email, city wajib diisi' });
  const shard = shards[insertRR++ % shards.length];
  const row = await queryOne(shard,
    `INSERT INTO customers (id, name, email, city, balance)
     VALUES (nextval('customer_id_seq'), $1, $2, $3, $4) RETURNING id, name, email, city, balance`,
    [name, email, city, balance]);
  res.status(201).json({ shard: shard.name, customer: row.rows[0] });
}));

module.exports = r;
