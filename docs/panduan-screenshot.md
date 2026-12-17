# Panduan Screenshot Laporan

Simpan setiap screenshot sebagai `laporan/screenshots/<nama file>.png` (atau .jpg). Setelah itu jalankan `cd laporan && npm run build`; gambarnya otomatis masuk ke posisi yang benar di laporan.

Tips: gunakan Win + Shift + S (Snipping Tool), potong hanya bagian terminal yang relevan, dan perbesar font terminal agar terbaca.

**Urutan pengerjaan yang disarankan:** `./scripts/up.sh 3` → SS-01 s.d. SS-06 → `./scripts/demo-tx.sh` (SS-07 s.d. SS-09) → `./scripts/fail-test.sh` (SS-10 s.d. SS-12) → `./scripts/bench.sh` (SS-13 s.d. SS-22; screenshot terminal setiap kali satu autocannon selesai) → push ke GitHub (SS-23).

| No | Nama file | Bab | Yang di-screenshot | Perintah |
|---|---|---|---|---|
| SS-01 | ss01.png | Arsitektur | Container cluster 3 shard + aplikasi berjalan | `./scripts/up.sh 3` lalu `docker compose --profile 3shard ps` |
| SS-02 | ss02.png | Fragmentasi | Distribusi data per shard dari endpoint /admin/distribution | `curl -s localhost:3000/admin/distribution \| python3 -m json.tool` |
| SS-03 | ss03.png | Fragmentasi | Query langsung ke tiap shard via psql (customers ter-shard, products tereplikasi) | `for i in 1 2 3; do docker exec tk-shard$i psql -U tokokita -c "SELECT (SELECT count(*) FROM customers) AS customers, (SELECT count(*) FROM products) AS products, (SELECT count(*) FROM stock) AS stock"; done` |
| SS-04 | ss04.png | Query | Query satu shard: GET /customers/7 | `curl -s localhost:3000/customers/7 \| python3 -m json.tool` |
| SS-05 | ss05.png | Query | Query scatter-gather: GET /customers?limit=5 | `curl -s "localhost:3000/customers?limit=5" \| python3 -m json.tool` |
| SS-06 | ss06.png | Query | Agregasi lintas shard: GET /stats/summary dan /stats/revenue-by-city | `curl -s localhost:3000/stats/summary \| python3 -m json.tool` lalu `curl -s localhost:3000/stats/revenue-by-city \| python3 -m json.tool` |
| SS-07 | ss07.png | Transaksi | Demo 2PC skenario A-C (normal, saldo kurang, partisipan menolak) | `./scripts/demo-tx.sh   (screenshot bagian [A] sampai [C])` |
| SS-08 | ss08.png | Transaksi | Demo 2PC skenario D, D2, E (koordinator crash, lock tertahan, recovery) | `output ./scripts/demo-tx.sh bagian [D] sampai [E]` |
| SS-09 | ss09.png | Transaksi | Demo Saga skenario F-I (normal dan kompensasi) | `output ./scripts/demo-tx.sh bagian SAGA [F] sampai [I]` |
| SS-10 | ss10.png | Kegagalan | Shard2 dimatikan: /health = 207, /customers/7 = 503, /customers/8 = 200 | `./scripts/fail-test.sh   (screenshot bagian MATIKAN SHARD2 sampai tes #2)` |
| SS-11 | ss11.png | Kegagalan | Scatter-gather parsial vs strict, dan failover tabel replikasi | `output ./scripts/fail-test.sh tes #3 sampai #6` |
| SS-12 | ss12.png | Kegagalan | Transaksi saat shard mati (tes #7-#11) dan pemulihan shard2 | `output ./scripts/fail-test.sh tes #7 sampai akhir` |
| SS-13 | ss13.png | Benchmark | autocannon /customers/7 - 1 shard | `npx autocannon -c 20 -d 15 http://localhost:3000/customers/7` |
| SS-14 | ss14.png | Benchmark | autocannon /customers - 1 shard | `npx autocannon -c 20 -d 15 http://localhost:3000/customers` |
| SS-15 | ss15.png | Benchmark | autocannon /products - 1 shard | `npx autocannon -c 20 -d 15 http://localhost:3000/products` |
| SS-16 | ss16.png | Benchmark | autocannon /customers/7 - 2 shard | `npx autocannon -c 20 -d 15 http://localhost:3000/customers/7` |
| SS-17 | ss17.png | Benchmark | autocannon /customers - 2 shard | `npx autocannon -c 20 -d 15 http://localhost:3000/customers` |
| SS-18 | ss18.png | Benchmark | autocannon /products - 2 shard | `npx autocannon -c 20 -d 15 http://localhost:3000/products` |
| SS-19 | ss19.png | Benchmark | autocannon /customers/7 - 3 shard | `npx autocannon -c 20 -d 15 http://localhost:3000/customers/7` |
| SS-20 | ss20.png | Benchmark | autocannon /customers - 3 shard | `npx autocannon -c 20 -d 15 http://localhost:3000/customers` |
| SS-21 | ss21.png | Benchmark | autocannon /products - 3 shard | `npx autocannon -c 20 -d 15 http://localhost:3000/products` |
| SS-22 | ss22.png | Benchmark | Tabel ringkasan benchmark (summary.md) | `cat bench/results/summary.md` |
| SS-23 | ss23.png | Lampiran | Halaman repositori GitHub | `buka repositori di browser` |
