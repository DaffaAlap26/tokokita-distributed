// Memasang skema dan mengisi data contoh yang deterministik ke tiap shard.
// Reseed otomatis bila jumlah shard berubah (mis. pindah dari 3 shard ke 1 shard).
const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const { shards } = require('./db');

const SCHEMA = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

const FIRST = ['Andi', 'Budi', 'Citra', 'Dewi', 'Eka', 'Fajar', 'Gita', 'Hadi', 'Indah', 'Joko',
  'Kiki', 'Lina', 'Maya', 'Nanda', 'Oki', 'Putri', 'Rizky', 'Sari', 'Tono', 'Wulan'];
const LAST = ['Pratama', 'Saputra', 'Lestari', 'Hidayat', 'Nugroho', 'Wijaya', 'Kurniawan',
  'Permata', 'Santoso', 'Rahmawati', 'Siregar', 'Gunawan', 'Maulana', 'Utami', 'Firmansyah'];
const CITIES = ['Sukabumi', 'Bandung', 'Jakarta', 'Bogor', 'Cianjur', 'Bekasi', 'Depok', 'Tasikmalaya'];
const CATS = ['Elektronik', 'Fashion', 'Makanan', 'Buku', 'Olahraga', 'Rumah Tangga', 'Kesehatan', 'Mainan'];
const ITEMS = ['Headset', 'Kaos', 'Kopi Arabika', 'Novel', 'Bola', 'Panci', 'Vitamin C', 'Puzzle',
  'Mouse', 'Kemeja', 'Keripik', 'Komik', 'Raket', 'Sapu', 'Masker', 'Lego'];

const arr = (a) => `ARRAY[${a.map((s) => `'${s}'`).join(',')}]`;

function seedSql(k, n, totalCustomers, totalProducts) {
  let seqStart = totalCustomers + 1;
  while (seqStart % n !== k) seqStart++;
  return `
  TRUNCATE customers, orders, products, stock, stock_reservations, transfers;

  -- Produk: REPLIKASI PENUH (baris identik di semua shard)
  INSERT INTO products (id, name, category, price)
  SELECT g,
         (${arr(ITEMS)})[1 + (g % ${ITEMS.length})] || ' Seri ' || g,
         (${arr(CATS)})[1 + (g % ${CATS.length})],
         5000 + ((g * 3779) % 400) * 500
  FROM generate_series(1, ${totalProducts}) g;

  -- Stok: SHARDED by product_id
  INSERT INTO stock (product_id, qty)
  SELECT g, 1000 FROM generate_series(1, ${totalProducts}) g WHERE g % ${n} = ${k};

  -- Customer: SHARDED by id
  INSERT INTO customers (id, name, email, city, balance)
  SELECT g,
         (${arr(FIRST)})[1 + ((g * 7) % ${FIRST.length})] || ' ' || (${arr(LAST)})[1 + ((g * 13) % ${LAST.length})],
         'user' || g || '@tokokita.id',
         (${arr(CITIES)})[1 + ((g * 31) % ${CITIES.length})],
         100000 + ((g * 7919) % 1800) * 500
  FROM generate_series(1, ${totalCustomers}) g WHERE g % ${n} = ${k};

  -- Order: co-located dengan customer (3 order per customer)
  INSERT INTO orders (id, customer_id, product_id, qty, total, status)
  SELECT c.id * 10 + j, c.id, p.id, 1 + ((c.id + j) % 3), (1 + ((c.id + j) % 3)) * p.price, 'PAID'
  FROM customers c
  CROSS JOIN generate_series(1, 3) j
  JOIN products p ON p.id = 1 + ((c.id * j * 17) % ${totalProducts});

  -- Sequence ber-stride: id baru di shard k selalu memenuhi id mod N = k
  DROP SEQUENCE IF EXISTS customer_id_seq;
  CREATE SEQUENCE customer_id_seq START WITH ${seqStart} INCREMENT BY ${n};

  INSERT INTO cluster_meta (id, shard_index, shard_count, seeded_at)
  VALUES (1, ${k}, ${n}, now())
  ON CONFLICT (id) DO UPDATE SET shard_index = EXCLUDED.shard_index,
                                 shard_count = EXCLUDED.shard_count,
                                 seeded_at = now();
  ANALYZE;`;
}

async function ensureSchema() {
  await Promise.all(shards.map((s) => s.pool.query(SCHEMA)));
}

async function needsReseed() {
  const metas = await Promise.all(
    shards.map((s) => s.pool.query('SELECT shard_index, shard_count FROM cluster_meta WHERE id = 1'))
  );
  return metas.some((r, i) => r.rowCount === 0 || r.rows[0].shard_count !== shards.length || r.rows[0].shard_index !== i);
}

async function seedAll() {
  const n = shards.length;
  await Promise.all(
    shards.map(async (s) => {
      const c = await s.pool.connect();
      try {
        await c.query('BEGIN');
        await c.query(seedSql(s.index, n, cfg.seedCustomers, cfg.seedProducts).replace(/ANALYZE;$/, ''));
        await c.query('COMMIT');
        await c.query('ANALYZE');
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    })
  );
}

async function init({ force = false } = {}) {
  await ensureSchema();
  if (force || (await needsReseed())) {
    console.log(`[seed] mengisi data: ${cfg.seedCustomers} customer, ${cfg.seedProducts} produk, ${shards.length} shard`);
    await seedAll();
    return true;
  }
  console.log('[seed] data sudah sesuai konfigurasi shard, lewati');
  return false;
}

module.exports = { init, seedAll };

if (require.main === module) {
  init({ force: process.argv.includes('--force') })
    .then(() => process.exit(0))
    .catch((e) => { console.error(e); process.exit(1); });
}
