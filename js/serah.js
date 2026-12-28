// serah.js — mesin serah terima dokumen kendaraan.
//
// Semua perpindahan dokumen lewat file ini. Tiap fungsi menjalankan
// SATU transaksi Firestore: status dokumen, BAST beserta nomornya, dan
// log berubah bersamaan atau tidak sama sekali.
//
// Posisi tiap dokumen (stnkStatus / platStatus / bpkbStatus):
//   belum → diproses → selesai   di Biro Jasa
//   diserahkan                   BAST terbit, menunggu disetujui Admin
//   dikonfirmasi                 di Admin
//   keluar                       sudah di konsumen / leasing (final)
// Berkas awal (berkasStatus):
//   belum_diserahkan | ditolak | ditarik_kembali   di Admin
//   diserahkan                   menunggu disetujui Biro Jasa
//   dikonfirmasi                 di Biro Jasa

import {
  dbase, collection, doc, runTransaction, serverTimestamp, sertakanLog,
  siapkanNomorBulanan, tandaBaru,
} from "./db.js?v=5.2.1";
import { sesi } from "./auth.js?v=5.2.1";
import { SHOWROOM } from "./config.js?v=5.2.1";
import { JENIS, namaDokumen } from "./bast.js?v=5.2.1";
import { sudahLunas } from "./cetak.js?v=5.2.1";
import { buatNotifikasi } from "./notifikasi.js?v=5.2.1";

export const DI_BIRO = ["belum", "diproses", "selesai"];
export const BERKAS_DI_ADMIN = ["belum_diserahkan", "ditolak", "ditarik_kembali"];
const MAKS_ITEM = 50;

const refDok = (id) => doc(dbase, "dokumen_kendaraan", id);
const refSpk = (id) => doc(dbase, "transaksi", id);
export const isKredit = (t) => (t?.caraBayar || []).includes("kredit");
const status = (dok, k) => dok[`${k}Status`] || "belum";

// Identitas yang disalin ke dokumen_kendaraan. Dengan salinan ini akun
// Biro Jasa tidak perlu (dan tidak bisa) membaca SPK, yang memuat harga,
// diskon, cashback, dan fee agen.
export function identitas(t, unit, namaLeasing = "") {
  const pemakai = t.pemakaiSamaDenganPembeli === false && t.pemakai?.nama;
  return {
    transaksiId: t.id, spkNo: t.spkNo || "",
    pembeliNama: t.pembeli?.nama || "-", nik: t.pembeli?.nik || "",
    namaStnk: pemakai || t.pembeli?.nama || "-",
    tipeNama: t.tipeNama || "", warna: t.warna || "",
    unitId: t.unitId || null,
    noRangka: unit?.noRangka || "", noMesin: unit?.noMesin || "",
    kredit: isKredit(t),
    leasingId: isKredit(t) ? t.kredit?.leasingId || null : null,
    leasingNama: isKredit(t) ? namaLeasing : "",
    spkBatal: t.status === "batal",
  };
}

export function dokumenBaru(t, unit, namaLeasing) {
  return {
    id: t.id, ...identitas(t, unit, namaLeasing),
    biroJasaId: null, biroJasaNama: null,
    berkasStatus: "belum_diserahkan",
    stnkStatus: "belum", platStatus: "belum", bpkbStatus: "belum",
  };
}

const barisItem = (dok, dokumen) => ({
  spkId: dok.id || dok.transaksiId, spkNo: dok.spkNo || "", pembeliNama: dok.pembeliNama || "-",
  namaStnk: dok.namaStnk || "", nik: dok.nik || "", tipeNama: dok.tipeNama || "",
  warna: dok.warna || "", noRangka: dok.noRangka || "", noMesin: dok.noMesin || "",
  noPolisi: dok.noPolisi || "", noBpkb: dok.noBpkb || "", dokumen,
});

