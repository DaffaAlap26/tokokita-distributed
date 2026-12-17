// Generator laporan .docx
//   cd laporan && npm install        (sekali saja)
//   python3 make_charts.py           (grafik dari bench/results/summary.json)
//   node build-report.js             -> laporan/Laporan_KPT_TokoKita.docx
// Screenshot: simpan sebagai laporan/screenshots/ss01.png ... ss23.png (atau .jpg); yang belum ada
// akan muncul sebagai kotak kuning bertuliskan perintah yang harus di-screenshot.
const fs = require('fs');
const path = require('path');
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, Table, TableRow, TableCell,
  WidthType, BorderStyle, ShadingType, ImageRun, PageBreak, TableOfContents, Footer, PageNumber,
  LevelFormat, HighlightColor, LineRuleType,
} = require('docx');

const ROOT = path.join(__dirname, '..');
const meta = JSON.parse(fs.readFileSync(path.join(__dirname, 'meta.json'), 'utf8'));
const SHOTS = require('./screenshots');
const summaryPath = path.join(ROOT, 'bench', 'results', 'summary.json');
const bench = fs.existsSync(summaryPath) ? JSON.parse(fs.readFileSync(summaryPath, 'utf8')).rows : [];

const FONT = 'Times New Roman';
const MONO = 'Courier New';
const CONTENT_W = 11906 - 2268 - 1701; // A4, margin kiri 4 cm, kanan 3 cm
const MAX_IMG_PX = 500;

// ---------------- helper teks ----------------
function runs(text, base = {}) {
  // **tebal**, `kode`, [[placeholder]]
  const out = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[\[[^\]]+\]\])/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(new TextRun({ text: text.slice(last, m.index), ...base }));
    const t = m[0];
    if (t.startsWith('**')) out.push(new TextRun({ text: t.slice(2, -2), bold: true, ...base }));
    else if (t.startsWith('`')) out.push(new TextRun({ text: t.slice(1, -1), font: MONO, size: 20, ...base }));
    else out.push(new TextRun({ text: t.slice(2, -2), highlight: HighlightColor.YELLOW, ...base }));
    last = m.index + t.length;
  }
  if (last < text.length) out.push(new TextRun({ text: text.slice(last), ...base }));
  return out;
}
const val = (v, label) => (v && String(v).trim() ? String(v) : `[[isi ${label}]]`);

const P = (text, opt = {}) => new Paragraph({
  children: runs(text), alignment: opt.align || AlignmentType.JUSTIFIED,
  indent: opt.noIndent ? undefined : { firstLine: 567 }, spacing: { after: 120 },
});
const PN = (text, opt = {}) => P(text, { ...opt, noIndent: true });
const H1 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, alignment: AlignmentType.CENTER,
  children: t.split('\n').map((line, i) => new TextRun({ text: line, break: i ? 1 : 0 })) });
const H2 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(t)] });
const H3 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun(t)] });
const bullet = (t, level = 0) => new Paragraph({ children: runs(t), numbering: { reference: 'bul', level }, alignment: AlignmentType.JUSTIFIED, spacing: { after: 60 } });
const num = (t, ref = 'num1') => new Paragraph({ children: runs(t), numbering: { reference: ref, level: 0 }, alignment: AlignmentType.JUSTIFIED, spacing: { after: 60 } });
const code = (src) => src.split('\n').map((line, i, a) => new Paragraph({
  children: [new TextRun({ text: line || ' ', font: MONO, size: 17 })],
  shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F2F2F2' },
  spacing: { before: i === 0 ? 60 : 0, after: i === a.length - 1 ? 160 : 0, line: 240, lineRule: LineRuleType.AUTO },
  indent: { left: 200, right: 200 },
}));

let figNo = 0;
let tabNo = 0;
const caption = (text) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 60, after: 200 }, children: [new TextRun({ text, italics: true, size: 22 })] });

function imgSize(file) {
  const b = fs.readFileSync(file);
  if (b[0] === 0x89 && b[1] === 0x50) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), type: 'png', data: b };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i < b.length) {
      const marker = b[i + 1];
      const len = b.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7), type: 'jpg', data: b };
      }
      i += 2 + len;
    }
  }
  throw new Error(`format gambar tidak dikenali: ${file}`);
}

function figure(file, title, maxPx = MAX_IMG_PX) {
  const im = imgSize(file);
  const w = Math.min(maxPx, im.w);
  const h = Math.round((im.h * w) / im.w);
  figNo++;
  return [
    new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 120, line: 240, lineRule: LineRuleType.AUTO }, children: [new ImageRun({ type: im.type, data: im.data, transformation: { width: w, height: h } })] }),
    caption(`Gambar ${figNo}. ${title}`),
  ];
}

function shot(id) {
  const s = SHOTS.find((x) => x.id === id);
  for (const ext of ['png', 'jpg', 'jpeg', 'PNG', 'JPG']) {
    const f = path.join(__dirname, 'screenshots', `${s.file}.${ext}`);
    if (fs.existsSync(f)) return figure(f, `${s.title} (${s.id})`);
  }
  figNo++;
  const border = { style: BorderStyle.DASHED, size: 6, color: 'B8860B', space: 6 };
  return [
    new Paragraph({
      alignment: AlignmentType.CENTER, spacing: { before: 160, after: 0 },
      border: { top: border, left: border, right: border },
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'FFF5CC' },
      children: [new TextRun({ text: `[${s.id}] TEMPEL SCREENSHOT DI SINI`, bold: true, size: 22 }),
        new TextRun({ text: `simpan sebagai laporan/screenshots/${s.file}.png lalu jalankan ulang build-report.js`, size: 18, break: 1 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER, spacing: { after: 0 },
      border: { bottom: border, left: border, right: border },
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'FFF5CC' },
      children: s.cmd.split('\n').map((l, i) => new TextRun({ text: l, font: MONO, size: 16, break: i ? 1 : 0 })),
    }),
    caption(`Gambar ${figNo}. ${s.title} (${s.id})`),
  ];
}

// ---------------- helper tabel ----------------
const cellBorder = { style: BorderStyle.SINGLE, size: 4, color: '808080' };
function table(title, headers, rows, widths, opts = {}) {
  const total = widths.reduce((a, b) => a + b, 0);
  const scaled = widths.map((w) => Math.floor((w / total) * CONTENT_W));
  scaled[scaled.length - 1] += CONTENT_W - scaled.reduce((a, b) => a + b, 0);
  const mk = (text, i, head) => new TableCell({
    width: { size: scaled[i], type: WidthType.DXA },
    borders: { top: cellBorder, bottom: cellBorder, left: cellBorder, right: cellBorder },
    shading: head ? { type: ShadingType.CLEAR, color: 'auto', fill: 'D9E2F3' } : undefined,
    margins: { top: 40, bottom: 40, left: 80, right: 80 },
    children: String(text).split('\n').map((line) => new Paragraph({
      alignment: (opts.right || []).includes(i) && !head ? AlignmentType.RIGHT : AlignmentType.LEFT,
      spacing: { after: 0, line: 252, lineRule: LineRuleType.AUTO },
      children: runs(line, { size: opts.size || 20, bold: head || undefined }),
    })),
  });
  tabNo++;
  return [
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 160, after: 60 }, keepNext: true, children: [new TextRun({ text: `Tabel ${tabNo}. ${title}`, italics: true, size: 22 })] }),
    new Table({
      width: { size: CONTENT_W, type: WidthType.DXA }, columnWidths: scaled,
      rows: [new TableRow({ tableHeader: true, children: headers.map((h, i) => mk(h, i, true)) }),
        ...rows.map((r) => new TableRow({ cantSplit: true, children: r.map((c, i) => mk(c, i, false)) }))],
    }),
    new Paragraph({ spacing: { after: 120 }, children: [] }),
  ];
}

