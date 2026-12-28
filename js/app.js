// app.js — merakit semuanya: layar masuk, panel atas, navigasi
// bawah yang berubah sesuai peran, dan halaman kosong tiap menu.
//
// Menambah halaman: daftarkan menunya di roles.js, lalu tambahkan satu
// baris di peta `khusus` di bawah.

import { SHOWROOM, VERSI, MODE_UJI, MEREK } from "./config.js?v=5.2.1";
import { masuk, keluar, pantauSesi, bolehAkses, pesanTolak, sesi,
  ubahPasswordSendiri, mintaResetPassword, ubahEmailSendiri } from "./auth.js?v=5.2.1";
import { PERAN, batasDiskon, semuaMenu, menuBerlabel, boleh } from "./roles.js?v=5.2.1";
import { saatKoneksiBerubah, catat, dbase, doc, getDoc } from "./db.js?v=5.2.1";
import { daftar, mulaiRouter, pergiKe, saatDitolak, bersihkanRute }
  from "./router.js?v=5.2.1";
import { kabar, rupiah, aman, kunciHari, namaTampilan } from "./ui.js?v=5.2.1";
import { konfirmasi, tanya } from "./dialog.js?v=5.2.1";
import { muatLabelKustom } from "./label.js?v=5.2.1";
import { muatAksesKustom } from "./akses.js?v=5.2.1";
import { pasangTema } from "./tema.js?v=5.2.1";
import { muatBatasDiskon } from "./roles.js?v=5.2.1";
import { halamanInbox, pasangLencana } from "./notifikasi.js?v=5.2.1";
import { muatPerusahaan } from "./perusahaan.js?v=5.2.1";
import { halamanSegera } from "./segera.js?v=5.2.1";

// ── Muat-nanti (lazy) untuk halaman-halaman besar ────────────────
// Sebelumnya SEMUA modul halaman (spk.js, laporan.js, stok.js, dst
// — total ratusan KB) diimpor langsung di atas, jadi ke-download &
// dieksekusi SEMUA di awal, bahkan buat halaman yang mungkin tidak
// pernah dibuka pengguna itu. Sekarang tiap halaman baru diambil
// dari server PAS pertama kali dibuka (browser otomatis menyimpan
// cache-nya sendiri, jadi kunjungan berikutnya ke halaman yang sama
// tetap cepat) — aplikasi jadi jauh lebih ringan waktu pertama kali
// dibuka/masuk.
async function muatHalaman(modul, nama) {
  const m = await import(`./${modul}.js?v=5.2.1`);
  return m[nama];
}

const el = (id) => document.getElementById(id);

// ── Layar masuk ───────────────────────────────────────────────
function siapkanLayarMasuk() {
  el("nama-showroom").textContent = SHOWROOM.nama;
  el("versi").textContent = `v${VERSI}`;
  el("sisi-nama").textContent = SHOWROOM.nama;
  el("sisi-versi").textContent = `v${VERSI}`;
  document.querySelectorAll("[data-merek]").forEach((n) => {
    n.textContent = MEREK;
  });

  const tombol = el("tombol-masuk");
  const form = el("form-masuk");

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const email = el("email").value;
    const sandi = el("sandi").value;
    if (!email || !sandi) {
      kabar("Isi email dan kata sandi dulu.", "rem");
      return;
    }
    tombol.disabled = true;
    tombol.textContent = "Memeriksa…";
    try {
      await masuk(email, sandi);
      el("sandi").value = "";
    } catch (e) {
      kabar(pesanTolak(e), "rem");
    } finally {
      tombol.disabled = false;
      tombol.textContent = "Masuk";
    }
  });

  // Lupa password — dipakai SEBELUM login, jadi pakai email yang
  // sudah diketik di kotak Email (kalau ada) sebagai isian awal.
  // Pesannya SENGAJA sama persis mau emailnya terdaftar atau tidak
  // (tidak bilang "email tidak ditemukan") — supaya orang luar tidak
  // bisa dipakai untuk menebak-nebak email siapa saja yang terdaftar
  // di sistem ini.
  el("tombol-lupa-sandi").addEventListener("click", async () => {
    const isian = el("email").value.trim();
    const email = await tanya({
      judul: "Lupa Password",
      pesan: "Masukkan email akun Anda. Kalau email ini terdaftar, " +
             "link buat bikin password baru akan dikirim ke email itu.",
      petunjuk: "Email", nilai: isian,
    });
    if (email === null) return;
    try {
      await mintaResetPassword(email.trim());
    } catch { /* diabaikan dengan sengaja, lihat catatan di atas */ }
    kabar("Kalau email itu terdaftar, link reset password sudah " +
          "dikirim. Cek inbox (atau folder Spam) beberapa saat lagi.",
          "netral");
  });
}