function pihakAdmin() {
  return { nama: sesi.nama, sebagai: `${{ owner: "Owner", admin_stnk: "Admin STNK" }[sesi.peran] || "Admin"} ${SHOWROOM.nama}` };
}
function pihakBiro(nama) {
  return { nama: nama || "-", sebagai: "Biro Jasa" };
}
function cekJumlah(daftar) {
  if (!daftar.length) throw new Error("Pilih minimal satu SPK.");
  if (daftar.length > MAKS_ITEM) throw new Error(`Maksimal ${MAKS_ITEM} SPK per BAST. Bagi menjadi beberapa BAST.`);
}
const ringkas = (no, item) => `${no} · ${item.map((i) =>
  `${i.spkNo} (${i.dokumen.map(namaDokumen).join(", ")})`).join("; ")}`.slice(0, 900);

function isiBast({ no, arah, statusBast, p1, p2, item, biro, leasing, catatan }) {
  return {
    noBast: no, arah, status: statusBast,
    pihak1Nama: p1.nama, pihak1Sebagai: p1.sebagai,
    pihak2Nama: p2.nama, pihak2Sebagai: p2.sebagai,
    pihak2Kontak: p2.kontak || "", pihak2Ket: p2.ket || "",
    biroJasaId: biro?.id || null, biroJasaNama: biro?.nama || null,
    leasingId: leasing?.id || null, leasingNama: leasing?.nama || null,
    item, spkIds: item.map((i) => i.spkId), catatan: catatan || "",
    dibuatOlehNama: sesi.nama, dibuatOlehPeran: sesi.peran,
    ...tandaBaru(),
  };
}
// Versi untuk langsung ditampilkan (waktu server belum terbaca balik).
const siapTampil = (id, b, tambahan = {}) => {
  const kini = new Date();
  const h = { id, ...b, ...tambahan, dibuatPada: kini };
  if (h.diterimaPada) h.diterimaPada = kini;
  return h;
};

// ── 1. Admin → Biro Jasa: berkas awal ───────────────────────────
// langsung = biro tidak memakai aplikasi; berkas langsung tercatat
// diterima (tanda tangan di kertas BAST).
export async function serahkanBerkas({ baris, biro, kelengkapan, catatan, langsung }) {
  cekJumlah(baris);
  if (!biro) throw new Error("Pilih Biro Jasa.");
  if (!kelengkapan.length) throw new Error("Centang minimal satu berkas yang diserahkan.");
  const refBast = doc(collection(dbase, "bast"));
  const hasil = await runTransaction(dbase, async (trx) => {
    const nomor = await siapkanNomorBulanan(trx, "bast", "BAST");
    const data = [];
    for (const r of baris) {
      const [sD, sT] = [await trx.get(refDok(r.id)), await trx.get(refSpk(r.id))];
      const t = sT.exists() ? sT.data() : null;
      if (!t || t.status === "batal") throw new Error(`${r.dok.spkNo}: SPK sudah dibatalkan atau dihapus.`);
      if (!t.unitId) throw new Error(`${r.dok.spkNo}: masih Indent, belum ada unit.`);
      const lama = sD.exists() ? sD.data() : null;
      if (lama && !BERKAS_DI_ADMIN.includes(lama.berkasStatus || "belum_diserahkan")) {
        throw new Error(`${r.dok.spkNo}: berkas sudah diserahkan. Muat ulang halaman.`);
      }
      data.push({ r, lama });
    }
    const item = data.map(({ r }) => barisItem(r.dok, kelengkapan));
    const b = isiBast({
      no: nomor.nomor, arah: "admin_biro", statusBast: langsung ? "diterima" : "menunggu",
      p1: pihakAdmin(), p2: pihakBiro(biro.nama), item, biro, catatan,
    });
    if (langsung) Object.assign(b, { dicatatAdmin: true, diterimaPada: serverTimestamp(),
      diterimaOleh: sesi.uid, diterimaOlehNama: biro.nama });
    nomor.simpan();
    data.forEach(({ r, lama }) => {
      const isi = {
        ...Object.fromEntries(Object.entries(r.dok).filter(([k]) => k in identitas({ id: r.id }, null))),
        id: r.id, transaksiId: r.id,
        biroJasaId: biro.id, biroJasaNama: biro.nama,
        berkasStatus: langsung ? "dikonfirmasi" : "diserahkan",
        berkasDiserahkanPada: serverTimestamp(),
        berkasDiserahkanOleh: sesi.uid, berkasDiserahkanOlehNama: sesi.nama,
        berkasDikonfirmasiPada: langsung ? serverTimestamp() : null,
        berkasDikonfirmasiOlehNama: langsung ? biro.nama : null,
        berkasDitarikPada: null, berkasDitarikAlasan: null, berkasCatatanTolak: null,
        berkasBastId: refBast.id, berkasBastNo: nomor.nomor,
      };
      // Dokumen yang SUDAH di Admin/konsumen tidak ikut mundur saat
      // berkas diserahkan ulang; yang belum jadi mulai lagi dari awal.
      JENIS.forEach(([k]) => {
        if (!lama || DI_BIRO.includes(status(lama, k))) isi[`${k}Status`] = "belum";
      });
      trx.set(refDok(r.id), isi, { merge: true });
      trx.update(refSpk(r.id), { biroJasaId: biro.id, biroJasaNama: biro.nama });
    });
    trx.set(refBast, b);
    sertakanLog(trx, "bast_terbit", { koleksi: "bast", docId: refBast.id, ringkas: ringkas(nomor.nomor, item) });
    return b;
  });
  if (!langsung) {
    await buatNotifikasi(biro.akunUid, "Berkas baru untuk Anda",
      `${hasil.noBast}: ${hasil.item.length} SPK menunggu disetujui.`, "#/dokumen");
  }
  return siapTampil(refBast.id, hasil);
}

