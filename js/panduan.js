// panduan.js — Panduan Penggunaan. Isinya disaring sesuai peran yang masuk.
import { sesi } from "./auth.js?v=5.2.1";
import { VERSI } from "./config.js?v=5.2.1";

const O = "owner", A = "admin", S = "sales", K = "kasir", B = "biro_jasa", N = "admin_stnk";
// [peran, judul, langkah[], catatan?]
const ISI = [
  [[O], "Persiapan pertama kali (Superadmin)", [
    "Buka <b>Sistem → Profil Perusahaan</b>, isi alamat, telepon, dan NPWP. Ini tercetak di semua kop dokumen.",
    "Buka <b>Master Data → Master Rekening</b>, pastikan semua rekening perusahaan terdaftar. Tiap rekening otomatis punya buku kas sendiri, berapa pun jumlahnya.",
    "Buka <b>Buku Kas → Isi saldo awal</b>. Isi uang tunai dan saldo tiap rekening per 1 Januari 2027.",
    "Buka <b>Sistem → Panel Akses</b>, atur menu dan wewenang Admin serta Sales."]],
  [[O, A, S], "Membuat SPK", [
    "Buka <b>Sales → SPK Baru</b>. Isi data pembeli, lalu tekan lanjut.",
    "Pilih tipe, warna, dan unit. Kalau belum ada unitnya, SPK dibuat sebagai Indent.",
    "Pilih cara bayar. Untuk transfer, pilih rekening tujuannya. Untuk kredit, pilih leasing dan isi cicilan.",
    "Periksa ringkasan harga, lalu simpan."], "Diskon di atas batas otomatis diajukan ke Superadmin. SPK tetap tersimpan sambil menunggu."],
  [[O, A], "Menerima pembayaran", [
    "Buka <b>Riwayat &amp; Laporan SPK</b>, cari SPK-nya, tekan tombol terima pembayaran.",
    "Pembayaran pertama: periksa jumlah dan tujuannya, lalu masukkan password. Data pembeli dan unit terkunci setelah ini.",
    "Pelunasan: jumlah sudah terisi sisa tagihan. Pilih <b>Diterima ke</b> (kas tunai atau rekening), lalu simpan. Kuitansi langsung terbit."],
    "Pembayaran otomatis masuk Buku Kas, jangan dicatat lagi di sana. Salah pilih akun saat pelunasan? Betulkan dengan <b>Pindah kas</b>. Salah jumlah? Superadmin mengoreksinya lewat Detail SPK."],
  [[O, A], "Buku kas harian", [
    "Buka <b>Keuangan &amp; Laporan → Buku Kas</b>.",
    "<b>Uang keluar</b> untuk gaji, listrik, operasional, dan pengeluaran lain. <b>Uang masuk</b> untuk pendapatan di luar SPK. Tidak perlu persetujuan.",
    "<b>Pindah kas</b> saat setor uang tunai ke bank atau tarik tunai.",
    "Sore hari tekan <b>Hitung kas tunai</b>, isi uang yang ada di laci. Kalau ada selisih, tulis sebabnya."],
    "Salah catat? Tekan <b>Batalkan</b> di barisnya, lalu catat ulang. Baris yang dibatalkan tetap terlihat."],
  [[O, A], "Membayar cashback dan fee agen", [
    "Cashback: buka <b>Riwayat &amp; Laporan SPK</b>, tekan <b>Detail</b> di SPK-nya, lalu <b>Tandai Sudah Dibayar</b>.",
    "Fee agen (Superadmin): buka <b>Master Agen → detail agen</b>, lalu tandai SPK-nya.",
    "Pilih dibayar dari akun mana. Otomatis masuk Buku Kas."]],
  [[O, A], "SPK batal dan uang mukanya", [
    "Admin dan Sales mengajukan lewat <b>Batalkan</b> di Riwayat SPK. Superadmin membatalkan langsung atau menyetujui pengajuannya.",
    "Jumlah yang dikembalikan sudah terisi penuh. Superadmin menguranginya kalau ada yang hangus.",
    "Setelah disimpan, unit kembali Ready dan uangnya otomatis tercatat keluar di Buku Kas."]],
  [[O, A], "Menyerahkan motor ke konsumen", [
    "Buka <b>Dokumen → Penyerahan ke Konsumen</b>, bagian <b>Motor</b>.",
    "Tekan <b>Serahkan motor</b>, centang kunci, helm, toolkit, dan buku yang ikut diserahkan.",
    "Tekan <b>Setuju &amp; terbitkan BAST</b>, cetak, lalu minta tanda tangan penerima."],
    "Motor lama yang sudah dibawa konsumen: centang semuanya, lalu tekan <b>Tandai sudah diserahkan</b>. Cukup sekali di awal."],
  [[O, A], "Faktur, STNK, plat, dan BPKB", [
    "<b>Pengajuan Faktur</b>: centang SPK, cetak. Setelah faktur datang, centang lagi dan tekan <b>Catat faktur masuk</b>.",
    "<b>Siap ke biro</b>: centang SPK, pilih Biro Jasa, setuju. BAST terbit otomatis.",
    "<b>Perlu disetujui</b>: saat biro menyerahkan dokumen jadi, periksa dan hilangkan centang yang tidak ada.",
    "Menu <b>Penyerahan ke Konsumen</b>: serahkan STNK dan plat. BPKB cash baru bisa diserahkan setelah lunas.",
    "<b>BPKB ke leasing</b>: khusus kredit, bisa banyak sekaligus per leasing."]],
  [[N], "Mencatat faktur masuk", [
    "Buka <b>Dokumen → Faktur Masuk</b>. Yang tampil adalah SPK yang fakturnya belum masuk.",
    "Centang SPK yang fakturnya sudah datang, boleh banyak sekaligus, lalu tekan <b>Catat faktur masuk</b>.",
    "Isi tanggal dan No. faktur, lalu simpan. Salah isi bisa dibetulkan lewat <b>Ubah</b>."]],
  [[N], "Mengirim faktur dan berkas ke Biro Jasa", [
    "Buka <b>Biro Jasa &amp; Dokumen</b>, tahap <b>Siap ke biro</b>.",
    "Centang SPK, tekan <b>Serahkan ke biro</b>, pilih Biro Jasa, periksa berkasnya, lalu setuju. BAST terbit otomatis."]],
  [[N], "Menerima STNK, plat, dan BPKB dari Biro Jasa", [
    "Buka tahap <b>Perlu disetujui</b>, tekan <b>Periksa &amp; setujui</b>.",
    "Cocokkan dengan dokumen fisiknya. Hilangkan centang yang tidak ada, lalu setuju.",
    "Biro tidak memakai aplikasi? Di tahap <b>Di Biro Jasa</b>, centang SPK-nya lalu tekan <b>Terima dokumen langsung</b>."]],
  [[N], "Menyerahkan STNK dan BPKB ke konsumen", [
    "Buka <b>Penyerahan ke Konsumen</b>, tekan <b>Serahkan ke konsumen</b>.",
    "Centang dokumennya, isi nama penerima, setuju, lalu cetak BAST untuk ditandatangani."],
    "BPKB cash baru muncul setelah SPK lunas. BPKB kredit tidak pernah lewat sini."],
  [[N], "Menyerahkan BPKB ke leasing", [
    "Buka <b>Biro Jasa &amp; Dokumen</b>, tahap <b>BPKB ke leasing</b>.",
    "Tekan <b>Pilih semua</b> di leasing yang dituju atau centang satu per satu, lalu <b>Serahkan ke leasing</b>."]],
  [[O], "Membuat akun Admin STNK", [
    "Buka <b>Master Data → Data Karyawan → Tambah Karyawan</b>.",
    "Isi datanya, pilih peran <b>Admin STNK</b>, lalu simpan."],
    "Admin STNK hanya mengurus faktur masuk, Biro Jasa, dan penyerahan dokumen. Tidak melihat harga, kas, stok, atau laba di aplikasi."],
  [[O, A], "Biaya Biro Jasa", [
    "Buka <b>Dokumen → Biaya Biro Jasa</b>. Centang SPK, tekan <b>Isi biaya</b>.",
    "Saat membayar, centang SPK dari biro yang sama, tekan <b>Bayar</b>, pilih dibayar dari akun mana. Otomatis masuk Buku Kas."]],
  [[O, A], "Stok dan harga", [
    "Unit baru: <b>Inventory → Data Unit</b>. Kalau Admin yang menambah, harga modalnya diisi Superadmin.",
    "<b>Stok &amp; Harga → Kartu stok</b>: ketik No. Rangka untuk melihat perjalanan satu unit dari masuk sampai diserahkan.",
    "<b>Stok opname</b>: pilih lokasi, ketik ujung No. Rangka lalu Enter untuk mencentang unit yang ada. Unit yang tidak ditemukan wajib diberi catatan."]],
  [[O], "Melihat laba", [
    "<b>Dashboard &amp; Laba</b>: laba SPK lunas dan belum lunas, per bulan, per tipe, dan per SPK.",
    "<b>Laporan Bulanan</b>: laba bersih setelah biaya operasional dari Buku Kas.",
    "SPK yang harga beli unitnya dari main dealer belum diisi tidak ikut dihitung. Tekan <b>Isi harga modal</b> untuk melengkapinya."],
    "Admin, Sales, Kasir, dan Biro Jasa tidak bisa melihat harga modal maupun laba."],
  [[A], "Laporan Bulanan", ["Buka <b>Keuangan &amp; Laporan → Laporan Bulanan</b>, pilih bulannya, lalu tekan <b>Cetak / simpan PDF</b>."]],
  [[O], "Mengatur wewenang per peran", [
    "Buka <b>Sistem → Panel Akses</b>, pilih perannya, buka kunci.",
    "Bagian menu mengatur apa yang terlihat. Bagian <b>Wewenang</b> mengatur apa yang boleh dilakukan.",
    "Simpan. Berlaku saat karyawan itu memuat ulang halaman."], "Wewenang berlaku untuk semua orang dengan peran yang sama."],
  [[O], "Menyetujui pengajuan", ["Buka <b>Persetujuan Perubahan</b>. Periksa isinya, lalu setujui atau tolak. Pembuatnya mendapat pemberitahuan di Inbox."]],
  [[S], "Melihat status SPK Anda", ["Buka <b>Riwayat &amp; Laporan SPK</b>. Yang tampil hanya SPK yang Anda buat.", "Pembayaran diterima dan dicatat oleh Admin. Anda mendapat pemberitahuan di Inbox."]],
  [[S], "Mengecek unit", ["Buka <b>Inventory → Data Unit</b> untuk melihat tipe, warna, harga jual, dan jumlah yang ready."]],
  [[B], "Menerima berkas dari Admin", ["Buka <b>Berkas Saya</b>, tahap <b>Berkas masuk</b>.", "Tekan <b>Periksa &amp; setujui</b>. Hilangkan centang berkas yang tidak ada dan tulis alasannya, lalu setuju."]],
  [[B], "Mencatat progres", ["Di tahap <b>Sedang dikerjakan</b>, tekan <b>Progres</b>. Isi No. Polisi, No. BPKB, target selesai, dan kendala kalau ada."]],
  [[B], "Menyerahkan dokumen jadi", ["Centang SPK yang sudah jadi, tekan <b>Serahkan ke admin</b>.", "Centang STNK, plat, atau BPKB yang diserahkan, lalu setuju. BAST terbit dan menunggu disetujui Admin."]],
  [[K], "Akun Kasir", ["Saat ini akun Kasir hanya memakai Inbox. Penerimaan pembayaran dan Buku Kas dipegang Admin."]],
  [[O, A, N, S, K, B], "Akun dan keamanan", [
    "Aplikasi keluar otomatis setelah 1 jam tanpa aktivitas.",
    "Ubah password lewat nama Anda di pojok layar. Jangan memakai satu akun bersama-sama, karena setiap tindakan tercatat atas nama akun itu.",
    "Lupa password: tekan <b>Lupa password?</b> di layar masuk."]],
  [[O], "Setelah memasang versi baru", [
    "Publish isi <b>firestore.rules</b> di Firebase Console → Firestore Database → Rules.", "Baru unggah file aplikasinya.",
    "Kalau muncul pesan <b>Missing or insufficient permissions</b>, hampir selalu karena rules-nya belum di-Publish."]],
];

