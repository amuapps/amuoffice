// akses.js — owner menentukan menu apa saja yang boleh dilihat
// tiap peran (Admin/Sales/Kasir). Owner sendiri selalu akses penuh,
// tidak bisa dibatasi (izin: ["*"] di roles.js, itu tetap aturan
// terakhir kalau semuanya salah konfigurasi).
//
// Disimpan satu dokumen: /pengaturan/akses_kustom
//   { admin: ["SYS-01","INV-06",...], sales: [...], kasir: [...] }
// Peran yang belum punya entri di sini (belum pernah diatur owner)
// otomatis pakai daftar bawaan peran itu dari roles.js — jadi aman
// dicoba, tidak langsung mengunci siapa pun sebelum owner benar-
// benar menyimpan sesuatu.

import { dbase, doc, getDoc, setDoc, serverTimestamp, catat } from "./db.js?v=5.2.1";
import { bolehAkses } from "./auth.js?v=5.2.1";
import { aman, kabar } from "./ui.js?v=5.2.1";

import { WEWENANG } from "./izin.js?v=5.2.1";

// Menu yang belum ada saat suatu peran diatur tampil dulu, supaya menu
// baru dari pembaruan aplikasi tidak hilang diam-diam.
const KODE_BARU_V5 = ["KAS-01", "RPT-01", "INV-08", "DOK-03", "DOK-04", "PND-01"];

let override = null; // null = belum dimuat sama sekali
let sudahDimuat = false;

export async function muatAksesKustom(paksa = false) {
  if (sudahDimuat && !paksa) return override;
  try {
    const snap = await getDoc(doc(dbase, "pengaturan", "akses_kustom"));
    override = snap.exists() ? snap.data() : {};
  } catch {
    override = {}; // gagal baca → semua peran pakai bawaan, jangan macet
  }
  sudahDimuat = true;
  return override;
}

// Dipakai roles.js — sinkron, karena override sudah dimuat lebih
// dulu (dipanggil bareng muatLabelKustom di app.js sebelum login
// selesai digambar). Kembalikan null kalau peran ini belum pernah
// diatur ulang oleh owner (roles.js lalu pakai daftar bawaan).
export function daftarKodeUntuk(peran) {
  if (!override || !Array.isArray(override[peran])) return null;
  const dikenal = override.dikenal?.[peran];
  return [...override[peran], ...KODE_BARU_V5.filter((k) => !dikenal?.includes(k))];
}

// Wewenang yang dicabut Superadmin dari peran ini (Panel Akses).
export function dicabut(peran, izin) {
  return !!override?.cabut?.[peran]?.includes(izin);
}

async function simpanAkses(peran, daftarKode, cabut) {
  const isi = { ...(override || {}), [peran]: daftarKode,
    dikenal: { ...(override?.dikenal || {}), [peran]: KODE_BARU_V5 },
    cabut: { ...(override?.cabut || {}), [peran]: cabut } };
  await setDoc(doc(dbase, "pengaturan", "akses_kustom"), {
    ...isi, diubahPada: serverTimestamp(),
  });
  await catat("akses_diubah", { koleksi: "pengaturan", docId: "akses_kustom",
    ringkas: peran });
  override = isi;
}

const PERAN_DIATUR = [
  { kunci: "owner", label: "Superadmin", tetap: true },
  { kunci: "admin", label: "Admin" },
  { kunci: "admin_stnk", label: "Admin STNK" },
  { kunci: "sales", label: "Sales" },
  { kunci: "kasir", label: "Kasir" },
  { kunci: "biro_jasa", label: "Biro Jasa", tetap: true },
];

