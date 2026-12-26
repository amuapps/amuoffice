// biro.js — master data biro jasa (vendor pengurusan STNK/BPKB).
// Komponen BBN di harga OTR (Harga Offroad + BBN) itu sebenarnya
// biaya yang dibayarkan ke biro jasa untuk mengurus dokumen
// kendaraan — modul ini yang mencatat SIAPA biro jasanya dan
// BERAPA biaya sungguhannya per SPK.
//
// Halaman ini dibatasi untuk Owner. Admin hanya membaca daftarnya
// (firestore.rules) untuk memilih biro saat menyerahkan berkas.

import {
  dbase, collection, doc, getDocs, setDoc, updateDoc, query, orderBy, where,
  serverTimestamp, catat, tandaBaru,
} from "./db.js?v=4.1.0";
import { bolehAkses, sesi } from "./auth.js?v=4.1.0";
import { aman, kabar, pasangHurufBesar } from "./ui.js?v=4.1.0";
import { konfirmasi, tanya } from "./dialog.js?v=4.1.0";
import { buatAkun, pesanBuat } from "./pengaturan.js?v=4.1.0";
import { sendPasswordResetEmail } from
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { auth } from "./db.js?v=4.1.0";

let cache = [];

export async function muatBiro(paksa = false) {
  if (cache.length && !paksa) return cache;
  const snap = await getDocs(
    query(collection(dbase, "biro_jasa"), orderBy("nama"))
  );
  cache = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return cache;
}

// Dipakai nanti di SPK — cuma biro jasa aktif yang ditawarkan.
export function biroAktif() {
  return cache.filter((b) => b.aktif !== false);
}

export function biroDari(id) {
  return cache.find((b) => b.id === id);
}

function kartuBiro(b, bisaUbah, akun) {
  return `<article class="kartu ${b.aktif === false ? "kartu--batal" : ""}">
    <div class="kartu-atas">
      <div>
        <h3 class="kartu-judul">${aman(b.nama)}</h3>
        <p class="kartu-sub mono">ID: ${aman(b.idBiro)}</p>
      </div>
      <span class="tanda ${b.aktif === false ? "tanda--batal" : "tanda--ready"}">
        ${b.aktif === false ? "Nonaktif" : "Aktif"}
      </span>
    </div>
    <dl class="rinci">
      <div><dt>NIK</dt><dd class="mono">${aman(b.nik || "-")}</dd></div>
      <div><dt>No. HP</dt><dd class="mono">${aman(b.noHp || "-")}</dd></div>
      <div><dt>Email</dt><dd>${aman(b.email || "-")}</dd></div>
    </dl>
    ${bisaUbah ? `<div class="aksi aksi--rapat">
      <button class="tombol tombol--kecil" data-ubah="${b.id}">Ubah</button>
      <button class="tombol tombol--kecil" data-status="${b.id}">
        ${b.aktif === false ? "Aktifkan" : "Nonaktifkan"}</button>
    </div>` : ""}

    <div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--garis)">
      <p class="d-judul" style="font-size:12.5px">Akses Login Sistem</p>
      ${akun ? `
        <p class="kartu-rinci">${aman(akun.email)} —
          <span class="tanda ${akun.aktif === false ? "tanda--batal" : "tanda--ready"}"
            style="margin-left:4px">${akun.aktif === false ? "Nonaktif" : "Aktif"}</span></p>
        ${bisaUbah ? `<div class="aksi aksi--rapat">
          <button class="tombol tombol--kecil" data-reset-sandi="${akun.id}">
            Kirim Reset Password</button>
          <button class="tombol tombol--kecil" data-toggle-akun="${akun.id}"
            data-aktif="${akun.aktif !== false}">
            ${akun.aktif === false ? "Aktifkan Akun" : "Nonaktifkan Akun"}</button>
        </div>` : ""}
      ` : `
        <p class="petunjuk" style="margin:0 0 6px">Biro Jasa ini belum punya
          akses login ke sistem.</p>
        ${bisaUbah ? `<button class="tombol tombol--kecil tombol--isi"
          data-buat-akun="${b.id}">Buat Akses Login</button>` : ""}
      `}
    </div>
  </article>`;
}

