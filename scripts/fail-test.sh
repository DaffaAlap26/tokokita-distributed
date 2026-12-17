#!/usr/bin/env bash
# Uji kegagalan node: matikan shard2, uji semua fitur, nyalakan lagi.
# Hasil disimpan ke bench/results/failure-test.txt
# Jalankan saat cluster 3 shard aktif:  ./scripts/up.sh 3 && ./scripts/fail-test.sh
set -uo pipefail
cd "$(dirname "$0")/.."

B="${BASE:-http://localhost:3000}"
STOP_CMD="${STOP_CMD:-docker stop tk-shard2}"
START_CMD="${START_CMD:-docker start tk-shard2}"
OUT=bench/results/failure-test.txt
mkdir -p bench/results
J=(-H 'content-type: application/json')

req() { # req METHOD PATH [BODY]
  local m="$1" p="$2" body="${3:-}"
  echo "--- $m $p ${body}"
  if [ -n "$body" ]; then
    curl -s -m 10 -X "$m" "${J[@]}" -d "$body" -w "\n[HTTP %{http_code} | %{time_total}s]\n" "$B$p" | cut -c1-400
  else
    curl -s -m 10 -X "$m" -w "\n[HTTP %{http_code} | %{time_total}s]\n" "$B$p" | cut -c1-400
  fi
}

{
echo "UJI KEGAGALAN NODE - $(date)"
echo "Pemetaan: customer 7 -> shard2, customer 8 -> shard3, customer 9 -> shard1 (id mod 3)"
echo
echo "########## KONDISI NORMAL ##########"
req GET /health
req GET /customers/7

echo; echo "########## MATIKAN SHARD2: $STOP_CMD ##########"
eval "$STOP_CMD" >/dev/null; sleep 2

req GET /health
echo; echo "# 1. Single-shard ke shard yang mati (CP: tolak, bukan data salah)"
req GET /customers/7
echo "# 2. Single-shard ke shard yang hidup (tidak terpengaruh)"
req GET /customers/8
echo "# 3. Scatter-gather mode default (AP: hasil parsial + penanda)"
req GET "/customers?limit=5"
echo "# 4. Scatter-gather mode strict (CP: tolak)"
req GET "/customers?limit=5&consistency=strict"
echo "# 5. Tabel replikasi (failover ke replika lain)"
for _ in 1 2 3; do
  echo "--- GET /products"
  curl -s -m 10 -w "\n[HTTP %{http_code} | %{time_total}s]\n" "$B/products" | grep -oE '"servedBy":"[^"]+","failovers":[0-9]+|\[HTTP.*'
done
echo "# 6. Agregasi lintas shard default (parsial) dan strict"
req GET /stats/summary
req GET "/stats/summary?consistency=strict"
echo "# 7. 2PC melibatkan shard mati -> ABORT"
req POST /transfer '{"from":7,"to":8,"amount":1000}'
echo "# 8. 2PC antar shard yang hidup tetap jalan"
req POST /transfer '{"from":8,"to":9,"amount":1000}'
echo "# 9. Saga: stok produk 4 ada di shard2 -> gagal tanpa efek"
req POST /checkout '{"customerId":8,"productId":4,"qty":1}'
echo "# 10. Saga antar shard hidup (customer 8 @shard3, produk 6 @shard1)"
req POST /checkout '{"customerId":8,"productId":6,"qty":1}'
echo "# 11. Tulis produk (write-all ke semua replika) -> ABORT"
req POST /products '{"id":999,"name":"Produk Uji","category":"Buku","price":1000}'

echo; echo "########## NYALAKAN SHARD2: $START_CMD ##########"
eval "$START_CMD" >/dev/null
echo "(menunggu shard2 siap menerima koneksi...)"
for _ in $(seq 1 60); do curl -s "$B/health" | grep -q '"ok":true' && break; sleep 1; done
req GET /health
req GET /customers/7
req GET /products/replica-check
} 2>&1 | tee "$OUT"

echo; echo "Hasil tersimpan di $OUT"
