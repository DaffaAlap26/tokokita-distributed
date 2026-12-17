#!/usr/bin/env bash
# Demo transaksi lintas shard: 2PC (transfer) dan Saga (checkout), termasuk injeksi kegagalan.
# Hasil disimpan ke bench/results/demo-tx.txt.  Jalankan dengan cluster 3 shard.
set -uo pipefail
cd "$(dirname "$0")/.."
B="${BASE:-http://localhost:3000}"
OUT=bench/results/demo-tx.txt
mkdir -p bench/results
J=(-H 'content-type: application/json')

post() { echo "--- POST $1  $2"; curl -s "${J[@]}" -d "$2" -w "\n[HTTP %{http_code}]\n" "$B$1"; }
bal()  { curl -s "$B/customers/$1" | python3 -c 'import sys,json; d=json.load(sys.stdin); print("    saldo customer %s (%s) = %s" % (sys.argv[1], d["shard"], d["customer"]["balance"]))' "$1"; }
stk()  { curl -s "$B/products/$1/stock" | python3 -c 'import sys,json; d=json.load(sys.stdin); print("    stok produk %s (%s) = %s" % (sys.argv[1], d["shard"], d["qty"]))' "$1"; }

{
echo "DEMO TRANSAKSI LINTAS SHARD - $(date)"
curl -s -X POST "$B/admin/reseed" >/dev/null && echo "(data di-reset ke kondisi awal)"

echo; echo "===== 2PC: transfer saldo customer 7 (shard2) -> customer 8 (shard3) ====="
bal 7; bal 8
echo "[A] normal";                          post /transfer '{"from":7,"to":8,"amount":50000}'; bal 7; bal 8
echo "[B] saldo tidak cukup (vote NO)";     post /transfer '{"from":7,"to":8,"amount":999999999}'; bal 7; bal 8
echo "[C] partisipan menolak saat PREPARE"; post "/transfer?fail=participant_abort" '{"from":7,"to":8,"amount":1000}'; bal 7; bal 8
echo "[D] koordinator crash setelah PREPARE (presumed abort)"
post "/transfer?fail=crash_after_prepare" '{"from":7,"to":8,"amount":1000}'
echo "    transaksi menggantung (pg_prepared_xacts):"; curl -s "$B/admin/2pc" | python3 -c 'import sys,json; [print("      %s: %s" % (p["shard"], " ".join(x["gid"] for x in p.get("prepared",[])) or "-")) for p in json.load(sys.stdin)["pending"]]'
echo "[D2] transfer baru ke akun yang sama TERBLOKIR (lock dipegang transaksi in-doubt -> lock_timeout 2 dtk)"
post /transfer '{"from":7,"to":8,"amount":500}'
echo "    recovery (presumed abort):"; curl -s -X POST "$B/admin/2pc/recover"; echo
bal 7; bal 8
echo "[E] koordinator crash setelah keputusan COMMIT"
post "/transfer?fail=crash_after_commit_decision" '{"from":7,"to":8,"amount":2000}'
echo "    sebelum recovery (sementara tidak konsisten):"; bal 7; bal 8
echo "    menjalankan recovery..."; curl -s -X POST "$B/admin/2pc/recover"; echo
echo "    setelah recovery:"; bal 7; bal 8

echo; echo "===== SAGA: checkout customer 7 (shard2) membeli produk 5 (stok di shard3) ====="
stk 5; bal 7
echo "[F] normal";                              post /checkout '{"customerId":7,"productId":5,"qty":2}'; stk 5; bal 7
echo "[G] gagal setelah reserve stok";          post "/checkout?fail=after_reserve" '{"customerId":7,"productId":5,"qty":2}'; stk 5; bal 7
echo "[H] gagal setelah pembayaran";            post "/checkout?fail=after_payment" '{"customerId":7,"productId":5,"qty":2}'; stk 5; bal 7
echo "[I] saldo tidak cukup";                   post /checkout '{"customerId":7,"productId":5,"qty":500}'; stk 5; bal 7
} 2>&1 | tee "$OUT"
echo; echo "Hasil tersimpan di $OUT"
