#!/usr/bin/env bash
# Mematikan semua container. Tambahkan -v untuk menghapus volume data juga:  ./scripts/down.sh -v
cd "$(dirname "$0")/.."
docker compose --profile 2shard --profile 3shard down --remove-orphans "$@"