function formAkunBiro(b) {
  return `<form id="form-akun-biro-${b.id}" class="form" style="margin-top:8px">
    <p class="petunjuk">Akses login untuk <b>${aman(b.nama)}</b> — supaya
      Biro Jasa ini bisa masuk sendiri dan konfirmasi status dokumen yang
      ditugaskan ke mereka.</p>
    <label class="label label--gelap" for="ab-email-${b.id}">Email</label>
    <input class="isian isian--terang" id="ab-email-${b.id}" type="email"
           value="${aman(b.email || "")}" autocomplete="off">
    <label class="label label--gelap" for="ab-sandi-${b.id}">Kata sandi awal</label>
    <input class="isian isian--terang" id="ab-sandi-${b.id}" type="text"
           autocomplete="new-password" placeholder="Minimal 6 karakter">
    <p class="petunjuk">Sampaikan sandi ini ke Biro Jasa-nya, lalu minta
      mereka menggantinya lewat "Ubah Sandi" setelah pertama kali masuk.</p>
    <div class="aksi">
      <button class="tombol tombol--kecil tombol--isi" type="submit">Buat</button>
      <button class="tombol tombol--sunyi tombol--gelap" type="button"
              id="batal-akun-biro-${b.id}">Batal</button>
    </div>
  </form>`;
}

function formBiro(b = {}) {
  return `<form id="form-biro" class="form">
    <input type="hidden" id="bj-id" value="${aman(b.id || "")}">
    <label class="label label--gelap" for="bj-idbiro">ID Biro Jasa</label>
    <input class="isian isian--terang mono" id="bj-idbiro"
           value="${aman(b.idBiro || "")}" placeholder="BJ-001"
           ${b.id ? "disabled" : ""}>
    <p class="petunjuk">Wajib diisi. ${b.id ? "Tidak bisa diubah setelah dibuat." : ""}</p>

    <label class="label label--gelap" for="bj-nama">Nama lengkap / Nama usaha</label>
    <input class="isian isian--terang" id="bj-nama"
           value="${aman(b.nama || "")}" placeholder="Sesuai KTP atau nama biro">

    <div class="dua">
      <div>
        <label class="label label--gelap" for="bj-nik">NIK</label>
        <input class="isian isian--terang mono" id="bj-nik"
               inputmode="numeric" value="${aman(b.nik || "")}"
               placeholder="16 digit, sesuai KTP">
      </div>
      <div>
        <label class="label label--gelap" for="bj-nohp">No. HP</label>
        <input class="isian isian--terang mono" id="bj-nohp"
               inputmode="tel" value="${aman(b.noHp || "")}" placeholder="08…">
      </div>
    </div>

    <label class="label label--gelap" for="bj-email">Email</label>
    <input class="isian isian--terang" id="bj-email" type="email"
           value="${aman(b.email || "")}" placeholder="Opsional">

    <div class="aksi">
      <button class="tombol tombol--utama" type="submit">Simpan</button>
      <button class="tombol tombol--sunyi tombol--gelap" type="button"
              id="batal-biro">Batal</button>
    </div>
  </form>`;
}

