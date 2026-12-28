// db.js — semua akses Firestore lewat file ini.
// Tidak ada file lain yang boleh memanggil Firestore langsung,
// supaya log aktivitas tidak pernah terlewat.

import { initializeApp }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc, deleteField, runTransaction,
  serverTimestamp, writeBatch, query, where, orderBy, limit, onSnapshot,
  getDocs, increment,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth, EmailAuthProvider, reauthenticateWithCredential, updatePassword,
  updateEmail }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

import { FIREBASE, MODE_UJI, ZONA } from "./config.js?v=5.2.1";

export const app = initializeApp(FIREBASE);
export const auth = getAuth(app);

// Cache lokal permanen — inilah yang membuat aplikasi tetap bisa
// dipakai sales di lapangan saat sinyal hilang.
export const dbase = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager(),
  }),
});

export {
  collection, doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc, deleteField, runTransaction,
  serverTimestamp, writeBatch, query, where, orderBy, limit, onSnapshot,
  getDocs, increment, EmailAuthProvider, reauthenticateWithCredential,
  updatePassword, updateEmail,
};

// ── Status koneksi ────────────────────────────────────────────
const pendengarKoneksi = [];
export function saatKoneksiBerubah(fn) {
  pendengarKoneksi.push(fn);
  fn(navigator.onLine);
}
function siarkan() {
  pendengarKoneksi.forEach((fn) => fn(navigator.onLine));
}
window.addEventListener("online", siarkan);
window.addEventListener("offline", siarkan);

// ── Log aktivitas ─────────────────────────────────────────────
// Dicatat untuk semua tindakan tanpa kecuali. Dokumen log tidak
// bisa diubah atau dihapus siapa pun — diatur di firestore.rules.
export function barisLog(aksi, detail = {}) {
  const u = auth.currentUser;
  return {
    uid: u ? u.uid : "anonim",
    email: u ? u.email : "",
    aksi,
    ...detail,
    uji: MODE_UJI,
    pada: serverTimestamp(),
  };
}

export async function catat(aksi, detail = {}) {
  try {
    await addDoc(collection(dbase, "audit_log"), barisLog(aksi, detail));
  } catch (e) {
    // Log gagal tidak boleh menggagalkan pekerjaan pengguna.
    console.warn("Log gagal:", e);
  }
}

// Untuk aksi penting: log ditulis dalam batch yang sama dengan
// perubahannya, supaya keduanya berhasil atau keduanya batal.
export function sertakanLog(batch, aksi, detail = {}) {
  batch.set(doc(collection(dbase, "audit_log")), barisLog(aksi, detail));
}

// ── Penomoran berurutan ───────────────────────────────────────
// Nomor SPK dan kuitansi tidak boleh loncat atau kembar.
export async function nomorBerikutnya(kunci, awalan) {
  const ref = doc(dbase, "counters", kunci);
  const angka = await runTransaction(dbase, async (t) => {
    const snap = await t.get(ref);
    const berikut = (snap.exists() ? snap.data().terakhir : 0) + 1;
    t.set(ref, { terakhir: berikut, diubah: serverTimestamp() },
          { merge: true });
    return berikut;
  });
  const thn = new Date().getFullYear();
  return `${awalan}/${thn}/${String(angka).padStart(4, "0")}`;
}

// ── Penomoran BULANAN dengan bulan romawi ────────────────────
// Format: SPK/2026/IX/0001. Counter-nya per bulan (kunci
// "spk_2026_09"), jadi nomor urut otomatis mulai lagi dari 0001
// setiap ganti bulan. Bulan & tahun diambil dari zona waktu
// showroom (bukan jam perangkat yang mungkin salah zona).
const ROMAWI = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

export function bulanTahunSekarang(d = new Date()) {
  const [thn, bln] = d.toLocaleDateString("en-CA", { timeZone: ZONA }).split("-");
  return { tahun: Number(thn), bulan: Number(bln) };
}

