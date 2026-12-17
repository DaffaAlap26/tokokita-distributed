# Naskah Video Presentasi (target ±12 menit)

Rekam layar dengan OBS Studio atau Xbox Game Bar (Win + Alt + R). Tampilkan wajah di pojok jika diminta dosen.
Sebelum merekam: `./scripts/up.sh 3`, perbesar font terminal (Ctrl + +), siapkan VS Code dan laporan.

| Menit | Tampilan | Yang diucapkan / dilakukan |
|---|---|---|
| 0:00–0:45 | Halaman judul laporan | Salam, perkenalan: Muhamad Daffa, NIM 2330511024, kelas A. Judul: aplikasi e-commerce TokoKita berbasis database terdistribusi. |
| 0:45–2:00 | Gambar arsitektur | 1 aplikasi Node.js sebagai router + 3 shard PostgreSQL di Docker Compose. Klien hanya bicara ke aplikasi; aplikasi menentukan shard dengan `id mod N`. |
| 2:00–3:30 | Tabel strategi fragmentasi + `docker-compose.yml` | customers & orders di-shard dengan customer_id (co-located agar JOIN lokal); stock di-shard dengan product_id; products direplikasi karena kecil dan sering dibaca. Tunjukkan profile 2shard/3shard. |
| 3:30–4:00 | Terminal | `docker compose --profile 3shard ps`, `curl localhost:3000/admin/distribution` (3333/3334/3333). |
| 4:00–5:30 | Terminal + `routes/customers.js` | `/customers/7` → shard2 (satu shard). `/customers?limit=5` → scatter-gather + merge. `/stats/summary` → agregasi; jelaskan kenapa AVG dihitung dari SUM/COUNT. |
| 5:30–7:30 | `./scripts/demo-tx.sh` + `twopc.js` | 2PC: PREPARE → log COMMIT → COMMIT PREPARED. Tunjukkan skenario C (abort), D (in-doubt, lock tertahan = sifat blocking 2PC), E (crash setelah keputusan → recovery COMMIT, saldo konsisten lagi). |
| 7:30–8:45 | Bagian Saga + `saga.js` | T1 reserve stok → T2 bayar + order → T3 konfirmasi; kompensasi urutan terbalik. Tunjukkan G dan H: stok & saldo kembali. |
| 8:45–10:15 | `./scripts/fail-test.sh` | shard2 mati: /customers/7 503 (CP), /customers parsial (AP) vs strict 503, /products failover, transfer ke shard2 abort, transfer antar shard hidup tetap jalan. Tunjukkan tabel CAP/PACELC di laporan. |
| 10:15–11:30 | Tabel & grafik benchmark | Single-shard dan replikasi relatif datar karena semua container berbagi CPU satu laptop; scatter-gather turun seiring jumlah shard karena fan-out + merge. Sebutkan angka req/s dan p99 Anda. |
| 11:30–12:00 | Kesimpulan | 3 poin kesimpulan + saran (consistent hashing, replika per shard). Penutup. |

Tips: rekam per bagian lalu gabungkan (mis. dengan Clipchamp bawaan Windows). Upload ke YouTube sebagai **Unlisted** atau **Public** sesuai permintaan dosen, lalu masukkan linknya ke `laporan/meta.json`.
