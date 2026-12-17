# TokoKita: E-Commerce dengan Database Terdistribusi

Tugas mata kuliah **Komputasi Paralel dan Terdistribusi**
Muhamad Daffa · NIM 2330511024 · Kelas A · Semester 7

Aplikasi e-commerce dengan **3 shard PostgreSQL** di Docker Compose. Router Node.js menangani:

- routing **query satu shard** dan **scatter-gather**,
- **agregasi lintas shard**,
- transaksi lintas shard dengan **2PC** (transfer saldo) dan **Saga** (checkout),
- penanganan kegagalan node.

## Arsitektur singkat

```
            klien (curl / browser / autocannon)
                         │ HTTP :3000
               ┌─────────▼──────────┐
               │  tk-app (Node.js)  │  router shard, scatter-gather,
               │                    │  koordinator 2PC, orkestrator Saga
               └──┬───────┬───────┬─┘
        id mod N=0│      =1│     =2│
          ┌───────▼┐ ┌─────▼──┐ ┌──▼─────┐
          │ shard1 │ │ shard2 │ │ shard3 │   PostgreSQL 16
          │ :5433  │ │ :5434  │ │ :5435  │
          └────────┘ └────────┘ └────────┘
```

| Tabel | Strategi | Kunci shard |
|---|---|---|
| customers | sharded | `id mod N` |
| orders | sharded, co-located dengan customer | `customer_id mod N` |
| stock | sharded | `product_id mod N` |
| products | **direplikasi** ke semua shard | - (baca 1 replika, tulis semua via 2PC) |

---

## Langkah demi langkah di WSL

### 1. Siapkan WSL 2 dan Docker

Di **PowerShell (Administrator)** Windows:

```powershell
wsl --install -d Ubuntu      # lewati jika Ubuntu WSL sudah ada
wsl --set-default-version 2
```

Pilih **salah satu** cara memasang Docker:

**Opsi A: Docker Desktop (paling mudah).** Pasang Docker Desktop for Windows, lalu buka
*Settings → Resources → WSL Integration* dan aktifkan untuk distro **Ubuntu**.

**Opsi B: Docker Engine langsung di dalam Ubuntu WSL**

```bash
sudo apt update && sudo apt install -y ca-certificates curl
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
# tutup terminal WSL lalu buka lagi. Jika daemon belum jalan:
sudo service docker start
```

Cek dari terminal Ubuntu:

```bash
docker --version && docker compose version
docker run --rm hello-world
```

