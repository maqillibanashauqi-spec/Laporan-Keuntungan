# LaporanKeuntungan

Dashboard berbahasa Indonesia untuk menganalisis keuntungan toko Shopee. Semua fitur dapat dipakai tanpa akun atau langganan. Laporan diproses di browser dan disimpan per toko dengan IndexedDB. Aplikasi menggunakan React, TypeScript, Vite, Tailwind CSS, Lucide, SheetJS, Papa Parse, Recharts, dan Vitest.

## Instalasi

Gunakan Node.js 24 dan npm.

```sh
npm ci
npm run dev
```

Buka alamat yang ditampilkan Vite. Jalankan pemeriksaan dan build produksi dengan perintah berikut.

```sh
npm run lint
npm test
npm run build
npm run preview
```

## Penggunaan

1. Buat toko atau pilih **Lihat demo**. Mode demo memakai data sintetis yang diberi label di dashboard dan ekspor.
2. Dari **Impor laporan**, pilih file Pesanan atau Penghasilan XLSX, atau Iklan CSV. Periksa jenis, worksheet, posisi header, dan periode yang terdeteksi. Ganti pemetaan atau format angka jika perlu.
3. Periksa preview ternormalisasi dan perbaiki masalah baris sebelum menyimpan. Impor biasa menambahkan riwayat. Opsi penggantian menghapus seluruh koleksi jenis laporan tersebut setelah dikonfirmasi.
4. Isi HPP per produk, SKU, atau variasi di **Database HPP**. Edit tabel untuk menyimpan saat fokus berpindah, centang beberapa produk untuk bulk edit, atau gunakan CSV yang dibuat tombol **Ekspor HPP**.
5. Masukkan biaya operasional dari **Manajemen toko**. Pilih tanggal dan basis pada ringkasan atau halaman analisis. Buka catatan estimasi dan rekonsiliasi untuk melihat nomor pesanan atau produk yang belum cocok.
6. Gunakan **Ekspor & backup** untuk mengunduh Excel, ringkasan PDF, atau backup JSON semua toko. Simpan backup sebelum pindah browser atau menghapus data situs.

## Pemetaan dan perhitungan

| Laporan | Kolom minimum | Pedoman |
| --- | --- | --- |
| Pesanan | Nomor pesanan, tanggal pesanan, omzet sebelum refund | Gunakan subtotal per baris produk. Tambahkan ID baris unik, Product ID, SKU, Variation ID, unit, status, dan unit retur bila tersedia. |
| Penghasilan | Nomor pesanan, tanggal pencairan, potongan aktual | Petakan satu nilai potongan bersih dengan refund dan saldo iklan otomatis di kolom tersendiri. Jika sumber menyediakan komponen biaya terpisah, agregasikan komponen yang relevan di spreadsheet sebelum impor. |
| Iklan | Tanggal dan biaya iklan | Gunakan satu tingkat agregasi per cakupan. Tambahkan ID produk dan pendapatan teratribusi bila tersedia. |

Alias awal hanya petunjuk pemetaan. Template ekspor Shopee asli belum tersedia untuk validasi. Parser membaca kandidat header pada 50 baris pertama untuk deteksi otomatis. Pemetaan manual menerima nomor baris lain. Tanggal mendukung sel Excel, ISO dan hari-bulan-tahun. Pastikan ID panjang disimpan sebagai teks di Excel agar nol awal dan digit akhir terjaga. Nilai uang disimpan dan ditampilkan dalam Rupiah bulat.

