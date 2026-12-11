# Rencana LaporanKeuntungan

Aplikasi React berjalan sebagai situs statis di GitHub Pages. File diproses di browser. IndexedDB menyimpan laporan yang sudah dinormalisasi, HPP, dan biaya operasional per toko. Mode demo hanya memakai data sintetis dalam memori.

## Struktur dan model

- `src/importer.ts` membaca worksheet XLSX dan CSV, mencari kandidat header, dan menerapkan pemetaan eksplisit. Hasil berisi kolom finansial dan identitas produk yang diizinkan.
- `src/model.ts` mendefinisikan toko, baris pesanan, pencairan, iklan, HPP dan pengeluaran.
- `src/engine.ts` merekonsiliasi nomor pesanan dan mengagregasi produk menurut identitas gabungan.
- `src/storage.ts` menyimpan snapshot lokal. `src/transfer.ts` menangani ekspor dan validasi restore.
- Dashboard memberi akses ke analisis, impor, HPP dan administrasi data.

## Formula

Omzet berasal dari nilai baris produk, dikurangi refund aktual yang dipetakan terpisah. Potongan aktual berasal dari laporan Penghasilan dan dialokasikan dalam pesanan menurut nilai produk. Input potongan harus mengecualikan refund dan saldo iklan. Biaya iklan toko tanpa produk dibagi menurut omzet bersih dan ditandai estimasi. HPP adalah unit yang dikenakan biaya dikali biaya satuan. Keuntungan penjualan adalah omzet bersih dikurangi potongan, iklan, dan HPP. Laba bersih mengurangi biaya operasional. Margin adalah laba bersih dibagi omzet. ROAS toko memakai omzet bersih, ROAS iklan memakai pendapatan teratribusi, dan break-even ROAS adalah kebalikan margin kontribusi sebelum iklan. Rasio tanpa penyebut positif tidak ditampilkan.

## Tahapan

1. Siapkan proyek, navigasi, penyimpanan, toko dan HPP.
2. Buat parser modular, preview tanpa data pembeli, dan rekonsiliasi.
3. Tambahkan dashboard, grafik, ekspor, backup dan demo.
4. Uji kasus sintetis, build produksi, dan siapkan deployment Pages.
5. Verifikasi alias dan semantik nominal dengan sampel Shopee asli ketika tersedia.

## Checkpoint Tahap 3

- Ringkasan memakai kontribusi sebelum iklan, margin setelah iklan, biaya per unit, target laba, batas anggaran, dan tiga jenis ROAS. Jika biaya operasional belum dicatat, hasil berbasis biaya yang tersedia diberi label estimasi dan laba bersih belum dapat ditetapkan.
- Pemetaan manual iklan dan target laba disimpan per toko serta dipulihkan dari backup JSON. Analisis dan ekspor memakai mesin perhitungan yang sama.
- Uji regresi memakai data sintetis untuk mencakup 722 unit estimasi, perbandingan lintas periode, biaya operasional nol, kompensasi yang belum tersedia, dan pemetaan iklan tanpa perubahan total biaya toko.
- Validasi berikutnya memerlukan sampel Shopee yang disanitasi untuk mencocokkan kolom dan nominal Summary, Adjustment, Seller Fee, dan Shipping Fee Discrepancy, serta mengulang dua catatan rekonsiliasi yang dilaporkan pengguna. Laporan asli, file backup toko, dan data pembeli disimpan di luar repositori.

## Tahap 4 · Akurasi keuangan dan biaya bisnis

- Arsip impor per toko mencatat sumber baru dan versi koreksi, serta mempertahankan snapshot lama tanpa pemindahan data destruktif. Pemulihan backup mencakup arsip dan pengeluaran bersama.
- Model keuangan memisahkan unit penjualan dan unit yang membebani HPP, serta laba kotor, laba operasional, dan laba bersih. Klasifikasi biaya mencegah pengurangan HPP, persediaan, dan pembelian aset untuk kedua kalinya.
- Validasi berikutnya memakai sampel yang sudah disanitasi untuk format worksheet pendukung, penentuan retur yang kembali ke stok, selisih marketplace, dan dua catatan rekonsiliasi pengguna. Simpan laporan asli di luar repositori.

### Audit penyelesaian Tahap 4

Perbandingan, konsolidasi, grafik, pusat kualitas, dan ekspor bisnis memakai mesin yang sama dengan Ringkasan. Verifikasi otomatis meliputi periode kosong, ROAS gabungan, satu alokasi per biaya bersama, grafik dengan biaya iklan agregat, dan laba operasional sintetis setelah tambahan biaya Rp2.000.000. Status pengujian dan keterbatasan sumber asli tercatat dalam [laporan audit final](public/HASIL_FINAL_TAHAP_4.txt).

## Tahap 5 · Redesign antarmuka

- Navigasi, status kelengkapan data, filter per toko, dan pengaturan tampilan memakai komponen antarmuka bersama. Preferensi UI memakai penyimpanan lokal tersendiri dari data keuangan IndexedDB.
- Ringkasan, Analisis Produk dan Iklan, serta Laporan Laba Rugi menata ulang hasil mesin perhitungan yang sudah ada. Pengujian regresi benchmark tetap berada di rangkaian tes keuangan.
- Skrip `npm run test:ui` memeriksa navigasi, ukuran layar, alur desktop dan ponsel, serta operasi data dengan data sintetis.