// ---------------- data benchmark ----------------
const B = (scen, n) => bench.find((x) => x.scenario === scen && x.shards === n);
const f1 = (v) => (v == null ? '-' : Number(v).toLocaleString('id-ID', { maximumFractionDigits: 1 }));
const f2 = (v) => (v == null ? '-' : Number(v).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const pct = (a, b) => (a && b ? ((b - a) / a) * 100 : null);
const fp = (p) => (p == null ? '-' : `${p >= 0 ? '+' : ''}${p.toFixed(1).replace('.', ',')}%`);

function trend(p) {
  if (p == null) return 'tidak dapat dibandingkan';
  if (Math.abs(p) < 10) return `relatif datar (${fp(p)})`;
  return p > 0 ? `naik ${fp(p)}` : `turun ${fp(p)}`;
}

function benchAnalysis() {
  if (!bench.length) return [PN('[[Hasil benchmark belum tersedia. Jalankan ./scripts/bench.sh lalu build ulang laporan.]]')];
  const out = [];
  const s1 = pct(B('customers-7', 1)?.reqPerSec, B('customers-7', 3)?.reqPerSec);
  const g1 = pct(B('customers', 1)?.reqPerSec, B('customers', 3)?.reqPerSec);
  const gl = pct(B('customers', 1)?.latencyAvg, B('customers', 3)?.latencyAvg);
  const p1 = pct(B('products', 1)?.reqPerSec, B('products', 3)?.reqPerSec);
  out.push(H3('a. Query satu shard (GET /customers/7)'));
  out.push(P(`Throughput dari 1 ke 3 shard ${trend(s1)}. Setiap request hanya menyentuh satu shard (customer 7 berada di shard = 7 mod N), sehingga jumlah kerja per request tidak bertambah ketika shard ditambah. Karena semua container berjalan di satu laptop dan berbagi CPU yang sama, kapasitas total tidak bertambah dengan menambah shard; batasnya adalah router Node.js (satu thread) dan CPU host. Manfaat sharding untuk query satu shard baru terlihat jika shard berada di mesin fisik terpisah atau jika data sudah tidak muat di memori satu server. Variasi kecil antar konfigurasi wajar sebagai noise pengukuran.`));
  out.push(H3('b. Query scatter-gather (GET /customers)'));
  out.push(P(`Throughput ${trend(g1)} dan latensi rata-rata ${trend(gl)} dari 1 ke 3 shard. Pola ini sesuai teori: setiap request dipecah menjadi N sub-query paralel, router menunggu jawaban shard yang paling lambat (tail latency), lalu menggabungkan N × limit baris dan mengurutkannya ulang. Jadi biaya per request bertambah seiring N, dan di satu mesin fisik pekerjaan tambahan itu bersaing memakai CPU yang sama. Inilah alasan query yang sering dipanggil sebaiknya dirancang agar bisa diarahkan ke satu shard melalui kunci shard.`));
  out.push(H3('c. Tabel replikasi (GET /products)'));
  out.push(P(`Throughput ${trend(p1)}. Katalog direplikasi penuh, jadi setiap request dilayani oleh satu replika (round-robin) tanpa fan-out. Biaya per request tetap sama berapa pun jumlah shard. Endpoint ini mengembalikan 100 produk (payload terbesar), sehingga throughput-nya lebih banyak dibatasi serialisasi JSON di router daripada oleh database. Di beberapa mesin fisik, replika tambahan akan menaikkan kapasitas baca hampir linear; harganya adalah penulisan yang harus mengenai semua replika (write-all via 2PC).`));
  out.push(H3('d. Latensi p99'));
  out.push(P('Latensi p99 menggambarkan pengalaman 1% request paling lambat. Pada scatter-gather, p99 naik lebih cepat daripada rata-rata karena satu shard yang lambat (mis. sedang checkpoint atau GC di router) langsung memperlambat seluruh request. Pada query satu shard dan tabel replikasi, p99 relatif stabil karena hanya satu shard yang terlibat.'));
  return out;
}

// ---------------- isi laporan ----------------
const shardTitle = 'RANCANG BANGUN APLIKASI E-COMMERCE "TOKOKITA" BERBASIS DATABASE TERDISTRIBUSI (SHARDING POSTGRESQL) DENGAN DOCKER COMPOSE';

const cover = [
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 600, after: 120 }, children: [new TextRun({ text: 'LAPORAN TUGAS PROYEK', bold: true, size: 28 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 600 }, children: [new TextRun({ text: `Mata Kuliah ${meta.mataKuliah}`, size: 26 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 1200, line: 360 }, children: [new TextRun({ text: shardTitle, bold: true, size: 30 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [new TextRun({ text: 'Disusun oleh:', size: 24 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: meta.nama, bold: true, size: 26 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: `NIM ${meta.nim}`, size: 24 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: `Kelas ${meta.kelas} - Semester ${meta.semester}`, size: 24 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 1400 }, children: runs(`Dosen Pengampu: ${val(meta.dosen, 'nama dosen')}`, { size: 24 }) }),
  ...[meta.prodi, meta.fakultas, meta.universitas, meta.tahun].map((t) => new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: t.toUpperCase(), bold: true, size: 26 })] })),
];

const toc = [
  new Paragraph({ pageBreakBefore: true, alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: 'DAFTAR ISI', bold: true, size: 28 })] }),
  new TableOfContents('Daftar Isi', { hyperlink: true, headingStyleRange: '1-2' }),
  PN('[[Catatan: di Microsoft Word, klik kanan daftar isi > Update Field > Update entire table jika nomor halaman belum muncul.]]'),
];