// ── Panel atas ────────────────────────────────────────────────
function gambarJejak() {
  const aktif = document.querySelector(".nav-butir.aktif");
  if (aktif) {
    aktif.closest(".nav-grup-wadah")?.classList.remove("nav-grup--tutup");
  }
  const j = el("jejak");
  if (!j) return;
  if (!aktif) { j.innerHTML = ""; return; }
  const grup = aktif.dataset.grup || "";
  j.innerHTML =
    `<button type="button" class="jejak-modul" id="jejak-balik">${aman(grup)}</button>` +
    `<span class="jejak-pisah">›</span>` +
    `<span class="jejak-kini">${aman(aktif.dataset.nama || "")}</span>`;
  // Belum ada halaman ringkasan per grup, jadi "kembali" di sini
  // berarti membuka & menyorot kelompoknya di sidebar — cara
  // tercepat untuk pindah ke menu lain di grup yang sama.
  const tombolBalik = el("jejak-balik");
  if (tombolBalik) {
    tombolBalik.addEventListener("click", () => {
      const wadahGrup = [...document.querySelectorAll(".nav-grup-nama")]
        .find((x) => x.textContent === grup)?.closest(".nav-grup-wadah");
      if (!wadahGrup) return;
      wadahGrup.classList.remove("nav-grup--tutup");
      wadahGrup.scrollIntoView({ behavior: "smooth", block: "nearest" });
      el("aplikasi").classList.remove("aplikasi--tanpa-sisi");
      el("sisi").classList.add("sisi--buka");
      el("tirai").hidden = !layarSempit();
    });
  }
}

function gambarPanel(profil) {
  const p = PERAN[profil.peran];
  el("lampu-peran").className = `lampu lampu--${p.warna}`;
  el("label-peran").textContent = p.label;
  el("nama-pengguna").textContent = namaTampilan(profil.peran, profil.nama);
  el("inisial-akun").textContent = (profil.nama || p.label).trim().charAt(0).toUpperCase();
  el("penanda-uji").hidden = !MODE_UJI;

  // Cuma ditampilkan buat peran yang memang berurusan dengan SPK
  // (yang punya konsep diskon) — Owner sengaja dikecualikan juga
  // (label "diskon bebas" tidak memberi info apa-apa buatnya).
  // Peran lain (Kasir, Biro Jasa, dst) tidak ada urusan sama sekali
  // dengan diskon SPK, jadi baris ini tidak relevan buat mereka.
  const batas = batasDiskon(profil.peran);
  const batasEl = el("batas-diskon");
  const tampilkanBatas = batas !== null && boleh(profil.peran, "spk.buat");
  batasEl.hidden = !tampilkanBatas;
  batasEl.textContent = `Batas diskon ${rupiah(batas || 0)}`;
  // Batas diskon sudah tertulis di form SPK, jadi baris ini hanya
  // tampil saat masa uji.
  el("panel-baca").hidden = !MODE_UJI;
}

// ── Navigasi ──────────────────────────────────────────────────
// Ikon garis per kode menu (24x24). Menu tanpa ikon memakai titik.
const IKON = {
  "BRD-01": "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
  "DSH-01": "M4 20V10m6 10V4m6 16v-8m4 8H3",
  "IBX-01": "M4 13l2-8h12l2 8v6H4zm0 0h5a3 3 0 0 0 6 0h5",
  "IBX-02": "M5 4h14v16H5zM8 9h8M8 13h5",
  "SLS-01": "M6 3h9l4 4v14H6zM12 10v7m-3.5-3.5h7",
  "SLS-02": "M4 5h16M4 10h16M4 15h10M4 20h7",
  "INV-06": "M3 16a3 3 0 1 0 6 0 3 3 0 0 0-6 0m12 0a3 3 0 1 0 6 0 3 3 0 0 0-6 0M9 16h6l2-6h-4l-2 3H6m9-8h3l1 5",
  "INV-07": "M4 8h14l-4-4m6 12H6l4 4",
  "DOK-01": "M4 6h7l2 2h7v11H4zM8.5 13.5l2.5 2.5 4.5-4.5",
  "DOK-02": "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  "SYS-02": "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8m-6 9c0-4 3-6 6-6s6 2 6 6m1-9a3 3 0 1 0-1-5.8M18 14c2 .6 3 2.500 3 5",
  "SYS-11": "M5 12l5 5L20 7",
  "KAS-01": "M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zm0 0a2 2 0 0 1 2-2h10v2m0 6.500h.1",
  "RPT-01": "M5 3h10l4 4v14H5zM9 17v-4m3 4V9m3 8v-2",
  "INV-08": "M4 8l8-4 8 4v8l-8 4-8-4zm0 0l8 4 8-4m-8 4v8",
  "DOK-03": "M4 6h16v12H4zM4 10h16M8 15h3",
  "DOK-04": "M5 12a3.500 3.500 0 1 0 0-.1M8.500 12H21m-4 0v3.500M20.500 12v2.500",
  "PND-01": "M12 6c-2-2-5-2-8-2v14c3 0 6 0 8 2 2-2 5-2 8-2V4c-3 0-6 0-8 2zm0 0v14",
};
const ikon = (kode) => `<svg class="nav-ikon" viewBox="0 0 24 24" aria-hidden="true"><path d="${
  IKON[kode] || "M12 11.500a.5.5 0 1 0 0 1 .5.5 0 0 0 0-1"}"/></svg>`;