- **Omzet dan potongan.** Omzet produk berasal dari subtotal per baris, dikurangi refund Penghasilan. Potongan aktual dan refund yang hanya tersedia per pesanan dibagi menurut subtotal produk, dengan total Rupiah tetap sama. Gunakan definisi subtotal dan potongan yang konsisten untuk voucher dan ongkir. Parser belum bisa menyimpulkan apakah komponen tertentu sudah termasuk subtotal.
- **Pesanan dan retur.** Pesanan batal mengecualikan omzet dan unit. Penyesuaian Penghasilan yang tercatat tetap dibukukan. Unit kosong dikeluarkan dari hitungan unit dan HPP dengan catatan. Refund tanpa unit retur memakai HPP unit awal dengan catatan. Laba pesanan tanpa pencairan masih estimasi.
- **Identitas dan duplikat.** Pencairan dicocokkan berdasarkan nomor pesanan. Produk dicocokkan memakai identitas gabungan atau satu kecocokan parsial yang konsisten. Jika ID baris tersedia, impor berulang mempertahankan versi pertama. Tanpa ID, baris identik dianggap duplikat, termasuk kemungkinan dua transaksi sah dengan isi sama. Gunakan ID unik atau ganti koleksi saat melakukan koreksi.
- **Iklan.** Jika toko memiliki laporan Iklan, biaya dari laporan itu digunakan dan potongan saldo iklan otomatis dikeluarkan untuk menghindari hitung ganda. Periksa cakupan iklan sebelum memakai hasil karena saldo otomatis di luar cakupan ikut dikeluarkan. Tanpa laporan Iklan, biaya saldo otomatis yang tersedia dipakai sebagai fallback. Biaya tingkat toko dialokasikan menurut omzet bersih positif jika tersedia dan diberi label estimasi.
- **Basis tanggal.** Basis pesanan membawa penyesuaian ke tanggal pesanan. Basis pencairan membukukan omzet dan HPP sekali pada tanggal pencairan pertama. Potongan dan refund berikutnya mengikuti tanggal masing-masing. Iklan dan biaya operasional selalu mengikuti tanggal sumber. Cakupan yang berbeda diberi catatan.
- **Laba dan rasio.** Keuntungan penjualan = omzet bersih − potongan − iklan − HPP. Laba bersih = keuntungan penjualan − biaya operasional. Margin bersih = laba bersih ÷ omzet bersih. ROAS toko = omzet bersih ÷ biaya iklan. ROAS iklan = pendapatan teratribusi ÷ biaya iklan, dengan biaya langsung untuk produk. Break-even ROAS = omzet bersih ÷ kontribusi sebelum iklan dan biaya operasional. Rasio tanpa penyebut positif ditampilkan kosong.

## Deployment

Workflow [GitHub Actions](.github/workflows/pages.yml) menjalankan lint, unit test, dan build sebelum deploy. Di GitHub, pilih **Settings → Pages → Build and deployment → Source → GitHub Actions**. Push ke `main` atau jalankan workflow **Deploy GitHub Pages** secara manual. Vite membangun situs dengan base path `/Laporan-Keuntungan/`. Sesuaikan `vite.config.ts` jika nama repositori atau target URL berubah.

Arsitektur dan tahap implementasi tercatat di [PLAN.md](PLAN.md).

### Validasi impor dan kelengkapan laba

CSV hanya dideteksi dan dipetakan sebagai laporan Iklan. Gunakan XLSX untuk Pesanan dan Penghasilan. Preview dengan nol transaksi valid atau dengan satu atau lebih kesalahan diblokir saat penyimpanan, termasuk saat opsi penggantian aktif.

Laba bersih dan margin berlabel estimasi ketika unit, data retur, HPP, pencairan, cakupan biaya iklan, atau biaya operasional yang diperlukan belum lengkap. Periode tanpa data penjualan menampilkan tanda kosong untuk laba bersih. Jika biaya operasional memang nol, masukkan catatan Rp 0 pada periode terkait agar nol tercatat eksplisit. Seluruh status ini berlaku juga untuk ringkasan yang disalin dan ekspor.

Jika laporan Iklan berisi total harian dan detail pada tanggal yang sama, petakan kolom label total ke **Nama Produk**. Baris tanpa ID dengan label seperti **Total Iklan**, **Total**, atau **Grand Total** diperlakukan sebagai total harian. Detail memakai biaya langsung dan hanya sisa dari total yang dialokasikan. Baris tanpa identitas dan tanpa label total diperlakukan sebagai biaya tambahan. Pisahkan ringkasan periodik dari detail harian jika file mencampur keduanya.