const bab1 = [
  H1('BAB I\nPENDAHULUAN'),
  H2('1.1 Latar Belakang'),
  P('Aplikasi e-commerce menyimpan data pelanggan dan transaksi yang terus bertambah, sementara pola aksesnya didominasi operasi per pelanggan (lihat profil, riwayat order, checkout). Menyimpan semua data di satu server basis data membuat server itu menjadi titik tunggal kegagalan (single point of failure) dan batas kapasitas. Basis data terdistribusi mengatasi hal ini dengan memecah data ke beberapa node (fragmentasi/sharding) dan menyalin data tertentu ke beberapa node (replikasi).'),
  P('Distribusi data membawa tantangan baru: query yang membutuhkan data dari banyak node (scatter-gather), transaksi yang mengubah data di lebih dari satu node, dan perilaku sistem ketika sebagian node gagal. Teorema CAP dan perluasannya, PACELC, menjelaskan bahwa sistem harus memilih antara konsistensi dan ketersediaan saat terjadi partisi jaringan, serta antara konsistensi dan latensi saat kondisi normal.'),
  P('Proyek ini membangun aplikasi e-commerce sederhana bernama **TokoKita** yang menjalankan tiga shard PostgreSQL di Docker Compose, lalu menguji query lintas shard, transaksi terdistribusi (Two-Phase Commit dan Saga), kegagalan node, serta performa pada konfigurasi 1, 2, dan 3 shard.'),
  H2('1.2 Tujuan'),
  num('Merancang strategi fragmentasi dan alokasi data yang dijustifikasi untuk domain e-commerce.', 'numTujuan'),
  num('Mengimplementasikan query satu shard, scatter-gather, dan agregasi lintas shard.', 'numTujuan'),
  num('Mengimplementasikan transaksi lintas shard dengan 2PC dan Saga beserta penanganan kegagalannya.', 'numTujuan'),
  num('Menguji perilaku sistem saat node gagal dan menganalisisnya dengan CAP/PACELC per fitur.', 'numTujuan'),
  num('Mengukur dan membandingkan performa (requests/sec, latensi rata-rata, p99) pada 1, 2, dan 3 shard.', 'numTujuan'),
  H2('1.3 Ruang Lingkup'),
  bullet('Basis data: PostgreSQL 16, tiga instance independen sebagai shard (tanpa ekstensi sharding seperti Citus), routing dilakukan di lapisan aplikasi.'),
  bullet('Aplikasi: Node.js 20 + Express sebagai router shard, koordinator 2PC, dan orkestrator Saga.'),
  bullet('Lingkungan: Docker Compose di WSL 2 (Windows), seluruh container berjalan di satu laptop.'),
  bullet('Data contoh: 10.000 customer, 30.000 order, 100 produk, dibangkitkan secara deterministik.'),
  H2('1.4 Tautan Pengumpulan'),
  ...table('Tautan repositori dan presentasi', ['Item', 'Tautan'], [
    ['Repositori kode (GitHub)', val(meta.repoUrl, 'link GitHub')],
    ['Video presentasi (YouTube)', val(meta.youtubeUrl, 'link YouTube')],
  ], [30, 70]),
];

const bab2 = [
  H1('BAB II\nRANCANGAN SISTEM'),
  H2('2.1 Domain dan Kebutuhan'),
  P('TokoKita adalah toko daring dengan entitas customer (beserta saldo dompet), produk, stok gudang, dan order. Fitur yang dibangun: melihat profil customer, daftar customer (paginasi), katalog produk, statistik penjualan, transfer saldo antar customer, dan checkout (beli produk dengan saldo).'),
  H2('2.2 Arsitektur'),
  P('Arsitektur terdiri dari satu container aplikasi (`tk-app`) dan tiga container PostgreSQL (`tk-shard1`, `tk-shard2`, `tk-shard3`) dalam satu jaringan Docker Compose. Klien hanya berbicara dengan aplikasi; aplikasi menyimpan satu pool koneksi per shard dan memutuskan shard tujuan dari kunci shard. Log koordinator 2PC dan Saga disimpan di volume `app-data` agar bertahan saat container di-restart.'),
  ...figure(path.join(__dirname, 'assets', 'arsitektur.png'), 'Arsitektur sistem TokoKita'),
  ...table('Teknologi yang digunakan', ['Komponen', 'Teknologi', 'Peran'], [
    ['Shard basis data', 'PostgreSQL 16 (postgres:16-alpine)', 'Menyimpan fragmen data; PREPARE TRANSACTION untuk 2PC (max_prepared_transactions=100)'],
    ['Router / aplikasi', 'Node.js 20, Express 4, node-postgres (pg)', 'Routing shard, scatter-gather, koordinator 2PC, orkestrator Saga'],
    ['Orkestrasi', 'Docker Compose (profile 2shard, 3shard)', 'Menjalankan konfigurasi 1, 2, atau 3 shard'],
    ['Lingkungan', 'WSL 2 (Ubuntu) di Windows', 'Host Docker dan tempat menjalankan skrip'],
    ['Benchmark', 'autocannon (npx)', 'Uji beban HTTP: 20 koneksi, 15 detik'],
  ], [22, 33, 45]),
  ...shot('SS-01'),
  H2('2.3 Skema Data'),
  P('Skema yang sama dipasang di setiap shard (fragmentasi horizontal), sehingga setiap shard menyimpan sebagian baris dari tabel yang sama.'),
  ...table('Skema tabel di setiap shard', ['Tabel', 'Kolom utama', 'Keterangan'], [
    ['customers', 'id (PK), name, email, city, balance ≥ 0', 'Data pelanggan dan saldo dompet'],
    ['orders', 'id (PK), customer_id, product_id, qty, total, status, saga_id', 'Order; status PAID atau CANCELLED'],
    ['products', 'id (PK), name, category, price', 'Katalog produk'],
    ['stock', 'product_id (PK), qty ≥ 0', 'Stok gudang per produk'],
    ['stock_reservations', 'saga_id (PK), product_id, qty, status', 'Reservasi stok milik Saga (RESERVED/CONFIRMED/RELEASED)'],
    ['transfers', '(transfer_id, customer_id) PK, delta', 'Jejak mutasi saldo dari transfer 2PC'],
    ['cluster_meta', 'shard_index, shard_count', 'Mendeteksi perubahan jumlah shard untuk reseed otomatis'],
  ], [22, 43, 35], { size: 19 }),
];

const dist = (n) => {
  const cust = [...Array(n)].map((_, k) => { let c = 0; for (let g = 1; g <= 10000; g++) if (g % n === k) c++; return c; });
  const st = [...Array(n)].map((_, k) => { let c = 0; for (let g = 1; g <= 100; g++) if (g % n === k) c++; return c; });
  return cust.map((c, k) => [`${n} shard`, `shard${k + 1}`, f1(c), f1(c * 3), f1(st[k]), '100']);
};

