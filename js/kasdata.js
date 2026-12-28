// kasdata.js — inti buku kas: akun, kategori, dan satu-satunya jalan
// untuk menulis catatan kas.
//
// kas/{id}            satu baris uang masuk/keluar. Tidak pernah dihapus;
//                     yang salah dibatalkan, dan tetap terlihat.
// kas_bulan/{YYYY-MM} jumlah masuk/keluar per akun, diperbarui dalam
//                     transaksi yang sama. Dari sini saldo dihitung tanpa
//                     membaca seluruh catatan sejak awal.
// kas_saldo/{akun}    saldo awal per 1 Januari 2027.
// kas_tutup/{tanggal} hasil hitung fisik uang tunai per hari.

import { dbase, collection, doc, runTransaction, serverTimestamp, bulanTahunSekarang,
  increment, tandaBaru } from "./db.js?v=5.2.1";
import { sesi } from "./auth.js?v=5.2.1";
import { kunciHari } from "./ui.js?v=5.2.1";
import { muatRekening, rekeningDari } from "./rekening.js?v=5.2.1";

// Buku kas dimulai pada tanggal ini. Uang sebelum itu sudah termasuk di
// saldo awal, jadi tidak ikut dicatat.
export const KAS_MULAI = "2027-01-01";
export const TUNAI = { id: "tunai", nama: "Kas tunai" };

export const KATEGORI_MASUK = ["Pendapatan lain", "Setoran modal", "Pengembalian dana", "Lain-lain"];
// biaya: true = mengurangi laba bersih di laporan.
export const KATEGORI_KELUAR = [
  { nama: "Gaji & insentif", biaya: true },
  { nama: "Listrik, air, internet", biaya: true },
  { nama: "Sewa & perawatan", biaya: true },
  { nama: "Operasional kantor", biaya: true },
  { nama: "Transportasi & pengiriman", biaya: true },
  { nama: "Pemasaran", biaya: true },
  { nama: "Pajak & perizinan", biaya: true },
  { nama: "Pengembalian uang muka", biaya: false },
  { nama: "Pembayaran ke main dealer", biaya: false, khusus: true },
  { nama: "Penarikan pemilik", biaya: false, khusus: true },
  { nama: "Lain-lain", biaya: true },
];
export const kategoriBiaya = new Set(KATEGORI_KELUAR.filter((k) => k.biaya).map((k) => k.nama));

const ROMAWI = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

export function akunRekening(r) {
  return r ? { id: r.id, nama: `${r.bank} ${r.nomor}` } : null;
}
// Semua akun yang bisa dipilih: kas tunai + rekening aktif di Master Rekening.
export async function muatAkun() {
  const rek = await muatRekening();
  return [TUNAI, ...rek.filter((r) => r.aktif !== false).map(akunRekening)];
}

// Jalankan perubahan data + catatan kas dalam SATU transaksi.
//   fn(trx, kas): lakukan semua trx.get lebih dulu, baru menulis.
//   kas.tambah({...}) mengembalikan nomornya, atau null kalau tanggalnya
//   sebelum buku kas dimulai.
export async function denganKas(fn) {
  return runTransaction(dbase, async (trx) => {
    const { tahun, bulan } = bulanTahunSekarang();
    const refNo = doc(dbase, "counters", `kas_${tahun}_${String(bulan).padStart(2, "0")}`);
    const snap = await trx.get(refNo);
    const awal = snap.exists() ? snap.data().terakhir : 0;
    let angka = awal;
    const rekap = {}; // { "2027-01": { akunId: { masuk, keluar } } }
    const rekam = (tanggal, akunId, arah, jumlah) => {
      const b = (rekap[tanggal.slice(0, 7)] ||= {});
      const a = (b[akunId] ||= { masuk: 0, keluar: 0 });
      a[arah] += jumlah;
    };
    const kas = {
      tambah(d) {
        if (!(d.jumlah > 0)) return null;
        const tanggal = d.tanggal || kunciHari();
        if (tanggal < KAS_MULAI) return null;
        angka++;
        const noKas = `KAS/${tahun}/${ROMAWI[bulan - 1]}/${String(angka).padStart(4, "0")}`;
        trx.set(doc(collection(dbase, "kas")), {
          noKas, tanggal, arah: d.arah, jumlah: Math.round(d.jumlah),
          akunId: d.akun.id, akunNama: d.akun.nama, kategori: d.kategori,
          keterangan: d.keterangan || "", pihak: d.pihak || "", sumber: d.sumber || "manual",
          refIds: d.refIds || (d.refId ? [d.refId] : []), refNo: d.refNo || "", pasangan: d.pasangan || null,
          status: "sah", dibuatOlehNama: sesi.nama, ...tandaBaru(),
        });
        rekam(tanggal, d.akun.id, d.arah, Math.round(d.jumlah));
        return noKas;
      },
      // Membatalkan catatan yang sudah ada: barisnya tetap, jumlahnya
      // dikeluarkan dari rekap.
      batalkan(id, data, alasan) {
        trx.update(doc(dbase, "kas", id), { status: "batal", alasanBatal: alasan,
          dibatalkanOleh: sesi.uid, dibatalkanOlehNama: sesi.nama, dibatalkanPada: serverTimestamp() });
        rekam(data.tanggal, data.akunId, data.arah, -data.jumlah);
      },
    };
    const hasil = await fn(trx, kas);
    if (angka > awal) trx.set(refNo, { terakhir: angka, diubah: serverTimestamp() }, { merge: true });
    Object.entries(rekap).forEach(([bln, akun]) => {
      trx.set(doc(dbase, "kas_bulan", bln), { akun: Object.fromEntries(Object.entries(akun).map(([id, a]) =>
        [id, { masuk: increment(a.masuk), keluar: increment(a.keluar) }])) }, { merge: true });
    });
    return hasil;
  });
}