// ── 2. Biro Jasa → Admin: STNK / plat / BPKB jadi ───────────────
// baris: [{ id, dok, dokumen: ["stnk"], noPolisi, noBpkb }]
// Kalau dijalankan Admin (biro tanpa akun), langsung berstatus diterima.
export async function serahkanDokumen({ baris, catatan }) {
  const dipilih = baris.filter((r) => r.dokumen.length);
  if (!dipilih.length) throw new Error("Centang dokumen yang diserahkan.");
  cekJumlah(dipilih);
  dipilih.forEach((r) => {
    if ((r.dokumen.includes("stnk") || r.dokumen.includes("plat")) && !r.noPolisi) {
      throw new Error(`${r.dok.spkNo}: isi No. Polisi.`);
    }
    if (r.dokumen.includes("bpkb") && !r.noBpkb) throw new Error(`${r.dok.spkNo}: isi No. BPKB.`);
  });
  const biro = { id: dipilih[0].dok.biroJasaId, nama: dipilih[0].dok.biroJasaNama };
  if (dipilih.some((r) => r.dok.biroJasaId !== biro.id)) {
    throw new Error("Satu BAST hanya untuk satu Biro Jasa. Pilih SPK dari biro yang sama.");
  }
  const langsung = sesi.peran !== "biro_jasa";
  const refBast = doc(collection(dbase, "bast"));
  let penerima = null;
  const hasil = await runTransaction(dbase, async (trx) => {
    const nomor = await siapkanNomorBulanan(trx, "bast", "BAST");
    for (const r of dipilih) {
      const s = await trx.get(refDok(r.id));
      const d = s.exists() ? s.data() : {};
      if (d.berkasStatus !== "dikonfirmasi") throw new Error(`${r.dok.spkNo}: berkas tidak lagi di Biro Jasa.`);
      const lewat = r.dokumen.find((k) => !DI_BIRO.includes(status(d, k)));
      if (lewat) throw new Error(`${r.dok.spkNo}: ${namaDokumen(lewat)} sudah diserahkan. Muat ulang halaman.`);
      penerima = penerima || d.berkasDiserahkanOleh;
    }
    const item = dipilih.map((r) => barisItem({ ...r.dok, noPolisi: r.noPolisi, noBpkb: r.noBpkb }, r.dokumen));
    const b = isiBast({
      no: nomor.nomor, arah: "biro_admin", statusBast: langsung ? "diterima" : "menunggu",
      p1: pihakBiro(biro.nama),
      p2: langsung ? pihakAdmin() : { nama: SHOWROOM.nama, sebagai: "Admin showroom" },
      item, biro, catatan,
    });
    if (langsung) Object.assign(b, { dicatatAdmin: true, dibuatOlehNama: biro.nama,
      diterimaPada: serverTimestamp(), diterimaOleh: sesi.uid, diterimaOlehNama: sesi.nama });
    nomor.simpan();
    dipilih.forEach((r) => {
      const isi = { diperbaruiPada: serverTimestamp() };
      if (r.noPolisi) isi.noPolisi = r.noPolisi;
      if (r.noBpkb) isi.noBpkb = r.noBpkb;
      r.dokumen.forEach((k) => Object.assign(isi, {
        [`${k}Status`]: langsung ? "dikonfirmasi" : "diserahkan",
        [`${k}DiserahkanPada`]: serverTimestamp(),
        [`${k}DiserahkanOleh`]: sesi.uid, [`${k}DiserahkanOlehNama`]: langsung ? biro.nama : sesi.nama,
        [`${k}BastId`]: refBast.id, [`${k}BastNo`]: nomor.nomor,
        ...(langsung ? { [`${k}DikonfirmasiPada`]: serverTimestamp(),
          [`${k}DikonfirmasiOleh`]: sesi.uid, [`${k}DikonfirmasiOlehNama`]: sesi.nama } : {}),
      }));
      trx.update(refDok(r.id), isi);
    });
    trx.set(refBast, b);
    sertakanLog(trx, "bast_terbit", { koleksi: "bast", docId: refBast.id, ringkas: ringkas(nomor.nomor, item) });
    return b;
  });
  if (!langsung) {
    await buatNotifikasi(penerima, "Dokumen jadi dari Biro Jasa",
      `${biro.nama} menerbitkan ${hasil.noBast}: ${ringkas("", hasil.item).slice(3, 300)}. Menunggu disetujui.`,
      "#/dokumen");
  }
  return siapTampil(refBast.id, hasil);
}