// Empat menu yang paling sering dipakai tiap peran, di bawah layar HP.
const MENU_BAWAH = {
  owner: ["BRD-01", "SLS-02", "DOK-01", "KAS-01"],
  admin: ["BRD-01", "SLS-01", "DOK-01", "KAS-01"],
  admin_stnk: ["BRD-01", "DOK-02", "DOK-01", "DOK-04"],
  sales: ["SLS-01", "SLS-02", "INV-06", "SYS-02"],
  biro_jasa: ["DOK-01", "IBX-01"],
  kasir: ["IBX-01"],
};
const LABEL_BAWAH = { "BRD-01": "Beranda", "SLS-01": "SPK baru", "SLS-02": "Riwayat", "DOK-01": "Dokumen", "DOK-02": "Faktur", "DOK-04": "Serahkan",
  "SYS-11": "Setujui", "INV-06": "Unit", "SYS-02": "Konsumen", "IBX-01": "Inbox", "KAS-01": "Kas" };

function gambarNavBawah(profil) {
  const semua = semuaMenu(profil.peran);
  const butir = (MENU_BAWAH[profil.peran] || []).map((k) => semua.find((m) => m.kode === k)).filter(Boolean);
  el("nav-bawah").innerHTML = butir.map((m) => `<a href="${m.rute}" data-rute="${m.rute}">
      ${ikon(m.kode)}<span>${LABEL_BAWAH[m.kode] || aman(m.label)}</span></a>`).join("") +
    `<button type="button" id="buka-sisi-bawah"><svg class="nav-ikon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 7h16M4 12h16M4 17h16"/></svg><span>Menu</span></button>`;
  el("buka-sisi-bawah").addEventListener("click", () => el("buka-sisi").click());
}

function tutupSisi() {
  el("sisi").classList.remove("sisi--buka");
  el("tirai").hidden = true;
}

function gambarNavigasi(profil) {
  const p = PERAN[profil.peran];
  const menu = menuBerlabel(profil.peran);
  // Tiap kelompok melipat. Yang berisi halaman aktif dibuka
  // sendiri; sisanya tertutup supaya sidebar tidak sesak saat
  // modulnya bertambah banyak.
  const rute = location.hash || p.beranda;
  el("nav").innerHTML = menu
    .map((g) => {
      const isiGrup = g.butir.some((m) => m.rute === rute);
      // Kelompok kerja harian selalu terbuka; Master Data & Sistem dilipat.
      const buka = isiGrup || !["MASTER DATA", "SISTEM"].includes(g.grup.toUpperCase());
      return `<div class="nav-grup-wadah ${buka ? "" : "nav-grup--tutup"}">
        <button class="nav-grup" type="button">
          <span class="nav-grup-nama">${aman(g.grup)}</span>
          <span class="nav-grup-panah">▾</span>
        </button>
        <div class="nav-butir-isi">
          ${g.butir.map((m) =>
            `<a class="nav-butir" data-rute="${m.rute}" href="${m.rute}"
                data-grup="${aman(g.grup)}" data-nama="${aman(m.label)}">
              ${ikon(m.kode)}
              <span class="nav-label">${aman(m.label)}</span>
            </a>`).join("")}
        </div>
      </div>`;
    })
    .join("");

  el("nav").querySelectorAll(".nav-grup").forEach((k) => {
    k.addEventListener("click", () => {
      k.closest(".nav-grup-wadah").classList.toggle("nav-grup--tutup");
    });
  });
  // Di layar HP sidebar berupa laci, jadi ditutup begitu menu dipilih.
  el("nav").querySelectorAll(".nav-butir")
    .forEach((a) => a.addEventListener("click", tutupSisi));
}