export async function halamanPanduan(wadah) {
  const isi = ISI.filter(([p]) => p.includes(sesi.peran));
  wadah.innerHTML = `<section class="lembar"><div class="lembar-atas"><h2 class="judul">Panduan Penggunaan</h2><span class="petunjuk" style="margin:0">Versi ${VERSI}</span></div>
    <div class="alat-baris"><input class="isian" type="search" id="pd-cari" aria-label="Cari panduan" placeholder="Cari, mis. BPKB, saldo awal, opname"></div>
    <div class="panduan">${isi.map(([, j, langkah, ket], i) => `<details ${i ? "" : "open"}><summary>${j}</summary><ol>${langkah.map((l) => `<li>${l}</li>`).join("")}</ol>${ket ? `<p>${ket}</p>` : ""}</details>`).join("")}</div>
    <div class="hampa" id="pd-kosong" hidden><p>Tidak ada panduan yang cocok.</p></div></section>`;
  wadah.querySelector("#pd-cari").addEventListener("input", (e) => {
    const kata = e.target.value.trim().toLowerCase(); let n = 0;
    wadah.querySelectorAll(".panduan details").forEach((d) => { const ya = !kata || d.textContent.toLowerCase().includes(kata); d.hidden = !ya; if (ya) n++; if (kata) d.open = ya; });
    wadah.querySelector("#pd-kosong").hidden = !!n;
  });
}