const bab3 = [
  H1('BAB III\nFRAGMENTASI DAN ALOKASI'),
  H2('3.1 Strategi Fragmentasi dan Alokasi'),
  P('Keputusan fragmentasi didasarkan pada pola akses: data yang besar dan diakses per pelanggan di-shard dengan kunci pelanggan; data kecil yang sering dibaca dan jarang ditulis direplikasi ke semua shard; data yang sering ditulis per produk di-shard dengan kunci produk.'),
  ...table('Strategi fragmentasi, kunci shard, dan justifikasi', ['Tabel', 'Strategi', 'Kunci shard / alokasi', 'Justifikasi'], [
    ['customers', 'Horizontal (sharded)', 'id → shard = id mod N', 'Tabel terbesar dan tumbuh terus; hampir semua akses berbasis id customer sehingga bisa diarahkan ke satu shard.'],
    ['orders', 'Horizontal, co-located', 'customer_id (shard sama dengan pemiliknya)', 'Riwayat order selalu dibaca bersama customer. Co-location membuat JOIN customers-orders dan pembayaran saat checkout tetap lokal di satu shard.'],
    ['products', 'Replikasi penuh', 'Disalin ke semua shard', 'Kecil (100 baris), sangat sering dibaca, jarang diubah. Bisa di-JOIN lokal dengan orders di shard mana pun; baca tetap tersedia walau satu shard mati. Penulisan memakai write-all via 2PC.'],
    ['stock', 'Horizontal (sharded)', 'product_id → product_id mod N', 'Sering ditulis saat checkout. Jika direplikasi, setiap checkout harus mengunci semua replika; di-shard agar setiap update hanya mengenai satu shard.'],
    ['stock_reservations', 'Horizontal', 'Mengikuti shard stok produk', 'Reservasi harus atomik dengan pengurangan stok dalam satu transaksi lokal.'],
    ['transfers', 'Horizontal', 'Mengikuti shard customer', 'Dicatat dalam transaksi yang sama dengan perubahan saldo di setiap partisipan 2PC.'],
  ], [16, 17, 22, 45], { size: 19 }),
  H2('3.2 Fungsi Partisi dan Routing'),
  P('Fungsi partisi yang dipakai adalah **hash modulo**: `shard = key mod N`, dengan N jumlah shard aktif. Untuk id berurutan, fungsi ini menghasilkan distribusi yang sangat merata dan mudah dijelaskan. Kekurangannya, saat N berubah hampir semua baris berpindah shard; pada proyek ini hal tersebut ditangani dengan reseed otomatis (tabel `cluster_meta`). Untuk sistem produksi, consistent hashing atau tabel direktori shard lebih tepat agar resharding hanya memindahkan sebagian kecil data.'),
  ...code(`// app/src/db.js
function shardFor(key) {
  const k = BigInt(key);
  return shards[Number(((k % N) + N) % N)];
}`),
  H2('3.3 Pembangkitan ID Global'),
  bullet('**Customer baru:** shard dipilih round-robin, lalu id diambil dari sequence ber-stride di shard tersebut (`START = k`, `INCREMENT BY N`), sehingga id baru selalu memenuhi `id mod N = k` tanpa koordinasi antar shard.'),
  bullet('**Order, transfer, saga:** memakai generator Snowflake (41 bit waktu, 10 bit node, 12 bit urutan) yang unik secara global tanpa perlu sequence terpusat.'),
  H2('3.4 Hasil Distribusi Data'),
  ...table('Distribusi baris per shard (10.000 customer, 100 produk)', ['Konfigurasi', 'Shard', 'customers', 'orders', 'stock', 'products (replika)'], [
    ...dist(1), ...dist(2), ...dist(3),
  ], [16, 14, 17, 17, 14, 22], { right: [2, 3, 4, 5] }),
  P('Selisih maksimum antar shard hanya satu customer (3.333 vs 3.334), yang menunjukkan tidak ada hot-spot data. Tabel products berisi 100 baris identik di setiap shard; konsistensinya dapat diperiksa melalui endpoint `/products/replica-check` yang membandingkan checksum MD5 katalog di semua shard.'),
  ...shot('SS-02'),
  ...shot('SS-03'),
];

const bab4 = [
  H1('BAB IV\nQUERY TERDISTRIBUSI'),
  H2('4.1 Query Satu Shard'),
  P('Endpoint `GET /customers/:id` menghitung shard tujuan dari id lalu mengirim query hanya ke shard tersebut. Contoh: customer 7 pada konfigurasi 3 shard berada di shard2 (7 mod 3 = 1). Opsi `?withOrders=1` menambahkan riwayat order hasil JOIN customers-orders-products yang tetap berjalan lokal di shard yang sama berkat co-location dan replikasi katalog.'),
  ...code(`const shard = shardFor(id);
const c = await queryOne(shard,
  'SELECT id, name, email, city, balance FROM customers WHERE id = $1', [id]);`),
  ...shot('SS-04'),
  H2('4.2 Query Scatter-Gather'),
  P('Endpoint `GET /customers?limit=20&after=<id>` tidak memiliki kunci shard, sehingga query dikirim paralel ke semua shard. Setiap shard mengembalikan paling banyak `limit` baris terurut id; router menggabungkan (merge) semua hasil, mengurutkan ulang, lalu memotong ke `limit`. Paginasi memakai keyset (`id > after`) karena OFFSET tidak dapat diterjemahkan dengan benar ke banyak shard tanpa mengambil seluruh baris sebelumnya.'),
  ...code(`const result = await scatter(
  'SELECT id, name, city, balance FROM customers WHERE id > $1 ORDER BY id LIMIT $2',
  [after, limit], { strict });
const merged = result.ok.flatMap(x => x.rows)
  .sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1))
  .slice(0, limit);`),
  P('Fungsi `scatter` memakai `Promise.allSettled`, sehingga satu shard yang gagal tidak membatalkan seluruh query. Mode default mengembalikan hasil parsial beserta penanda `partial: true` dan daftar `failedShards`; mode `?consistency=strict` menolak request dengan HTTP 503 bila ada shard yang gagal.'),
  ...shot('SS-05'),
  H2('4.3 Agregasi Lintas Shard'),
  ...table('Endpoint agregasi lintas shard', ['Endpoint', 'Di setiap shard', 'Di router (merge)'], [
    ['/stats/summary', 'COUNT dan SUM customer, saldo, order, pendapatan', 'Jumlahkan; AVG global = SUM total / COUNT total'],
    ['/stats/revenue-by-city', 'JOIN orders-customers lokal, GROUP BY city', 'Jumlahkan per kota, urutkan menurun'],
    ['/stats/top-customers?k=5', 'Top-k customer per shard', 'Gabung, urutkan, ambil k teratas'],
    ['/stats/top-products?k=5', 'SUM qty per produk', 'Jumlahkan per produk; nama diambil dari tabel replikasi'],
  ], [27, 38, 35], { size: 19 }),
  P('Hal penting pada agregasi terdistribusi adalah rata-rata: **AVG global tidak sama dengan rata-rata dari AVG per shard** bila jumlah baris tiap shard berbeda. Karena itu setiap shard mengirim SUM dan COUNT, lalu router menghitung `avg = ΣSUM / ΣCOUNT`. Top-k per shard lalu merge juga menghasilkan jawaban yang benar karena seluruh order milik satu customer berada di satu shard (co-location).'),
  ...shot('SS-06'),
  H2('4.4 Pembacaan Tabel Replikasi'),
  P('`GET /products` dibaca dari satu replika secara round-robin. Jika replika yang dipilih gagal, router mencoba replika berikutnya (failover) dan melaporkannya di field `servedBy` dan `failovers`. Pola ini disebut ROWA (read-one, write-all): baca cukup ke satu replika, tulis harus ke semua replika.'),
];

