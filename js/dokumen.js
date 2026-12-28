// dokumen.js — halaman "Biro Jasa & Dokumen".
//
// Satu halaman untuk seluruh perjalanan dokumen: berkas ke Biro Jasa,
// STNK / plat / BPKB kembali ke Admin, lalu ke konsumen atau leasing.
// Setiap tahap punya satu tombol utama; setiap serah terima cukup
// centang lalu setuju, dan BAST terbit otomatis (lihat serah.js).

import {
  dbase, collection, doc, getDoc, getDocs, query, where, orderBy, limit, writeBatch,
} from "./db.js?v=5.2.1";
import { sesi, bolehAkses } from "./auth.js?v=5.2.1";
import { aman, tanggal, kabar, kunciHari, keTanggal, pasangHurufBesar } from "./ui.js?v=5.2.1";
import { tanya, konfirmasi } from "./dialog.js?v=5.2.1";
import { bukaPanel } from "./panel.js?v=5.2.1";
import { muatBiro, biroAktif, biroDari } from "./biro.js?v=5.2.1";
import { muatLeasing, leasingDari } from "./leasing.js?v=5.2.1";
import { sudahLunas } from "./cetak.js?v=5.2.1";
import { muatRiwayatDokumen, htmlRiwayatDokumen } from "./log.js?v=5.2.1";
import { JENIS, BERKAS, ARAH, STATUS_BAST, PERLENGKAPAN, namaDokumen, tampilBast } from "./bast.js?v=5.2.1";
import {
  DI_BIRO, BERKAS_DI_ADMIN, identitas, dokumenBaru, isKredit, serahkanBerkas, serahkanDokumen,
  terimaBast, batalkanBast, keluarkanDokumen, tarikBerkas, kembalikanKeBiro, simpanProgres,
  serahkanMotor, tandaiMotorLama,
} from "./serah.js?v=5.2.1";

const st = (dok, k) => dok[`${k}Status`] || "belum";
const PER_HALAMAN = 60;
const BATAS_HARI_BIRO = 30; // lewat dari ini umur berkas ditandai merah

// ── Posisi dokumen (teks + warna penanda) ───────────────────────
function posisiBerkas(dok) {
  return {
    belum_diserahkan: ["Di Admin", "kosong"], ditolak: ["Ditolak biro", "masalah"],
    ditarik_kembali: ["Ditarik", "masalah"], diserahkan: ["Menunggu biro", "jalan"],
    dikonfirmasi: ["Di biro", "biro"],
  }[dok.berkasStatus] || ["Di Admin", "kosong"];
}
function posisiDokumen(dok, k) {
  const s = st(dok, k);
  if (s === "keluar") return [dok[`${k}KeluarKe`] === "leasing" ? "Di leasing" : "Di konsumen", "akhir"];
  return {
    belum: ["Belum", "kosong"], diproses: ["Diproses", "biro"], selesai: ["Jadi, di biro", "biro"],
    diserahkan: ["Menunggu admin", "jalan"], dikonfirmasi: ["Di Admin", "admin"],
  }[s] || ["Belum", "kosong"];
}

function hariDiBiro(dok) {
  const d = keTanggal(dok.berkasDikonfirmasiPada);
  if (!d || dok.berkasStatus !== "dikonfirmasi") return null;
  if (!JENIS.some(([k]) => DI_BIRO.includes(st(dok, k)))) return null;
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / 864e5));
}

// ── Tahap ───────────────────────────────────────────────────────
// Satu SPK bisa berada di beberapa tahap sekaligus: STNK sudah siap ke
// konsumen sementara BPKB masih di biro.
export function tahapAdmin({ t, dok }) {
  const h = new Set();
  const s = JENIS.map(([k]) => st(dok, k));
  if (t?.status === "batal") {
    if (["diserahkan", "dikonfirmasi"].includes(dok.berkasStatus) || s.includes("diserahkan") ||
        s.includes("dikonfirmasi")) h.add("batal");
    if (s.includes("diserahkan")) h.add("terima"); // BAST-nya tetap harus dituntaskan
    return h;
  }
  if (t?.unitId && t.kuitansiTercetak && dok.motorStatus !== "keluar") h.add("motor");
  const belumJadi = s.some((x) => DI_BIRO.includes(x));
  if (BERKAS_DI_ADMIN.includes(dok.berkasStatus)) { if (belumJadi) h.add("siap"); }
  else if (belumJadi) h.add("biro");
  if (s.includes("diserahkan")) h.add("terima");
  if (st(dok, "stnk") === "dikonfirmasi" || st(dok, "plat") === "dikonfirmasi" ||
      (st(dok, "bpkb") === "dikonfirmasi" && !dok.kredit)) h.add("konsumen");
  if (st(dok, "bpkb") === "dikonfirmasi" && dok.kredit) h.add("leasing");
  if (s.every((x) => x === "keluar")) h.add("selesai");
  return h;
}
// Yang boleh diserahkan ke konsumen saat ini.
function dokumenKonsumen({ t, dok }) {
  return JENIS.filter(([k]) => st(dok, k) === "dikonfirmasi" &&
    (k !== "bpkb" || (!isKredit(t) && !dok.kredit && sudahLunas(t))));
}
function tahapBiro({ dok }) {
  const h = new Set();
  const s = JENIS.map(([k]) => st(dok, k));
  if (dok.berkasStatus === "diserahkan") h.add("masuk");
  if (dok.berkasStatus === "dikonfirmasi" && s.some((x) => DI_BIRO.includes(x))) h.add("kerja");
  if (s.includes("diserahkan")) h.add("kirim");
  if (s.every((x) => x === "dikonfirmasi" || x === "keluar")) h.add("selesai");
  return h;
}
const TAHAP_ADMIN = [
  ["siap", "Siap ke biro", "Belum ada berkas yang perlu diserahkan ke Biro Jasa."],
  ["biro", "Di Biro Jasa", "Tidak ada berkas yang sedang diurus Biro Jasa."],
  ["terima", "Perlu disetujui", "Tidak ada BAST dari Biro Jasa yang menunggu persetujuan."],
  ["leasing", "BPKB ke leasing", "Tidak ada BPKB kredit yang menunggu diserahkan ke leasing."],
  ["selesai", "Selesai", "Belum ada SPK yang seluruh dokumennya sudah diserahkan."],
];
// Halaman "Penyerahan ke Konsumen": motor dan dokumen, tidak lewat biro.
const TAHAP_KONSUMEN = [
  ["motor", "Motor", "Tidak ada motor yang menunggu diserahkan ke konsumen."],
  ["konsumen", "STNK, plat, BPKB", "Tidak ada STNK, plat, atau BPKB yang menunggu diambil konsumen."],
  ["beres", "Sudah diserahkan", "Belum ada motor yang diserahkan."],
];
function tahapKonsumen(x) {
  const h = tahapAdmin(x);
  // Admin STNK tidak mengurus motor: selesainya dilihat dari STNK.
  if (!bolehAkses("motor.serah")) {
    if (x.t?.status !== "batal" && st(x.dok, "stnk") === "keluar" && !h.has("konsumen")) h.add("beres");
    h.delete("motor"); h.delete("batal");
    return h;
  }
  if (x.t?.status !== "batal" && x.dok.motorStatus === "keluar" && !h.has("konsumen")) h.add("beres");
  h.delete("batal");
  return h;
}
const TAHAP_BIRO = [
  ["masuk", "Berkas masuk", "Tidak ada berkas baru yang perlu disetujui."],
  ["kerja", "Sedang dikerjakan", "Tidak ada berkas yang sedang dikerjakan."],
  ["kirim", "Menunggu admin", "Tidak ada BAST yang menunggu persetujuan Admin."],
  ["selesai", "Selesai", "Belum ada SPK yang seluruh dokumennya diterima Admin."],
];

let tahapDiminta = null;
export function aturTahapAwal(tahap) { tahapDiminta = tahap; }