// ── Pembayaran SPK ──────────────────────────────────────────────
// Pembayaran pertama: pembagian tunai/transfer diambil dari SPK.
export async function akunPembayaranAwal(t, jumlah) {
  await muatRekening();
  const rek = akunRekening(rekeningDari(t.rekeningId)) || { id: "transfer", nama: "Transfer (rekening belum dipilih)" };
  const cara = t.caraBayar || [];
  if (cara.includes("tunai") && cara.includes("transfer")) {
    const tunai = Math.min(t.jumlahTunai || 0, jumlah);
    return [{ ...TUNAI, jumlah: tunai }, { ...rek, jumlah: jumlah - tunai }].filter((a) => a.jumlah > 0);
  }
  return [{ ...(cara.includes("transfer") && !cara.includes("tunai") ? rek : TUNAI), jumlah }];
}

export function kasPembayaran(kas, t, entri) {
  (entri.akun || []).forEach((a) => kas.tambah({
    arah: "masuk", jumlah: a.jumlah, akun: a, tanggal: kunciHari(entri.tanggal),
    kategori: "Pembayaran SPK", sumber: "pembayaran", refId: t.id, refNo: t.spkNo,
    pihak: entri.sumberNama, keterangan: `${entri.keterangan} · ${entri.kuitansiNo}`,
  }));
}

// Pastikan pembayaran SPK belum berubah sejak layar ini dibuka. Dipanggil
// di awal transaksi, sebelum menulis apa pun.
export async function pastikanSegar(trx, t) {
  const s = await trx.get(doc(dbase, "transaksi", t.id));
  if (!s.exists()) throw new Error("SPK ini sudah tidak ada.");
  const kini = s.data(), jejak = (r) => JSON.stringify((r || []).map((x) => [x.kuitansiNo, x.jumlah]));
  if ((kini.status || "") !== (t.status || "") || jejak(kini.riwayatBayar) !== jejak(t.riwayatBayar)) {
    throw new Error("Pembayaran atau status SPK ini baru saja berubah. Muat ulang halaman.");
  }
}

// Isi tiap akun dari satu pembayaran. Kalau jumlahnya pernah dikoreksi,
// pengurangan diambil dari akun pertama dulu lalu berikutnya; penambahan
// masuk ke akun pertama.
export function porsiAkun(r) {
  if (!r?.akun?.length) return [];
  let beda = (r.jumlah || 0) - r.akun.reduce((s, a) => s + (a.jumlah || 0), 0);
  return r.akun.map((a) => {
    const n = Math.max((a.jumlah || 0) + beda, 0);
    beda = Math.min((a.jumlah || 0) + beda, 0);
    return { id: a.id, nama: a.nama, jumlah: n };
  });
}

// Pembayaran yang sudah masuk kas lalu dikoreksi/dihapus: selisihnya
// dicatat sebagai baris koreksi hari ini, baris lama tidak diubah.
export function kasKoreksiRiwayat(kas, t, lama, baru, alasan) {
  const peta = new Map((baru || []).map((r) => [r.kuitansiNo, r]));
  (lama || []).filter((r) => r.akun?.length && kunciHari(r.tanggal?.toDate ? r.tanggal.toDate() : new Date(r.tanggal)) >= KAS_MULAI)
    .forEach((r) => {
      const dulu = porsiAkun(r), jadi = porsiAkun(peta.get(r.kuitansiNo));
      const isi = (daftar, id) => daftar.find((a) => a.id === id)?.jumlah || 0;
      [...dulu, ...jadi.filter((a) => !dulu.some((b) => b.id === a.id))].forEach((akun) => {
        const n = isi(jadi, akun.id) - isi(dulu, akun.id);
        if (n) kas.tambah({ arah: n > 0 ? "masuk" : "keluar", jumlah: Math.abs(n), akun,
          kategori: "Koreksi pembayaran", sumber: "koreksi", refId: t.id, refNo: t.spkNo,
          pihak: r.sumberNama || "", keterangan: `Koreksi ${r.kuitansiNo}${alasan ? ` · ${alasan}` : ""}` });
      });
    });
}