// ── Halaman ───────────────────────────────────────────────────
// Tahap 1 baru menyediakan kerangkanya. Tiap tahap berikutnya
// menambah file sendiri dan mendaftarkan halamannya di sini,
// tanpa mengubah apa pun yang sudah jalan.

// ── Tab (panel yang dibuka tetap ada, bisa pindah-pindah) ──────
// Setiap kali sebuah menu dibuka, ditambahkan sebagai tab kalau
// belum ada. Menutup tab tidak menghapus datanya di server, cuma
// menyembunyikan panelnya — buka lagi dari sidebar kalau perlu.
let tabTerbuka = [];

function gambarTabBar() {
  const bar = el("tab-bar");
  if (!bar) return;
  const rute = location.hash;
  if (tabTerbuka.length <= 1) { bar.innerHTML = ""; bar.hidden = true; return; }
  bar.hidden = false;
  bar.innerHTML = tabTerbuka.map((t) => `
    <button type="button" class="tab ${t.rute === rute ? "tab--aktif" : ""}"
            data-rute="${aman(t.rute)}">
      <span class="tab-label">${aman(t.nama)}</span>
      <span class="tab-tutup" data-tutup="${aman(t.rute)}" title="Tutup">×</span>
    </button>`).join("");
  bar.querySelectorAll(".tab").forEach((b) => {
    b.addEventListener("click", (e) => {
      if (e.target.closest("[data-tutup]")) return;
      pergiKe(b.dataset.rute);
    });
  });
  bar.querySelectorAll("[data-tutup]").forEach((x) => {
    x.addEventListener("click", (e) => {
      e.stopPropagation();
      tutupTab(x.dataset.tutup);
    });
  });
}

function bukaTab(m) {
  if (!tabTerbuka.some((t) => t.rute === m.rute)) {
    tabTerbuka.push({ rute: m.rute, nama: m.label });
  }
  gambarTabBar();
}

function tutupTab(rute) {
  const idx = tabTerbuka.findIndex((t) => t.rute === rute);
  if (idx === -1) return;
  const sedangAktif = location.hash === rute;
  tabTerbuka.splice(idx, 1);
  if (sedangAktif && tabTerbuka.length) {
    // Pindah ke tab tetangga, bukan langsung ke beranda — supaya
    // urutan kerja yang lagi dibuka tidak tiba-tiba lompat jauh.
    const tujuan = tabTerbuka[Math.max(0, idx - 1)];
    pergiKe(tujuan.rute);
  } else {
    gambarTabBar();
  }
}