// ── 3. Penerima menyetujui BAST ─────────────────────────────────
// terima: Map spkId → [kode dokumen yang benar-benar diterima].
// Yang tidak dicentang kembali ke pihak yang menyerahkan.
// b.id kosong = serah terima dari versi lama yang belum ber-BAST:
// BAST-nya diterbitkan sekarang.
export async function terimaBast(b, terima, catatan = "") {
  const berkas = b.arah === "admin_biro";
  const kurang = b.item.some((i) => (terima.get(i.spkId) || []).length < i.dokumen.length);
  if (kurang && !catatan) throw new Error("Ada yang tidak dicentang. Isi catatan alasannya.");
  const adaDiterima = b.item.some((i) => (terima.get(i.spkId) || []).length);
  const wakilBiro = berkas && sesi.peran !== "biro_jasa";
  const oleh = wakilBiro ? b.biroJasaNama : sesi.nama;
  const refBast = b.id ? doc(dbase, "bast", b.id) : doc(collection(dbase, "bast"));

  const hasil = await runTransaction(dbase, async (trx) => {
    const nomor = b.id ? null : await siapkanNomorBulanan(trx, "bast", "BAST");
    if (b.id) {
      const s = await trx.get(refBast);
      if (!s.exists() || s.data().status !== "menunggu") {
        throw new Error("BAST ini sudah diproses. Muat ulang halaman.");
      }
    }
    const petaDok = new Map();
    for (const i of b.item) {
      const s = await trx.get(refDok(i.spkId));
      if (!s.exists()) throw new Error(`${i.spkNo}: data dokumen tidak ditemukan.`);
      petaDok.set(i.spkId, s.data());
    }
    const no = b.noBast || nomor.nomor;
    const item = b.item.map((i) => ({ ...i, diterima: terima.get(i.spkId) || [] }));
    const ubah = {
      status: adaDiterima ? "diterima" : "ditolak", item, catatanTerima: catatan,
      diterimaPada: serverTimestamp(), diterimaOleh: sesi.uid, diterimaOlehNama: oleh,
      ...(b.arah === "biro_admin" ? { pihak2Nama: sesi.nama, pihak2Sebagai: pihakAdmin().sebagai } : {}),
      ...(wakilBiro ? { dicatatAdmin: true } : {}),
    };
    if (nomor) nomor.simpan();
    item.forEach((i) => {
      const dok = petaDok.get(i.spkId);
      const isi = { diperbaruiPada: serverTimestamp() };
      if (berkas) {
        if (dok.berkasStatus !== "diserahkan") return;
        const ya = i.diterima.length > 0;
        Object.assign(isi, {
          berkasStatus: ya ? "dikonfirmasi" : "ditolak",
          berkasBastId: refBast.id, berkasBastNo: no,
          berkasCatatanTolak: ya ? null : catatan,
          berkasDikonfirmasiPada: ya ? serverTimestamp() : null,
          berkasDikonfirmasiOleh: sesi.uid, berkasDikonfirmasiOlehNama: oleh,
        });
      } else {
        i.dokumen.forEach((k) => {
          if (status(dok, k) !== "diserahkan") return;
          const ya = i.diterima.includes(k);
          Object.assign(isi, {
            [`${k}Status`]: ya ? "dikonfirmasi" : "selesai",
            [`${k}BastId`]: refBast.id, [`${k}BastNo`]: no,
          }, ya ? {
            [`${k}DikonfirmasiPada`]: serverTimestamp(),
            [`${k}DikonfirmasiOleh`]: sesi.uid, [`${k}DikonfirmasiOlehNama`]: sesi.nama,
          } : { catatanBiro: `${namaDokumen(k)} tidak diterima Admin: ${catatan}` });
        });
      }
      trx.update(refDok(i.spkId), isi);
    });
    if (b.id) trx.update(refBast, ubah);
    else {
      const { id, lama, ...dasar } = b;
      trx.set(refBast, { ...dasar, ...ubah, noBast: no, ...tandaBaru() });
    }
    sertakanLog(trx, "bast_diterima", { koleksi: "bast", docId: refBast.id,
      ringkas: `${no}${catatan ? ` · ${catatan}` : ""}` });
    return { ...b, ...ubah, noBast: no };
  });
  await buatNotifikasi(b.dibuatOleh, adaDiterima ? "BAST disetujui" : "BAST tidak diterima",
    `${hasil.noBast} ${adaDiterima ? "diterima" : "tidak diterima"} oleh ${oleh}.${catatan ? ` Catatan: ${catatan}` : ""}`,
    "#/dokumen");
  return { ...hasil, id: refBast.id, diterimaPada: new Date(), dibuatPada: b.dibuatPada || new Date() };
}