// ── Muat data ───────────────────────────────────────────────────
export async function muatDaftarDokumen() {
  if (sesi.peran === "biro_jasa") {
    const snap = await getDocs(query(collection(dbase, "dokumen_kendaraan"),
      where("biroJasaId", "==", sesi.biroJasaId)));
    return snap.docs.map((d) => ({ id: d.id, t: null, dok: { id: d.id, ...d.data() } }))
      .sort((a, b) => (b.dok.berkasDiserahkanPada?.seconds || 0) - (a.dok.berkasDiserahkanPada?.seconds || 0));
  }
  const [snapT, snapD] = await Promise.all([
    getDocs(collection(dbase, "transaksi")), getDocs(collection(dbase, "dokumen_kendaraan")),
    muatLeasing().catch(() => []),
  ]);
  const petaDok = new Map(snapD.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
  const daftar = snapT.docs.map((d) => ({ id: d.id, ...d.data() }))
    .filter((t) => t.status !== "batal" || petaDok.has(t.id))
    .sort((a, b) => (b.dibuatPada?.seconds || 0) - (a.dibuatPada?.seconds || 0));

  // No. Rangka dibaca dari Data Unit untuk SPK yang dokumennya belum
  // selesai; yang sudah selesai cukup memakai salinan di dokumennya.
  const petaUnit = new Map();
  await Promise.all(daftar.map(async (t) => {
    const dok = petaDok.get(t.id);
    const beres = dok && dok.noRangka && JENIS.every(([k]) => st(dok, k) === "keluar");
    if (!t.unitId || beres) return;
    try {
      const s = await getDoc(doc(dbase, "units", t.unitId));
      if (s.exists()) petaUnit.set(t.id, s.data());
    } catch { /* kolom rangka memakai salinan lama */ }
  }));

  const segarkan = [];
  const hasil = daftar.map((t) => {
    const namaL = leasingDari(t.kredit?.leasingId)?.nama || "";
    const lama = petaDok.get(t.id);
    if (!lama) return { id: t.id, t, dok: dokumenBaru(t, petaUnit.get(t.id), namaL), baru: true };
    const kini = identitas(t, petaUnit.get(t.id), namaL);
    if (!petaUnit.has(t.id)) { kini.noRangka = lama.noRangka || ""; kini.noMesin = lama.noMesin || ""; }
    const beda = Object.keys(kini).some((k) => (lama[k] ?? null) !== (kini[k] ?? null));
    if (beda) segarkan.push([t.id, kini]);
    return { id: t.id, t, dok: { ...lama, ...kini } };
  });
  // Salinan identitas untuk Biro Jasa diperbarui kalau SPK/unit berubah.
  // Gagal di sini tidak menghalangi halaman.
  try {
    for (let i = 0; i < segarkan.length; i += 200) {
      const batch = writeBatch(dbase);
      segarkan.slice(i, i + 200).forEach(([id, isi]) => batch.update(doc(dbase, "dokumen_kendaraan", id), isi));
      await batch.commit();
    }
  } catch { /* dicoba lagi saat halaman dibuka berikutnya */ }
  return hasil;
}

async function muatBastMenunggu() {
  const syarat = [where("status", "==", "menunggu")];
  if (sesi.peran === "biro_jasa") syarat.unshift(where("biroJasaId", "==", sesi.biroJasaId));
  const snap = await getDocs(query(collection(dbase, "bast"), ...syarat));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.dibuatPada?.seconds || 0) - (a.dibuatPada?.seconds || 0));
}

// Serah terima yang masih menggantung dari versi sebelum v4 belum punya
// BAST. Dibuatkan bentuk sementaranya supaya tetap bisa disetujui.
function bastLama(baris) {
  const grup = new Map();
  baris.forEach(({ dok }) => {
    const tambah = (arah, dokumen, pada, oleh, nama) => {
      const kunci = `${arah}|${dok.biroJasaId}`;
      if (!grup.has(kunci)) {
        const biro = [dok.biroJasaNama || "-", "Biro Jasa"], admin = [nama || "Admin", "Admin showroom"];
        const [p1, p2] = arah === "admin_biro" ? [admin, biro] : [biro, admin];
        grup.set(kunci, { id: null, lama: true, noBast: "", arah, status: "menunggu",
          pihak1Nama: p1[0], pihak1Sebagai: p1[1], pihak2Nama: p2[0], pihak2Sebagai: p2[1],
          biroJasaId: dok.biroJasaId, biroJasaNama: dok.biroJasaNama || "-",
          dibuatOleh: oleh || null, dibuatOlehNama: nama || "-", dibuatPada: pada || null, catatan: "", item: [], spkIds: [] });
      }
      const b = grup.get(kunci);
      b.item.push({ spkId: dok.id, spkNo: dok.spkNo || "", pembeliNama: dok.pembeliNama || "-",
        namaStnk: dok.namaStnk || "", nik: dok.nik || "", tipeNama: dok.tipeNama || "", warna: dok.warna || "",
        noRangka: dok.noRangka || "", noMesin: dok.noMesin || "", noPolisi: dok.noPolisi || "",
        noBpkb: dok.noBpkb || "", dokumen });
      b.spkIds.push(dok.id);
    };
    if (dok.berkasStatus === "diserahkan" && !dok.berkasBastId) {
      tambah("admin_biro", ["ktp", "faktur"], dok.berkasDiserahkanPada, dok.berkasDiserahkanOleh, dok.berkasDiserahkanOlehNama);
    }
    const antre = JENIS.map(([k]) => k).filter((k) => st(dok, k) === "diserahkan" && !dok[`${k}BastId`]);
    if (antre.length) {
      const k = antre[0];
      tambah("biro_admin", antre, dok[`${k}DiserahkanPada`], dok[`${k}DiserahkanOleh`], dok[`${k}DiserahkanOlehNama`]);
    }
  });
  return [...grup.values()];
}

// ── Potongan tampilan ───────────────────────────────────────────
function jejakPosisi(dok) {
  const tuntas = dok.berkasStatus === "dikonfirmasi" && JENIS.every(([k]) => !DI_BIRO.includes(st(dok, k)));
  const butir = [["Berkas", tuntas ? ["Selesai", "akhir"] : posisiBerkas(dok), ""],
    ...JENIS.map(([k, l]) => [l, posisiDokumen(dok, k),
      k === "bpkb" ? dok.noBpkb : k === "plat" ? dok.noPolisi : ""])];
  return `<ul class="posisi">${butir.map(([l, [teks, warna], nomor]) => `
    <li class="posisi--${warna}"><span>${l}</span><b>${aman(teks)}</b>${
      nomor ? `<em class="mono">${aman(nomor)}</em>` : ""}</li>`).join("")}</ul>`;
}

const kendaraan = (d) => [d.tipeNama, d.warna].filter(Boolean).join(" · ");

function cekBaris(nama, nilai, label, terpilih, ket = "") {
  return `<label class="centang"><input type="checkbox" name="${nama}" value="${aman(nilai)}"
    ${terpilih ? "checked" : ""}><span>${label}${ket ? `<small>${ket}</small>` : ""}</span></label>`;
}
const tercentang = (el, nama) =>
  [...el.querySelectorAll(`input[name="${nama}"]:checked`)].map((x) => x.value);

// ── Halaman ─────────────────────────────────────────────────────
export const halamanPenyerahan = (wadah) => halamanDokumen(wadah, true);