function daftarkanHalaman(profil) {
  bersihkanRute();
  tabTerbuka = [];
  const p = PERAN[profil.peran];

  // Layar yang sudah dibangun. Sisanya otomatis memakai layar
  // sementara dengan kode dan judul dari daftar menu, jadi susunan
  // modulnya sudah bisa ditelusuri sejak sekarang.
  const khusus = {
    "#/stok": async (w) => (await muatHalaman("stok", "halamanStok"))(w),
    "#/katalog": async (w) => (await muatHalaman("tipe", "halamanTipe"))(w, true),
    "#/kelola": async (w) => (await muatHalaman("tipe", "halamanTipe"))(w, false),
    "#/referensi": async (w) => (await muatHalaman("referensi", "halamanReferensi"))(w),
    "#/pengguna": async (w) => (await muatHalaman("pengaturan", "halamanPengguna"))(w),
    "#/pelanggan": async (w) => (await muatHalaman("pelanggan", "halamanPelanggan"))(w),
    "#/leasing": async (w) => (await muatHalaman("leasing", "halamanLeasing"))(w),
    "#/rekening": async (w) => (await muatHalaman("rekening", "halamanRekening"))(w),
    "#/spk": async (w) => (await muatHalaman("spk", "halamanSpk"))(w),
    "#/laporan": async (w) => (await muatHalaman("laporan", "halamanLaporan"))(w),
    "#/akses": async (w) => (await muatHalaman("akses", "halamanAkses"))(w, PERAN),
    "#/log": async (w) => (await muatHalaman("log", "halamanLog"))(w),
    "#/persetujuan": async (w) => (await muatHalaman("persetujuan", "halamanPersetujuan"))(w),
    "#/agen": async (w) => (await muatHalaman("agen", "halamanAgen"))(w),
    "#/biro": async (w) => (await muatHalaman("biro", "halamanBiro"))(w),
    "#/supplier": async (w) => (await muatHalaman("supplier", "halamanSupplier"))(w),
    "#/channel": async (w) => (await muatHalaman("channel", "halamanChannel"))(w),
    "#/transfer": async (w) => (await muatHalaman("transfer", "halamanTransfer"))(w),
    "#/dashboard": async (w) => (await muatHalaman("dashboard", "halamanDashboard"))(w),
    "#/tentang": async (w) => (await muatHalaman("tentang", "halamanTentang"))(w),
    "#/dokumen": async (w) => (await muatHalaman("dokumen", "halamanDokumen"))(w),
    "#/perusahaan": async (w) => (await muatHalaman("perusahaan", "halamanPerusahaan"))(w),
    "#/beranda": async (w) => (await muatHalaman("beranda", "halamanBeranda"))(w),
    "#/penyerahan": async (w) => (await muatHalaman("dokumen", "halamanPenyerahan"))(w),
    "#/kas": async (w) => (await muatHalaman("kas", "halamanKas"))(w),
    "#/laporan-bulanan": async (w) => (await muatHalaman("bulanan", "halamanBulanan"))(w),
    "#/stok-harga": async (w) => (await muatHalaman("stokharga", "halamanStokHarga"))(w),
    "#/biaya-biro": async (w) => (await muatHalaman("biayabiro", "halamanBiayaBiro"))(w),
    "#/panduan": async (w) => (await muatHalaman("panduan", "halamanPanduan"))(w),
    "#/faktur": async (w) => (await muatHalaman("faktur", "halamanFaktur"))(w),
    "#/inbox": (w) => halamanInbox(w),
    "#/pengajuan-saya": async (w) => (await muatHalaman("persetujuan", "halamanPengajuanSaya"))(w),
  };

  semuaMenu(profil.peran).forEach((m) => {
    daftar(m.rute, () => true, () => {
      bukaTab(m);
      const w = el("konten");
      if (khusus[m.rute]) {
        w.innerHTML = `<p class="hampa">Memuat…</p>`;
        khusus[m.rute](w).catch((e) =>
          kabar("Gagal memuat layar: " + e.message, "rem"));
        return;
      }
      halamanSegera(w, { kode: m.kode || "—", judul: m.label });
    });
  });

  // Inbox didaftarkan TERPISAH, tanpa syarat menu/Panel Akses apa
  // pun — supaya tombol lonceng selalu berfungsi buat siapa saja
  // yang login, tidak peduli menunya dikustomisasi seperti apa.
  daftar("#/inbox", () => true, () => {
    bukaTab({ label: "Inbox", rute: "#/inbox", kode: "IBX-01" });
    const w = el("konten");
    w.innerHTML = `<p class="hampa">Memuat…</p>`;
    halamanInbox(w).catch((e) =>
      kabar("Gagal memuat layar: " + e.message, "rem"));
  });

  saatDitolak(() => {
    kabar("Halaman itu bukan bagian dari akses Anda.", "rem");
    pergiKe(p.beranda);
  });
}

// ── Status koneksi ────────────────────────────────────────────
saatKoneksiBerubah((daring) => {
  const t = el("status-koneksi");
  if (!t) return;
  t.hidden = daring;
});

// ── Jaring pengaman ──────────────────────────────────────────
// Kalau ada error JS yang tidak tertangkap di mana pun (bug yang
// belum ketahuan), setidaknya ada notifikasi jelas — bukan layar
// putih diam-diam tanpa penjelasan apa pun.
window.addEventListener("error", (e) => {
  kabar("Terjadi kesalahan tak terduga: " + (e.message || "tidak diketahui") +
        ". Coba muat ulang halaman kalau tampilan terasa aneh.", "rem");
});
window.addEventListener("unhandledrejection", (e) => {
  const pesan = e.reason?.message || String(e.reason || "tidak diketahui");
  kabar("Terjadi kesalahan tak terduga: " + pesan +
        ". Coba muat ulang halaman kalau tampilan terasa aneh.", "rem");
});

// ── Halaman verifikasi publik ─────────────────────────────────
// Dibuka lewat QR di kuitansi (#/cek/{kode}), TANPA perlu login —
// siapa saja yang scan QR-nya (termasuk konsumen) harus bisa lihat
// ini. Datanya sengaja dibatasi ke koleksi kuitansi_publik yang
// cuma berisi info tidak sensitif (bukan NIK/alamat/dsb), ditulis
// sekali saat kuitansi dicetak (lihat cetak.js).
function cekPublik() {
  const h = location.hash || "";
  if (!h.startsWith("#/cek/")) {
    const p = el("publik");
    // Baru meninggalkan halaman verifikasi: muat ulang supaya aplikasi
    // (atau layar masuk) disiapkan dari awal.
    if (p && !p.hidden) location.reload();
    return false;
  }
  el("layar-masuk").hidden = true;
  el("aplikasi").hidden = true;
  const publikEl = el("publik");
  publikEl.hidden = false;
  const kode = decodeURIComponent(h.slice(6));
  publikEl.innerHTML = `<div class="cek">
    <p class="hampa">Memeriksa keabsahan kuitansi…</p></div>`;
  muatVerifikasiKuitansi(kode, publikEl);
  return true;
}