// ── 4 & 5. Admin → Konsumen, Admin → Leasing ────────────────────
export async function keluarkanDokumen({ arah, baris, penerima, leasing, catatan }) {
  const keLeasing = arah === "admin_leasing";
  const dipilih = baris.filter((r) => r.dokumen.length);
  if (!dipilih.length) throw new Error("Centang dokumen yang diserahkan.");
  cekJumlah(dipilih);
  if (!penerima.nama) throw new Error(keLeasing ? "Isi nama petugas leasing yang menerima." : "Isi nama penerima.");
  const refBast = doc(collection(dbase, "bast"));
  const hasil = await runTransaction(dbase, async (trx) => {
    const nomor = await siapkanNomorBulanan(trx, "bast", "BAST");
    const segar = new Map(), samakan = [];
    for (const r of dipilih) {
      const [sD, sT] = [await trx.get(refDok(r.id)), await trx.get(refSpk(r.id))];
      const d = sD.exists() ? sD.data() : {};
      const t = sT.exists() ? sT.data() : {};
      const no = r.dok.spkNo;
      if (t.status === "batal") throw new Error(`${no}: SPK sudah dibatalkan.`);
      const bukan = r.dokumen.find((k) => status(d, k) !== "dikonfirmasi");
      if (bukan) throw new Error(`${no}: ${namaDokumen(bukan)} tidak sedang di Admin. Muat ulang halaman.`);
      if (r.dokumen.includes("bpkb")) {
        if (keLeasing !== isKredit(t)) {
          throw new Error(isKredit(t) ? `${no}: penjualan kredit, BPKB diserahkan ke leasing.`
            : `${no}: penjualan cash, BPKB diserahkan ke konsumen.`);
        }
        if (keLeasing && t.kredit?.leasingId !== leasing?.id) {
          throw new Error(`${no}: leasing SPK ini berbeda. Satu BAST untuk satu leasing.`);
        }
        if (!keLeasing && !sudahLunas(t)) {
          throw new Error(`${no}: belum lunas. BPKB hanya bisa diserahkan setelah lunas.`);
        }
        // Server memeriksa statusBayar. SPK lama kadang belum disegarkan
        // (mis. diskon disetujui setelah pelunasan), jadi disamakan di sini.
        if (!keLeasing && t.statusBayar !== "lunas") samakan.push(r.id);
      }
      segar.set(r.id, d);
    }
    const item = dipilih.map((r) => barisItem({ ...r.dok, ...segar.get(r.id), id: r.id }, r.dokumen));
    const b = isiBast({
      no: nomor.nomor, arah, statusBast: "selesai", p1: pihakAdmin(),
      p2: { nama: penerima.nama, sebagai: keLeasing ? `Petugas ${leasing.nama}` : penerima.sebagai,
        kontak: penerima.kontak, ket: penerima.ket },
      item, leasing, catatan,
    });
    nomor.simpan();
    samakan.forEach((id) => trx.update(refSpk(id), { statusBayar: "lunas" }));
    dipilih.forEach((r) => {
      const isi = { diperbaruiPada: serverTimestamp() };
      r.dokumen.forEach((k) => Object.assign(isi, {
        [`${k}Status`]: "keluar", [`${k}KeluarKe`]: keLeasing ? "leasing" : "konsumen",
        [`${k}KeluarNama`]: keLeasing ? `${penerima.nama} (${leasing.nama})` : penerima.nama,
        [`${k}KeluarPada`]: serverTimestamp(), [`${k}KeluarOlehNama`]: sesi.nama,
        [`${k}KeluarBastId`]: refBast.id, [`${k}KeluarBastNo`]: nomor.nomor,
      }));
      trx.update(refDok(r.id), isi);
    });
    trx.set(refBast, b);
    sertakanLog(trx, "bast_terbit", { koleksi: "bast", docId: refBast.id, ringkas: ringkas(nomor.nomor, item) });
    return b;
  });
  return siapTampil(refBast.id, hasil);
}

