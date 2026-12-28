// beranda.js — "Tugas Hari Ini" untuk Owner & Admin: apa saja yang
// menunggu dikerjakan, langsung ke tempat mengerjakannya.

import { dbase, collection, getDocs, query, where } from "./db.js?v=5.2.1";
import { sesi, bolehAkses } from "./auth.js?v=5.2.1";
import { KAS_MULAI, muatAkun } from "./kasdata.js?v=5.2.1";
import { statusBiaya } from "./biayabiro.js?v=5.2.1";
import { semuaMenu } from "./roles.js?v=5.2.1";
import { SHOWROOM } from "./config.js?v=5.2.1";
import { aturSaringStok } from "./stok.js?v=5.2.1";
import { aman, tanggal, rupiah, keTanggal, kunciHari } from "./ui.js?v=5.2.1";
import { sudahLunas, hargaEfektif, hitungTotalDibayar } from "./cetak.js?v=5.2.1";
import { muatDaftarDokumen, tahapAdmin, aturTahapAwal } from "./dokumen.js?v=5.2.1";

export async function halamanBeranda(wadah) {
  const owner = sesi.peran === "owner";
  wadah.innerHTML = `<section class="lembar">
    <div class="lembar-atas"><h2 class="judul">Tugas hari ini</h2>
      ${bolehAkses("spk.buat") ? `<a class="tombol tombol--isi" href="#/spk">SPK baru</a>` : ""}</div>
    <div id="b-isi"><p class="hampa">Memuat…</p></div></section>`;
  const el = wadah.querySelector("#b-isi");
  let baris, menunggu = 0, tanpaModal = 0, saldoKosong = 0, belumHitung = 0;
  try {
    baris = await muatDaftarDokumen();
    if (owner) {
      menunggu = (await getDocs(query(collection(dbase, "pengajuan"), where("status", "==", "menunggu")))).size;
      tanpaModal = (await getDocs(query(collection(dbase, "units"), where("modalTerisi", "==", false)))).size;
    }
    // Buku kas belum di-Publish aturannya tidak boleh menggagalkan beranda.
    if (bolehAkses("kas.input")) {
      try {
        const [akun, awal] = await Promise.all([muatAkun(), getDocs(collection(dbase, "kas_saldo"))]);
        const ada = new Set(awal.docs.map((d) => d.id));
        saldoKosong = akun.filter((a) => !ada.has(a.id)).length;
        if (kunciHari() >= KAS_MULAI && !saldoKosong) {
          belumHitung = (await getDocs(query(collection(dbase, "kas_tutup"), where("tanggal", "==", kunciHari())))).empty ? 1 : 0;
        }
      } catch { /* dilewati */ }
    }
  } catch (err) {
    el.innerHTML = `<div class="hampa"><p><b>Data gagal dimuat.</b></p><p>${aman(err.message)}</p></div>`;
    return;
  }
  const aktif = baris.filter((x) => x.t.status !== "batal");
  const n = (k) => baris.filter((x) => tahapAdmin(x).has(k)).length;
  const siapNyata = aktif.filter((x) => x.t.unitId && tahapAdmin(x).has("siap"));
  const belumFaktur = siapNyata.filter((x) => !x.dok.fakturDiajukanPada && !x.dok.fakturDiterimaPada).length;
  const tungguFaktur = siapNyata.filter((x) => x.dok.fakturDiajukanPada && !x.dok.fakturDiterimaPada).length;
  const hari = (v) => (Date.now() - (keTanggal(v)?.getTime() || Date.now())) / 864e5;
  const lamaDiBiro = aktif.filter((x) => tahapAdmin(x).has("biro") && hari(x.dok.berkasDikonfirmasiPada) > 30).length;
  const belumKuitansi = aktif.filter((x) => !x.t.kuitansiTercetak);
  const piutang = aktif.filter((x) => x.t.kuitansiTercetak && !sudahLunas(x.t));
  const indent = aktif.filter((x) => !x.t.unitId).length;

  // [jumlah, tugas, keterangan, rute, tahap]
  const ruteSaya = new Set(semuaMenu(sesi.peran).map((m) => m.rute));
  const tugas = [
    owner && [menunggu, "Putuskan pengajuan", "Diskon, cashback, atau perubahan data dari karyawan", "#/persetujuan"],
    owner && [SHOWROOM.alamat && SHOWROOM.telepon ? 0 : 1, "Lengkapi profil perusahaan", "Alamat dan telepon belum ada di kop dokumen cetak", "#/perusahaan"],
    owner && [tanpaModal, "Isi harga modal unit", "Unit baru dari Admin, profitnya belum bisa dihitung", "#/stok", "tanpamodal"],
    [n("terima"), "Setujui dokumen dari Biro Jasa", "STNK, plat, atau BPKB sudah diserahkan biro", "#/dokumen", "terima"],
    [n("konsumen"), "Serahkan dokumen ke konsumen", "Dokumen sudah di Admin. BPKB cash menunggu lunas", "#/penyerahan", "konsumen"],
    [n("leasing"), "Serahkan BPKB ke leasing", "BPKB penjualan kredit sudah di Admin", "#/dokumen", "leasing"],
    [n("batal"), "Tarik berkas SPK batal", "SPK dibatalkan, dokumennya masih beredar", "#/dokumen", "batal"],
    bolehAkses("motor.serah") && [n("motor"), "Serahkan motor ke konsumen", "Kuitansi sudah terbit, BAST motor belum", "#/penyerahan", "motor"],
    [saldoKosong, "Isi saldo awal buku kas", `Per ${tanggal(KAS_MULAI)}, untuk kas tunai dan tiap rekening`, "#/kas"],
    [belumHitung, "Hitung kas tunai hari ini", "Cocokkan uang di laci dengan buku kas", "#/kas"],
    bolehAkses("cetak.dokumen") && [belumFaktur, "Ajukan faktur", "Unit sudah ada, faktur belum diajukan", "#/faktur"],
    bolehAkses("cetak.dokumen")
      ? [tungguFaktur, "Catat faktur yang sudah masuk", "Faktur sudah diajukan, belum dicatat masuk", "#/faktur"]
      : [belumFaktur + tungguFaktur, "Catat faktur yang sudah masuk", "SPK yang fakturnya belum dicatat masuk", "#/faktur"],
    [siapNyata.length - belumFaktur - tungguFaktur, "Serahkan berkas ke Biro Jasa", "Faktur sudah diterima, berkas masih di Admin", "#/dokumen", "siap"],
    [lamaDiBiro, "Tanyakan progres ke Biro Jasa", "Berkas sudah lebih dari 30 hari di biro", "#/dokumen", "biro"],
    bolehAkses("biro.bayar") && [aktif.filter((x) => statusBiaya(x.dok) === "belum").length, "Bayar biaya Biro Jasa", "Biayanya sudah diisi, belum dibayar", "#/biaya-biro"],
    [belumKuitansi.length, "Cetak kuitansi DP", "SPK baru yang uang mukanya belum dibuatkan kuitansi", "#/laporan"],
    // Hanya tugas yang menunya memang dimiliki peran ini.
  ].filter((x) => x && ruteSaya.has(x[3]));
  const ada = tugas.filter((x) => x[0] > 0);
  const nilaiPiutang = piutang.reduce((s, x) => s + Math.max(hargaEfektif(x.t) - hitungTotalDibayar(x.t), 0), 0);

  el.innerHTML = `
    ${ada.length ? `<ul class="tugas">${ada.map(([j, judul, ket, rute, tahap]) => `<li>
      <a href="${rute}" ${tahap ? `data-tahap="${tahap}"` : ""}><b>${j}</b>
        <span><strong>${judul}</strong><small>${ket}</small></span><i aria-hidden="true">›</i></a></li>`).join("")}</ul>`
      : `<div class="hampa"><p>Tidak ada yang menunggu dikerjakan.</p></div>`}
    <div class="angka-baris">
      ${bolehAkses("spk.lihat") ? `<div><span>Sisa tagihan konsumen &amp; leasing</span><b>${rupiah(nilaiPiutang)}</b><small>${piutang.length} SPK belum lunas</small></div>` : `<div><span>Menunggu faktur masuk</span><b>${belumFaktur + tungguFaktur}</b><small>SPK</small></div>`}
      <div><span>Sedang diurus Biro Jasa</span><b>${n("biro")}</b><small>SPK</small></div>
      <div><span>Menunggu unit (Indent)</span><b>${indent}</b><small>SPK</small></div>
    </div>
    ${bolehAkses("spk.lihat") ? `<h3 class="judul judul--kecil">SPK terbaru</h3>` : ""}
    ${!bolehAkses("spk.lihat") ? "" : aktif.length ? `<div class="daftar-ringkas">${aktif.slice(0, 6).map(({ t }) => `<div>
      <b>${aman(t.pembeli?.nama || "-")}</b><span>${aman(t.tipeNama)} · ${aman(t.warna || "")}</span>
      <span class="mono">${aman(t.spkNo)}</span><span>${tanggal(t.dibuatPada)}</span>
      <span class="tanda ${sudahLunas(t) ? "tanda--ready" : "tanda--booked"}">${sudahLunas(t) ? "Lunas"
        : t.kuitansiTercetak ? "DP" : "Belum ada kuitansi"}</span></div>`).join("")}</div>`
      : `<p class="petunjuk">Belum ada SPK.</p>`}`;
  el.querySelectorAll("[data-tahap]").forEach((a) =>
    a.addEventListener("click", () => (a.dataset.tahap === "tanpamodal" ? aturSaringStok("tanpamodal") : aturTahapAwal(a.dataset.tahap))));
}
