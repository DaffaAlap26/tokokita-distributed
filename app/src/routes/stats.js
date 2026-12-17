// Agregasi lintas shard (scatter-gather + merge di router).
const express = require('express');
const { scatter, readReplicated } = require('../db');
const { wrap } = require('./_wrap');

const r = express.Router();
const strictOf = (req) => req.query.consistency === 'strict';
const meta = (res) => ({ partial: res.partial, failedShards: res.failed.map((f) => f.shard) });

// GET /stats/summary : COUNT, SUM, AVG global.
// AVG global dihitung dari SUM/COUNT gabungan, BUKAN rata-rata dari rata-rata per shard.
r.get('/summary', wrap(async (req, res) => {
  const out = await scatter(
    `SELECT (SELECT count(*) FROM customers)::bigint AS customers,
            (SELECT coalesce(sum(balance),0) FROM customers) AS balance_sum,
            (SELECT count(*) FROM orders WHERE status = 'PAID')::bigint AS orders,
            (SELECT coalesce(sum(total),0) FROM orders WHERE status = 'PAID') AS revenue`, [], { strict: strictOf(req) });
  const per = out.ok.map((x) => ({ shard: x.shard, ...x.rows[0] }));
  const tot = per.reduce((a, p) => ({
    customers: a.customers + Number(p.customers),
    balance_sum: a.balance_sum + Number(p.balance_sum),
    orders: a.orders + Number(p.orders),
    revenue: a.revenue + Number(p.revenue),
  }), { customers: 0, balance_sum: 0, orders: 0, revenue: 0 });
  res.json({
    ...meta(out),
    global: { ...tot, avg_balance: tot.customers ? +(tot.balance_sum / tot.customers).toFixed(2) : 0, avg_order_value: tot.orders ? +(tot.revenue / tot.orders).toFixed(2) : 0 },
    perShard: per,
  });
}));

// GET /stats/revenue-by-city : GROUP BY lokal tiap shard (JOIN lokal karena co-location), lalu merge.
r.get('/revenue-by-city', wrap(async (req, res) => {
  const out = await scatter(
    `SELECT c.city, count(*)::bigint AS orders, sum(o.total) AS revenue
     FROM orders o JOIN customers c ON c.id = o.customer_id
     WHERE o.status = 'PAID' GROUP BY c.city`, [], { strict: strictOf(req) });
  const m = new Map();
  for (const x of out.ok) for (const row of x.rows) {
    const cur = m.get(row.city) || { city: row.city, orders: 0, revenue: 0 };
    cur.orders += Number(row.orders);
    cur.revenue += Number(row.revenue);
    m.set(row.city, cur);
  }
  res.json({ ...meta(out), data: [...m.values()].sort((a, b) => b.revenue - a.revenue) });
}));

// GET /stats/top-customers?k=5 : top-k lokal per shard -> merge -> top-k global
// (benar karena seluruh order seorang customer berada di satu shard)
r.get('/top-customers', wrap(async (req, res) => {
  const k = Math.min(parseInt(req.query.k || '5', 10), 100);
  const out = await scatter(
    `SELECT c.id, c.name, c.city, sum(o.total) AS spent
     FROM orders o JOIN customers c ON c.id = o.customer_id
     WHERE o.status = 'PAID' GROUP BY c.id ORDER BY spent DESC, c.id LIMIT $1`, [k], { strict: strictOf(req) });
  const data = out.ok.flatMap((x) => x.rows.map((row) => ({ ...row, spent: Number(row.spent), shard: x.shard })))
    .sort((a, b) => b.spent - a.spent || Number(a.id) - Number(b.id)).slice(0, k);
  res.json({ ...meta(out), data });
}));

// GET /stats/top-products?k=5 : SUM qty per produk dari semua shard; nama produk dari tabel replikasi
r.get('/top-products', wrap(async (req, res) => {
  const k = Math.min(parseInt(req.query.k || '5', 10), 100);
  const out = await scatter(
    "SELECT product_id, sum(qty)::bigint AS sold FROM orders WHERE status = 'PAID' GROUP BY product_id", [], { strict: strictOf(req) });
  const m = new Map();
  for (const x of out.ok) for (const row of x.rows) m.set(row.product_id, (m.get(row.product_id) || 0) + Number(row.sold));
  const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k);
  const names = await readReplicated('SELECT id, name FROM products WHERE id = ANY($1)', [top.map((t) => t[0])]);
  const nm = new Map(names.rows.map((p) => [p.id, p.name]));
  res.json({ ...meta(out), data: top.map(([id, sold]) => ({ product_id: id, name: nm.get(id), sold })) });
}));

module.exports = r;
