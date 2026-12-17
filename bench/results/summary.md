# Ringkasan Benchmark (autocannon -c 20 -d 15)

| Skenario | Shard | Req/s | Latensi rata-rata (ms) | Latensi p99 (ms) | Non-2xx | Error |
|---|---:|---:|---:|---:|---:|---:|
| GET /customers/7 (single-shard) | 1 | 3115.4 | 5.90 | 10 | 0 | 0 |
| GET /customers/7 (single-shard) | 2 | 2964.3 | 6.24 | 10 | 0 | 0 |
| GET /customers/7 (single-shard) | 3 | 2966.1 | 6.25 | 10 | 0 | 0 |
| GET /customers (scatter-gather) | 1 | 2418.7 | 7.76 | 13 | 0 | 0 |
| GET /customers (scatter-gather) | 2 | 1608.4 | 11.92 | 19 | 0 | 0 |
| GET /customers (scatter-gather) | 3 | 1214.3 | 15.97 | 27 | 0 | 0 |
| GET /products (tabel replikasi) | 1 | 2052.0 | 9.24 | 14 | 0 | 0 |
| GET /products (tabel replikasi) | 2 | 2045.9 | 9.28 | 14 | 0 | 0 |
| GET /products (tabel replikasi) | 3 | 1989.5 | 9.55 | 16 | 0 | 0 |
