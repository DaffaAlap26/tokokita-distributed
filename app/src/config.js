// Konfigurasi aplikasi dibaca dari environment variable.
const DEFAULT_URLS = [
  'postgres://tokokita:tokokita@localhost:5433/tokokita',
  'postgres://tokokita:tokokita@localhost:5434/tokokita',
  'postgres://tokokita:tokokita@localhost:5435/tokokita',
].join(',');

const allUrls = (process.env.SHARD_URLS || DEFAULT_URLS)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const shardCount = parseInt(process.env.SHARD_COUNT || String(allUrls.length), 10);
if (!(shardCount >= 1 && shardCount <= allUrls.length)) {
  throw new Error(`SHARD_COUNT=${shardCount} tidak valid (tersedia ${allUrls.length} URL shard)`);
}

module.exports = {
  port: parseInt(process.env.PORT || '3000', 10),
  shardUrls: allUrls.slice(0, shardCount),
  shardCount,
  poolMax: parseInt(process.env.POOL_MAX || '10', 10),
  queryTimeoutMs: parseInt(process.env.QUERY_TIMEOUT_MS || '3000', 10),
  seedCustomers: parseInt(process.env.SEED_CUSTOMERS || '10000', 10),
  seedProducts: parseInt(process.env.SEED_PRODUCTS || '100', 10),
  dataDir: process.env.DATA_DIR || require('path').join(__dirname, '..', 'data'),
  presumedAbortAfterMs: parseInt(process.env.PRESUMED_ABORT_AFTER_MS || '30000', 10),
  recoveryIntervalMs: parseInt(process.env.RECOVERY_INTERVAL_MS || '10000', 10),
  nodeId: parseInt(process.env.NODE_ID || '1', 10),
};