async function muatVerifikasiKuitansi(kode, publikEl) {
  if (!kode) {
    publikEl.innerHTML = `<div class="cek cek--gagal">
      <h1>Kode Tidak Ada</h1>
      <p>Tautan ini tidak menyertakan kode kuitansi. Coba scan lagi QR
        code-nya langsung dari kuitansi fisiknya.</p>
      <p class="cek-kaki">${aman(SHOWROOM.nama)}</p>
    </div>`;
    return;
  }
  try {
    const snap = await getDoc(doc(dbase, "kuitansi_publik", kode));
    if (!snap.exists()) {
      publikEl.innerHTML = `<div class="cek cek--gagal">
        <h1>Tidak Ditemukan</h1>
        <p class="cek-nomor">${aman(kode)}</p>
        <p>Kuitansi dengan kode ini tidak ada di sistem kami. Kalau Anda
          scan dari kertas fisik, kemungkinan kodenya rusak/salah ketik.</p>
        <p class="cek-kaki">${aman(SHOWROOM.nama)}</p>
      </div>`;
      return;
    }
    const d = snap.data();
    publikEl.innerHTML = `<div class="cek cek--sah">
      <div class="cek-centang" aria-hidden="true">✓</div>
      <h1>Kuitansi Sah</h1>
      <p class="cek-nomor">${aman(d.kuitansiNo)}</p>
      <dl class="rinci">
        <div><dt>Showroom</dt><dd>${aman(d.showroomNama)}</dd></div>
        <div><dt>Tanggal</dt><dd>${aman(d.tanggal)}</dd></div>
        <div><dt>Nama Pembeli</dt><dd>${aman(d.namaPembeli || "-")}</dd></div>
        <div><dt>Unit</dt><dd>${aman(d.tipeNama)} · ${aman(d.warna)}</dd></div>
        <div><dt>Jumlah dibayar</dt><dd>${rupiah(d.jumlahBayar)}</dd></div>
        <div><dt>Cara bayar</dt><dd>${aman((d.caraBayar || []).join(" + ") || "-")}</dd></div>
        <div><dt>Keterangan</dt><dd>${aman(d.keterangan || "-")}</dd></div>
        <div><dt>No. SPK</dt><dd class="mono">${aman(d.spkNo)}</dd></div>
      </dl>
      <p class="cek-kaki">Dokumen ini tercatat resmi di sistem
        ${aman(SHOWROOM.nama)} pada tanggal di atas.</p>
    </div>`;
  } catch (err) {
    publikEl.innerHTML = `<div class="cek cek--gagal">
      <h1>Gagal Memeriksa</h1>
      <p>${aman(err.message)}</p>
    </div>`;
  }
}
window.addEventListener("hashchange", () => {
  cekPublik();
  setTimeout(gambarJejak, 0);
});

// ── Jalan ─────────────────────────────────────────────────────
siapkanLayarMasuk();

// ── Tampilkan / sembunyikan panel menu kiri ─────────────────────
// Layar sempit (HP): tetap laci geser seperti sebelumnya.
// Layar lebar: panel kiri disembunyikan/ditampilkan, dan pilihannya
// diingat di browser ini (localStorage) untuk kunjungan berikutnya.
const KUNCI_SISI = "amu.sembunyikanSisi";
const layarSempit = () => window.matchMedia("(max-width: 820px)").matches;
function aturSisiDesktop(sembunyi) {
  el("aplikasi").classList.toggle("aplikasi--tanpa-sisi", sembunyi);
  try { localStorage.setItem(KUNCI_SISI, sembunyi ? "1" : "0"); } catch { /* abaikan */ }
}
try {
  if (localStorage.getItem(KUNCI_SISI) === "1") el("aplikasi").classList.add("aplikasi--tanpa-sisi");
} catch { /* abaikan */ }