Sampel asli Shopee belum tersedia. Nama worksheet dan alias kolom per versi ekspor, tanda potongan dan refund, komponen voucher serta ongkir, penanda total iklan, dan cara Shopee menampilkan pengisian saldo otomatis belum terverifikasi terhadap format resmi. Lampirkan file sintetis untuk pengujian atau gunakan pemetaan manual dan periksa preview sebelum menyimpan transaksi aktual.

### Profil ekspor Shopee

Pilih ketiga file sekaligus pada halaman **Impor laporan**. Profil yang dikenali disimpan otomatis setelah semua baris utama file tersebut lolos validasi. Format generik tetap dapat dipetakan melalui **Pengaturan Lanjutan**. File Pesanan yang hanya berisi header ditandai **Laporan kosong** dan tidak mengganti data tersimpan.

- **Penghasilan** membaca worksheet `Penghasilan`, termasuk saat dimensi XLSX tidak mencerminkan seluruh data. Baris `Order` menjadi sumber total omzet kotor dan dana cair. Baris `Sku` memberi rincian produk. Komponen asli disimpan dengan tanda masing-masing. Selisih rincian dan total dialokasikan berdasarkan omzet, dengan catatan estimasi. Worksheet Summary dibandingkan jika nominalnya dapat dikenali. Seller Fee dan Shipping Fee Discrepancy tidak ditambahkan lagi.
- **Pesanan** menyediakan kuantitas dan unit retur yang aktual jika dapat dicocokkan. Pengguna dapat mengaktifkan estimasi satu unit per baris Sku yang belum cocok. HPP dan hasil laba pada cakupan tersebut tetap berstatus estimasi.
- **Iklan** memakai tanggal dari metadata Periode dan angka desimal bertitik. Angka penjualan iklan hanya dipakai untuk analisis atribusi. ROAS agregat dihitung dari jumlah omzet teratribusi dibagi jumlah biaya. Karena CSV ini berisi angka agregat periode, filter yang hanya mencakup sebagian periode mengecualikan seluruh file dari perhitungan dan menampilkan peringatan. Hindari mengimpor periode iklan yang tumpang tindih.
- **Adjustment** ditampilkan terpisah. Pengguna dapat mengonfirmasi bahwa penyesuaian mandiri belum masuk dana cair. Baris yang terkait dengan nomor pesanan atau nomor pengajuan dalam Penghasilan tetap dikecualikan dari laba untuk menghindari penghitungan ganda.

Untuk profil ini, potongan bersih yang sudah mencakup refund = omzet kotor − dana cair − saldo otomatis. Jika laporan Iklan tersedia, keuntungan penjualan = dana cair + saldo otomatis − biaya iklan − HPP. Tanpa laporan Iklan, saldo otomatis ditampilkan sebagai bagian biaya yang diketahui dan sudah tercermin dalam dana cair. Laba bersih lalu memasukkan Adjustment yang dikonfirmasi dan mengurangi biaya operasional.

Profil ini mengikuti struktur file asli yang dideskripsikan. Verifikasi otomatis menggunakan fixture sintetis. Tata letak nominal Summary dan nama header Adjustment asli belum disertakan, sehingga pembacaan keduanya memakai label yang dikenali dan gagal secara eksplisit untuk nominal yang tidak dapat dipetakan.

### Membaca status dan rincian rekonsiliasi

Dashboard, ringkasan yang disalin, dan ekspor menampilkan **AKTUAL**, **ESTIMASI**, atau **DATA BELUM LENGKAP**. Status ROAS toko dinilai terpisah dari laba. Jika batas tanggal transaksi penjualan dan cakupan iklan berbeda, ROAS toko diberi status estimasi. Jumlah unit hasil pencocokan dan jumlah unit estimasi ditampilkan terpisah dari jumlah baris Sku.

Pada panel catatan, keuntungan produk teridentifikasi dikurangi biaya iklan belum teralokasi, lalu ditambah kontribusi lain yang belum teralokasi dengan tanda aslinya. Hasilnya harus sama dengan keuntungan penjualan toko sebelum Adjustment dan biaya operasional. Tabel rincian potongan menampilkan setiap komponen bertanda yang tersedia dari baris Order pada periode terpilih. Komponen informasional seperti refund dan saldo otomatis sudah tercermin dalam rekonsiliasi keuangan sehingga tidak dikurangkan lagi.

