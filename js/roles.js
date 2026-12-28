// roles.js — semua aturan peran ada di sini.
// Menambah peran baru cukup menambah satu blok di bawah,
// tanpa menyentuh kode fitur yang sudah jalan.

import { labelItem, labelGrup } from "./label.js?v=5.2.1";
import { daftarKodeUntuk, dicabut } from "./akses.js?v=5.2.1";
import { dbase, doc, getDoc } from "./db.js?v=5.2.1";

// ── Batas diskon MENYELURUH (diinput manual oleh Owner) ─────────
// Disimpan di /pengaturan/diskon { batas: <angka> | null }.
// Kalau Owner sudah mengisi angka, angka itu berlaku SAMA untuk
// SEMUA karyawan (semua peran selain Owner). Kalau belum pernah
// diisi / dikosongkan (null), tiap peran kembali pakai batas bawaan
// di blok PERAN di bawah.
let batasGlobal = null;

export async function muatBatasDiskon() {
  try {
    const snap = await getDoc(doc(dbase, "pengaturan", "diskon"));
    const b = snap.exists() ? snap.data().batas : null;
    batasGlobal = (typeof b === "number" && b >= 0) ? b : null;
  } catch {
    batasGlobal = null; // gagal baca → pakai bawaan per peran, jangan macet
  }
  return batasGlobal;
}

export function batasDiskonGlobal() {
  return batasGlobal;
}

export function setBatasDiskonGlobal(nilai) {
  batasGlobal = (typeof nilai === "number" && nilai >= 0) ? nilai : null;
}

// Daftar izin yang dikenal sistem:
//   stok.lihat  stok.ubah
//   spk.buat    spk.lihat   spk.setujui
//   kas.lihat   kas.input
//   laba.lihat        → harga modal, HPP, margin (KHUSUS Superadmin)
//   berkas.lihat      → foto KTP/KK pengajuan leasing
//   agen.lihat        → nominal fee agen
//   kelola.pengguna   ekspor   log.lihat
// Yang bisa dicabut Superadmin per peran ada di izin.js.

// TAHAP MASTER DATA: menu sengaja dipangkas sampai hanya modul
// yang sungguh punya halaman (Tipe Motor, Stok/Unit, Pelanggan,
// Pengguna). Susunan lengkap ala DMS dealer (Purchase, Sales,
// Sales Report, Inventory, Incentive) sudah pernah dirancang dan
// disimpan di riwayat/dokumentasi proyek — begitu modulnya mulai
// dibangun, tinggal tambahkan grup & butirnya kembali di sini,
// lalu daftarkan halamannya di app.js. Kodenya (SYS-xx, INV-xx,
// dst) sengaja dipertahankan supaya rujukan lama tidak berubah.

const MASTER_DATA = { grup: "Master Data", butir: [
  { label: "Tipe Motor", rute: "#/kelola", kode: "SYS-01" },
  { label: "Referensi & Saran Isian", rute: "#/referensi", kode: "SYS-05" },
  { label: "Master Leasing", rute: "#/leasing", kode: "SYS-06" },
  { label: "Master Rekening", rute: "#/rekening", kode: "SYS-07" },
  { label: "Master Agen", rute: "#/agen", kode: "SYS-12" },
  { label: "Master Biro Jasa", rute: "#/biro", kode: "SYS-14" },
  { label: "Master Supplier", rute: "#/supplier", kode: "SYS-15" },
  { label: "Master Channel", rute: "#/channel", kode: "SYS-16" },
  { label: "Data Karyawan", rute: "#/pengguna", kode: "SYS-03" },
]};

// Admin tidak ditawari Master Agen, Master Biro Jasa, dan Data Karyawan:
// ketiganya khusus Owner, jadi dulu menunya tampil tapi isinya ditolak.
const KODE_KHUSUS_OWNER = ["SYS-12", "SYS-14", "SYS-03"];
const MASTER_ADMIN = { grup: "Master Data",
  butir: MASTER_DATA.butir.filter((b) => !KODE_KHUSUS_OWNER.includes(b.kode)) };

const BERANDA = { grup: "Beranda", butir: [
  { label: "Tugas Hari Ini", rute: "#/beranda", kode: "BRD-01" },
]};

const INVENTORY = { grup: "Inventory", butir: [
  { label: "Data Unit", rute: "#/stok", kode: "INV-06" },
  { label: "Transfer Unit", rute: "#/transfer", kode: "INV-07" },
  { label: "Stok & Harga", rute: "#/stok-harga", kode: "INV-08" },
]};

