-- Skema yang sama dipasang di SETIAP shard (fragmentasi horizontal).
-- Dijalankan otomatis oleh aplikasi saat start (idempoten).

-- Metadata shard: dipakai untuk mendeteksi perubahan jumlah shard (reseed otomatis).
CREATE TABLE IF NOT EXISTS cluster_meta (
  id           INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  shard_index  INT NOT NULL,
  shard_count  INT NOT NULL,
  seeded_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- [SHARDED] kunci shard: id  (shard = id mod N)
CREATE TABLE IF NOT EXISTS customers (
  id         BIGINT PRIMARY KEY,
  name       TEXT NOT NULL,
  email      TEXT NOT NULL,
  city       TEXT NOT NULL,
  balance    NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (balance >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_customers_city ON customers(city);

-- [SHARDED, co-located dengan customers] kunci shard: customer_id
-- Order selalu berada di shard yang sama dengan pemiliknya -> JOIN customers-orders tetap lokal.
CREATE TABLE IF NOT EXISTS orders (
  id          BIGINT PRIMARY KEY,
  customer_id BIGINT NOT NULL,
  product_id  INT NOT NULL,
  qty         INT NOT NULL CHECK (qty > 0),
  total       NUMERIC(14,2) NOT NULL,
  status      TEXT NOT NULL DEFAULT 'PAID',   -- PAID | CANCELLED
  saga_id     BIGINT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_saga ON orders(saga_id);

-- [REPLICATED] katalog produk: disalin penuh ke semua shard (read-mostly, kecil).
CREATE TABLE IF NOT EXISTS products (
  id       INT PRIMARY KEY,
  name     TEXT NOT NULL,
  category TEXT NOT NULL,
  price    NUMERIC(14,2) NOT NULL CHECK (price > 0)
);

-- [SHARDED] stok gudang, kunci shard: product_id  (sering ditulis -> tidak direplikasi)
CREATE TABLE IF NOT EXISTS stock (
  product_id INT PRIMARY KEY,
  qty        INT NOT NULL CHECK (qty >= 0)
);

-- Reservasi stok milik Saga checkout (berada di shard stok).
CREATE TABLE IF NOT EXISTS stock_reservations (
  saga_id    BIGINT PRIMARY KEY,
  product_id INT NOT NULL,
  qty        INT NOT NULL,
  status     TEXT NOT NULL,            -- RESERVED | CONFIRMED | RELEASED
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Jejak mutasi saldo transfer 2PC (bukti atomisitas di tiap partisipan).
CREATE TABLE IF NOT EXISTS transfers (
  transfer_id BIGINT NOT NULL,
  customer_id BIGINT NOT NULL,
  delta       NUMERIC(14,2) NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (transfer_id, customer_id)
);