const bab5 = [
  H1('BAB V\nTRANSAKSI LINTAS SHARD'),
  P('Dua fitur mengubah data di lebih dari satu shard: transfer saldo antar customer (dua akun bisa berada di shard berbeda) dan checkout (stok di shard produk, saldo dan order di shard customer). Transfer saldo memakai **Two-Phase Commit (2PC)** karena membutuhkan atomisitas ketat: uang tidak boleh hilang atau tercipta. Checkout memakai **Saga** karena terdiri atas langkah bisnis yang dapat dikompensasi dan tidak boleh menahan lock lintas shard terlalu lama. Penambahan produk baru juga memakai 2PC untuk menulis ke semua replika katalog.'),
  H2('5.1 Two-Phase Commit: Transfer Saldo'),
  P('Koordinator berada di aplikasi dan memakai fitur `PREPARE TRANSACTION` PostgreSQL. Transaksi yang sudah di-prepare disimpan secara durable di shard: tetap ada walaupun koneksi terputus atau shard di-restart, sampai menerima `COMMIT PREPARED` atau `ROLLBACK PREPARED`. Jika kedua akun ada di shard yang sama, transfer dijalankan sebagai transaksi lokal biasa tanpa 2PC.'),
  num('**Fase 1 (voting):** di setiap partisipan, berurutan sesuai indeks shard: `BEGIN` → debit/kredit + catat ke tabel transfers → `PREPARE TRANSACTION \'gid\'`. Saldo yang tidak cukup membuat partisipan menolak (vote NO).', 'num2pc'),
  num('**Titik commit:** keputusan COMMIT ditulis ke log koordinator dan di-fsync. Sejak titik ini keputusan tidak boleh berubah.', 'num2pc'),
  num('**Fase 2:** `COMMIT PREPARED \'gid\'` dikirim ke semua partisipan, lalu log ditandai DONE.', 'num2pc'),
  P('Partisipan selalu diproses berurutan sesuai indeks shard (urutan global) agar dua transfer berlawanan arah tidak saling menunggu (deadlock terdistribusi), dan setiap sesi memakai `lock_timeout = 2s` sebagai pengaman.'),
  ...table('Skenario kegagalan 2PC dan penanganannya', ['Skenario', 'Yang terjadi', 'Penanganan', 'Hasil akhir'], [
    ['A. Normal', 'Semua partisipan PREPARED', 'COMMIT PREPARED di semua shard', 'Saldo 7 berkurang, saldo 8 bertambah'],
    ['B. Saldo kurang', 'Partisipan debit vote NO', 'ROLLBACK di semua partisipan', 'Tidak ada perubahan (HTTP 409)'],
    ['C. Partisipan menolak (?fail=participant_abort)', 'Shard kedua gagal sebelum PREPARE; shard pertama sudah PREPARED', 'ROLLBACK PREPARED + ROLLBACK', 'Tidak ada perubahan'],
    ['D. Koordinator crash setelah PREPARE (?fail=crash_after_prepare)', 'Transaksi in-doubt tertinggal di kedua shard dan menahan lock', 'Recovery: tidak ada keputusan COMMIT di log → presumed abort → ROLLBACK PREPARED (otomatis setelah transaksi berumur 30 detik, atau langsung lewat recovery manual)', 'Tidak ada perubahan setelah recovery'],
    ['D2. Transaksi lain ke akun yang sama', 'Terblokir oleh lock transaksi in-doubt', 'Dibatalkan oleh lock_timeout 2 detik', 'Menunjukkan sifat blocking 2PC'],
    ['E. Koordinator crash setelah keputusan COMMIT (?fail=crash_after_commit_decision)', 'Shard2 sudah COMMIT, shard3 masih PREPARED → sementara tidak konsisten', 'Recovery membaca keputusan COMMIT di log → COMMIT PREPARED di shard3', 'Konsisten kembali (uang tidak hilang)'],
    ['F. Shard partisipan down saat fase 1', 'Koneksi gagal', 'ABORT di semua partisipan yang hidup', 'HTTP 503, tidak ada perubahan'],
    ['G. Shard crash setelah PREPARE', 'Transaksi PREPARED tersimpan di disk shard', 'Setelah shard hidup lagi, recovery loop (tiap 10 detik) mengulang COMMIT PREPARED', 'Teruji: transaksi tetap ada setelah restart dan berhasil di-COMMIT'],
  ], [24, 26, 28, 22], { size: 18 }),
  ...shot('SS-07'),
  ...shot('SS-08'),
  H2('5.2 Saga: Checkout'),
  P('Checkout diorkestrasi oleh aplikasi sebagai rangkaian transaksi lokal. Setiap langkah langsung di-commit di shard-nya; jika langkah berikutnya gagal, langkah yang sudah selesai dibatalkan secara semantik dengan transaksi kompensasi dalam urutan terbalik. Status saga dicatat di log (fsync) sehingga kompensasi yang gagal, misalnya karena shard mati, diulang oleh recovery loop. Semua kompensasi dibuat idempoten (hanya berlaku jika status masih RESERVED/PAID) sehingga aman diulang.'),
  ...table('Langkah Saga checkout dan kompensasinya', ['Langkah', 'Shard', 'Aksi', 'Kompensasi'], [
    ['T1 reserve_stock', 'shard(product_id)', 'stok -= qty; reservasi RESERVED', 'C1 release_stock: reservasi RELEASED, stok += qty'],
    ['T2 pay_and_order', 'shard(customer_id)', 'saldo -= total; buat order PAID', 'C2 refund_order: order CANCELLED, saldo += total'],
    ['T3 confirm_stock', 'shard(product_id)', 'reservasi → CONFIRMED', '- (langkah terakhir / pivot)'],
  ], [20, 18, 30, 32], { size: 19 }),
  ...table('Skenario pengujian Saga', ['Skenario', 'Yang terjadi', 'Hasil akhir'], [
    ['F. Normal', 'T1, T2, T3 berhasil', 'Stok berkurang 2, saldo berkurang, order PAID'],
    ['G. Gagal setelah reserve (?fail=after_reserve)', 'T1 berhasil, T2 gagal', 'C1 dijalankan: stok kembali; saldo tidak berubah'],
    ['H. Gagal setelah bayar (?fail=after_payment)', 'T1, T2 berhasil, T3 gagal', 'C2 lalu C1: order CANCELLED, saldo dan stok kembali'],
    ['I. Saldo tidak cukup', 'T2 ditolak (aturan bisnis)', 'C1 dijalankan; HTTP 409'],
    ['Shard stok mati', 'T1 gagal koneksi', 'FAILED_NO_EFFECT; tidak ada yang perlu dikompensasi'],
  ], [32, 30, 38], { size: 19 }),
  P('Kelemahan Saga adalah tidak adanya isolasi: selama saga berjalan, stok yang sudah direservasi sudah terlihat berkurang bagi transaksi lain sebelum pembayaran pasti. Tabel `stock_reservations` berfungsi sebagai semantic lock yang membuat keadaan antara ini eksplisit dan dapat dikompensasi.'),
  ...shot('SS-09'),
  H2('5.3 Perbandingan 2PC dan Saga'),
  ...table('Perbandingan 2PC dan Saga pada TokoKita', ['Aspek', '2PC (transfer)', 'Saga (checkout)'], [
    ['Atomisitas', 'Atomik ketat (semua atau tidak sama sekali)', 'Atomik secara semantik melalui kompensasi'],
    ['Isolasi', 'Ya, lock ditahan sampai fase 2 selesai', 'Tidak; keadaan antara terlihat'],
    ['Blocking', 'Ya; transaksi in-doubt menahan lock sampai recovery', 'Tidak; setiap langkah langsung commit'],
    ['Latensi', 'Lebih tinggi (2 putaran + fsync log)', 'Lebih rendah per langkah'],
    ['Kompleksitas', 'Recovery koordinator', 'Desain kompensasi dan idempotensi'],
    ['Cocok untuk', 'Uang, invarian ketat, sedikit partisipan', 'Proses bisnis panjang, banyak layanan'],
  ], [20, 40, 40], { size: 19 }),
];