export async function halamanDokumen(wadah, keKonsumen = false) {
  const biroSaya = sesi.peran === "biro_jasa";
  const TAHAP = biroSaya ? TAHAP_BIRO : keKonsumen
    ? TAHAP_KONSUMEN.filter(([k]) => k !== "motor" || bolehAkses("motor.serah")) : TAHAP_ADMIN;
  const bisaSerah = biroSaya || bolehAkses("dokumen.serah");
  const tahapDari = biroSaya ? tahapBiro : keKonsumen ? tahapKonsumen : tahapAdmin;

  wadah.innerHTML = `<section class="lembar dok-hal">
    <div class="lembar-atas">
      <h2 class="judul">${biroSaya ? "Berkas Saya" : keKonsumen ? "Penyerahan ke Konsumen" : "Biro Jasa & Dokumen"}</h2>
      <button class="tombol tombol--kecil" type="button" id="d-arsip">Arsip BAST</button>
    </div>
    <div class="tahap-baris" id="d-tahap" role="tablist"></div>
    <div class="alat-baris">
      <input class="isian" id="d-cari" type="search" aria-label="Cari"
        placeholder="Cari nama, No. SPK, rangka, polisi, atau BPKB">
      ${biroSaya || keKonsumen ? "" : `<select class="isian" id="d-biro" aria-label="Saring Biro Jasa">
        <option value="">Semua biro</option></select>`}
    </div>
    <div id="d-daftar"><p class="hampa">Memuat…</p></div>
    <div id="d-massal" class="bilah-pilih" hidden></div>
  </section>`;

  const daftarEl = wadah.querySelector("#d-daftar");
  const tahapEl = wadah.querySelector("#d-tahap");
  const massalEl = wadah.querySelector("#d-massal");
  const cariEl = wadah.querySelector("#d-cari");
  const saringBiroEl = wadah.querySelector("#d-biro");
  let semua = [], bast = [], tahap = null, tampilMaks = PER_HALAMAN;
  const terpilih = new Set();
  const ambil = (id) => semua.find((x) => x.id === id);

  if (!biroSaya) await muatBiro();

  async function muat() {
    const [baris, menunggu] = await Promise.all([muatDaftarDokumen(), muatBastMenunggu()]);
    semua = baris;
    bast = [...menunggu, ...bastLama(baris)];
    terpilih.clear();
    if (saringBiroEl) {
      const nilai = saringBiroEl.value;
      const peta = new Map(semua.filter((x) => x.dok.biroJasaId)
        .map((x) => [x.dok.biroJasaId, x.dok.biroJasaNama]));
      saringBiroEl.innerHTML = `<option value="">Semua biro</option>` +
        [...peta].map(([id, n]) => `<option value="${aman(id)}">${aman(n)}</option>`).join("");
      saringBiroEl.value = peta.has(nilai) ? nilai : "";
      saringBiroEl.hidden = peta.size < 2;
    }
    const isi = (k) => semua.some((x) => tahapDari(x).has(k));
    if (tahapDiminta) { if (tahapDiminta === "batal" || TAHAP.some(([k]) => k === tahapDiminta)) tahap = tahapDiminta; tahapDiminta = null; }
    if (!tahap) {
      const urutan = biroSaya ? ["masuk", "kerja", "kirim"] : keKonsumen ? ["motor", "konsumen"] : ["terima", "siap", "leasing", "biro"];
      const ada = urutan.filter((k) => TAHAP.some(([x]) => x === k));
      tahap = ada.find(isi) || ada[0];
    }
    gambar();
  }

  function saring() {
    const kata = cariEl.value.trim().toLowerCase();
    const biro = saringBiroEl?.value || "";
    return semua.filter((x) => {
      if (biro && x.dok.biroJasaId !== biro) return false;
      if (kata) {
        const d = x.dok;
        return [d.spkNo, d.pembeliNama, d.namaStnk, d.tipeNama, d.warna, d.noRangka, d.noMesin,
          d.noPolisi, d.noBpkb, d.biroJasaNama, d.leasingNama]
          .some((v) => String(v || "").toLowerCase().includes(kata));
      }
      return true;
    });
  }

  function gambar() {
    const tersaring = saring();
    const hitung = Object.fromEntries(TAHAP.map(([k]) => [k, 0]));
    let nBatal = 0;
    tersaring.forEach((x) => tahapDari(x).forEach((k) => {
      if (k === "batal") nBatal++; else hitung[k]++;
    }));
    const daftarTahap = [...TAHAP, ...(nBatal || tahap === "batal"
      ? [["batal", "SPK batal", "Tidak ada berkas dari SPK batal yang perlu ditarik."]] : [])];
    hitung.batal = nBatal;
    const perlu = new Set(biroSaya ? ["masuk"] : ["terima", "konsumen", "leasing", "batal"]);
    tahapEl.innerHTML = daftarTahap.map(([k, l]) => `
      <button type="button" role="tab" class="tahap ${k === tahap ? "tahap--aktif" : ""} ${
        perlu.has(k) && hitung[k] ? "tahap--perlu" : ""}" aria-selected="${k === tahap}" data-tahap="${k}">
        <b>${hitung[k]}</b><span>${l}</span></button>`).join("");

    const baris = tersaring.filter((x) => tahapDari(x).has(tahap));
    const arahKartu = { terima: "biro_admin", masuk: "admin_biro", kirim: "biro_admin", biro: "admin_biro" }[tahap];
    const idTampil = new Set(baris.map((x) => x.id));
    const kartu = arahKartu ? bast.filter((b) => b.arah === arahKartu && b.item.some((i) => idTampil.has(i.spkId))) : [];
    const cumaKartu = tahap === "terima" || tahap === "masuk" || tahap === "kirim";
    let html = kartu.map(kartuBast).join("");
    if (!cumaKartu) {
      // Yang masih menunggu biro sudah terwakili kartu BAST di atasnya.
      const diKartu = new Set(kartu.flatMap((b) => b.item.map((i) => i.spkId)));
      let sisa = baris.filter((x) => !diKartu.has(x.id));
      if (tahap === "leasing") {
        sisa = [...sisa].sort((a, b) => (a.dok.leasingNama || "").localeCompare(b.dok.leasingNama || ""));
      }
      if (tahap === "biro" || tahap === "kerja") {
        sisa = [...sisa].sort((a, b) => (hariDiBiro(b.dok) ?? -1) - (hariDiBiro(a.dok) ?? -1));
      }
      let grup = null;
      html += sisa.slice(0, tampilMaks).map((x) => {
        const kepala = tahap === "leasing" && x.dok.leasingId !== grup
          ? `<div class="grup-kepala"><b>${aman(x.dok.leasingNama || "Leasing belum dipilih")}</b>
              <button type="button" class="tautan" data-pilih-leasing="${aman(x.dok.leasingId || "")}">Pilih semua</button></div>` : "";
        grup = x.dok.leasingId;
        return kepala + barisSpk(x);
      }).join("");
      if (sisa.length > tampilMaks) {
        html += `<button type="button" class="tombol muat-lagi" id="d-lagi">Tampilkan ${
          Math.min(PER_HALAMAN, sisa.length - tampilMaks)} lagi dari ${sisa.length}</button>`;
      }
    }
    const kosong = (daftarTahap.find(([k]) => k === tahap) || [])[2];
    daftarEl.innerHTML = html ? `<div class="dok-daftar">${html}</div>`
      : `<div class="hampa"><p>${cariEl.value.trim() ? "Tidak ada yang cocok dengan pencarian." : kosong}</p></div>`;
    gambarMassal();
  }

  // Tombol utama per baris, sesuai tahap yang sedang dibuka.
  const AKSI = {
    motor: ["Serahkan motor", (x) => (x.length > 1 ? aksiMotorLama(x) : panelMotor(x[0]))],
    siap: ["Serahkan ke biro", (x) => panelBerkas(x)],
    biro: ["Catat progres", (x) => panelProgres(x[0])],
    konsumen: ["Serahkan ke konsumen", (x) => panelKonsumen(x[0])],
    leasing: ["Serahkan ke leasing", (x) => panelLeasing(x)],
    batal: ["Tarik berkas", (x) => aksiTarik(x[0])],
    kerja: ["Serahkan ke admin", (x) => panelDokumenJadi(x)],
  };
  const BISA_BANYAK = biroSaya ? ["kerja"] : ["siap", "leasing", "biro", "motor"];

  function barisSpk(x) {
    const { t, dok } = x;
    const indent = !biroSaya && tahap === "siap" && !t.unitId;
    const hari = hariDiBiro(dok);
    const tanda = [];
    if (tahap === "siap" && !indent && !dok.fakturDiterimaPada) tanda.push([dok.fakturDiajukanPada ? "Menunggu faktur jadi" : "Faktur belum diajukan", "booked"]);
    if (indent) tanda.push(["Indent, belum ada unit", "batal"]);
    if (dok.berkasCatatanTolak && dok.berkasStatus === "ditolak") tanda.push([`Ditolak: ${dok.berkasCatatanTolak}`, "belum"]);
    if (biroSaya && dok.spkBatal) tanda.push(["SPK batal, kembalikan berkas ke Admin", "belum"]);
    if (hari !== null) tanda.push([hari ? `${hari} hari di biro` : "Masuk biro hari ini", hari > BATAS_HARI_BIRO ? "belum" : "batal"]);
    if (dok.estimasiSelesai && hari !== null) tanda.push([`Target ${tanggal(dok.estimasiSelesai)}`,
      dok.estimasiSelesai < kunciHari() ? "belum" : "batal"]);
    if (tahap === "beres" && !dok.motorKeluarPada) tanda.push([`STNK diserahkan ${tanggal(dok.stnkKeluarPada)}`, "ready"]);
    else if (tahap === "beres") tanda.push([`Motor diserahkan ${tanggal(dok.motorKeluarPada)}${dok.motorTanpaBast ? " (tanpa BAST)" : ""}`, "ready"]);
    if (!biroSaya) {
      if (["konsumen", "leasing", "motor"].includes(tahap)) tanda.push([dok.kredit ? "Kredit" : "Cash", dok.kredit ? "kredit" : "cash"]);
      if (["konsumen", "motor"].includes(tahap) && !dok.kredit && !sudahLunas(t)) tanda.push(["Belum lunas", "belum"]);
      if (dok.biroJasaNama && tahap !== "siap" && !keKonsumen) tanda.push([dok.biroJasaNama, "batal"]);
    }
    const terkunci = biroSaya && dok.spkBatal;
    let aksi = terkunci || !bisaSerah ? null : AKSI[tahap];
    if (tahap === "konsumen") {
      const boleh = dokumenKonsumen(x);
      if (!dok.kredit && st(dok, "bpkb") === "dikonfirmasi" && !sudahLunas(t)) tanda.push(["BPKB ditahan sampai lunas", "belum"]);
      // Kredit: tombolnya menyebut STNK/plat saja, BPKB lewat "BPKB ke leasing".
      aksi = boleh.length && bisaSerah ? [dok.kredit ? "Serahkan STNK / plat" : aksi[0], aksi[1]] : null;
    }
    const pilih = !terkunci && bisaSerah && BISA_BANYAK.includes(tahap) && !(tahap === "biro" && dok.berkasStatus !== "dikonfirmasi");
    return `<article class="dok-baris ${terpilih.has(x.id) ? "dok-baris--pilih" : ""}">
      ${pilih ? `<label class="dok-cek"><input type="checkbox" class="d-pilih" value="${x.id}"
        ${terpilih.has(x.id) ? "checked" : ""} ${indent ? "disabled" : ""}
        aria-label="Pilih ${aman(dok.spkNo)}"></label>` : ""}
      <div class="dok-siapa">
        <button type="button" class="dok-nama" data-rinci="${x.id}">${aman(dok.pembeliNama)}</button>
        <p><span class="mono">${aman(dok.spkNo)}</span> · ${aman(kendaraan(dok))}</p>
        <p class="mono dok-rangka">${aman(dok.noRangka || "")}</p>
        ${tanda.length ? `<p class="dok-tanda">${tanda.map(([l, w]) =>
          `<span class="tanda tanda--${w}">${aman(l)}</span>`).join("")}</p>` : ""}
        ${dok.catatanBiro && ["biro", "kerja"].includes(tahap) ? `<p class="dok-catatan">${aman(dok.catatanBiro)}</p>` : ""}
      </div>
      ${jejakPosisi(dok)}
      <div class="dok-aksi">
        ${aksi && !indent ? `<button type="button" class="tombol ${tahap === "biro" ? "" : "tombol--isi"}"
          data-aksi="${x.id}">${aksi[0]}</button>` : ""}
        ${tahap === "kerja" && !terkunci ? `<button type="button" class="tombol" data-progres="${x.id}">Progres</button>` : ""}
        <button type="button" class="tombol tombol--polos" data-rinci="${x.id}">Rincian</button>
      </div>
    </article>`;
  }

  function kartuBast(b) {
    const i = bast.indexOf(b);
    const penerima = biroSaya ? b.arah === "admin_biro" : b.arah === "biro_admin";
    return `<article class="bast-kartu ${penerima ? "bast-kartu--perlu" : ""}">
      <header><div><b class="mono">${aman(b.noBast || "Belum ber-BAST")}</b>
        <span>${aman(b.arah === "biro_admin" ? `Dari ${b.biroJasaNama}` : biroSaya ? `Dari ${b.dibuatOlehNama}` : `Ke ${b.biroJasaNama}`)}
          · ${tanggal(b.dibuatPada)}</span></div>
        <span class="tanda tanda--booked">${penerima ? "Menunggu persetujuan Anda" : "Menunggu diterima"}</span></header>
      <ul>${b.item.map((x) => `<li><b>${aman(x.pembeliNama)}</b>
        <span class="mono">${aman(x.spkNo)}</span>
        <span>${x.dokumen.map((k) => aman(namaDokumen(k))).join(", ")}${
          x.noPolisi && b.arah === "biro_admin" ? ` · <span class="mono">${aman(x.noPolisi)}</span>` : ""}</span></li>`).join("")}</ul>
      <footer>
        ${penerima && bisaSerah ? `<button type="button" class="tombol tombol--isi" data-bast-terima="${i}">Periksa &amp; setujui</button>` : ""}
        ${!penerima && !biroSaya && bisaSerah ? `<button type="button" class="tombol" data-bast-terima="${i}">Biro sudah tanda tangan di kertas</button>` : ""}
        ${b.id ? `<button type="button" class="tombol tombol--polos" data-bast-lihat="${i}">Lihat BAST</button>` : ""}
        ${penerima || !bisaSerah ? "" : `<button type="button" class="tombol tombol--polos" data-bast-batal="${i}">Batalkan</button>`}
      </footer>
    </article>`;
  }

  function gambarMassal() {
    const n = terpilih.size;
    massalEl.hidden = !n;
    if (!n) return;
    const label = tahap === "biro" ? "Terima dokumen langsung" : tahap === "motor" ? "Tandai sudah diserahkan dulu" : (AKSI[tahap] || [""])[0];
    massalEl.innerHTML = `<b>${n} SPK dipilih</b>
      <button type="button" class="tombol tombol--polos" id="d-kosong">Batal pilih</button>
      <button type="button" class="tombol tombol--isi" id="d-jalan">${label}</button>`;
    massalEl.querySelector("#d-kosong").addEventListener("click", () => { terpilih.clear(); gambar(); });
    massalEl.querySelector("#d-jalan").addEventListener("click", () => {
      const x = [...terpilih].map(ambil).filter(Boolean);
      if (tahap === "biro") panelDokumenJadi(x); else if (tahap === "motor") aksiMotorLama(x); else AKSI[tahap][1](x);
    });
  }

  async function beres(b, pesan) {
    kabar(pesan, "netral");
    if (b) tampilBast(b);
    try { await muat(); } catch (err) {
      kabar("Tersimpan, tapi daftar gagal dimuat ulang: " + err.message, "rem");
    }
  }

  // ── Panel: berkas ke Biro Jasa ────────────────────────────────
  function panelBerkas(baris) {
    const daftarBiro = biroAktif();
    if (!daftarBiro.length) { kabar("Belum ada Biro Jasa aktif. Tambahkan di Master Biro Jasa.", "rem"); return; }
    const tanpaFaktur = baris.filter((x) => !x.dok.fakturDiterimaPada);
    bukaPanel({
      judul: "Serahkan berkas ke Biro Jasa", sub: `${baris.length} SPK`,
      isi: `
        <label class="label" for="pb-biro">Biro Jasa</label>
        <select class="isian" id="pb-biro">
          ${daftarBiro.length > 1 ? `<option value="">Pilih Biro Jasa</option>` : ""}
          ${daftarBiro.map((b) => `<option value="${b.id}">${aman(b.nama)}</option>`).join("")}
        </select>
        <fieldset class="cek-grup"><legend>Berkas yang diserahkan</legend>
          ${BERKAS.map(([k, l]) => cekBaris("pb-berkas", k, l, k === "ktp" || k === "faktur")).join("")}
        </fieldset>
        ${tanpaFaktur.length ? `<p class="peringatan">Faktur belum tercatat diterima:
          ${tanpaFaktur.map((x) => aman(x.dok.spkNo)).join(", ")}. Pastikan fakturnya memang sudah ada.</p>` : ""}
        <ul class="pg-daftar">${baris.map((x) => `<li><b>${aman(x.dok.pembeliNama)}</b>
          <span class="mono">${aman(x.dok.spkNo)}</span><span>${aman(kendaraan(x.dok))}</span></li>`).join("")}</ul>
        <label class="label" for="pb-catatan">Catatan (opsional)</label>
        <input class="isian" id="pb-catatan">
        <fieldset class="cek-grup">${cekBaris("pb-langsung", "1", "Biro sudah menerima langsung", false,
          "Untuk biro yang tidak memakai aplikasi. Tanda tangannya di kertas BAST.")}</fieldset>`,
      pernyataan: "Dengan menyetujui, berkas di atas saya serahkan dan BAST terbit.",
      oke: "Setuju & terbitkan BAST",
      pasang(el) {
        const pilih = el.querySelector("#pb-biro");
        const sesuaikan = () => {
          const b = biroDari(pilih.value);
          // akunUid === null: Owner sudah membuka Master Biro Jasa dan biro ini memang tanpa akun.
          el.querySelector('input[name="pb-langsung"]').checked = !!b && b.akunUid === null;
        };
        pilih.addEventListener("change", sesuaikan);
        sesuaikan();
      },
      async setuju(el) {
        const b = await serahkanBerkas({
          baris, biro: biroDari(el.querySelector("#pb-biro").value),
          kelengkapan: tercentang(el, "pb-berkas"), catatan: el.querySelector("#pb-catatan").value.trim(),
          langsung: tercentang(el, "pb-langsung").length > 0,
        });
        await beres(b, `${b.noBast} terbit.`);
      },
    });
  }

  // ── Panel: STNK / plat / BPKB jadi ────────────────────────────
  function panelDokumenJadi(baris) {
    const siap = baris.filter((x) => x.dok.berkasStatus === "dikonfirmasi");
    if (!siap.length) return;
    if (new Set(siap.map((x) => x.dok.biroJasaId)).size > 1) {
      kabar("Satu BAST hanya untuk satu Biro Jasa. Saring per biro dulu.", "rem");
      return;
    }
    bukaPanel({
      judul: biroSaya ? "Serahkan dokumen ke Admin" : `Terima dokumen dari ${siap[0].dok.biroJasaNama}`,
      sub: biroSaya ? "Centang yang Anda bawa sekarang" : "Untuk biro yang tidak memakai aplikasi",
      isi: siap.map(({ id, dok }) => {
        const bisa = JENIS.filter(([k]) => DI_BIRO.includes(st(dok, k)));
        const ada = (...k) => bisa.some(([x]) => k.includes(x));
        return `<section class="pg-spk" data-spk="${id}">
          <h3>${aman(dok.pembeliNama)}</h3>
          <p><span class="mono">${aman(dok.spkNo)}</span> · ${aman(kendaraan(dok))}</p>
          <div class="cek-sejajar">${bisa.map(([k, l]) =>
            cekBaris(`jd-${id}`, k, l, st(dok, k) === "selesai")).join("")}</div>
          <div class="dua">
            ${ada("stnk", "plat") ? `<div data-untuk="nopol"><label class="label" for="np-${id}">No. Polisi</label>
              <input class="isian mono" id="np-${id}" value="${aman(dok.noPolisi || "")}" placeholder="BL 1234 AB" autocomplete="off"></div>` : ""}
            ${ada("bpkb") ? `<div data-untuk="nobpkb"><label class="label" for="nb-${id}">No. BPKB</label>
              <input class="isian mono" id="nb-${id}" value="${aman(dok.noBpkb || "")}" placeholder="S-01234567" autocomplete="off"></div>` : ""}
          </div></section>`;
      }).join("") + `<label class="label" for="jd-catatan">Catatan (opsional)</label>
        <input class="isian" id="jd-catatan">`,
      pernyataan: biroSaya ? "Dengan menyetujui, dokumen yang dicentang saya serahkan dan BAST terbit."
        : "Dengan menyetujui, dokumen yang dicentang sudah saya terima dan BAST terbit.",
      oke: "Setuju & terbitkan BAST",
      pasang(el) {
        el.querySelectorAll(".pg-spk").forEach((s) => {
          const atur = () => {
            const c = tercentang(s, `jd-${s.dataset.spk}`);
            const tampil = (n, ya) => { const e = s.querySelector(`[data-untuk="${n}"]`); if (e) e.hidden = !ya; };
            tampil("nopol", c.includes("stnk") || c.includes("plat"));
            tampil("nobpkb", c.includes("bpkb"));
          };
          s.addEventListener("change", atur);
          atur();
          s.querySelectorAll("input.mono").forEach(pasangHurufBesar);
        });
      },
      async setuju(el) {
        const nilai = (id) => (el.querySelector(`#${CSS.escape(id)}`)?.value || "").trim().replace(/\s+/g, " ").toUpperCase();
        const b = await serahkanDokumen({
          baris: siap.map(({ id, dok }) => ({ id, dok, dokumen: tercentang(el, `jd-${id}`),
            noPolisi: nilai(`np-${id}`) || dok.noPolisi || "", noBpkb: nilai(`nb-${id}`) || dok.noBpkb || "" })),
          catatan: el.querySelector("#jd-catatan").value.trim(),
        });
        await beres(b, `${b.noBast} terbit.${biroSaya ? " Menunggu disetujui Admin." : ""}`);
      },
    });
  }

  // ── Panel: menyetujui penerimaan BAST ─────────────────────────
  function panelTerima(b) {
    const mewakili = b.arah === "admin_biro" && !biroSaya;
    bukaPanel({
      judul: mewakili ? `Catat diterima ${b.biroJasaNama}` : "Periksa & setujui penerimaan",
      sub: `${b.noBast || "BAST baru"} · ${b.arah === "biro_admin" ? `dari ${b.biroJasaNama}` : `dari ${b.dibuatOlehNama}`}`,
      isi: `<p class="petunjuk">Cocokkan dengan fisiknya. Hilangkan centang untuk yang tidak ada.</p>
        ${b.item.map((i) => `<section class="pg-spk">
          <h3>${aman(i.pembeliNama)}</h3>
          <p><span class="mono">${aman(i.spkNo)}</span> · ${aman(kendaraan(i))}</p>
          <div class="cek-sejajar">${i.dokumen.map((k) => cekBaris(`tr-${i.spkId}`, k, aman(namaDokumen(k)), true,
            aman(b.arah === "biro_admin" ? (k === "bpkb" ? i.noBpkb : i.noPolisi) || "" : ""))).join("")}</div>
        </section>`).join("")}
        <label class="label" for="tr-catatan">Catatan <span class="kunci">wajib kalau ada yang tidak dicentang</span></label>
        <input class="isian" id="tr-catatan">`,
      pernyataan: mewakili ? "Dengan menyetujui, BAST kertas sudah ditandatangani Biro Jasa."
        : "Dengan menyetujui, yang dicentang sudah saya terima.",
      oke: "Setuju, sudah diterima",
      async setuju(el) {
        const terima = new Map(b.item.map((i) => [i.spkId, tercentang(el, `tr-${i.spkId}`)]));
        const hasil = await terimaBast(b, terima, el.querySelector("#tr-catatan").value.trim());
        await beres(hasil, `${hasil.noBast} ${hasil.status === "ditolak" ? "dicatat tidak diterima." : "disetujui."}`);
      },
    });
  }

  // ── Panel: ke konsumen ────────────────────────────────────────
  function panelKonsumen(x) {
    const { t, dok } = x;
    const lunas = sudahLunas(t);
    // BPKB hanya ditawarkan untuk cash yang sudah lunas; kredit tidak pernah.
    const bisa = dokumenKonsumen(x);
    const bpkbTahan = !dok.kredit && !lunas && st(dok, "bpkb") === "dikonfirmasi";
    if (!bisa.length) { kabar("BPKB ditahan sampai SPK ini lunas.", "rem"); return; }
    bukaPanel({
      judul: "Serahkan ke konsumen", sub: `${dok.pembeliNama} · ${dok.spkNo}`,
      isi: `
        <fieldset class="cek-grup"><legend>Dokumen yang diambil</legend>
          ${bisa.map(([k, l]) => cekBaris("ks-dok", k, l, true,
            aman((k === "bpkb" ? dok.noBpkb : dok.noPolisi) || ""))).join("")}
        </fieldset>
        ${!dok.kredit && !lunas ? `<p class="peringatan">SPK ini belum lunas.${
          bpkbTahan ? " BPKB ditahan dan baru bisa diserahkan setelah lunas." : ""}</p>` : ""}
        ${dok.kredit ? `<p class="petunjuk">Penjualan kredit: BPKB diserahkan ke ${aman(dok.leasingNama || "leasing")}, bukan ke konsumen.</p>` : ""}
        <label class="label" for="ks-hub">Diambil oleh</label>
        <select class="isian" id="ks-hub">
          <option>Pembeli</option><option>Keluarga</option><option>Kuasa / wakil</option></select>
        <div class="dua">
          <div><label class="label" for="ks-nama">Nama penerima</label>
            <input class="isian" id="ks-nama" value="${aman(dok.pembeliNama)}"></div>
          <div><label class="label" for="ks-hp">No. HP</label>
            <input class="isian mono" id="ks-hp" inputmode="tel" value="${aman(t.pembeli?.telepon || "")}"></div>
        </div>
        <label class="label" for="ks-catatan">Catatan (opsional)</label>
        <input class="isian" id="ks-catatan">`,
      pernyataan: "Dengan menyetujui, dokumen yang dicentang saya serahkan dan BAST terbit untuk ditandatangani penerima.",
      oke: "Setuju & terbitkan BAST",
      pasang(el) {
        pasangHurufBesar(el.querySelector("#ks-nama"));
        el.querySelector("#ks-hub").addEventListener("change", (e) => {
          const sendiri = e.target.value === "Pembeli";
          el.querySelector("#ks-nama").value = sendiri ? dok.pembeliNama : "";
          el.querySelector("#ks-hp").value = sendiri ? t.pembeli?.telepon || "" : "";
          if (!sendiri) el.querySelector("#ks-nama").focus();
        });
      },
      async setuju(el) {
        const hub = el.querySelector("#ks-hub").value;
        const b = await keluarkanDokumen({
          arah: "admin_konsumen", baris: [{ ...x, dokumen: tercentang(el, "ks-dok") }],
          penerima: { nama: el.querySelector("#ks-nama").value.trim(), kontak: el.querySelector("#ks-hp").value.trim(),
            sebagai: hub === "Pembeli" ? "Pembeli" : `${hub}, mewakili ${dok.pembeliNama}` },
          catatan: el.querySelector("#ks-catatan").value.trim(),
        });
        await beres(b, `${b.noBast} terbit.`);
      },
    });
  }

  // ── Panel: motor ke konsumen ──────────────────────────────────
  function panelMotor(x) {
    const { t, dok } = x;
    bukaPanel({
      judul: "Serahkan motor", sub: `${dok.pembeliNama} · ${dok.spkNo}`,
      isi: `<p><b>${aman(kendaraan(dok))}</b><br><span class="mono">${aman(dok.noRangka || "-")} / ${aman(dok.noMesin || "-")}</span></p>
        ${!dok.kredit && !sudahLunas(t) ? `<fieldset class="cek-grup">${cekBaris("mt-izin", "1", "Serahkan walau belum lunas", false,
          "Penjualan cash ini masih ada sisa tagihan. Pastikan sudah disetujui.")}</fieldset>` : ""}
        <fieldset class="cek-grup"><legend>Perlengkapan yang ikut diserahkan</legend>
          ${PERLENGKAPAN.map(([k, l]) => cekBaris("mt-isi", k, l, true)).join("")}</fieldset>
        <label class="label" for="mt-hub">Diterima oleh</label>
        <select class="isian" id="mt-hub"><option>Pembeli</option><option>Keluarga</option><option>Kuasa / wakil</option></select>
        <div class="dua"><div><label class="label" for="mt-nama">Nama penerima</label><input class="isian" id="mt-nama" value="${aman(dok.pembeliNama)}"></div>
          <div><label class="label" for="mt-hp">No. HP</label><input class="isian mono" id="mt-hp" inputmode="tel" value="${aman(t.pembeli?.telepon || "")}"></div></div>
        <label class="label" for="mt-catatan">Catatan (opsional)</label><input class="isian" id="mt-catatan" placeholder="mis. kilometer awal, aksesoris terpasang">`,
      pernyataan: "Dengan menyetujui, motor dan perlengkapan yang dicentang saya serahkan dan BAST terbit untuk ditandatangani penerima.",
      oke: "Setuju & terbitkan BAST",
      pasang(el) {
        pasangHurufBesar(el.querySelector("#mt-nama"));
        el.querySelector("#mt-hub").addEventListener("change", (e) => {
          const sendiri = e.target.value === "Pembeli";
          el.querySelector("#mt-nama").value = sendiri ? dok.pembeliNama : "";
          el.querySelector("#mt-hp").value = sendiri ? t.pembeli?.telepon || "" : "";
        });
      },
      async setuju(el) {
        const izin = el.querySelector("input[name=mt-izin]");
        if (izin && !izin.checked) throw new Error("SPK ini belum lunas. Centang kalau motor memang boleh dibawa.");
        const hub = el.querySelector("#mt-hub").value;
        const b = await serahkanMotor({ x, perlengkapan: tercentang(el, "mt-isi"),
          penerima: { nama: el.querySelector("#mt-nama").value.trim(), kontak: el.querySelector("#mt-hp").value.trim(),
            sebagai: hub === "Pembeli" ? "Pembeli" : `${hub}, mewakili ${dok.pembeliNama}` },
          catatan: [izin && "Diserahkan sebelum lunas.", el.querySelector("#mt-catatan").value.trim()].filter(Boolean).join(" ") });
        await beres(b, `${b.noBast} terbit.`);
      },
    });
  }
  async function aksiMotorLama(baris) {
    if (!await konfirmasi({ judul: "Tandai sudah diserahkan", oke: "Tandai",
      pesan: `${baris.length} motor ditandai sudah di konsumen tanpa BAST. Pakai ini hanya untuk motor yang sudah dibawa sebelum fitur ini ada.` })) return;
    try { await tandaiMotorLama(baris); await beres(null, "Motor ditandai sudah diserahkan."); }
    catch (err) { kabar(err.message, "rem"); }
  }

  // ── Panel: BPKB ke leasing ────────────────────────────────────
  function panelLeasing(baris) {
    const id = baris[0].dok.leasingId;
    if (!id) { kabar("Leasing SPK ini belum dipilih. Lengkapi dulu lewat Riwayat SPK.", "rem"); return; }
    if (baris.some((x) => x.dok.leasingId !== id)) {
      kabar("Satu BAST untuk satu leasing. Pilih SPK dari leasing yang sama.", "rem");
      return;
    }
    const leasing = { id, nama: baris[0].dok.leasingNama || leasingDari(id)?.nama || "Leasing" };
    bukaPanel({
      judul: `Serahkan BPKB ke ${leasing.nama}`, sub: `${baris.length} BPKB`,
      isi: `<fieldset class="cek-grup"><legend>BPKB yang diserahkan</legend>
          ${baris.map(({ id: spk, dok }) => cekBaris("ls-spk", spk, aman(dok.pembeliNama), true,
            `<span class="mono">${aman(dok.noBpkb || "tanpa nomor")}</span> · ${aman(dok.spkNo)}`)).join("")}</fieldset>
        <div class="dua">
          <div><label class="label" for="ls-nama">Nama petugas leasing</label><input class="isian" id="ls-nama"></div>
          <div><label class="label" for="ls-hp">No. HP</label><input class="isian mono" id="ls-hp" inputmode="tel"></div>
        </div>
        <label class="label" for="ls-ket">No. surat / tanda terima leasing (opsional)</label>
        <input class="isian" id="ls-ket">
        <label class="label" for="ls-catatan">Catatan (opsional)</label><input class="isian" id="ls-catatan">`,
      pernyataan: "Dengan menyetujui, BPKB yang dicentang saya serahkan dan BAST terbit untuk ditandatangani leasing.",
      oke: "Setuju & terbitkan BAST",
      pasang(el) { pasangHurufBesar(el.querySelector("#ls-nama")); },
      async setuju(el) {
        const pilih = new Set(tercentang(el, "ls-spk"));
        const b = await keluarkanDokumen({
          arah: "admin_leasing", leasing,
          baris: baris.filter((x) => pilih.has(x.id)).map((x) => ({ ...x, dokumen: ["bpkb"] })),
          penerima: { nama: el.querySelector("#ls-nama").value.trim(), kontak: el.querySelector("#ls-hp").value.trim(),
            ket: el.querySelector("#ls-ket").value.trim() },
          catatan: el.querySelector("#ls-catatan").value.trim(),
        });
        await beres(b, `${b.noBast} terbit.`);
      },
    });
  }

  // ── Panel: progres pengerjaan ─────────────────────────────────
  function panelProgres(x) {
    const { dok } = x;
    if (dok.berkasStatus !== "dikonfirmasi") { kabar("Berkas belum disetujui Biro Jasa.", "rem"); return; }
    const PILIHAN = [["belum", "Belum"], ["diproses", "Diproses"], ["selesai", "Jadi"]];
    bukaPanel({
      judul: "Progres pengerjaan", sub: `${dok.pembeliNama} · ${dok.spkNo}`,
      isi: `${JENIS.map(([k, l]) => DI_BIRO.includes(st(dok, k)) ? `<fieldset class="ruas"><legend>${l}</legend>
          ${PILIHAN.map(([v, t]) => `<label><input type="radio" name="pr-${k}" value="${v}"
            ${st(dok, k) === v ? "checked" : ""}><span>${t}</span></label>`).join("")}</fieldset>`
          : `<p class="petunjuk"><b>${l}:</b> ${aman(posisiDokumen(dok, k)[0])}</p>`).join("")}
        <div class="dua">
          <div><label class="label" for="pr-np">No. Polisi</label>
            <input class="isian mono" id="pr-np" value="${aman(dok.noPolisi || "")}"></div>
          <div><label class="label" for="pr-nb">No. BPKB</label>
            <input class="isian mono" id="pr-nb" value="${aman(dok.noBpkb || "")}"></div>
        </div>
        <label class="label" for="pr-est">Target selesai</label>
        <input class="isian" id="pr-est" type="date" value="${aman(dok.estimasiSelesai || "")}">
        <label class="label" for="pr-cat">Catatan / kendala</label>
        <input class="isian" id="pr-cat" value="${aman(dok.catatanBiro || "")}" placeholder="mis. antre cek fisik Samsat">`,
      oke: "Simpan progres",
      pasang(el) { el.querySelectorAll("input.mono").forEach(pasangHurufBesar); },
      async setuju(el) {
        const isian = { noPolisi: el.querySelector("#pr-np").value.trim(), noBpkb: el.querySelector("#pr-nb").value.trim(),
          estimasiSelesai: el.querySelector("#pr-est").value, catatanBiro: el.querySelector("#pr-cat").value.trim() };
        JENIS.forEach(([k]) => { isian[k] = el.querySelector(`input[name="pr-${k}"]:checked`)?.value; });
        await simpanProgres(x.id, isian);
        await beres(null, "Progres tersimpan.");
      },
    });
  }

  // ── Aksi beralasan ────────────────────────────────────────────
  async function denganAlasan(judul, pesan, jalankan, sukses) {
    const alasan = await tanya({ judul, pesan, petunjuk: "Alasan", oke: "Lanjutkan" });
    if (alasan === null) return false;
    try {
      await jalankan(alasan.trim());
      await beres(null, sukses);
      return true;
    } catch (err) {
      kabar(err.message || "Gagal diproses.", "rem");
      return false;
    }
  }
  const aksiBatalBast = (b) => denganAlasan("Batalkan BAST",
    `${aman(b.noBast || "Serah terima ini")} dibatalkan dan dokumennya kembali ke pihak yang menyerahkan. Tulis alasannya.`,
    (a) => batalkanBast(b, a), "BAST dibatalkan.");
  const aksiTarik = (x) => {
    if (!["diserahkan", "dikonfirmasi"].includes(x.dok.berkasStatus)) return panelRinci(x);
    return denganAlasan("Tarik berkas dari Biro Jasa",
      `Pastikan berkas fisik ${aman(x.dok.spkNo)} sudah Anda terima kembali dari ${aman(x.dok.biroJasaNama || "biro")}. Tulis alasannya.`,
      (a) => tarikBerkas(x.id, a), "Berkas ditarik kembali.");
  };

  // ── Panel rincian ─────────────────────────────────────────────
  function panelRinci(x) {
    const { t, dok } = x;
    const jejak = [];
    const catat = (pada, teks) => { if (pada) jejak.push([keTanggal(pada), teks]); };
    catat(dok.fakturDiajukanPada, "Faktur diajukan");
    catat(dok.berkasDiserahkanPada, `Berkas diserahkan ${dok.berkasDiserahkanOlehNama || "Admin"} ke ${dok.biroJasaNama || "biro"}`);
    catat(dok.berkasDikonfirmasiPada, `Berkas ${dok.berkasStatus === "ditolak" ? "ditolak" : "diterima"} ${dok.berkasDikonfirmasiOlehNama || "biro"}`);
    catat(dok.berkasDitarikPada, `Berkas ditarik kembali: ${dok.berkasDitarikAlasan || "-"}`);
    // Dokumen yang berpindah bersamaan ditulis dalam satu baris.
    const gabung = new Map();
    const catatDok = (pada, l, teks) => {
      if (!pada) return;
      const kunci = `${keTanggal(pada).getTime()}|${teks}`;
      if (!gabung.has(kunci)) gabung.set(kunci, [pada, [], teks]);
      gabung.get(kunci)[1].push(l);
    };
    JENIS.forEach(([k, l]) => {
      const s = st(dok, k);
      if (!DI_BIRO.includes(s)) catatDok(dok[`${k}DiserahkanPada`], l, "diserahkan biro");
      if (["dikonfirmasi", "keluar"].includes(s)) catatDok(dok[`${k}DikonfirmasiPada`], l, `diterima ${dok[`${k}DikonfirmasiOlehNama`] || "Admin"}`);
      if (s === "keluar") catatDok(dok[`${k}KeluarPada`], l, `diserahkan ke ${dok[`${k}KeluarNama`] || "penerima"}`);
    });
    if (!biroSaya && dok.motorKeluarPada) catat(dok.motorKeluarPada, `Motor diserahkan ke ${dok.motorKeluarNama || "konsumen"}`);
    gabung.forEach(([pada, daftar, teks]) => catat(pada, `${daftar.join(", ")} ${teks}`));
    jejak.sort((a, b) => a[0] - b[0]);
    const idBast = new Set([dok.berkasBastId, biroSaya ? null : dok.motorKeluarBastId, ...JENIS.flatMap(([k]) =>
      [dok[`${k}BastId`], biroSaya ? null : dok[`${k}KeluarBastId`]])].filter(Boolean));
    const diAdmin = JENIS.filter(([k]) => st(dok, k) === "dikonfirmasi");
    const batal = t?.status === "batal";

    const p = bukaPanel({
      judul: dok.pembeliNama, sub: `${dok.spkNo} · ${kendaraan(dok)}`,
      isi: `${batal ? `<p class="peringatan">SPK ini sudah dibatalkan.</p>` : ""}
        ${jejakPosisi(dok)}
        <dl class="rinci">
          <div><dt>No. Rangka</dt><dd class="mono">${aman(dok.noRangka || "-")}</dd></div>
          <div><dt>No. Mesin</dt><dd class="mono">${aman(dok.noMesin || "-")}</dd></div>
          ${dok.namaStnk && dok.namaStnk !== dok.pembeliNama ? `<div><dt>Pemakai</dt><dd>${aman(dok.namaStnk)}</dd></div>` : ""}
          <div><dt>NIK pembeli</dt><dd class="mono">${aman(dok.nik || "-")}</dd></div>
          <div><dt>No. Polisi</dt><dd class="mono">${aman(dok.noPolisi || "-")}</dd></div>
          <div><dt>No. BPKB</dt><dd class="mono">${aman(dok.noBpkb || "-")}</dd></div>
          ${biroSaya ? "" : `<div><dt>Penjualan</dt><dd>${dok.kredit ? `Kredit, ${aman(dok.leasingNama || "-")}` : "Cash"} ·
            ${sudahLunas(t) ? "lunas" : "belum lunas"}</dd></div>`}
          <div><dt>Biro Jasa</dt><dd>${aman(dok.biroJasaNama || "-")}</dd></div>
          ${dok.catatanBiro ? `<div><dt>Catatan biro</dt><dd>${aman(dok.catatanBiro)}</dd></div>` : ""}
        </dl>
        <h3 class="pg-sub-judul">Perjalanan</h3>
        ${jejak.length ? `<ol class="linimasa">${jejak.map(([d, x2]) => `<li><time>${tanggal(d)}</time>${aman(x2)}</li>`).join("")}</ol>`
          : `<p class="petunjuk">Belum ada serah terima.</p>`}
        <h3 class="pg-sub-judul">BAST</h3>
        <div id="rc-bast">${idBast.size ? `<p class="petunjuk">Memuat…</p>` : `<p class="petunjuk">Belum ada BAST.</p>`}</div>
        ${biroSaya || !bisaSerah ? "" : `<h3 class="pg-sub-judul">Koreksi</h3><div class="aksi aksi--rapat rc-koreksi">
          ${["diserahkan", "dikonfirmasi"].includes(dok.berkasStatus)
            ? `<button type="button" class="tombol tombol--kecil" data-tarik>Tarik berkas dari biro</button>` : ""}
          ${dok.berkasStatus === "dikonfirmasi" ? diAdmin.map(([k, l]) =>
            `<button type="button" class="tombol tombol--kecil" data-kembali="${k}">Kembalikan ${l} ke biro</button>`).join("") : ""}
          </div>
          ${bolehAkses("log.lihat") ? `<details class="rc-log"><summary>Log perubahan</summary><div></div></details>` : ""}`}`,
      pasang(el) {
        el.querySelector("[data-tarik]")?.addEventListener("click", () => { p.tutup(); aksiTarik(x); });
        el.querySelectorAll("[data-kembali]").forEach((b) => b.addEventListener("click", () => {
          p.tutup();
          denganAlasan(`Kembalikan ${namaDokumen(b.dataset.kembali)} ke biro`, "Dokumen dianggap kembali ke Biro Jasa untuk diperbaiki. Tulis alasannya.",
            (a) => kembalikanKeBiro(x.id, b.dataset.kembali, a), "Dokumen dikembalikan ke biro.");
        }));
        const kor = el.querySelector(".rc-koreksi");
        if (kor && !kor.children.length) kor.innerHTML = `<p class="petunjuk">Tidak ada yang bisa dikoreksi di tahap ini.</p>`;
        const log = el.querySelector(".rc-log");
        log?.addEventListener("toggle", async () => {
          if (!log.open || log.dataset.muat) return;
          log.dataset.muat = "1";
          log.querySelector("div").innerHTML = htmlRiwayatDokumen(
            await muatRiwayatDokumen("dokumen_kendaraan", x.id, 10)) || `<p class="petunjuk">Belum ada log.</p>`;
        });
        if (idBast.size) isiBastRinci(el.querySelector("#rc-bast"), [...idBast]);
      },
    });
    async function isiBastRinci(target, ids) {
      const data = (await Promise.all(ids.map(async (id) => {
        try { const s = await getDoc(doc(dbase, "bast", id)); return s.exists() ? { id, ...s.data() } : null; }
        catch { return null; }
      }))).filter(Boolean).sort((a, b) => (a.dibuatPada?.seconds || 0) - (b.dibuatPada?.seconds || 0));
      if (!target.isConnected) return;
      pasangTabelBast(target, data, () => p.tutup());
    }
  }

  // ── Daftar BAST (rincian & arsip) ─────────────────────────────
  function pasangTabelBast(target, data, sebelumBatal) {
    target.innerHTML = data.length ? `<ul class="bast-daftar">${data.map((b, i) => `<li>
      <div><b class="mono">${aman(b.noBast)}</b><span>${aman(ARAH[b.arah]?.label || "")} · ${tanggal(b.dibuatPada)}</span>
        <small>${aman(b.pihak2Nama || "")} · ${b.item.length === 1 ? aman(b.item[0].pembeliNama) : `${b.item.length} SPK`} ·
          ${aman([...new Set(b.item.flatMap((x) => x.dokumen))].map(namaDokumen).join(", "))}</small></div>
      <span class="tanda tanda--${STATUS_BAST[b.status]?.warna || "batal"}">${STATUS_BAST[b.status]?.label || ""}</span>
      <button type="button" class="tombol tombol--kecil" data-lihat="${i}">Lihat</button>
      ${b.status === "selesai" && sesi.peran === "owner"
        ? `<button type="button" class="tombol tombol--kecil tombol--polos" data-batal="${i}">Batalkan</button>` : ""}
    </li>`).join("")}</ul>` : `<p class="petunjuk">Tidak ada BAST yang cocok.</p>`;
    target.querySelectorAll("[data-lihat]").forEach((b) =>
      b.addEventListener("click", () => tampilBast(data[b.dataset.lihat])));
    target.querySelectorAll("[data-batal]").forEach((b) => b.addEventListener("click", () => {
      sebelumBatal();
      aksiBatalBast(data[b.dataset.batal]);
    }));
  }

  async function panelArsip() {
    const p = bukaPanel({
      judul: "Arsip BAST", sub: "300 BAST terakhir",
      isi: `<input class="isian" id="ar-cari" type="search" placeholder="Cari No. BAST, nama, atau No. SPK" aria-label="Cari BAST">
        ${biroSaya ? "" : `<select class="isian" id="ar-arah" aria-label="Arah serah terima"><option value="">Semua arah</option>
          ${Object.entries(ARAH).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join("")}</select>`}
        <div id="ar-daftar"><p class="petunjuk">Memuat…</p></div>`,
    });
    const target = p.el.querySelector("#ar-daftar");
    let data = [];
    try {
      const snap = await getDocs(biroSaya
        ? query(collection(dbase, "bast"), where("biroJasaId", "==", sesi.biroJasaId))
        : query(collection(dbase, "bast"), orderBy("dibuatPada", "desc"), limit(300)));
      data = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.dibuatPada?.seconds || 0) - (a.dibuatPada?.seconds || 0)).slice(0, 300);
    } catch (err) {
      target.innerHTML = `<p class="petunjuk">Gagal memuat: ${aman(err.message)}</p>`;
      return;
    }
    const cari = p.el.querySelector("#ar-cari"), arah = p.el.querySelector("#ar-arah");
    const tampil = () => {
      const kata = cari.value.trim().toLowerCase();
      pasangTabelBast(target, data.filter((b) => (!arah?.value || b.arah === arah.value) && (!kata ||
        [b.noBast, b.pihak1Nama, b.pihak2Nama, ...b.item.flatMap((i) => [i.spkNo, i.pembeliNama, i.noPolisi, i.noBpkb])]
          .some((v) => String(v || "").toLowerCase().includes(kata)))), () => p.tutup());
    };
    cari.addEventListener("input", tampil);
    arah?.addEventListener("change", tampil);
    tampil();
  }

  // ── Pemasangan ────────────────────────────────────────────────
  tahapEl.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tahap]");
    if (!b) return;
    tahap = b.dataset.tahap;
    tampilMaks = PER_HALAMAN;
    terpilih.clear();
    gambar();
  });
  cariEl.addEventListener("input", () => { tampilMaks = PER_HALAMAN; gambar(); });
  saringBiroEl?.addEventListener("change", gambar);
  wadah.querySelector("#d-arsip").addEventListener("click", panelArsip);
  daftarEl.addEventListener("change", (e) => {
    if (!e.target.classList.contains("d-pilih")) return;
    if (e.target.checked) terpilih.add(e.target.value); else terpilih.delete(e.target.value);
    e.target.closest(".dok-baris").classList.toggle("dok-baris--pilih", e.target.checked);
    gambarMassal();
  });
  daftarEl.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    if (d.rinci) panelRinci(ambil(d.rinci));
    else if (d.aksi) AKSI[tahap][1]([ambil(d.aksi)]);
    else if (d.progres) panelProgres(ambil(d.progres));
    else if (d.bastTerima) panelTerima(bast[d.bastTerima]);
    else if (d.bastLihat) tampilBast(bast[d.bastLihat]);
    else if (d.bastBatal) aksiBatalBast(bast[d.bastBatal]);
    else if (d.pilihLeasing !== undefined) {
      terpilih.clear();
      saring().filter((x) => tahapDari(x).has("leasing") && (x.dok.leasingId || "") === d.pilihLeasing)
        .forEach((x) => terpilih.add(x.id));
      gambar();
    } else if (b.id === "d-lagi") { tampilMaks += PER_HALAMAN; gambar(); }
  });

  try {
    await muat();
  } catch (err) {
    daftarEl.innerHTML = `<div class="hampa"><p><b>Data dokumen gagal dimuat.</b></p><p>${aman(err.message)}</p>
      ${err.code === "permission-denied" ? `<p>Kemungkinan firestore.rules terbaru belum di-Publish di Firebase Console.</p>` : ""}</div>`;
  }
}
