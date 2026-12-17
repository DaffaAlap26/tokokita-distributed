// Meringkas output autocannon (bench/results/<n>shard_<skenario>.txt) -> summary.json + summary.md
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'bench', 'results');
const SCEN = [
  ['customers-7', 'GET /customers/7', 'single-shard'],
  ['customers', 'GET /customers', 'scatter-gather'],
  ['products', 'GET /products', 'tabel replikasi'],
];

const num = (s) => parseFloat(String(s).replace(/,/g, '').replace(/[^\d.]/g, ''));
const cells = (line) => line.split('│').map((c) => c.trim()).filter((c, i, a) => i > 0 && i < a.length - 1);

function parseTxt(txt) {
  const lines = txt.split('\n');
  const lat = cells(lines.find((l) => /│\s*Latency\s*│/.test(l)));
  const rps = cells(lines.find((l) => /│\s*Req\/Sec\s*│/.test(l)));
  // Latency: Stat | 2.5% | 50% | 97.5% | 99% | Avg | Stdev | Max
  // Req/Sec: Stat | 1% | 2.5% | 50% | 97.5% | Avg | Stdev | Min
  const total = (txt.match(/([\d.]+k?) requests in ([\d.]+)s/) || []);
  const non2xx = (txt.match(/(\d+) non 2xx responses/) || [0, 0])[1];
  const errors = (txt.match(/(\d+) errors/) || [0, 0])[1];
  return {
    reqPerSec: num(rps[5]),
    latencyAvg: num(lat[5]),
    latencyP50: num(lat[2]),
    latencyP99: num(lat[4]),
    latencyMax: num(lat[7]),
    totalRequests: total[1] || null,
    non2xx: Number(non2xx),
    errors: Number(errors),
  };
}

function parseJson(r) {
  return {
    reqPerSec: r.requests.average, latencyAvg: r.latency.average, latencyP50: r.latency.p50,
    latencyP99: r.latency.p99, latencyMax: r.latency.max, totalRequests: r.requests.total,
    non2xx: r.non2xx, errors: r.errors,
  };
}

const rows = [];
for (const [key, label, kind] of SCEN) {
  for (const n of [1, 2, 3]) {
    const t = path.join(dir, `${n}shard_${key}.txt`);
    const j = path.join(dir, `${n}shard_${key}.json`);
    let m = null;
    if (fs.existsSync(t)) m = parseTxt(fs.readFileSync(t, 'utf8'));
    else if (fs.existsSync(j)) m = parseJson(JSON.parse(fs.readFileSync(j, 'utf8')));
    if (m) rows.push({ scenario: key, label, kind, shards: n, ...m });
  }
}
if (!rows.length) { console.error('Belum ada hasil benchmark di', dir); process.exit(1); }

fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify({ generatedAt: new Date().toISOString(), rows }, null, 2));

let md = '# Ringkasan Benchmark (autocannon -c 20 -d 15)\n\n';
md += '| Skenario | Shard | Req/s | Latensi rata-rata (ms) | Latensi p99 (ms) | Non-2xx | Error |\n|---|---:|---:|---:|---:|---:|---:|\n';
for (const x of rows) md += `| ${x.label} (${x.kind}) | ${x.shards} | ${x.reqPerSec.toFixed(1)} | ${x.latencyAvg.toFixed(2)} | ${x.latencyP99} | ${x.non2xx} | ${x.errors} |\n`;
fs.writeFileSync(path.join(dir, 'summary.md'), md);
console.log('\n' + md);