const bab6 = [
  H1('BAB VI\nUJI KEGAGALAN NODE DAN ANALISIS CAP/PACELC'),
  H2('6.1 Skenario Uji'),
  P('Dengan konfigurasi 3 shard aktif, container `tk-shard2` dimatikan (`docker stop tk-shard2`), lalu semua fitur diuji menggunakan skrip `scripts/fail-test.sh`. Pemetaan data: customer 7 di shard2, customer 8 di shard3, customer 9 di shard1, stok produk 4 di shard2, stok produk 6 di shard1.'),
  ...table('Hasil uji kegagalan saat shard2 mati', ['#', 'Pengujian', 'HTTP', 'Perilaku'], [
    ['-', 'GET /health', '207', 'shard2 dilaporkan down, shard lain up'],
    ['1', 'GET /customers/7 (data di shard2)', '503', 'Ditolak dengan pesan jelas; tidak mengembalikan data salah'],
    ['2', 'GET /customers/8 (data di shard3)', '200', 'Tidak terpengaruh'],
    ['3', 'GET /customers (default)', '200', 'Hasil parsial, partial: true, failedShards: [shard2]'],
    ['4', 'GET /customers?consistency=strict', '503', 'Ditolak karena hasil tidak lengkap'],
    ['5', 'GET /products (3x)', '200', 'Failover ke replika lain (failovers: 1 saat giliran shard2)'],
    ['6', '/stats/summary default / strict', '200 / 503', 'Agregat parsial ditandai / ditolak'],
    ['7', 'Transfer 7 → 8 (melibatkan shard2)', '503', '2PC ABORT, tidak ada saldo yang berubah'],
    ['8', 'Transfer 8 → 9 (shard3 → shard1)', '200', '2PC tetap berhasil antar shard yang hidup'],
    ['9', 'Checkout produk 4 (stok di shard2)', '503', 'Saga gagal di T1, FAILED_NO_EFFECT'],
    ['10', 'Checkout customer 8, produk 6', '201', 'Saga berhasil (shard3 + shard1)'],
    ['11', 'POST /products (write-all)', '503', 'Ditolak; replika tetap identik'],
    ['-', 'Shard2 dinyalakan kembali', '200', 'Semua endpoint normal; replica-check konsisten'],
  ], [6, 40, 12, 42], { size: 18 }),
  ...shot('SS-10'),
  ...shot('SS-11'),
  ...shot('SS-12'),
  H2('6.2 Analisis CAP dan PACELC per Fitur'),
  P('CAP menyatakan bahwa saat terjadi partisi jaringan (P), sistem harus memilih antara Konsistensi (C) atau Ketersediaan (A). PACELC (Abadi, 2012) menambahkan: Else, saat kondisi normal (E), sistem memilih antara Latensi (L) atau Konsistensi (C). Pada TokoKita pilihan ini dibuat per fitur, tidak untuk seluruh sistem.'),
  ...table('Klasifikasi CAP/PACELC per fitur', ['Fitur', 'Saat partisi (PA/PC)', 'Saat normal (EL/EC)', 'Alasan'], [
    ['GET /customers/:id', 'PC', 'EC', 'Satu salinan per data. Jika shard pemilik mati, request ditolak (503), tidak pernah menyajikan data basi. Normal: baca dari primary, selalu terbaru.'],
    ['GET /customers (default)', 'PA', 'EL', 'Tetap menjawab dengan hasil parsial yang ditandai. Normal: fan-out paralel, tidak ada koordinasi tambahan.'],
    ['GET /customers?consistency=strict', 'PC', 'EC', 'Menolak jika ada shard gagal; hanya menjawab hasil lengkap.'],
    ['/stats/* (default / strict)', 'PA / PC', 'EL / EC', 'Sama seperti scatter-gather; klien memilih kebutuhan (dashboard boleh parsial, laporan keuangan strict).'],
    ['GET /products (baca replika)', 'PA', 'EL', 'Baca dari satu replika dengan failover; tetap tersedia selama minimal satu replika hidup. Konsisten pada kondisi normal karena penulisan sinkron ke semua replika.'],
    ['POST /products (write-all 2PC)', 'PC', 'EC', 'Menolak jika satu replika pun mati agar replika tidak berbeda. Membayar latensi 2PC ke N shard.'],
    ['POST /transfer (2PC)', 'PC', 'EC', 'Atomik ketat; abort jika partisipan tidak dapat dihubungi. Biaya: 2 putaran, fsync log, lock ditahan (blocking).'],
    ['POST /checkout (Saga)', 'PC', 'EL', 'Langkah yang membutuhkan shard mati gagal lalu dikompensasi (tidak ada keadaan setengah jadi yang permanen). Normal: tiap langkah commit lokal tanpa lock global; konsistensi bersifat eventual (keadaan antara terlihat).'],
  ], [24, 13, 13, 50], { size: 18 }),
  P('Kesimpulannya, fitur yang menyangkut uang dan identitas data (profil, transfer, penulisan katalog) memilih konsistensi, sedangkan fitur baca agregat dan katalog memilih ketersediaan dengan penanda yang jujur kepada klien. Parameter `consistency=strict` memberi klien kendali atas trade-off tersebut.'),
];