el("buka-sisi").addEventListener("click", () => {
  if (!layarSempit()) {
    aturSisiDesktop(!el("aplikasi").classList.contains("aplikasi--tanpa-sisi"));
    return;
  }
  const sisi = el("sisi");
  const buka = sisi.classList.toggle("sisi--buka");
  el("tirai").hidden = !buka;
});
el("tirai").addEventListener("click", tutupSisi);

el("tombol-keluar").addEventListener("click", async () => {
  const jadi = await konfirmasi({
    judul: "Keluar dari sistem",
    pesan: "Anda akan keluar dari akun ini. Pekerjaan yang belum " +
           "tersimpan bisa hilang.",
    oke: "Keluar",
    batal: "Tetap di sini",
    // Bukan tombol--bahaya (merah) — keluar bukan aksi destruktif
    // seperti hapus data, jadi tetap pakai warna biru khas aplikasi.
  });
  if (!jadi) return;
  await keluar();
  kabar("Anda sudah keluar.", "info");
});

el("tombol-inbox").addEventListener("click", () => pergiKe("#/inbox"));

// Menu akun menutup sendiri setelah dipilih atau saat klik di luar.
document.addEventListener("click", (e) => {
  const m = el("menu-akun");
  if (m.open && !e.target.closest("summary")) m.open = false;
});

// Ganti sandi sendiri — dibuka siapa saja yang login, tidak
// bergantung menu/peran (kayak Inbox). Tiga langkah pakai dialog
// tanya() berurutan (sandi lama → sandi baru → konfirmasi), supaya
// tidak perlu bikin komponen dialog baru cuma buat ini.
el("tombol-sandi").addEventListener("click", async () => {
  const lama = await tanya({
    judul: "Ubah Password",
    pesan: "Masukkan password Anda saat ini untuk konfirmasi.",
    petunjuk: "Password saat ini", tipeIsian: "password",
  });
  if (lama === null) return;

  const baru = await tanya({
    judul: "Password Baru",
    pesan: "Masukkan password baru (minimal 6 karakter).",
    petunjuk: "Password baru", tipeIsian: "password",
  });
  if (baru === null) return;
  if (baru.length < 6) {
    kabar("Password baru minimal 6 karakter.", "rem");
    return;
  }

  const ulang = await tanya({
    judul: "Konfirmasi Password Baru",
    pesan: "Ketik ulang password baru tadi, supaya tidak salah ketik.",
    petunjuk: "Ulangi password baru", tipeIsian: "password",
  });
  if (ulang === null) return;
  if (ulang !== baru) {
    kabar("Konfirmasi password tidak cocok dengan password baru.", "rem");
    return;
  }

  try {
    await ubahPasswordSendiri(lama, baru);
    kabar("Password berhasil diubah.", "netral");
  } catch (err) {
    const salahSandiLama = ["auth/wrong-password", "auth/invalid-credential"]
      .includes(err.code);
    kabar(salahSandiLama ? "Password saat ini yang Anda masukkan salah."
      : "Gagal mengubah password: " + err.message, "rem");
  }
});

// Ganti email login sendiri — sama pola-nya dengan Ubah Sandi (dialog
// berurutan, tidak perlu komponen baru). Berlaku buat siapa saja
// yang login, termasuk Biro Jasa yang mau perbaiki salah ketik email
// sendiri tanpa perlu minta tolong Owner.
el("tombol-email").addEventListener("click", async () => {
  const password = await tanya({
    judul: "Ubah Email",
    pesan: "Masukkan password Anda saat ini untuk konfirmasi.",
    petunjuk: "Password saat ini", tipeIsian: "password",
  });
  if (password === null) return;

  const emailBaru = await tanya({
    judul: "Email Baru",
    pesan: `Email login saat ini: ${sesi ? sesi.email || "-" : "-"}. ` +
           `Masukkan email baru.`,
    petunjuk: "Email baru",
  });
  if (emailBaru === null) return;
  if (!emailBaru.includes("@") || !emailBaru.includes(".")) {
    kabar("Format email tidak valid.", "rem");
    return;
  }

  const lanjut = await konfirmasi({
    judul: "Konfirmasi Ubah Email",
    pesan: `Email login akan diubah ke ${emailBaru.trim()}. Ingat baik-baik ` +
           `email baru ini — dipakai untuk masuk berikutnya.`,
    oke: "Ubah Email",
  });
  if (!lanjut) return;

  try {
    await ubahEmailSendiri(password, emailBaru);
    kabar("Email berhasil diubah. Gunakan email baru untuk masuk berikutnya.", "netral");
  } catch (err) {
    kabar(pesanTolak(err), "rem");
  }
});

function selesaiMemuat() {
  const m = el("muat");
  if (!m || m.classList.contains("muat--pergi")) return;
  m.classList.add("muat--pergi");
  setTimeout(() => (m.hidden = true), 320);
}

