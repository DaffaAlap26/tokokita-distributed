// Utilitas: generator ID global (snowflake sederhana) dan write-ahead log (JSONL + fsync).
const fs = require('fs');
const path = require('path');
const cfg = require('./config');

// ---- Snowflake: 41 bit waktu | 10 bit node | 12 bit urutan -> unik global tanpa koordinasi ----
const EPOCH = 1735689600000n; // 2025-01-01
let lastMs = 0n;
let seq = 0n;
function nextId() {
  let now = BigInt(Date.now());
  if (now === lastMs) {
    seq = (seq + 1n) & 4095n;
    if (seq === 0n) while ((now = BigInt(Date.now())) <= lastMs);
  } else seq = 0n;
  lastMs = now;
  return (((now - EPOCH) << 22n) | (BigInt(cfg.nodeId) << 12n) | seq).toString();
}

// ---- Log tahan-crash: setiap record di-fsync sebelum langkah berikutnya ----
fs.mkdirSync(cfg.dataDir, { recursive: true });
class DurableLog {
  constructor(name) {
    this.file = path.join(cfg.dataDir, name);
    this.fd = fs.openSync(this.file, 'a');
  }
  append(rec) {
    fs.writeSync(this.fd, JSON.stringify({ ts: new Date().toISOString(), ...rec }) + '\n');
    fs.fsyncSync(this.fd);
  }
  readAll() {
    if (!fs.existsSync(this.file)) return [];
    return fs
      .readFileSync(this.file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter(Boolean);
  }
  tail(n = 50) {
    return this.readAll().slice(-n);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { nextId, DurableLog, sleep };
