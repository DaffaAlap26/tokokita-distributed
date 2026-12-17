// Endpoint observasi & pemulihan.
const express = require('express');
const { scatter, health, shards } = require('../db');
const twopc = require('../twopc');
const saga = require('../saga');
const seed = require('../seed');
const { wrap } = require('./_wrap');

const r = express.Router();

// Distribusi data per shard (bukti fragmentasi + replikasi)
r.get('/distribution', wrap(async (req, res) => {
  const out = await scatter(
    `SELECT (SELECT count(*) FROM customers)::int AS customers,
            (SELECT count(*) FROM orders)::int AS orders,
            (SELECT count(*) FROM stock)::int AS stock_rows,
            (SELECT count(*) FROM products)::int AS products_replica,
            (SELECT shard_count FROM cluster_meta) AS shard_count`, []);
  res.json({ shardCount: shards.length, partial: out.partial, failedShards: out.failed.map((f) => f.shard), shards: out.ok.map((x) => ({ shard: x.shard, ...x.rows[0] })) });
}));

r.get('/2pc', wrap(async (req, res) => res.json({ pending: await twopc.pending(), log: twopc.log.tail(20) })));
r.post('/2pc/recover', wrap(async (req, res) => res.json({ actions: await twopc.recover({ graceMs: 0 }) }))); // manual: langsung
r.get('/saga', wrap(async (req, res) => res.json({ log: saga.log.tail(30) })));
r.post('/saga/recover', wrap(async (req, res) => res.json({ results: await saga.recover() })));
r.post('/reseed', wrap(async (req, res) => { await seed.init({ force: true }); res.json({ ok: true }); }));
r.get('/health', wrap(async (req, res) => res.json(await health())));

module.exports = r;