// Firebase memanggil ulang callback "sudah masuk" ini tiap kali
// token disegarkan (bukan cuma sekali di awal) — termasuk saat
// penyegarannya BERHASIL. Tanpa penjagaan ini, tiap kali itu
// terjadi seluruh tampilan digambar ulang dari nol: tab yang
// sedang dibuka hilang, menu ke-reset. uidSesiAktif dipakai supaya
// render penuh cuma terjadi sekali per orang yang login, sisanya
// (penyegaran token untuk orang yang sama) diabaikan saja.
let uidSesiAktif = null;

// ── Auto-logout kalau tidak ada aktivitas ────────────────────────
// 1 jam tanpa interaksi (klik, ketik, scroll, sentuh) → otomatis
// keluar, supaya HP yang lupa di-logout tidak jadi celah keamanan
// kalau ditinggal di meja/berpindah tangan. Ada peringatan 2 menit
// sebelumnya, supaya tidak tiba-tiba keluar sendiri saat lagi
// benar-benar dipakai tapi kebetulan tangan berhenti sebentar
// (mis. lagi baca/mikir isi form panjang).
const BATAS_IDLE_MS = 60 * 60 * 1000;
const PERINGATAN_SEBELUM_MS = 2 * 60 * 1000; // 2 menit sebelum logout
let timerIdle = null;
let timerPeringatan = null;
let sudahPeringatanKaliIni = false;

function resetTimerIdle() {
  if (!timerIdle) return; // belum login / sudah logout, tidak perlu jalan
  clearTimeout(timerIdle);
  clearTimeout(timerPeringatan);
  sudahPeringatanKaliIni = false;
  timerPeringatan = setTimeout(() => {
    if (sudahPeringatanKaliIni) return;
    sudahPeringatanKaliIni = true;
    kabar("Tidak ada aktivitas — akan keluar otomatis dalam 2 menit " +
      "kalau tidak ada gerakan lagi.", "rem");
  }, BATAS_IDLE_MS - PERINGATAN_SEBELUM_MS);
  timerIdle = setTimeout(async () => {
    await keluar();
    kabar("Anda keluar otomatis karena tidak ada aktivitas selama 1 jam.", "rem");
  }, BATAS_IDLE_MS);
}

["click", "keydown", "touchstart", "scroll", "mousemove"].forEach((ev) =>
  document.addEventListener(ev, resetTimerIdle, { passive: true }));

function mulaiTimerIdle() {
  timerIdle = setTimeout(() => {}, 0); // tanda "aktif", nilai aslinya diisi resetTimerIdle
  resetTimerIdle();
}
function hentikanTimerIdle() {
  clearTimeout(timerIdle);
  clearTimeout(timerPeringatan);
  timerIdle = null;
}

pasangTema();
pantauSesi(
  async (profil) => {
    selesaiMemuat();
    if (cekPublik()) return;
    if (uidSesiAktif === profil.uid) return; // cuma token disegarkan, bukan login baru
    uidSesiAktif = profil.uid;

    el("layar-masuk").hidden = true;
    el("aplikasi").hidden = false;
    await muatLabelKustom(); // sekali per sesi, biar sidebar langsung benar
    await muatAksesKustom(); // sekali per sesi, biar sidebar ikuti Panel Akses
    await muatPerusahaan(); // alamat & telepon untuk kop cetakan
    if (profil.peran === "owner") {
      // Sekali jalan: pindahkan biaya internal tipe motor (data sebelum
      // v4.1) ke tempat yang hanya bisa dibaca Superadmin.
      muatHalaman("tipe", "pindahkanBiayaTipe").then((f) => f()).catch(() => {});
    }
    await muatBatasDiskon(); // batas diskon menyeluruh yang diinput Owner
    pasangLencana(el("lencana-notif"));
    gambarPanel(profil);
    gambarNavigasi(profil);
    gambarNavBawah(profil);
    daftarkanHalaman(profil);
    if (!location.hash) location.hash = PERAN[profil.peran].beranda;
    mulaiRouter();
    gambarJejak();
    mulaiTimerIdle();
    kabar(`Selamat datang, ${namaTampilan(profil.peran, profil.nama)}.`, "netral");
  },
  () => {
    selesaiMemuat();
    if (cekPublik()) return;
    uidSesiAktif = null;
    hentikanTimerIdle();
    el("aplikasi").hidden = true;
    el("layar-masuk").hidden = false;
    el("konten").innerHTML = "";
    el("nav").innerHTML = "";
  }
);