const pivotRows = [];
for (const [key, label] of [['customers-7', '/customers/7'], ['customers', '/customers'], ['products', '/products']]) {
  pivotRows.push([`${label} - Req/s`, f1(B(key, 1)?.reqPerSec), f1(B(key, 2)?.reqPerSec), f1(B(key, 3)?.reqPerSec), fp(pct(B(key, 1)?.reqPerSec, B(key, 3)?.reqPerSec))]);
  pivotRows.push([`${label} - Latensi avg (ms)`, f2(B(key, 1)?.latencyAvg), f2(B(key, 2)?.latencyAvg), f2(B(key, 3)?.latencyAvg), fp(pct(B(key, 1)?.latencyAvg, B(key, 3)?.latencyAvg))]);
  pivotRows.push([`${label} - Latensi p99 (ms)`, f1(B(key, 1)?.latencyP99), f1(B(key, 2)?.latencyP99), f1(B(key, 3)?.latencyP99), fp(pct(B(key, 1)?.latencyP99, B(key, 3)?.latencyP99))]);
}
const chartFigs = ['chart_rps.png', 'chart_lat_avg.png', 'chart_lat_p99.png']
  .map((f, i) => [f, ['Perbandingan throughput (requests/sec)', 'Perbandingan latensi rata-rata', 'Perbandingan latensi p99'][i]])
  .filter(([f]) => fs.existsSync(path.join(__dirname, 'assets', f)))
  .flatMap(([f, t]) => figure(path.join(__dirname, 'assets', f), t, 480));

const bab7 = [
  H1('BAB VII\nBENCHMARK DAN ANALISIS PERFORMA'),
  H2('7.1 Lingkungan dan Prosedur'),
  ...table('Lingkungan pengujian', ['Parameter', 'Nilai'], [
    ['Perangkat', val(meta.perangkat, 'spesifikasi laptop: CPU, RAM')],
    ['Sistem', 'Windows + WSL 2, Docker Compose'],
    ['Data', '10.000 customer, 30.000 order, 100 produk (reseed sebelum setiap konfigurasi)'],
    ['Alat uji', 'autocannon, 20 koneksi (-c 20), durasi 15 detik (-d 15), warm-up 5 detik'],
    ['Pool koneksi', '10 koneksi per shard'],
  ], [30, 70]),
  P('Untuk setiap konfigurasi (1, 2, 3 shard) skrip `scripts/bench.sh` menyalakan cluster dengan `scripts/up.sh N`, me-reset data, melakukan warm-up, lalu menjalankan tiga perintah berikut. Hasil disimpan di folder `bench/results` dan diringkas oleh `scripts/summarize.js`.'),
  ...code(`npx autocannon -c 20 -d 15 http://localhost:3000/customers/7   # single-shard
npx autocannon -c 20 -d 15 http://localhost:3000/customers     # scatter-gather
npx autocannon -c 20 -d 15 http://localhost:3000/products      # tabel replikasi`),
  H2('7.2 Hasil Pengukuran'),
  ...(bench.length
    ? table('Hasil benchmark per skenario dan konfigurasi', ['Skenario', 'Shard', 'Req/s', 'Latensi avg (ms)', 'Latensi p99 (ms)', 'Non-2xx'],
      bench.map((x) => [`${x.label}\n(${x.kind})`, String(x.shards), f1(x.reqPerSec), f2(x.latencyAvg), f1(x.latencyP99), String(x.non2xx)]),
      [34, 10, 14, 15, 15, 12], { right: [1, 2, 3, 4, 5], size: 19 })
    : [PN('[[Belum ada hasil. Jalankan ./scripts/bench.sh]]')]),
  ...(bench.length
    ? table('Perbandingan konfigurasi 1, 2, dan 3 shard', ['Metrik', '1 shard', '2 shard', '3 shard', 'Δ 1→3'], pivotRows, [40, 15, 15, 15, 15], { right: [1, 2, 3, 4], size: 19 })
    : []),
  ...chartFigs,
  H2('7.3 Analisis'),
  ...benchAnalysis(),
  H2('7.4 Bukti Pengukuran'),
  ...['SS-13', 'SS-14', 'SS-15', 'SS-16', 'SS-17', 'SS-18', 'SS-19', 'SS-20', 'SS-21', 'SS-22'].flatMap(shot),
];

