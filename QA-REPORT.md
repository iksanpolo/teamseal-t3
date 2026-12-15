# TeamSeal — QA report

**15 Desember 2026 UTC · NO-GO untuk publikasi dashboard/traction.** Suite lokal lulus; GitHub CI bisa mulai sebagai gate perbaikan. Untuk testnet, lanjut hanya dengan fixture fiktif, ACL privat yang sudah diverifikasi, dan metrics directory terpisah; belum ada sign-off untuk PII nyata atau klaim grant. Temuan: 0 Critical, 0 High, 3 Medium, 1 Low.

## Eksekusi lokal

| Gate | Hasil |
|---|---|
| `cargo test --locked` dari root (`--manifest-path`) dan `contracts/teamseal/` | PASS — 8/8 masing-masing; 0 doc-test |
| Build release `wasm32-wasip2` dan `wasm-tools validate` atas artefak baru | PASS — Rust 1.100.1, wasm-tools 1.264.0; hanya impor tenant context dan KV |
| Jco 1.43.0 + `tests/component-smoke.mjs` | PASS — ABI host stub, skor tanpa PII, error generik, reveal timbal balik, revoke, reseal, isolasi tenant |
| Root `npm test`, `npm run build`, dan `npm test` SDK workspace | PASS — 14/14 pada masing-masing test run; SDK terpasang 5.47.1 |
| Web `npm test`, `npm run build`, `npm run test:browser` | PASS — 6/6 unit, build Vite lulus, 6/6 Playwright (desktop/mobile); build default dikembalikan setelah konfigurasi fixture Playwright |

## Temuan

1. **Medium — Submit default tanpa JavaScript mengirim raw DID ke server.** `web/index.html:37–41` memakai input `name="did"` pada form default GET; pencegahan submit baru dipasang oleh modul (`web/src/main.ts:37–44`). Chromium dengan JavaScript nonaktif mengirim DID T3N fiktif pada query `did` ke server loopback, sehingga input masuk URL/history dan berpotensi tercatat di access log. Dengan JS aktif, DID T3N ditolak oleh workbench. Hilangkan serialisasi native untuk input QA (mis. hapus `name` yang tidak dipakai JS); pertahankan form inert sampai handler siap dan tambah regresi no-JS.
2. **Medium — Parser menerima agregat yang mustahil diproduksi SDK.** `web/src/traction.ts:18–23` tidak menegakkan invariant `packages/sdk-client/src/metrics.ts:112–133`. Probe menerima empat payload yang seharusnya ditolak: 0 checks dengan total kredit `"7"`, checks positif dengan 0 DID unik, coverage parsial dengan total kredit, dan coverage penuh nonkosong dengan total `null`. UI bahkan menampilkan kredit pada kasus 0/0 jika string total tersedia (`web/src/main.ts:81–84`). Tegakkan `0 < unique <= total` untuk total positif serta kredit non-null jika dan hanya jika total positif dengan coverage penuh; jadikan output CLI input uji parser di CI.
3. **Medium — QA di testnet tidak terpisah secara otomatis dari angka grant.** `sample qa` dan `sample simulation` benar-benar terisolasi dari `snapshot-live`; namun `checkLive` selalu menulis mode `live`, termasuk panggilan dari harness dengan endpoint uji bila memakai `Metrics` nyata (`packages/sdk-client/src/client.ts:71–81`). CLI juga memakai `.teamseal` jika direktori tidak diatur (`cli.ts:22–25`). Browser hanya memvalidasi bentuk dan label, bukan asal-usulnya. Probe offline lewat direktori sementara mengonfirmasi fixture berlabel `live` masuk ke output CLI dan diterima parser; ini bukan aktivitas testnet. Gunakan direktori QA terpisah dan wajibkan direktori khusus eksplisit untuk penerbit; jangan unggah fixture, journal, atau snapshot hasil QA ke endpoint publik.
4. **Low — CLI menempatkan DID pada argumen proses; hasil reveal memuat kontak di stdout.** `packages/sdk-client/src/cli.ts:6–14,70–91` menerima DID sebagai argumen dan mencetak hasil reveal; dokumentasi sudah memperingatkan soal stdout. Argumen tetap bisa tersimpan di shell history/telemetri proses. Sediakan input via stdin/file privat dan opsi output privat sebelum penggunaan di runner bersama; jangan pakai kontak nyata di CI.

## Bukti interoperabilitas dan batas audit

- Output nyata `snapshot-live` dipipe ke `parseLiveSnapshot` dengan data fiktif: snapshot kosong, satu check tanpa biaya, biaya presisi `9007199254740993123` sebagai string, dan coverage parsial semuanya cocok. Label `qa`/`simulation` ditolak; dua mode itu tidak mengubah snapshot live. Untuk check SDK saat ini, biaya live tetap `null` karena tidak ada billing receipt per check.
- Jalur yang diuji: journal memakai HMAC per mode dan file privat; DID fiktif mentah tidak muncul di journal maupun snapshot. Parser hanya mengembalikan enam field agregat; field asing yang dibuang **tetap sudah terkirim** jika endpoint memasukkannya. Validasi allowlist di sisi penerbit sebelum upload. Bundle default tidak memuat indikator secret/SDK atau konfigurasi fixture Playwright. Kontrak menyimpan DID biner dan kontak dalam KV privat; check tidak mengembalikannya, reveal kontak adalah disclosure sesuai consent.
- Belum diuji: akses Terminal 3 nyata, ACL map terdaftar, penolakan grant pada host, isolasi/transaksi lintas signer, metadata aktivitas, billing, endpoint publik, dan CI GitHub. Repo lokal belum memiliki commit HEAD atau workflow CI saat diperiksa. Sebelum membuka testnet ke peserta, verifikasi ACL dan denial dengan dua signer anggota dan satu agen, ulangi reveal/revoke/reseal memakai kontak fiktif, dan jangan klaim kredit sampai ada bukti billing.