### 2. Pasang Node.js (untuk autocannon) dan Python (untuk grafik laporan)

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs python3-pip unzip
node -v        # harus v18 ke atas
pip3 install matplotlib --break-system-packages
```

### 3. Ambil kode

Simpan proyek di dalam filesystem Linux (mis. `~/`), **bukan** di `/mnt/c/...`, karena akses ke drive Windows jauh lebih lambat dan akan memengaruhi benchmark.

```bash
cd ~
git clone https://github.com/DaffaAlap26/tokokita-distributed tokokita-distributed     # atau: unzip tokokita-distributed.zip
cd tokokita-distributed
chmod +x scripts/*.sh
```

### 4. Jalankan cluster 3 shard

```bash
./scripts/up.sh 3
```

Pertama kali, Docker mengunduh image `postgres:16-alpine` dan `node:20-alpine` lalu mem-build aplikasi (beberapa menit). Aplikasi otomatis membuat skema dan mengisi data: 10.000 customer, 30.000 order, 100 produk. Cek:

```bash
docker compose --profile 3shard ps
curl -s localhost:3000/health | python3 -m json.tool
curl -s localhost:3000/admin/distribution | python3 -m json.tool
```

### 5. Buka dashboard web

Buka **http://localhost:3000** di browser Windows (Chrome/Edge). Isinya:

| Menu | Isi |
|---|---|
| Ringkasan | Status shard secara langsung, KPI agregasi lintas shard, pendapatan per kota, top customer/produk |
| Customer | Daftar customer hasil scatter-gather (badge shard per baris, mode strict) dan pencarian satu shard beserta rute `id mod N` |
| Produk | Katalog dari replika (round-robin + failover), stok per shard, cek konsistensi replika |
| Transaksi | Form transfer 2PC dan checkout Saga dengan injeksi kegagalan, timeline langkah, dan saldo/stok sebelum-sesudah |
| Admin & Recovery | Transaksi in-doubt, tombol recovery, log koordinator 2PC dan saga, reset data |

Coba `docker stop tk-shard2` saat dashboard terbuka: kartu shard2 berubah merah dalam 3 detik.
API JSON tetap tersedia (mis. `curl localhost:3000/` atau `http://localhost:3000/api`).

### 5b. Coba endpoint lewat terminal

```bash
curl -s localhost:3000/customers/7 | python3 -m json.tool             # satu shard
curl -s "localhost:3000/customers?limit=5" | python3 -m json.tool     # scatter-gather
curl -s localhost:3000/products | head -c 300; echo                    # tabel replikasi
curl -s localhost:3000/stats/summary | python3 -m json.tool           # agregasi lintas shard
curl -s localhost:3000/stats/revenue-by-city | python3 -m json.tool
curl -s "localhost:3000/stats/top-customers?k=5" | python3 -m json.tool

# transfer saldo lintas shard (2PC): customer 7 (shard2) -> 8 (shard3)
curl -s -H 'content-type: application/json' -d '{"from":7,"to":8,"amount":50000}' localhost:3000/transfer | python3 -m json.tool

# checkout (Saga): customer 7 membeli produk 5 (stok di shard3)
curl -s -H 'content-type: application/json' -d '{"customerId":7,"productId":5,"qty":2}' localhost:3000/checkout | python3 -m json.tool
```

### 6. Demo transaksi dan uji kegagalan

```bash
./scripts/demo-tx.sh      # 2PC A-E dan Saga F-I  -> bench/results/demo-tx.txt
./scripts/fail-test.sh    # matikan shard2, uji semua fitur, nyalakan lagi -> bench/results/failure-test.txt
```

Injeksi kegagalan manual:

| Endpoint | Parameter `?fail=` | Efek |
|---|---|---|
| POST /transfer | `participant_abort` | partisipan terakhir vote NO → ABORT |
| | `crash_after_prepare` | koordinator "mati" setelah PREPARE → in-doubt → presumed abort |
| | `crash_after_commit_decision` | koordinator "mati" setelah log COMMIT → recovery COMMIT |
| POST /checkout | `after_reserve` | gagal setelah reserve stok → kompensasi release |
| | `after_payment` | gagal setelah bayar → refund + release |

Recovery otomatis berjalan tiap 10 detik. Untuk menjalankannya segera: `curl -X POST localhost:3000/admin/2pc/recover`.
Melihat transaksi yang menggantung: `curl -s localhost:3000/admin/2pc | python3 -m json.tool`.

Mematikan shard secara manual: `docker stop tk-shard2`, lalu `docker start tk-shard2`.

### 7. Benchmark 1, 2, dan 3 shard

```bash
./scripts/bench.sh
```

Untuk setiap konfigurasi, skrip ini menyalakan cluster, me-reset data, melakukan warm-up, lalu menjalankan **perintah persis sesuai tugas**:

```bash
npx autocannon -c 20 -d 15 http://localhost:3000/customers/7
npx autocannon -c 20 -d 15 http://localhost:3000/customers
npx autocannon -c 20 -d 15 http://localhost:3000/products
```

Output tabel autocannon tampil di terminal (silakan di-screenshot) dan disimpan di `bench/results/<n>shard_<skenario>.txt`. Ringkasan (req/s, latensi rata-rata, p99) ada di `bench/results/summary.md`. Total waktunya sekitar 4 menit.

Ingin menjalankan satu konfigurasi saja secara manual?

```bash
./scripts/up.sh 2
npx autocannon -c 20 -d 15 http://localhost:3000/customers/7
```

Agar hasil stabil: tutup aplikasi berat lain, colokkan charger laptop, dan jangan jalankan apa pun selama benchmark.

### 8. Buat laporan .docx

```bash
cd laporan
npm install                 # sekali saja
# 1) isi meta.json: nama dosen, link GitHub, link YouTube, spesifikasi laptop
# 2) simpan screenshot ke laporan/screenshots/ss01.png ... ss23.png (lihat docs/panduan-screenshot.md)
npm run build               # = python3 make_charts.py && node build-report.js
```

Hasilnya `laporan/Laporan_KPT_TokoKita_Muhamad_Daffa.docx`, berisi angka benchmark dari laptop Anda sendiri. Screenshot yang belum ada muncul sebagai kotak kuning yang mencantumkan perintahnya. Untuk PDF: buka di Word → *File → Save As → PDF*. Setelah membuka di Word, klik kanan daftar isi → *Update Field*.

### 9. Matikan

```bash
./scripts/down.sh       # stop container, data disimpan
./scripts/down.sh -v    # stop + hapus volume data
```

---

## Daftar endpoint

| Method | Endpoint | Jenis |
|---|---|---|
| GET | `/health` | status semua shard |
| GET | `/customers/:id` (`?withOrders=1`) | satu shard |
| GET | `/customers?limit=20&after=0&city=Bandung&consistency=strict` | scatter-gather |
| POST | `/customers` | satu shard (round-robin, id dari sequence ber-stride) |
| GET | `/products` | baca replika (round-robin + failover) |
| POST | `/products` | write-all ke semua replika via 2PC |
| GET | `/products/:id/stock` | satu shard |
| GET | `/products/replica-check` | bandingkan checksum katalog di semua shard |
| GET | `/stats/summary`, `/stats/revenue-by-city`, `/stats/top-customers`, `/stats/top-products` | agregasi lintas shard |
| POST | `/transfer` | 2PC |
| POST | `/checkout` | Saga |
| GET | `/admin/distribution`, `/admin/2pc`, `/admin/saga` | observasi |
| POST | `/admin/2pc/recover`, `/admin/saga/recover`, `/admin/reseed` | pemulihan / reset data |

## Struktur repositori

```
docker-compose.yml        3 shard PostgreSQL (profile 2shard/3shard) + aplikasi
app/src/
  db.js                   pool per shard, shardFor(), scatter(), readReplicated()
  schema.sql              skema (sama di setiap shard)
  seed.js                 data contoh deterministik + reseed bila jumlah shard berubah
  twopc.js                koordinator 2PC + recovery (presumed abort)
  saga.js                 orkestrator Saga checkout + kompensasi idempoten
  routes/                 customers, products, stats, tx (transfer/checkout), admin
  public/index.html       dashboard web (tanpa library eksternal)
scripts/                  up, down, bench, summarize, demo-tx, fail-test
bench/results/            hasil benchmark & uji
laporan/                  generator laporan .docx (+ grafik)
docs/                     naskah video presentasi, panduan screenshot
```

## Troubleshooting

| Masalah | Solusi |
|---|---|
| `permission denied ... docker.sock` | `sudo usermod -aG docker $USER`, lalu tutup dan buka lagi terminal WSL |
| `Cannot connect to the Docker daemon` | Buka Docker Desktop, atau `sudo service docker start` |
| Port 3000/5433 sudah dipakai | Matikan program yang memakai port itu, atau ubah `ports` di docker-compose.yml |
| `./scripts/up.sh: Permission denied` | `chmod +x scripts/*.sh` |
| `bad interpreter: /bin/bash^M` | File ber-line-ending Windows: `sudo apt install dos2unix && dos2unix scripts/*.sh` |
| Aplikasi tidak siap | `docker compose logs app` |