export async function halamanAkses(wadah, PERAN) {
  if (!bolehAkses("kelola.pengguna")) {
    wadah.innerHTML = `<section class="lembar">
      <div class="hampa"><p>Hanya Owner yang bisa mengatur Panel Akses.</p></div>
    </section>`;
    return;
  }

  await muatAksesKustom(true);
  let peranAktif = "admin";
  const KHUSUS = new Set(["DSH-01", "SYS-12", "SYS-14", "SYS-03", "SYS-09", "SYS-17", "SYS-10", "SYS-11", "SYS-13"]);

  wadah.innerHTML = `<section class="lembar">
    <div class="lembar-atas"><h2 class="judul">Panel Akses</h2></div>
    <p class="petunjuk"><b>Menu</b> mengatur apa yang terlihat, <b>Wewenang</b> mengatur apa
      yang boleh dilakukan (dijaga juga di server). Hilangkan centang untuk mencabutnya dari suatu peran. Superadmin selalu akses penuh dan tidak bisa dibatasi. Menu
      bertanda "khusus Superadmin" tidak bisa diberikan ke peran lain.</p>
    <label class="pilihan" style="margin:10px 0">
      <input type="checkbox" id="gembok-akses">
      <span><b>Buka kunci untuk mengedit.</b> Terkunci secara default
        supaya tidak berubah tidak sengaja.</span>
    </label>

    <div class="chip-baris" id="tab-peran">
      ${PERAN_DIATUR.map((p) => `<button type="button"
          class="chip ${p.kunci === "admin" ? "aktif" : ""}" data-peran="${p.kunci}">
          ${aman(p.label)}</button>`).join("")}
    </div>

    <div id="wadah-checklist" style="margin-top:14px"></div>

    <div class="aksi" style="margin-top:14px">
      <button class="tombol tombol--utama" id="simpan-akses" disabled>Simpan</button>
      <button class="tombol tombol--sunyi tombol--gelap" id="reset-akses" disabled>
        Kembalikan peran ini ke bawaan</button>
    </div>
  </section>`;

  const checklistEl = wadah.querySelector("#wadah-checklist");
  const gembokEl = wadah.querySelector("#gembok-akses");
  const tombolSimpan = wadah.querySelector("#simpan-akses");
  const tombolReset = wadah.querySelector("#reset-akses");

  function kodeAktifUntuk(peran) {
    const kustom = daftarKodeUntuk(peran);
    if (kustom) return new Set(kustom);
    // Belum diatur — tandai sesuai menu bawaan peran itu.
    const bawaan = new Set();
    PERAN[peran].menu.forEach((g) => g.butir.forEach((b) => {
      if (b.kode) bawaan.add(b.kode);
    }));
    return bawaan;
  }

  function gambarChecklist() {
    // Semua menu aplikasi ditampilkan, supaya jelas apa yang dimiliki dan
    // tidak dimiliki peran ini. Yang bisa diubah hanya menu bawaannya:
    // di luar itu server (firestore.rules) memang menolak.
    const tetap = PERAN_DIATUR.find((p) => p.kunci === peranAktif).tetap;
    const milik = new Map(PERAN[peranAktif].menu.flatMap((g) => g.butir.map((b) => [b.kode, b])));
    const aktifSet = kodeAktifUntuk(peranAktif);
    checklistEl.innerHTML = `${tetap ? `<p class="petunjuk">${peranAktif === "owner"
        ? "Akses penuh ke semua menu, termasuk harga modal dan profit."
        : "Akses Biro Jasa tetap: hanya berkas yang ditugaskan ke mereka."}</p>` : ""}` +
      PERAN.owner.menu.map((g) => `<div class="pemisah">${aman(g.grup)}</div>
        ${g.butir.map((b) => {
          const punya = milik.has(b.kode);
          const selalu = punya && ["Inbox", "Beranda", "Bantuan"].includes(g.grup);
          const bebas = punya && !tetap && !selalu;
          return `<label class="akses-baris">
            <input type="checkbox" ${bebas ? `data-kode="${aman(b.kode)}"` : ""}
              ${punya && (tetap || selalu || aktifSet.has(b.kode)) ? "checked" : ""} disabled>
            <span>${aman(punya ? milik.get(b.kode).label : b.label)}</span>
            <small>${punya ? (selalu && !tetap ? "selalu tampil" : "")
              : KHUSUS.has(b.kode) ? "khusus Superadmin" : "tidak tersedia untuk peran ini"}</small></label>`;
        }).join("")}`).join("") + `<div class="pemisah pemisah--tebal">Wewenang</div>` +
      WEWENANG.map((w) => {
        const punya = peranAktif === "owner" || w.peran.includes(peranAktif);
        const bebas = punya && !tetap;
        return `<label class="akses-baris"><input type="checkbox" ${bebas ? `data-wewenang="${w.kunci}"` : ""}
          ${punya && (peranAktif === "owner" || !dicabut(peranAktif, w.kunci)) ? "checked" : ""} disabled>
          <span>${aman(w.label)}</span><small>${punya ? "" : "tidak tersedia untuk peran ini"}</small></label>`;
      }).join("") + `<label class="akses-baris"><input type="checkbox" ${peranAktif === "owner" ? "checked" : ""} disabled>
        <span>Melihat harga modal, profit, dan laba</span><small>${peranAktif === "owner" ? "" : "khusus Superadmin"}</small></label>
      <label class="akses-baris"><input type="checkbox" ${peranAktif === "owner" ? "checked" : ""} disabled>
        <span>Menghapus data dan mengoreksi pembayaran</span><small>${peranAktif === "owner" ? "" : "khusus Superadmin"}</small></label>`;
    terapkanKunci();
  }

  function terapkanKunci() {
    const buka = gembokEl.checked;
    const ada = checklistEl.querySelectorAll("input[data-kode], input[data-wewenang]");
    ada.forEach((i) => (i.disabled = !buka));
    tombolSimpan.disabled = !buka || !ada.length;
    tombolReset.disabled = !buka || !ada.length;
  }

  gembokEl.addEventListener("change", terapkanKunci);

  wadah.querySelector("#tab-peran").addEventListener("click", (e) => {
    const t = e.target.closest("[data-peran]");
    if (!t) return;
    peranAktif = t.dataset.peran;
    wadah.querySelectorAll("#tab-peran .chip").forEach((c) =>
      c.classList.toggle("aktif", c === t));
    gambarChecklist();
  });

  tombolSimpan.addEventListener("click", async () => {
    const dipilih = [...checklistEl.querySelectorAll("input[data-kode]:checked")]
      .map((i) => i.dataset.kode);
    if (!dipilih.length) {
      kabar("Pilih minimal satu menu — kalau kosong, peran ini tidak bisa " +
            "buka apa pun sama sekali.", "rem");
      return;
    }
    try {
      const cabut = [...checklistEl.querySelectorAll("input[data-wewenang]:not(:checked)")]
        .map((i) => i.dataset.wewenang);
      await simpanAkses(peranAktif, dipilih, cabut);
      kabar("Akses tersimpan. Berlaku saat karyawan itu masuk lagi" +
            " atau memuat ulang halamannya.", "netral");
    } catch (err) {
      kabar("Gagal menyimpan: " + err.message, "rem");
    }
  });

  tombolReset.addEventListener("click", async () => {
    try {
      const isi = { ...(override || {}) };
      delete isi[peranAktif];
      ["dikenal", "cabut"].forEach((k) => {
        if (isi[k]) { isi[k] = { ...isi[k] }; delete isi[k][peranAktif]; }
      });
      await setDoc(doc(dbase, "pengaturan", "akses_kustom"), isi);
      override = isi;
      kabar(`Peran ${peranAktif} dikembalikan ke bawaan. Muat ulang halaman.`,
            "netral");
      gambarChecklist();
    } catch (err) {
      kabar("Gagal reset: " + err.message, "rem");
    }
  });

  gambarChecklist();
}