Untuk Codespaces, jalankan `npm run dev -- --host 0.0.0.0 --port 5173 --strictPort`, lalu buka port 5173 melalui tab **Ports**. Jalur aplikasi adalah `/Laporan-Keuntungan/`.

### HPP, iklan, dan pengelolaan laporan

Analisis Produk dan Database HPP menyimpan input ke daftar biaya toko yang sama. HPP variasi atau SKU didahulukan, lalu HPP tingkat Product ID digunakan sebagai fallback. HPP kosong membuat hasil produk berstatus **DATA BELUM LENGKAP**. Kartu ringkasan masih dapat menampilkan nilai sementara dari biaya yang sudah diketahui. Unit estimasi mengikuti pengaturan toko dan ditampilkan terpisah dari unit aktual.

Target keuntungan per unit tersimpan per toko. Periode, biaya, dan penjualan yang belum dapat dicocokkan dapat membatasi evaluasi iklan. Biaya iklan maksimum adalah kontribusi sebelum iklan dikurangi total target keuntungan, dengan batas bawah nol. Target ROAS adalah omzet dibagi biaya maksimum yang positif. Estimasi laba teratribusi memakai margin kontribusi penjualan sebagai pendekatan dan hanya ditampilkan ketika periode cocok dan data biayanya memadai. ROAS langsung memakai GMV langsung dibagi biaya dari laporan iklan.

Kartu laporan baru mencatat nama, periode dan jumlah baris yang disimpan. Riwayat yang sudah ada tetap tersedia walaupun nama sumbernya belum pernah dicatat. Penggantian hanya terjadi setelah file pengganti valid dan dikonfirmasi. Penghapusan laporan mempertahankan HPP, pengaturan target, dan laporan jenis lain.

### Tahap 3 · Target dan evaluasi iklan

Atur target keuntungan per unit di Ringkasan, Analisis Produk, atau Analisis Iklan. Pengaturan dan pemetaan iklan disimpan per toko dan ikut dalam backup JSON. Jika analisis produk menunjukkan biaya operasional yang dialokasikan, nilainya dibagi menurut omzet positif. Adjustment yang dikonfirmasi tetap dicatat pada laba bersih toko.

- Keuntungan sebelum iklan memakai omzet setelah memperhitungkan potongan, HPP, dan biaya operasional. Di profil Penghasilan Shopee, omzet yang terlihat adalah omzet kotor dan refund sudah tercakup dalam rekonsiliasi. Rincian potongan di luar refund dan refund disajikan tersendiri.
- Anggaran iklan maksimum mengurangi target keuntungan total dari kontribusi sebelum iklan. Target dan break-even **blended** ROAS memakai omzet toko, termasuk penjualan organik. ROAS iklan Shopee dan ROAS langsung dihitung dari masing-masing omzet teratribusi dibagi total biaya pada baris sumber. Nilai agregat tidak memakai rata-rata ROAS produk. Jika bagian metrik laporan tidak tersedia, rasio agregat terkait dikosongkan.
- Cakupan memakai periode Penghasilan yang tercatat bila tersedia dan rentang tanggal pencairan teramati jika metadata tidak tersedia. Tanggal omzet pada basis yang dipilih harus berada di dalam cakupan iklan. Jika periode tidak cocok, ROAS toko ditandai sebagai estimasi lintas periode dan blended ROAS produk dikosongkan.
- Iklan dicocokkan berdasarkan identitas produk. Untuk baris yang belum cocok, pilih produk di **Analisis Iklan → Pemetaan biaya iklan**. Bila produk tujuan berada di luar periode filter, biaya tetap masuk total toko. Agregat tingkat toko tanpa identitas tetap mengikuti kebijakan alokasi estimasi yang dijelaskan di atas.
- Rekomendasi memakai kelengkapan HPP dan unit, biaya, periode, target, estimasi laba teratribusi, serta konversi. Ambang awal adalah lima konversi untuk evaluasi dan dua puluh untuk mempertimbangkan kenaikan. Saran kenaikan juga mensyaratkan laba di atas target dan ruang anggaran. Aplikasi tidak mengubah iklan Shopee.
- Panel rekonsiliasi menunjukkan selisih Order dan Sku sebelum alokasi, pembanding Summary, serta rincian komponen bertanda. Seller Fee dan Shipping Fee Discrepancy dideteksi dan tidak dibukukan ulang. Verifikasi nilai kedua worksheet tersebut, struktur Summary dan Adjustment, serta dua catatan rekonsiliasi dan biaya Rp69.495 pada laporan pengguna masih memerlukan sampel yang sudah disanitasi. Regresi pemetaan menguji nominal tersebut menggunakan data sintetis.

