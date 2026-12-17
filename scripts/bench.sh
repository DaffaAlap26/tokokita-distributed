#!/usr/bin/env bash
# Benchmark autocannon untuk konfigurasi 1, 2, dan 3 shard.
#   ./scripts/bench.sh            -> jalankan 1, 2, 3 shard
#   ./scripts/bench.sh 3          -> hanya 3 shard
# Hasil mentah: bench/results/<n>shard_<skenario>.txt, ringkasan: bench/results/summary.md
set -euo pipefail
cd "$(dirname "$0")/.."

CONFIGS="${*:-1 2 3}"
CONN="${CONNECTIONS:-20}"
DUR="${DURATION:-15}"
BASE="${BASE:-http://localhost:3000}"
# Perintah untuk berpindah konfigurasi; {n} diganti jumlah shard.
SWITCH_CMD="${SWITCH_CMD:-"./scripts/up.sh {n}"}"

SCENARIOS=("customers-7:/customers/7" "customers:/customers" "products:/products")
mkdir -p bench/results

for n in $CONFIGS; do
  echo "=================== KONFIGURASI $n SHARD ==================="
  PAT='{n}'
  eval "${SWITCH_CMD//"$PAT"/$n}"
  curl -sf -X POST "$BASE/admin/reseed" >/dev/null   # data identik untuk tiap konfigurasi
  echo ">> warm-up 5 detik"
  for s in "${SCENARIOS[@]}"; do npx --yes autocannon -c "$CONN" -d 5 "$BASE${s#*:}" >/dev/null 2>&1; done

  for s in "${SCENARIOS[@]}"; do
    name="${s%%:*}"; path="${s#*:}"
    echo
    echo "\$ npx autocannon -c $CONN -d $DUR $BASE$path      [konfigurasi $n shard]"
    # Perintah persis sesuai tugas; output tabel ditampilkan di terminal (untuk screenshot)
    # sekaligus disimpan ke .txt untuk diringkas.
    npx --yes autocannon -c "$CONN" -d "$DUR" "$BASE$path" 2>&1 | tee "bench/results/${n}shard_${name}.txt"
    sleep 2
  done
done

node scripts/summarize.js