// ── 6. Motor → Konsumen ─────────────────────────────────────────
export async function serahkanMotor({ x, perlengkapan, penerima, catatan }) {
  if (!penerima.nama) throw new Error("Isi nama penerima.");
  if (!perlengkapan.includes("kunci")) throw new Error("Kunci belum dicentang. Motor tidak bisa diserahkan tanpa kunci.");
  const refBast = doc(collection(dbase, "bast"));
  const hasil = await runTransaction(dbase, async (trx) => {
    const nomor = await siapkanNomorBulanan(trx, "bast", "BAST");
    const sD = await trx.get(refDok(x.id)), sT = await trx.get(refSpk(x.id));
    const d = sD.exists() ? sD.data() : {}, t = sT.exists() ? sT.data() : {};
    if (!t.unitId || t.status === "batal") throw new Error("SPK ini batal atau belum punya unit.");
    if (d.motorStatus === "keluar") throw new Error("Motor sudah diserahkan. Muat ulang halaman.");
    const item = [barisItem({ ...x.dok, ...d, id: x.id }, ["motor", ...perlengkapan])];
    const b = isiBast({ no: nomor.nomor, arah: "motor_konsumen", statusBast: "selesai", p1: pihakAdmin(), p2: penerima, item, catatan });
    nomor.simpan();
    const isi = { motorStatus: "keluar", motorKeluarKe: "konsumen", motorKeluarNama: penerima.nama,
      motorKeluarPada: serverTimestamp(), motorKeluarOlehNama: sesi.nama,
      motorKeluarBastId: refBast.id, motorKeluarBastNo: nomor.nomor };
    if (sD.exists()) trx.update(refDok(x.id), isi); else trx.set(refDok(x.id), { ...x.dok, ...isi });
    trx.set(refBast, b);
    sertakanLog(trx, "bast_terbit", { koleksi: "bast", docId: refBast.id, ringkas: ringkas(nomor.nomor, item) });
    return b;
  });
  return siapTampil(refBast.id, hasil);
}
// Motor yang sudah dibawa konsumen sebelum fitur ini ada: ditandai saja.
export async function tandaiMotorLama(baris) {
  cekJumlah(baris);
  await runTransaction(dbase, async (trx) => {
    const ada = [];
    for (const x of baris) ada.push((await trx.get(refDok(x.id))).exists());
    baris.forEach((x, i) => {
      const isi = { motorStatus: "keluar", motorKeluarKe: "konsumen", motorKeluarNama: x.dok.pembeliNama,
        motorKeluarPada: serverTimestamp(), motorKeluarOlehNama: sesi.nama, motorTanpaBast: true };
      if (ada[i]) trx.update(refDok(x.id), isi); else trx.set(refDok(x.id), { ...x.dok, ...isi });
    });
    sertakanLog(trx, "motor_ditandai_diserahkan", { koleksi: "dokumen_kendaraan",
      ringkas: baris.map((x) => x.dok.spkNo).join(", ").slice(0, 900) });
  });
}