export async function halamanBiro(wadah) {
  const bisaUbah = bolehAkses("kelola.pengguna"); // owner-only, sama seperti Master Agen

  if (!bisaUbah) {
    wadah.innerHTML = `<section class="lembar">
      <div class="hampa"><p>Hanya Owner yang bisa melihat Master Biro Jasa.</p></div>
    </section>`;
    return;
  }

  wadah.innerHTML = `<section class="lembar">
    <div class="lembar-atas">
      <h2 class="judul">Master Biro Jasa</h2>
      <button class="tombol tombol--kecil tombol--isi" id="tambah-biro">Tambah</button>
    </div>
    <p class="petunjuk">Vendor pengurusan STNK, plat, dan BPKB. Biro yang
      punya akses login menyetujui serah terima sendiri; yang tidak punya
      cukup tanda tangan di kertas BAST dan dicatat Admin.</p>
    <div id="form-biro-wadah"></div>
    <div id="daftar-biro" class="daftar" style="margin-top:14px">
      <p class="hampa">Memuat…</p>
    </div>
  </section>`;

  const daftarEl = wadah.querySelector("#daftar-biro");
  const formEl = wadah.querySelector("#form-biro-wadah");

  async function gambar() {
    const semua = await muatBiro(true);
    // Ambil semua akun login yang terhubung ke biro jasa (satu query,
    // bukan satu-satu per biro) — dicocokkan di JS lewat biroJasaId.
    let semuaAkun = null;
    try {
      const snapAkun = await getDocs(query(
        collection(dbase, "users"), where("peran", "==", "biro_jasa")));
      semuaAkun = snapAkun.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch { /* gagal muat akun bukan alasan gagalkan daftar biro jasanya */ }
    const petaAkun = new Map((semuaAkun || []).map((a) => [a.biroJasaId, a]));
    // Samakan akunUid di master (null = biro ini tidak punya akun aktif).
    // Akun yang dibuat sebelum v4 ikut tercatat begitu halaman ini dibuka.
    if (semuaAkun) {
      semua.forEach((b) => {
        const a = petaAkun.get(b.id);
        const uid = a && a.aktif !== false ? a.id : null;
        if (b.akunUid !== uid) {
          b.akunUid = uid;
          updateDoc(doc(dbase, "biro_jasa", b.id), { akunUid: uid }).catch(() => {});
        }
      });
    }

    daftarEl.innerHTML = semua.length
      ? semua.map((b) => kartuBiro(b, true, petaAkun.get(b.id) || null)).join("")
      : `<div class="hampa"><p>Belum ada biro jasa terdaftar.</p></div>`;
    daftarEl.querySelectorAll("[data-ubah]").forEach((b) =>
      b.addEventListener("click", () => buka(biroDari(b.dataset.ubah))));
    daftarEl.querySelectorAll("[data-status]").forEach((b) =>
      b.addEventListener("click", () => ubahStatus(b.dataset.status)));
    daftarEl.querySelectorAll("[data-buat-akun]").forEach((b) =>
      b.addEventListener("click", () => bukaFormAkun(b.dataset.buatAkun, b)));
    daftarEl.querySelectorAll("[data-reset-sandi]").forEach((b) =>
      b.addEventListener("click", () => resetSandiAkun(b.dataset.resetSandi)));
    daftarEl.querySelectorAll("[data-toggle-akun]").forEach((b) =>
      b.addEventListener("click", () => toggleAkun(b.dataset.toggleAkun, b.dataset.aktif === "true")));
  }

  function bukaFormAkun(biroId, tombolAsal) {
    const b = biroDari(biroId);
    const wadahForm = document.createElement("div");
    tombolAsal.insertAdjacentElement("afterend", wadahForm);
    wadahForm.innerHTML = formAkunBiro(b);
    wadahForm.querySelector(`#batal-akun-biro-${b.id}`)
      .addEventListener("click", () => wadahForm.remove());
    wadahForm.querySelector(`#form-akun-biro-${b.id}`).addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = wadahForm.querySelector(`#ab-email-${b.id}`).value.trim();
      const sandi = wadahForm.querySelector(`#ab-sandi-${b.id}`).value;
      if (!email || !sandi) {
        kabar("Email dan kata sandi wajib diisi.", "rem");
        return;
      }
      const tombol = e.target.querySelector('button[type="submit"]');
      tombol.disabled = true;
      tombol.textContent = "Membuat…";
      try {
        const uid = await buatAkun(email, sandi);
        await setDoc(doc(dbase, "users", uid), {
          idKaryawan: b.idBiro, nama: b.nama, email, peran: "biro_jasa", aktif: true,
          biroJasaId: b.id, biroJasaNama: b.nama,
          dibuatOleh: sesi.uid, dibuatPada: serverTimestamp(),
        });
        // Dipakai Admin untuk mengirim notifikasi (koleksi users hanya
        // bisa dibaca Owner).
        await updateDoc(doc(dbase, "biro_jasa", b.id), { akunUid: uid });
        await catat("akun_biro_jasa_dibuat", {
          koleksi: "users", docId: uid, ringkas: `${b.nama} · ${email}`,
        });
        wadahForm.remove();
        await gambar();
        kabar(`Akses login untuk ${b.nama} berhasil dibuat.`, "netral");
      } catch (err) {
        kabar(pesanBuat(err), "rem");
        tombol.disabled = false;
        tombol.textContent = "Buat";
      }
    });
  }

  async function resetSandiAkun(uid) {
    const akun = (await getDocs(query(collection(dbase, "users"),
      where("peran", "==", "biro_jasa")))).docs.find((d) => d.id === uid);
    if (!akun) return;
    const lanjut = await konfirmasi({
      judul: "Kirim Email Reset Password?",
      pesan: `Tautan reset password akan dikirim ke ${akun.data().email}.`,
      oke: "Kirim",
    });
    if (!lanjut) return;
    try {
      await sendPasswordResetEmail(auth, akun.data().email);
      kabar("Email reset password terkirim.", "netral");
    } catch (err) {
      kabar("Gagal mengirim: " + err.message, "rem");
    }
  }

  async function toggleAkun(uid, sedangAktif) {
    try {
      await updateDoc(doc(dbase, "users", uid), { aktif: !sedangAktif });
      await catat("akun_biro_jasa_status_diubah", { koleksi: "users", docId: uid });
      await gambar();
      kabar("Status akun diperbarui.", "netral");
    } catch (err) {
      kabar("Gagal: " + err.message, "rem");
    }
  }

  function buka(b) {
    formEl.innerHTML = formBiro(b || {});
    pasangHurufBesar(formEl.querySelector("#bj-nama"));
    formEl.querySelector("#batal-biro")
      .addEventListener("click", () => (formEl.innerHTML = ""));
    formEl.querySelector("#form-biro").addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = formEl.querySelector("#bj-id").value;
      const idBiro = formEl.querySelector("#bj-idbiro").value.trim();
      const nama = formEl.querySelector("#bj-nama").value.trim();
      const nik = formEl.querySelector("#bj-nik").value.trim();
      const noHp = formEl.querySelector("#bj-nohp").value.trim();
      const email = formEl.querySelector("#bj-email").value.trim();
      if (!idBiro || !nama || !noHp) {
        kabar("ID Biro Jasa, Nama, dan No. HP wajib diisi.", "rem");
        return;
      }
      if (!id) {
        const bentrok = (await muatBiro()).some(
          (b) => b.idBiro.toLowerCase() === idBiro.toLowerCase());
        if (bentrok) {
          kabar("ID Biro Jasa ini sudah dipakai.", "rem");
          return;
        }
      }
      const data = {
        idBiro, nama, nik, noHp, email,
        aktif: b && b.id ? b.aktif !== false : true,
        diubahPada: serverTimestamp(),
      };
      try {
        const ref = id ? doc(dbase, "biro_jasa", id) : doc(collection(dbase, "biro_jasa"));
        if (!id) Object.assign(data, tandaBaru());
        await setDoc(ref, data, { merge: true });
        await catat(id ? "biro_diubah" : "biro_ditambah", {
          koleksi: "biro_jasa", docId: ref.id, ringkas: `${idBiro} · ${nama}`,
        });
        formEl.innerHTML = "";
        await gambar();
        kabar(id ? "Biro jasa diperbarui." : "Biro jasa ditambahkan.", "netral");
      } catch (err) {
        kabar("Gagal menyimpan: " + err.message, "rem");
      }
    });
    formEl.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function ubahStatus(id) {
    const b = biroDari(id);
    try {
      await updateDoc(doc(dbase, "biro_jasa", id), { aktif: b.aktif === false });
      await catat("biro_status_diubah", { koleksi: "biro_jasa", docId: id });
      await gambar();
      kabar("Status diperbarui.", "netral");
    } catch (err) {
      kabar("Gagal: " + err.message, "rem");
    }
  }

  wadah.querySelector("#tambah-biro").addEventListener("click", () => buka(null));
  await gambar();
}