const KATALOG_SAJA = { grup: "Inventory", butir: [
  { label: "Data Unit", rute: "#/katalog", kode: "INV-06" },
]};

const BERKAS_BIRO = { grup: "Dokumen", butir: [
  { label: "Berkas Saya", rute: "#/dokumen", kode: "DOK-01" },
]};

// Urutannya mengikuti alur kerja: faktur diajukan dulu, baru berkasnya
// diserahkan ke Biro Jasa.
const DOKUMEN_LENGKAP = { grup: "Dokumen", butir: [
  { label: "Pengajuan Faktur", rute: "#/faktur", kode: "DOK-02" },
  { label: "Biro Jasa & Dokumen", rute: "#/dokumen", kode: "DOK-01" },
  { label: "Penyerahan ke Konsumen", rute: "#/penyerahan", kode: "DOK-04" },
  { label: "Biaya Biro Jasa", rute: "#/biaya-biro", kode: "DOK-03" },
]};

// Admin STNK: hanya faktur masuk, urusan Biro Jasa, dan penyerahan dokumen.
const DOKUMEN_STNK = { grup: "Dokumen", butir: [
  { label: "Faktur Masuk", rute: "#/faktur", kode: "DOK-02" },
  { label: "Biro Jasa & Dokumen", rute: "#/dokumen", kode: "DOK-01" },
  { label: "Penyerahan ke Konsumen", rute: "#/penyerahan", kode: "DOK-04" },
]};

const KEUANGAN = { grup: "Keuangan & Laporan", butir: [
  { label: "Buku Kas", rute: "#/kas", kode: "KAS-01" },
  { label: "Laporan Bulanan", rute: "#/laporan-bulanan", kode: "RPT-01" },
]};

const BANTUAN = { grup: "Bantuan", butir: [
  { label: "Panduan Penggunaan", rute: "#/panduan", kode: "PND-01" },
]};

const DASHBOARD = { grup: "Dashboard", butir: [
  { label: "Dashboard & Laba", rute: "#/dashboard", kode: "DSH-01" },
]};

const INBOX = { grup: "Inbox", butir: [
  { label: "Inbox", rute: "#/inbox", kode: "IBX-01" },
  { label: "Pengajuan Saya", rute: "#/pengajuan-saya", kode: "IBX-02" },
]};
// Biro Jasa tidak pernah "mengajukan" apa pun (bukan Admin/Sales,
// tidak ikut alur perubahan data SPK) — "Pengajuan Saya" bakal
// selalu kosong & tidak relevan buat mereka, jadi dikecualikan.
const INBOX_SAJA = { grup: "Inbox", butir: [
  { label: "Inbox", rute: "#/inbox", kode: "IBX-01" },
]};

const SALES = { grup: "Sales", butir: [
  { label: "SPK Baru", rute: "#/spk", kode: "SLS-01" },
  { label: "Riwayat & Laporan SPK", rute: "#/laporan", kode: "SLS-02" },
]};

const SISTEM_LENGKAP = { grup: "Sistem", butir: [
  { label: "Database Konsumen", rute: "#/pelanggan", kode: "SYS-02" },
  { label: "Log Aktivitas", rute: "#/log", kode: "SYS-09" },
  { label: "Profil Perusahaan", rute: "#/perusahaan", kode: "SYS-17" },
  { label: "Panel Akses", rute: "#/akses", kode: "SYS-10" },
  { label: "Persetujuan Perubahan", rute: "#/persetujuan", kode: "SYS-11" },
  { label: "Tentang Aplikasi", rute: "#/tentang", kode: "SYS-13" },
]};

const SISTEM_PELANGGAN_SAJA = { grup: "Sistem", butir: [
  { label: "Database Konsumen", rute: "#/pelanggan", kode: "SYS-02" },
]};