// ── Pembatalan & koreksi ────────────────────────────────────────
export async function batalkanBast(b, alasan) {
  await runTransaction(dbase, async (trx) => {
    const refBast = b.id ? doc(dbase, "bast", b.id) : null;
    if (refBast) {
      const s = await trx.get(refBast);
      const boleh = ["admin_biro", "biro_admin"].includes(b.arah) ? "menunggu" : "selesai";
      if (!s.exists() || s.data().status !== boleh) throw new Error("BAST ini sudah berubah. Muat ulang halaman.");
    }
    const petaDok = new Map();
    for (const i of b.item) {
      const s = await trx.get(refDok(i.spkId));
      if (s.exists()) petaDok.set(i.spkId, s.data());
    }
    b.item.forEach((i) => {
      const dok = petaDok.get(i.spkId);
      if (!dok) return;
      const isi = { diperbaruiPada: serverTimestamp() };
      if (b.arah === "admin_biro") {
        if (dok.berkasStatus !== "diserahkan") return;
        Object.assign(isi, { berkasStatus: "belum_diserahkan", biroJasaId: null, biroJasaNama: null });
        trx.update(refSpk(i.spkId), { biroJasaId: null, biroJasaNama: null });
      } else if (b.arah === "biro_admin") {
        i.dokumen.forEach((k) => {
          if (status(dok, k) === "diserahkan") isi[`${k}Status`] = "selesai";
        });
      } else {
        i.dokumen.forEach((k) => {
          if (dok[`${k}KeluarBastId`] !== b.id) return;
          Object.assign(isi, { [`${k}Status`]: "dikonfirmasi", [`${k}KeluarKe`]: null,
            [`${k}KeluarNama`]: null, [`${k}KeluarPada`]: null, [`${k}KeluarBastId`]: null,
            [`${k}KeluarBastNo`]: null });
        });
      }
      trx.update(refDok(i.spkId), isi);
    });
    if (refBast) {
      trx.update(refBast, { status: "dibatalkan", alasanBatal: alasan,
        dibatalkanPada: serverTimestamp(), dibatalkanOleh: sesi.uid, dibatalkanOlehNama: sesi.nama });
    }
    sertakanLog(trx, "bast_dibatalkan", { koleksi: "bast", docId: b.id || "",
      ringkas: `${b.noBast || b.item.map((i) => i.spkNo).join(", ")} · ${alasan}` });
  });
}