export async function nomorBerikutnyaBulanan(kunci, awalan) {
  const { tahun, bulan } = bulanTahunSekarang();
  const ref = doc(dbase, "counters", `${kunci}_${tahun}_${String(bulan).padStart(2, "0")}`);
  const angka = await runTransaction(dbase, async (t) => {
    const snap = await t.get(ref);
    const berikut = (snap.exists() ? snap.data().terakhir : 0) + 1;
    t.set(ref, { terakhir: berikut, diubah: serverTimestamp() }, { merge: true });
    return berikut;
  });
  return `${awalan}/${tahun}/${ROMAWI[bulan - 1]}/${String(angka).padStart(4, "0")}`;
}

// Versi yang dipakai DI DALAM transaksi lain (mis. BAST): nomor baru
// hanya terpakai kalau seluruh transaksinya berhasil, jadi tidak ada
// nomor yang loncat. Panggil sebelum penulisan apa pun, lalu
// panggil simpan() bersama penulisan lainnya.
export async function siapkanNomorBulanan(trx, kunci, awalan) {
  const { tahun, bulan } = bulanTahunSekarang();
  const ref = doc(dbase, "counters", `${kunci}_${tahun}_${String(bulan).padStart(2, "0")}`);
  const snap = await trx.get(ref);
  const angka = (snap.exists() ? snap.data().terakhir : 0) + 1;
  return {
    nomor: `${awalan}/${tahun}/${ROMAWI[bulan - 1]}/${String(angka).padStart(4, "0")}`,
    simpan: () => trx.set(ref, { terakhir: angka, diubah: serverTimestamp() }, { merge: true }),
  };
}

// Nomor kuitansi yang IKUT nomor SPK-nya — KWT/2026/0002-1,
// KWT/2026/0002-2, dst (bukan urutan global lintas-SPK) — supaya
// dari nomornya saja sudah kelihatan itu punya SPK yang mana.
// Counter-nya per-SPK (kunci unik per dokumen transaksi), tetap
// atomik lewat runTransaction — jadi dua kuitansi tidak bisa
// kebagian angka urut yang sama persis buat SPK yang sama, sekalipun
// dicetak dari dua perangkat berbeda hampir bersamaan.
export async function nomorKuitansiSpk(spkId, spkNo) {
  const ref = doc(dbase, "counters", `kuitansi_${spkId}`);
  const urut = await runTransaction(dbase, async (t) => {
    const snap = await t.get(ref);
    const berikut = (snap.exists() ? snap.data().terakhir : 0) + 1;
    t.set(ref, { terakhir: berikut, diubah: serverTimestamp() },
          { merge: true });
    return berikut;
  });
  // spkNo formatnya "SPK/2026/IX/0002" (atau format lama
  // "SPK/2026/0002") — ambil bagian setelah "SPK/", ganti awalannya
  // jadi "KWT" → KWT/2026/IX/0002-1.
  const bagian = (spkNo || "").split("/").slice(1).join("/") || "0000/0000";
  return `KWT/${bagian}-${urut}`;
}

// ── Indeks unik ───────────────────────────────────────────────
// Firestore tidak punya penjamin keunikan. Ini mencegah satu
// nomor rangka masuk dua kali dan merusak stok.
export async function pakaiNilaiUnik(koleksiIndeks, nilai, pemilikId) {
  const ref = doc(dbase, koleksiIndeks, String(nilai).toUpperCase());
  await runTransaction(dbase, async (t) => {
    const snap = await t.get(ref);
    if (snap.exists() && snap.data().pemilik !== pemilikId) {
      throw new Error(`${nilai} sudah terdaftar di sistem.`);
    }
    t.set(ref, { pemilik: pemilikId, pada: serverTimestamp() });
  });
  return ref;
}

// Penanda data uji, dipasang di setiap dokumen baru supaya bisa
// dibersihkan sekaligus sebelum showroom mulai jalan.
export function tandaBaru() {
  return {
    uji: MODE_UJI,
    dibuatOleh: auth.currentUser ? auth.currentUser.uid : null,
    dibuatPada: serverTimestamp(),
  };
}