Ringkasan tetap menghitung estimasi bila unit estimasi aktif dan data biaya yang diperlukan tersedia. Perbedaan periode menandai angka yang memakai biaya iklan sebagai estimasi lintas periode. Break-even dan anggaran memakai kontribusi sebelum iklan. Jika operasional belum dicatat, anggaran hanya memakai biaya yang tersedia dan laba bersih belum dapat ditetapkan. Catatan operasional Rp0 dihitung sebagai data yang sudah dicatat. Kompensasi dan penyesuaian tanpa baris yang dapat dibaca dalam periode ditampilkan sebagai **Belum tersedia**.

### Checkpoint dan verifikasi Tahap 3

Jalankan `npm run lint`, `npm test`, dan `npm run build` untuk memeriksa checkpoint. Rangkaian saat ini mencakup 30 tes otomatis, termasuk benchmark Ringkasan dan pemetaan biaya iklan dengan data sintetis. Lihat [catatan progres proyek](PLAN.md#checkpoint-tahap-3) dan [hasil perbaikan Ringkasan dalam teks UTF-8](public/hasil-perbaikan-ringkasan-tahap-3.txt).

### Tahap 4 · Impor, biaya bisnis, dan laba rugi

- Riwayat impor baru menyimpan data ternormalisasi, periode, jumlah baris, dan status pemakaian per berkas. Impor berulang membandingkan transaksi ternormalisasi. Koreksi dengan identitas yang dapat dicocokkan menggantikan versi sebelumnya. Konflik identitas ambigu ditahan sampai pengguna memilih berkas yang ingin diganti. Berkas pengganti harus lolos validasi. Data dari versi lama tetap tersedia sebagai satu koleksi karena versi tersebut belum menyimpan asal tiap baris.
- Laporan iklan agregat yang tumpang tindih memerlukan pilihan. Memakai laporan baru menonaktifkan sumber yang bentrok, termasuk seluruh berkas jika biaya agregatnya tidak bisa dipisah. Riwayat menyediakan pilihan untuk memakai kembali sumber yang dikecualikan. Filter yang memotong periode agregat tetap mengeluarkan biaya periode tersebut.
- Pesanan aktif menampilkan unit dipesan, retur tercatat, unit penjualan bersih, dan unit yang membebani HPP. Refund finansial tidak otomatis mengurangi unit atau membalik HPP. HPP baru berkurang jika jumlah yang kembali ke stok tercatat di kolom yang dikenali atau dipetakan. Jika status masuk stok belum diketahui, HPP tetap dibebankan dan ditandai estimasi. Opsi satu unit estimasi per baris Sku tetap tersedia.
- Pada **Biaya Operasional**, klasifikasikan biaya sebelum menyimpan. Hanya biaya operasional tambahan yang mengurangi laba operasional. Biaya yang termasuk HPP, persediaan, dan aset tercatat sebagai pengeluaran tanpa pengurangan laba kedua. Laba bersih juga mengurangi pengeluaran non-operasional dan pajak usaha yang dicatat. Status pembayaran bersifat informasional, berdasarkan tanggal pengakuan yang pengguna masukkan. Biaya bersama dibagi rata dalam Rupiah bulat ke toko yang dipilih saat pencatatan. Biaya rutin memerlukan konfirmasi dan dibatasi satu catatan per sumber per bulan.
- **Laporan Laba Rugi** memakai mesin yang sama dengan Ringkasan. Diskon seller yang dikenali dipindahkan dari potongan marketplace ke penjualan bersih, sehingga total laba tetap sama. Diskon yang belum bisa dirinci tetap berada pada potongan marketplace. Sistem tidak menghitung pajak dan penyusutan secara otomatis.
- **Rekonsiliasi** membandingkan Summary dengan Order, Order dengan Sku sebelum alokasi, dan sumber Adjustment dengan jumlah yang dimasukkan ke laba. Total berlabel pada Seller Fee dan Shipping Fee Discrepancy dapat tampil sebagai nilai sumber ketika terbaca. Pembanding kedua worksheet terhadap dana cair, dua catatan pengguna, serta alias dan cakupan untuk versi ekspor asli masih memerlukan sampel yang sudah disanitasi.

Data lama dibaca dengan struktur IndexedDB yang sama. Pengeluaran tanpa klasifikasi memakai perilaku lama sebagai biaya operasional tambahan. Arsip impor dan biaya bersama ikut dalam backup. Arsip menyimpan riwayat baris di samping data aktif sehingga penggunaan penyimpanan dapat bertambah pada banyak impor berulang.

### Audit akhir Tahap 4

- **Perbandingan Periode** membandingkan dua rentang dengan basis tanggal yang sama. Pembanding bawaan adalah periode sebelumnya dengan jumlah hari yang sama. Selisih margin memakai poin persentase. Jika pembanding kosong, nol, atau negatif, perubahan relatif tidak dihitung.
- **Analisis Multi-Toko** menghitung tiap toko terlebih dahulu lalu menjumlahkan hasil. Margin gabungan memakai penjualan bersih sebagai penyebut dan blended ROAS gabungan memakai omzet kotor. ROAS gabungan disembunyikan jika cakupan toko belum sebanding. Bagian biaya bersama dari toko yang sudah tidak tersedia terlihat terpisah dan tidak otomatis dialihkan.
- **Pusat Kualitas Data** merinci data yang hilang, selisih rekonsiliasi, estimasi unit, retur yang belum dikonfirmasi, dan tindakan perbaikan. Grafik menampilkan omzet, keuntungan penjualan, iklan, margin, dan komposisi beban. Biaya agregat yang melampaui satu titik grafik ditampilkan per periode sumber, tanpa pembagian ke hari atau bulan yang tidak tersedia.
- Excel dan PDF tersedia untuk laba rugi, biaya operasional, sumber rekonsiliasi, perbandingan periode, serta analisis multi-toko. Ekspor gabungan tersedia dari **Ekspor & backup**. Kolom biaya bersama pada ekspor toko menunjukkan bagian toko tersebut. Ringkasan audit yang bisa dibuka sebagai teks ada di [HASIL_FINAL_TAHAP_4.txt](public/HASIL_FINAL_TAHAP_4.txt).

### Tahap 5 · Antarmuka desktop dan responsif

Navigasi dikelompokkan menurut alur kerja. Sidebar desktop dapat diperkecil, sementara ponsel dan tablet menggunakan panel navigasi. Filter periode tersimpan per toko. Pengaturan menyimpan kerapatan tabel dan basis tanggal bawaan di browser. Analisis Produk dan Analisis Iklan menyimpan pilihan kolom secara terpisah.

Ringkasan menempatkan indikator utama, tren, dan perbandingan di depan. Rincian potongan dan target tersedia dalam panel yang dapat dibuka. Analisis produk membuka metrik tambahan di panel detail tanpa mengganggu pengeditan HPP langsung atau massal. Laporan laba rugi memiliki kelompok komponen yang bisa dibuka beserta subtotal yang tetap terlihat.

Untuk menguji antarmuka dengan data sintetis, jalankan:

```sh
npm ci
npx playwright install chromium
npm run build
npm run test:ui
```

Tes browser menjalankan build produksi dalam konteks terisolasi, tanpa memakai IndexedDB pengguna. Tes mencakup navigasi pada 1440, 1920, 768, dan 390 piksel, serta filter, dialog, tabel, grafik, HPP, impor, ekspor, dan penyimpanan setelah muat ulang. Jalankan `npm run lint` dan `npm test` untuk pemeriksaan kode dan regresi perhitungan.
