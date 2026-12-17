#!/usr/bin/env bash
# Menyalakan cluster dengan 1, 2, atau 3 shard.  Pakai: ./scripts/up.sh 3
set -euo pipefail
cd "$(dirname "$0")/.."

N="${1:-3}"
case "$N" in
  1) PROFILES=() ;;
  2) PROFILES=(--profile 2shard) ;;
  3) PROFILES=(--profile 3shard) ;;
  *) echo "pakai: $0 1|2|3"; exit 1 ;;
esac

echo ">> mematikan konfigurasi sebelumnya (volume data tetap disimpan)"
docker compose --profile 2shard --profile 3shard down --remove-orphans >/dev/null 2>&1 || true

echo ">> menyalakan $N shard"
SHARD_COUNT="$N" docker compose "${PROFILES[@]}" up -d --build

echo ">> menunggu aplikasi siap (seed data otomatis bila jumlah shard berubah)..."
for _ in $(seq 1 90); do
  if curl -sf localhost:3000/health >/dev/null 2>&1; then
    echo ">> siap dengan $N shard"
    curl -s localhost:3000/admin/distribution; echo
    exit 0
  fi
  sleep 2
done
echo "aplikasi belum siap. Cek log: docker compose logs app"
exit 1