// Berkas ditarik dari Biro Jasa (ganti biro, SPK batal, dst).
export async function tarikBerkas(id, alasan) {
  await runTransaction(dbase, async (trx) => {
    const s = await trx.get(refDok(id));
    const d = s.data() || {};
    if (!["dikonfirmasi", "diserahkan"].includes(d.berkasStatus)) throw new Error("Berkas tidak sedang di Biro Jasa.");
    const antre = JENIS.find(([k]) => status(d, k) === "diserahkan");
    if (antre) throw new Error(`${antre[1]} sedang menunggu disetujui Admin. Proses BAST-nya dulu.`);
    trx.update(refDok(id), {
      berkasStatus: "ditarik_kembali", berkasDitarikPada: serverTimestamp(),
      berkasDitarikOleh: sesi.uid, berkasDitarikOlehNama: sesi.nama, berkasDitarikAlasan: alasan,
    });
    sertakanLog(trx, "berkas_ditarik_kembali", { koleksi: "dokumen_kendaraan", docId: id,
      ringkas: `${d.spkNo} · dari ${d.biroJasaNama || "-"} · ${alasan}` });
  });
}

// Dokumen di Admin ternyata salah cetak: balik ke Biro Jasa.
export async function kembalikanKeBiro(id, k, alasan) {
  await runTransaction(dbase, async (trx) => {
    const s = await trx.get(refDok(id));
    const d = s.data() || {};
    if (status(d, k) !== "dikonfirmasi") throw new Error(`${namaDokumen(k)} tidak sedang di Admin.`);
    if (d.berkasStatus !== "dikonfirmasi") throw new Error("Berkas tidak lagi di Biro Jasa. Serahkan berkasnya dulu.");
    trx.update(refDok(id), { [`${k}Status`]: "diproses",
      catatanBiro: `${namaDokumen(k)} dikembalikan Admin: ${alasan}`, diperbaruiPada: serverTimestamp() });
    sertakanLog(trx, "dokumen_dikembalikan_biro", { koleksi: "dokumen_kendaraan", docId: id,
      ringkas: `${d.spkNo} · ${namaDokumen(k)} · ${alasan}` });
  });
}

export async function simpanProgres(id, isian) {
  await runTransaction(dbase, async (trx) => {
    const s = await trx.get(refDok(id));
    const d = s.data() || {};
    if (d.berkasStatus !== "dikonfirmasi") throw new Error("Berkas tidak lagi di Biro Jasa.");
    const isi = { noPolisi: isian.noPolisi || null, noBpkb: isian.noBpkb || null,
      estimasiSelesai: isian.estimasiSelesai || null, catatanBiro: isian.catatanBiro || "",
      diperbaruiPada: serverTimestamp() };
    // Dokumen yang sudah keluar dari tangan biro tidak bisa diubah.
    JENIS.forEach(([k]) => {
      if (isian[k] && DI_BIRO.includes(isian[k]) && DI_BIRO.includes(status(d, k))) isi[`${k}Status`] = isian[k];
    });
    trx.update(refDok(id), isi);
    sertakanLog(trx, "dokumen_progres", { koleksi: "dokumen_kendaraan", docId: id,
      ringkas: `${d.spkNo} · ${JENIS.filter(([k]) => isi[`${k}Status`]).map(([k, l]) =>
        `${l}: ${isi[`${k}Status`]}`).join(", ")}` });
  });
}
