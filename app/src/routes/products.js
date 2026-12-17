const express = require('express');
const { shards, shardFor, queryOne, readReplicated, scatter } = require('../db');
const { run2PC } = require('../twopc');
const { nextId } = require('../util');
const { wrap } = require('./_wrap');

const r = express.Router();

// [REPLICATED READ] GET /products -> dibaca dari SATU replika (round-robin + failover)
r.get('/', wrap(async (req, res) => {
  const params = [];
  let where = '';
  if (req.query.category) { params.push(req.query.category); where = 'WHERE category = $1'; }
  const out = await readReplicated(`SELECT id, name, category, price FROM products ${where} ORDER BY id`, params);
  res.json({ servedBy: out.servedBy, failovers: out.failovers, count: out.rows.length, data: out.rows });
}));

// [SINGLE-SHARD] GET /products/:id/stock -> shard = product_id mod N
r.get('/:id(\\d+)/stock', wrap(async (req, res) => {
  const shard = shardFor(req.params.id);
  const s = await queryOne(shard, 'SELECT product_id, qty FROM stock WHERE product_id = $1', [req.params.id]);
  if (!s.rowCount) return res.status(404).json({ error: 'produk tidak ditemukan' });
  res.json({ shard: shard.name, ...s.rows[0] });
}));

// [WRITE-ALL via 2PC] POST /products {id,name,category,price,stock}
// Katalog direplikasi penuh -> insert harus atomik di SEMUA shard, dan stok di shard pemiliknya.
r.post('/', wrap(async (req, res) => {
  const { id, name, category, price, stock = 0 } = req.body || {};
  if (!id || !name || !category || !price) return res.status(400).json({ error: 'id, name, category, price wajib diisi' });
  const gid = `tk_prod_${nextId()}`;
  const owner = shardFor(id);
  const participants = shards.map((s) => ({
    shard: s,
    label: s === owner ? 'insert produk + stok' : 'insert produk (replika)',
    work: async (c) => {
      await c.query('INSERT INTO products (id, name, category, price) VALUES ($1, $2, $3, $4)', [id, name, category, price]);
      if (s === owner) await c.query('INSERT INTO stock (product_id, qty) VALUES ($1, $2)', [id, stock]);
    },
  }));
  const result = await run2PC(gid, participants, { fail: req.query.fail });
  res.status(201).json(result);
}));

// Pengecekan konsistensi replika: bandingkan jumlah & checksum katalog di semua shard
r.get('/replica-check', wrap(async (req, res) => {
  const out = await scatter(
    "SELECT count(*)::int AS n, md5(string_agg(id || ':' || name || ':' || price, ',' ORDER BY id)) AS checksum FROM products", []);
  const sums = new Set(out.ok.map((x) => x.rows[0].checksum));
  res.json({ consistent: sums.size === 1 && !out.partial, partial: out.partial, replicas: out.ok.map((x) => ({ shard: x.shard, ...x.rows[0] })), failedShards: out.failed.map((f) => f.shard) });
}));

module.exports = r;