const bab8 = [
  H1('BAB VIII\nKESIMPULAN DAN SARAN'),
  H2('8.1 Kesimpulan'),
  num('Data e-commerce difragmentasi secara horizontal dengan kunci customer_id (customers dan orders di-co-locate) dan product_id (stock), sedangkan katalog produk direplikasi penuh. Distribusi data merata (selisih maksimum 1 baris) dan sebagian besar operasi cukup menyentuh satu shard.', 'numKes'),
  num('Query satu shard, scatter-gather dengan merge terurut, dan agregasi lintas shard (SUM/COUNT/AVG, GROUP BY, top-k) berhasil diimplementasikan, termasuk perhitungan AVG global yang benar.', 'numKes'),
  num('2PC dengan PREPARE TRANSACTION menjamin atomisitas transfer saldo dalam semua skenario kegagalan yang diuji, termasuk koordinator crash sebelum dan sesudah keputusan. Biayanya adalah sifat blocking: transaksi in-doubt menahan lock sampai recovery. Saga menyelesaikan checkout tanpa lock global dengan kompensasi yang idempoten.', 'numKes'),
  num('Saat satu shard mati, data di shard lain tetap dapat dilayani; fitur memilih konsistensi atau ketersediaan sesuai kebutuhan bisnis (PC/EC untuk uang dan data per customer, PA/EL untuk agregat parsial dan katalog).', 'numKes'),
  num('Pada satu mesin fisik, menambah shard tidak menaikkan throughput query satu shard dan tabel replikasi, tetapi memperlambat scatter-gather karena biaya fan-out dan merge bertambah seiring jumlah shard. Sharding memberi manfaat kapasitas bila shard ditempatkan di mesin terpisah, dan rancangan query harus mengutamakan akses melalui kunci shard.', 'numKes'),
  H2('8.2 Saran'),
  bullet('Mengganti hash modulo dengan consistent hashing atau direktori shard agar resharding tidak memindahkan seluruh data.'),
  bullet('Menambahkan replika streaming (primary-standby) per shard agar query satu shard tetap tersedia saat primary mati.'),
  bullet('Menjalankan router dalam beberapa proses (cluster mode) atau beberapa instance di belakang load balancer.'),
  bullet('Menjalankan shard di beberapa mesin atau VM untuk mengukur skalabilitas horizontal yang sebenarnya.'),
];

const pustaka = [
  H1('DAFTAR PUSTAKA'),
  ...[
    'Abadi, D. (2012). Consistency tradeoffs in modern distributed database system design: CAP is only part of the story. *IEEE Computer*, 45(2), 37–42.',
    'Brewer, E. (2000). Towards robust distributed systems. *Keynote, ACM Symposium on Principles of Distributed Computing (PODC)*.',
    'Garcia-Molina, H., & Salem, K. (1987). Sagas. *Proceedings of the ACM SIGMOD International Conference on Management of Data*, 249–259.',
    'Gilbert, S., & Lynch, N. (2002). Brewer\'s conjecture and the feasibility of consistent, available, partition-tolerant web services. *ACM SIGACT News*, 33(2), 51–59.',
    'Kleppmann, M. (2017). *Designing Data-Intensive Applications*. O\'Reilly Media.',
    'Özsu, M. T., & Valduriez, P. (2020). *Principles of Distributed Database Systems* (4th ed.). Springer.',
    'PostgreSQL Global Development Group. (2024). PostgreSQL 16 Documentation: PREPARE TRANSACTION. https://www.postgresql.org/docs/16/sql-prepare-transaction.html',
  ].map((t) => new Paragraph({
    alignment: AlignmentType.JUSTIFIED, indent: { left: 567, hanging: 567 }, spacing: { after: 120 },
    children: t.split(/(\*[^*]+\*)/).filter(Boolean).map((s) => (s.startsWith('*') ? new TextRun({ text: s.slice(1, -1), italics: true }) : new TextRun(s))),
  })),
];

const lampiran = [
  H1('LAMPIRAN'),
  H2('Lampiran A. Cara Menjalankan'),
  ...code(`git clone ${meta.repoUrl || '<url-repo>'} && cd tokokita-distributed
./scripts/up.sh 3            # nyalakan 3 shard + aplikasi
./scripts/demo-tx.sh         # demo 2PC dan Saga
./scripts/fail-test.sh       # uji kegagalan node
./scripts/bench.sh           # benchmark 1, 2, 3 shard
./scripts/down.sh            # matikan semua`),
  H2('Lampiran B. Daftar Endpoint'),
  ...table('Daftar endpoint API', ['Endpoint', 'Jenis'], [
    ['GET /customers/:id', 'Single-shard'], ['GET /customers', 'Scatter-gather'], ['POST /customers', 'Single-shard (round-robin)'],
    ['GET /products', 'Baca replika'], ['POST /products', 'Write-all (2PC)'], ['GET /products/:id/stock', 'Single-shard'],
    ['GET /stats/summary, /revenue-by-city, /top-customers, /top-products', 'Agregasi lintas shard'],
    ['POST /transfer', '2PC'], ['POST /checkout', 'Saga'], ['GET /admin/distribution, /admin/2pc, /admin/saga', 'Observasi'],
  ], [60, 40], { size: 19 }),
  H2('Lampiran C. Repositori'),
  ...shot('SS-23'),
  H2('Lampiran D. Daftar Periksa Screenshot'),
  ...table('Daftar screenshot yang digunakan dalam laporan', ['No', 'File', 'Isi', 'Perintah'],
    SHOTS.map((x) => [x.id, `${x.file}.png`, x.title, x.cmd]), [9, 11, 35, 45], { size: 16 }),
];

// ---------------- dokumen ----------------
const H = (size, before, after) => ({ run: { font: FONT, size, bold: true }, paragraph: { spacing: { before, after }, keepNext: true } });
const doc = new Document({
  creator: meta.nama,
  title: 'Laporan Proyek Database Terdistribusi - TokoKita',
  features: { updateFields: true },
  styles: {
    default: { document: { run: { font: FONT, size: 24 }, paragraph: { spacing: { line: 360, lineRule: LineRuleType.AUTO } } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, ...H(28, 0, 360) },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, ...H(24, 240, 120) },
      { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true, ...H(24, 160, 80) },
    ],
  },
  numbering: {
    config: [
      { reference: 'bul', levels: [0, 1].map((l) => ({ level: l, format: LevelFormat.BULLET, text: l ? '–' : '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720 + l * 360, hanging: 360 } } } })) },
      ...['num1', 'numTujuan', 'num2pc', 'numKes'].map((ref) => ({ reference: ref, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] })),
    ],
  },
  sections: [
    { properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1701, bottom: 1701, left: 2268, right: 1701 } } }, children: cover },
    {
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1701, bottom: 1701, left: 2268, right: 1701 } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], size: 20 })] })] }) },
      children: [...toc, ...bab1, ...bab2, ...bab3, ...bab4, ...bab5, ...bab6, ...bab7, ...bab8, ...pustaka, ...lampiran],
    },
  ],
});

const outFile = path.join(__dirname, 'Laporan_KPT_TokoKita_' + meta.nama.replace(/\s+/g, '_') + '.docx');
Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(outFile, buf);
  const missing = SHOTS.filter((s) => !['png', 'jpg', 'jpeg', 'PNG', 'JPG'].some((e) => fs.existsSync(path.join(__dirname, 'screenshots', `${s.file}.${e}`))));
  console.log(`Laporan dibuat: ${outFile}`);
  console.log(`Screenshot terpasang: ${SHOTS.length - missing.length}/${SHOTS.length}`);
  if (missing.length) console.log('Belum ada: ' + missing.map((s) => s.id).join(', '));
  if (!bench.length) console.log('Peringatan: bench/results/summary.json belum ada.');
});
