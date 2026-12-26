// perusahaan.js — Profil Perusahaan: alamat, telepon/HP, dan NPWP yang
// tercetak di kop SPK, kuitansi, faktur, tagihan leasing, dan BAST.
// Diisi Superadmin; disimpan di /pengaturan/perusahaan. Nama badan hukum
// tetap di config.js karena ikut di syarat SPK dan watermark.

import { dbase, doc, getDoc, setDoc, serverTimestamp, catat } from "./db.js?v=4.1.0";
import { sesi } from "./auth.js?v=4.1.0";
import { SHOWROOM } from "./config.js?v=4.1.0";
import { aman, kabar } from "./ui.js?v=4.1.0";

const KOLOM = ["alamat", "kota", "telepon", "npwp"];

// Dipanggil sekali tiap login, sebelum halaman apa pun bisa mencetak.
export async function muatPerusahaan() {
  try {
    const snap = await getDoc(doc(dbase, "pengaturan", "perusahaan"));
    if (snap.exists()) KOLOM.forEach((k) => { SHOWROOM[k] = snap.data()[k] || ""; });
  } catch { /* kop tercetak tanpa alamat, aplikasi tetap jalan */ }
}

export async function halamanPerusahaan(wadah) {
  if (sesi?.peran !== "owner") {
    wadah.innerHTML = `<section class="lembar"><div class="hampa"><p>Hanya Superadmin yang bisa mengubah profil perusahaan.</p></div></section>`;
    return;
  }
  await muatPerusahaan();
  const isian = (k, label, contoh, mode = "text") => `<label class="label" for="pr-${k}">${label}</label>
    <input class="isian" id="pr-${k}" inputmode="${mode}" value="${aman(SHOWROOM[k] || "")}" placeholder="${contoh}">`;
  wadah.innerHTML = `<section class="lembar">
    <div class="lembar-atas"><h2 class="judul">Profil Perusahaan</h2></div>
    <p class="petunjuk">Tercetak di kop SPK, kuitansi, faktur, tagihan leasing, dan BAST.</p>
    <form class="form" id="f-perusahaan" style="margin-top:14px">
      <p style="margin:0"><b>${aman(SHOWROOM.nama)}</b></p>
      ${isian("alamat", "Alamat", "Jl. … No. …")}
      ${isian("kota", "Kota / kabupaten", "Banda Aceh")}
      ${isian("telepon", "Telepon / No. HP", "0812… / 0651…", "tel")}
      ${isian("npwp", "NPWP (opsional)", "")}
      <div class="aksi"><button class="tombol tombol--isi" type="submit">Simpan</button></div>
    </form></section>`;
  wadah.querySelector("#f-perusahaan").addEventListener("submit", async (e) => {
    e.preventDefault();
    const tombol = e.target.querySelector("button");
    const isi = Object.fromEntries(KOLOM.map((k) => [k, wadah.querySelector(`#pr-${k}`).value.trim()]));
    if (!isi.alamat || !isi.telepon) { kabar("Alamat dan telepon wajib diisi.", "rem"); return; }
    tombol.disabled = true;
    try {
      await setDoc(doc(dbase, "pengaturan", "perusahaan"), { ...isi, diubahPada: serverTimestamp(), diubahOleh: sesi.uid });
      await catat("perusahaan_diubah", { koleksi: "pengaturan", docId: "perusahaan", ringkas: `${isi.alamat} · ${isi.telepon}` });
      Object.assign(SHOWROOM, isi);
      kabar("Tersimpan. Akun lain memakainya setelah masuk ulang.", "netral");
    } catch (err) {
      kabar("Gagal menyimpan: " + err.message, "rem");
    }
    tombol.disabled = false;
  });
}