export const PERAN = {
  owner: {
    label: "Superadmin (Owner)", kode: "OWN", warna: "sein",
    beranda: "#/dashboard", batasDiskon: null, izin: ["*"],
    menu: [BERANDA, DASHBOARD, INBOX, SALES, INVENTORY, DOKUMEN_LENGKAP, KEUANGAN, MASTER_DATA, SISTEM_LENGKAP, BANTUAN],
  },

  admin: {
    label: "Admin", kode: "ADM", warna: "netral",
    beranda: "#/beranda", batasDiskon: 500000,
    izin: [
      "stok.lihat", "stok.ubah", "spk.buat", "spk.lihat", "cetak.dokumen",
      "kas.lihat", "kas.input", "kas.batal", "harga.ubah", "opname.buat",
      "dokumen.serah", "motor.serah", "faktur.terima", "biro.bayar", "berkas.lihat", "ekspor",
      "agen.lihat", "dokumen.lihat", "dokumen.konfirmasi",
    ],
    // Admin tidak diberi izin kelola.pengguna, jadi menu Pengguna
    // tidak ditampilkan untuk peran ini.
    menu: [BERANDA, INBOX, SALES, INVENTORY, DOKUMEN_LENGKAP, KEUANGAN, MASTER_ADMIN, SISTEM_PELANGGAN_SAJA, BANTUAN],
  },

  admin_stnk: {
    label: "Admin STNK", kode: "STN", warna: "netral",
    beranda: "#/beranda", batasDiskon: 0,
    // Tidak ada izin harga, pembayaran, kas, stok, atau serah motor.
    izin: ["dokumen.lihat", "dokumen.serah", "faktur.terima"],
    menu: [BERANDA, INBOX_SAJA, DOKUMEN_STNK, BANTUAN],
  },

  sales: {
    label: "Sales", kode: "SLS", warna: "sein",
    beranda: "#/spk", batasDiskon: 200000,
    izin: ["stok.lihat", "spk.buat", "spk.lihat"],
    menu: [INBOX, SALES, KATALOG_SAJA, SISTEM_PELANGGAN_SAJA, BANTUAN],
  },

  kasir: {
    label: "Kasir", kode: "KAS", warna: "netral",
    beranda: "#/inbox", batasDiskon: 0,
    izin: ["spk.lihat", "agen.lihat"],
    // Belum ada modul kasir yang aktif di tahap ini.
    menu: [INBOX, BANTUAN],
  },

  biro_jasa: {
    label: "Biro Jasa", kode: "BRJ", warna: "netral",
    beranda: "#/dokumen", batasDiskon: 0,
    // Sengaja SEMPIT — cuma boleh lihat & konfirmasi status dokumen
    // untuk SPK yang ditugaskan ke mereka (ditegakkan juga di
    // firestore.rules, bukan cuma disembunyikan di tampilan).
    izin: ["dokumen.lihat", "dokumen.konfirmasi"],
    menu: [BERKAS_BIRO, INBOX_SAJA, BANTUAN],
  },
};

// Menu asli tiap peran (dipakai apa adanya oleh halaman Ubah Nama
// Menu, supaya selalu ada rujukan ke nama bawaan).
// Semua butir menu, dikelompokkan, dengan nama tampilan yang SUDAH
// mengikuti kustomisasi owner (kalau ada), DAN sudah disaring
// mengikuti Panel Akses (kalau owner pernah mengatur ulang menu
// peran ini). Sidebar memakai ini.
export function menuBerlabel(peran) {
  const p = PERAN[peran];
  if (!p) return [];
  const kodeDiizinkan = peran === "owner" ? null : daftarKodeUntuk(peran);
  return p.menu
    .map((g) => ({
      grup: labelGrup(g.grup),
      butir: g.butir
        // Inbox SENGAJA dikecualikan dari Panel Akses — itu fitur
        // pribadi (kayak tombol Keluar), bukan fitur bisnis yang
        // perlu dibatasi per peran. Ini juga menjaga menu baru
        // semacam ini tidak ikut ketutup kalau perannya sudah
        // pernah dikustomisasi SEBELUM menu itu ada.
        .filter((b) => ["Inbox", "Beranda", "Bantuan"].includes(g.grup) ||
          !kodeDiizinkan || !b.kode || kodeDiizinkan.includes(b.kode))
        .map((b) => ({ ...b, label: labelItem(b.kode, b.label) })),
    }))
    .filter((g) => g.butir.length); // grup yang kosong (semua disembunyikan) tidak usah tampil
}

// Semua butir menu dalam satu daftar datar, untuk pendaftaran rute.
export function semuaMenu(peran) {
  return menuBerlabel(peran).flatMap((g) =>
    g.butir.map((b) => ({ ...b, grup: g.grup })));
}

export function boleh(peran, izin) {
  const p = PERAN[peran];
  if (!p) return false;
  return p.izin.includes("*") || (p.izin.includes(izin) && !dicabut(peran, izin));
}

export function batasDiskon(peran) {
  const p = PERAN[peran];
  if (!p) return 0;
  if (p.batasDiskon === null) return null; // Owner = bebas
  if (batasGlobal !== null) return batasGlobal; // diinput Owner, berlaku semua karyawan
  return p.batasDiskon; // bawaan per peran
}

export function perluPersetujuan(peran, nominal) {
  const batas = batasDiskon(peran);
  if (batas === null) return false;
  return Number(nominal || 0) > batas;
}
