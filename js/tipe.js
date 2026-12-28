// tipe.js — master tipe motor.
// Satu tipe dipakai berulang oleh banyak unit fisik, jadi
// spesifikasi cukup diisi sekali. Ini yang membuat input unit
// masuk nanti hanya butuh dua nomor.

import {
  dbase, collection, doc, getDoc, getDocs, setDoc, deleteDoc, writeBatch, deleteField, query, where, limit,
  orderBy, serverTimestamp, catat, tandaBaru,
} from "./db.js?v=5.2.1";
import { bolehAkses, sesi, konfirmasiPassword } from "./auth.js?v=5.2.1";
import { konfirmasi, tanya, beritahu } from "./dialog.js?v=5.2.1";
import { MEREK_UTAMA } from "./config.js?v=5.2.1";
import { muatSaranTipe, muatSaranWarna } from "./referensi.js?v=5.2.1";
import {
  rupiah, aman, kabar, pasangFormatUang, bacaAngka,
} from "./ui.js?v=5.2.1";

let cache = [];

export async function muatTipe(paksa = false) {
  if (cache.length && !paksa) return cache;
  const snap = await getDocs(
    query(collection(dbase, "tipe_motor"), orderBy("merek"))
  );
  cache = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return cache;
}

export function tipeDari(id) {
  return cache.find((t) => t.id === id);
}

// ── Biaya internal (harga modal) ──────────────────────────────
// Disimpan di tipe_motor/{id}/rahasia/biaya, yang hanya bisa dibaca
// Superadmin. Dokumen tipe-nya sendiri dibaca semua karyawan, jadi
// angka modal tidak boleh ada di sana.
const KOLOM_BIAYA = ["hargaTebusTipe", "biayaKirim", "aksesoris", "lainLain"];
const refBiaya = (id) => doc(dbase, "tipe_motor", id, "rahasia", "biaya");

export async function pindahkanBiayaTipe() {
  if (!bolehAkses("laba.lihat")) return;
  const lama = (await muatTipe(true)).filter((t) =>
    [...KOLOM_BIAYA, "hargaOffroad"].some((k) => k in t));
  for (const t of lama) {
    const batch = writeBatch(dbase);
    if (KOLOM_BIAYA.some((k) => k in t)) {
      batch.set(refBiaya(t.id), Object.fromEntries(KOLOM_BIAYA.map((k) => [k, t[k] || 0])));
    }
    batch.update(doc(dbase, "tipe_motor", t.id),
      Object.fromEntries([...KOLOM_BIAYA, "hargaOffroad"].filter((k) => k in t).map((k) => [k, deleteField()])));
    await batch.commit();
  }
  if (lama.length) cache = [];
}

// ── Katalog publik ────────────────────────────────────────────
// Seluruh katalog ditulis ke SATU dokumen. Pengunjung web membuka
// halaman katalog = 1 pembacaan, bukan satu per motor.
// Hanya field aman yang masuk — tidak ada harga tebus di sini.
export async function sinkronKatalog() {
  const semua = await muatTipe(true);
  const item = semua
    .filter((t) => t.aktif !== false)
    .map((t) => ({
      id: t.id,
      merek: t.merek,
      tipe: t.tipe,
      varian: t.varian || "",
      cc: t.cc || null,
      transmisi: t.transmisi || "",
      warna: t.warna || [],
      hargaOtr: t.hargaOtr || 0,
      foto: t.foto || "",
      tersedia: t.jumlahReady || 0,
    }));
  await setDoc(doc(dbase, "katalog", "list"), {
    item,
    diperbarui: serverTimestamp(),
  });
}

// ── Tampilan ──────────────────────────────────────────────────
function tabelTipe(daftar, bisaUbah, bisaHapus = false) {
  return `<div style="overflow-x:auto">
    <table class="tabel">
      <thead>
        <tr>
          <th>No.</th><th>Merek</th><th>Tipe</th><th>Varian</th><th>CC</th>
          <th>Transmisi</th><th>Warna</th><th>Harga OTR</th><th>Ready</th>
          ${bisaUbah ? "<th></th>" : ""}
        </tr>
      </thead>
      <tbody>
        ${daftar.map((t, i) => `<tr>
          <td class="mono">${i + 1}</td>
          <td>${aman(t.merek)}</td>
          <td>${aman(t.tipe)}</td>
          <td>${aman(t.varian || "-")}</td>
          <td>${aman(t.cc || "-")}</td>
          <td>${aman(t.transmisi || "-")}</td>
          <td>${aman((t.warna || []).join(", ") || "-")}</td>
          <td>${rupiah(t.hargaOtr)}</td>
          <td><span class="tanda ${t.jumlahReady ? "tanda--ada" : "tanda--habis"}">
            ${t.jumlahReady || 0}</span></td>
          ${bisaUbah ? `<td style="white-space:nowrap"><button class="tombol tombol--kecil"
              data-ubah="${t.id}">Ubah</button>${bisaHapus ? `
            <button class="tombol tombol--kecil tombol--bahaya"
              data-hapus="${t.id}">Hapus</button>` : ""}</td>` : ""}
        </tr>`).join("")}
      </tbody>
    </table>
  </div>`;
}

function formTipe(t = {}, saranTipe = [], saranWarna = [], bisaLihatBiayaInternal = false) {
  return `<form id="form-tipe" class="form">
    <input type="hidden" id="t-id" value="${aman(t.id || "")}">
    <div class="dua">
      <div>
        <label class="label label--gelap" for="t-merek">Merek</label>
        <input class="isian isian--terang" id="t-merek"
               value="${aman(t.merek || MEREK_UTAMA)}"
               placeholder="${MEREK_UTAMA}">
      </div>
      <div>
        <label class="label label--gelap" for="t-tipe">Tipe</label>
        <input class="isian isian--terang" id="t-tipe" list="daftar-tipe"
               value="${aman(t.tipe || "")}" placeholder="Primavera">
        <datalist id="daftar-tipe">
          ${saranTipe.map((x) => `<option value="${aman(x)}">`).join("")}
        </datalist>
      </div>
    </div>
    <label class="label label--gelap" for="t-varian">Varian</label>
    <input class="isian isian--terang" id="t-varian"
           value="${aman(t.varian || "")}" placeholder="150 i-get ABS">
    <div class="dua">
      <div>
        <label class="label label--gelap" for="t-cc">Isi silinder (cc)</label>
        <input class="isian isian--terang" id="t-cc" inputmode="numeric"
               value="${aman(t.cc || "")}" placeholder="150">
      </div>
      <div>
        <label class="label label--gelap" for="t-transmisi">Transmisi</label>
        <input class="isian isian--terang" id="t-transmisi"
               value="${aman(t.transmisi || "Otomatis CVT")}"
               placeholder="Otomatis CVT">
      </div>
    </div>
    <label class="label label--gelap" for="t-warna">Warna tersedia</label>
    <input class="isian isian--terang" id="t-warna" list="daftar-warna"
           value="${aman((t.warna || []).join(", "))}"
           placeholder="${aman(saranWarna.slice(0, 3).join(", "))}">
    <datalist id="daftar-warna">
      ${saranWarna.map((x) => `<option value="${aman(x)}">`).join("")}
    </datalist>
    <p class="petunjuk">Pisahkan dengan koma. Daftar sarannya bisa
      ditambah/dihapus sendiri lewat menu Referensi.</p>
    ${bisaLihatBiayaInternal ? `
    <p class="pemisah">Catatan Biaya Internal
      <span class="kunci">harga modal, khusus Superadmin</span></p>
    <label class="label label--gelap" for="t-tebus">Harga Tebus (standar tipe ini)</label>
    <input class="isian isian--terang" id="t-tebus" inputmode="numeric"
           value="${t.hargaTebusTipe ? Number(t.hargaTebusTipe).toLocaleString("id-ID") : ""}"
           placeholder="Opsional, 0 kalau tidak ada">
    <p class="petunjuk">Beda dari "Harga Tebus" per unit yang sudah ada
      (itu buat lacak laba per unit terjual) — ini standar/acuan
      tipenya, dipakai buat hitung Harga Offroad di bawah.</p>
    <div class="dua">
      <div>
        <label class="label label--gelap" for="t-kirim">Biaya Pengiriman</label>
        <input class="isian isian--terang" id="t-kirim" inputmode="numeric"
               value="${t.biayaKirim ? Number(t.biayaKirim).toLocaleString("id-ID") : ""}"
               placeholder="Opsional, 0 kalau tidak ada">
      </div>
      <div>
        <label class="label label--gelap" for="t-aksesoris">Aksesoris</label>
        <input class="isian isian--terang" id="t-aksesoris" inputmode="numeric"
               value="${t.aksesoris ? Number(t.aksesoris).toLocaleString("id-ID") : ""}"
               placeholder="Opsional, 0 kalau tidak ada">
      </div>
    </div>
    <label class="label label--gelap" for="t-lain">Margin / lain-lain</label>
    <input class="isian isian--terang" id="t-lain" inputmode="numeric"
           value="${t.lainLain ? Number(t.lainLain).toLocaleString("id-ID") : ""}"
           placeholder="Opsional, 0 kalau tidak ada">
    <p class="petunjuk">Harga Offroad di bawah dihitung OTOMATIS dari
      jumlah 4 angka di atas (Harga Tebus + Kirim + Aksesoris + Margin / lain-lain)
      — tidak diisi manual lagi.</p>
    ` : ""}

    <div class="${bisaLihatBiayaInternal ? "dua" : ""}">
      <div ${bisaLihatBiayaInternal ? "" : "hidden"}>
        <label class="label label--gelap" for="t-offroad">Harga Offroad
          <span class="kunci">otomatis</span></label>
        <input class="isian isian--terang" id="t-offroad" inputmode="numeric" readonly
               value="${bisaLihatBiayaInternal ? Math.max((t.hargaOtr || 0) - (t.bbn || 0), 0).toLocaleString("id-ID") : "0"}">
      </div>
      <div>
        <label class="label label--gelap" for="t-bbn">BBN</label>
        <input class="isian isian--terang" id="t-bbn" inputmode="numeric"
               value="${t.bbn ? Number(t.bbn).toLocaleString("id-ID") : ""}"
               placeholder="3.500.000">
        <p class="petunjuk">Ini nominal yang ditransfer ke Biro Jasa
          buat urus STNK/BPKB — Admin perlu tahu angkanya.</p>
      </div>
    </div>
    <label class="label label--gelap" for="t-harga">Harga OTR (jual)
      <span class="kunci">${bisaLihatBiayaInternal ? "otomatis: offroad + BBN" : "ditetapkan Superadmin, ikut berubah kalau BBN berubah"}</span></label>
    <input class="isian isian--terang" id="t-harga" inputmode="numeric" readonly
           value="${t.hargaOtr ? Number(t.hargaOtr).toLocaleString("id-ID") : "0"}">

    <label class="label label--gelap" for="t-foto">Tautan foto</label>
    <input class="isian isian--terang" id="t-foto"
           value="${aman(t.foto || "")}" placeholder="https://…">
    <div class="aksi">
      <button class="tombol tombol--utama" type="submit">Simpan tipe</button>
      <button class="tombol tombol--sunyi tombol--gelap" type="button"
              id="batal-tipe">Batal</button>
    </div>
  </form>`;
}

export async function halamanTipe(wadah, hanyaLihat = false) {
  const bisaUbah = !hanyaLihat && bolehAkses("stok.ubah");
  // Hapus tipe KHUSUS Owner (dijaga juga di firestore.rules).
  const bisaHapus = bisaUbah && !!(sesi && sesi.peran === "owner");
  wadah.innerHTML = `<section class="lembar">
    <div class="lembar-atas">
      <h2 class="judul">${hanyaLihat ? "Katalog" : "Tipe motor"}</h2>
      <div style="display:flex;gap:8px">
        <button class="tombol tombol--kecil" id="toggle-filter-tipe">Filter</button>
        ${bisaUbah ? `<button class="tombol tombol--kecil tombol--isi"
          id="tambah-tipe">Tambah</button>` : ""}
      </div>
    </div>

    <div id="panel-filter-tipe" class="lembar" style="margin-top:10px" hidden>
      <div class="dua">
        <div>
          <label class="label label--gelap" for="f-cari-tipe">Cari (Merek/Tipe/Varian)</label>
          <input class="isian isian--terang" id="f-cari-tipe" placeholder="mis. Primavera">
        </div>
        <div>
          <label class="label label--gelap" for="f-status-tipe">Stok</label>
          <select class="isian isian--terang" id="f-status-tipe">
            <option value="">— semua —</option>
            <option value="ready">Ada Ready</option>
            <option value="habis">Habis (0 ready)</option>
          </select>
        </div>
      </div>
    </div>

    <div id="wadah-form"></div>
    <div id="daftar-tipe" class="daftar" style="margin-top:10px">
      <p class="hampa">Memuat…</p>
    </div>
  </section>`;

  const daftarEl = wadah.querySelector("#daftar-tipe");
  const formEl = wadah.querySelector("#wadah-form");
  const cariEl = wadah.querySelector("#f-cari-tipe");
  const statusEl = wadah.querySelector("#f-status-tipe");
  let semuaTipe = [];

  wadah.querySelector("#toggle-filter-tipe").addEventListener("click", () => {
    const p = wadah.querySelector("#panel-filter-tipe");
    p.hidden = !p.hidden;
  });

  function tampilkanTersaring() {
    const kata = cariEl.value.trim().toLowerCase();
    const status = statusEl.value;
    const hasil = semuaTipe.filter((t) => {
      if (kata) {
        const gabung = `${t.merek} ${t.tipe} ${t.varian || ""}`.toLowerCase();
        if (!gabung.includes(kata)) return false;
      }
      if (status === "ready" && !(t.jumlahReady > 0)) return false;
      if (status === "habis" && t.jumlahReady > 0) return false;
      return true;
    });
    daftarEl.innerHTML = hasil.length
      ? tabelTipe(hasil, bisaUbah, bisaHapus)
      : `<div class="hampa"><p>Tidak ada tipe yang cocok.</p></div>`;
    if (bisaUbah) {
      daftarEl.querySelectorAll("[data-ubah]").forEach((b) => {
        b.addEventListener("click", () => bukaForm(tipeDari(b.dataset.ubah)));
      });
    }
    if (bisaHapus) {
      daftarEl.querySelectorAll("[data-hapus]").forEach((b) => {
        b.addEventListener("click", () => hapusTipe(tipeDari(b.dataset.hapus), b));
      });
    }
  }
  [cariEl, statusEl].forEach((el) => el.addEventListener("input", tampilkanTersaring));

  async function gambar() {
    semuaTipe = await muatTipe(true);
    if (!semuaTipe.length) {
      daftarEl.innerHTML = `<div class="hampa"><p>Belum ada tipe motor.
         ${bisaUbah ? "Tambahkan tipe dulu sebelum memasukkan unit."
                    : "Hubungi admin."}</p></div>`;
      return;
    }
    tampilkanTersaring();
  }

  let biayaLama = {}; // rincian biaya sebelum diubah, untuk riwayat harga
  let sedangDiubah = null; // referensi tipe yang lagi diedit, dipakai bareng oleh bukaForm() & simpan()

  async function bukaForm(t) {
    sedangDiubah = t || null;
    formEl.innerHTML = `<p class="hampa">Memuat…</p>`;
    let saranTipe = [], saranWarna = [];
    try {
      [saranTipe, saranWarna] = await Promise.all([
        muatSaranTipe(), muatSaranWarna(),
      ]);
    } catch (err) {
      formEl.innerHTML = `<div class="hampa">
        <p>Gagal memuat saran Tipe/Warna: ${aman(err.message)}</p>
        <p>Formnya tetap bisa dipakai, cuma tanpa saran otomatis. Kalau
           pesannya soal izin (permission-denied), kemungkinan
           <b>firestore.rules</b> belum di-deploy ke Firebase.</p>
      </div>`;
      kabar("Gagal memuat saran Tipe/Warna: " + err.message, "rem");
    }
    const superadmin = bolehAkses("laba.lihat");
    let biaya = {};
    if (t && superadmin) {
      try {
        const s = await getDoc(refBiaya(t.id));
        if (s.exists()) biaya = s.data();
      } catch (err) {
        formEl.innerHTML = "";
        kabar("Biaya internal gagal dimuat, form tidak dibuka: " + err.message, "rem");
        return;
      }
    }
    biayaLama = Object.fromEntries(KOLOM_BIAYA.map((k) => [k, Number(biaya[k]) || 0]));
    formEl.innerHTML = formTipe({ ...(t || {}), ...biaya }, saranTipe, saranWarna, superadmin);
    const dasarOtr = Math.max((t?.hargaOtr || 0) - (t?.bbn || 0), 0);
    const offroad = formEl.querySelector("#t-offroad");
    const bbn = formEl.querySelector("#t-bbn");
    const tebus = formEl.querySelector("#t-tebus");
    const kirim = formEl.querySelector("#t-kirim");
    const aksesoris = formEl.querySelector("#t-aksesoris");
    const lain = formEl.querySelector("#t-lain");
    const otr = formEl.querySelector("#t-harga");
    [bbn, tebus, kirim, aksesoris, lain].filter(Boolean).forEach(pasangFormatUang);

    // OTR (harga jual, dilihat semua yang bisa akses form ini) =
    // Offroad + BBN — dibaca dari NILAI YANG SEDANG TAMPIL di kotak
    // Offroad, apa pun cara kotak itu terisi.
    function hitungOtr() {
      otr.value = ((superadmin ? bacaAngka(offroad) : dasarOtr) + bacaAngka(bbn)).toLocaleString("id-ID");
    }
    bbn.addEventListener("input", hitungOtr);
    if (t && !bolehAkses("harga.ubah")) bbn.readOnly = true;

    // Offroad cuma bisa dihitung ulang kalau elemen-elemen biaya
    // internal itu ADA di form ini (artinya yang buka Owner) — Admin
    // tidak punya elemen ini sama sekali, jadi kotak Offroad-nya
    // cuma menampilkan angka yang sudah tersimpan, tidak berubah
    // sampai Owner yang mengubahnya lain waktu.
    if (tebus) {
      const hitungOffroad = () => {
        offroad.value = (bacaAngka(tebus) + bacaAngka(kirim) +
          bacaAngka(aksesoris) + bacaAngka(lain)).toLocaleString("id-ID");
        hitungOtr();
      };
      [tebus, kirim, aksesoris, lain].forEach((el) =>
        el.addEventListener("input", hitungOffroad));
    }

    formEl.querySelector("#batal-tipe")
      .addEventListener("click", () => (formEl.innerHTML = ""));
    formEl.querySelector("#form-tipe")
      .addEventListener("submit", (e) => simpan(e));
    formEl.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function simpan(e) {
    e.preventDefault();
    const id = formEl.querySelector("#t-id").value;
    const merek = formEl.querySelector("#t-merek").value.trim();
    const tipe = formEl.querySelector("#t-tipe").value.trim();
    if (!merek || !tipe) {
      kabar("Merek dan tipe wajib diisi.", "rem");
      return;
    }
    const bbn = bacaAngka(formEl.querySelector("#t-bbn"));
    // Kotak biaya hanya ada di form Superadmin. Kalau Admin yang menyimpan,
    // bagian offroad dari harga jual lama dipertahankan apa adanya.
    const kotak = { hargaTebusTipe: "#t-tebus", biayaKirim: "#t-kirim", aksesoris: "#t-aksesoris", lainLain: "#t-lain" };
    const biaya = formEl.querySelector("#t-tebus")
      ? Object.fromEntries(KOLOM_BIAYA.map((k) => [k, bacaAngka(formEl.querySelector(kotak[k]))])) : null;
    const lama = sedangDiubah || {};
    const jumlahBiaya = biaya ? KOLOM_BIAYA.reduce((s, k) => s + biaya[k], 0) : 0;
    // Tipe lama yang belum punya rincian biaya: harga jualnya tidak di-nol-kan.
    const hargaOffroad = jumlahBiaya || Math.max((lama.hargaOtr || 0) - (lama.bbn || 0), 0);
    const data = {
      merek, tipe,
      varian: formEl.querySelector("#t-varian").value.trim(),
      cc: Number(formEl.querySelector("#t-cc").value || 0) || null,
      transmisi: formEl.querySelector("#t-transmisi").value.trim(),
      warna: formEl.querySelector("#t-warna").value
        .split(",").map((s) => s.trim()).filter(Boolean),
      bbn,
      // Harga jual = Offroad (hasil hitungan) + BBN.
      hargaOtr: hargaOffroad + bbn,
      mewah: false,
      foto: formEl.querySelector("#t-foto").value.trim(),
      aktif: true,
      diubahPada: serverTimestamp(),
    };

    try {
      const ref = id
        ? doc(dbase, "tipe_motor", id)
        : doc(collection(dbase, "tipe_motor"));
      if (!id) Object.assign(data, tandaBaru(), { jumlahReady: 0 });
      const batch = writeBatch(dbase);
      batch.set(ref, data, { merge: true });
      if (biaya) batch.set(refBiaya(ref.id), biaya);
      // Riwayat harga. Harga jual terbaca Admin; rincian modal hanya Superadmin.
      if ((lama.hargaOtr || 0) !== data.hargaOtr || (lama.bbn || 0) !== bbn) {
        batch.set(doc(collection(dbase, "harga_riwayat")), { tipeId: ref.id, tipeNama: `${merek} ${tipe} ${data.varian}`.trim(),
          otrLama: id ? lama.hargaOtr || 0 : null, otrBaru: data.hargaOtr, bbnLama: id ? lama.bbn || 0 : null, bbnBaru: bbn,
          olehNama: sesi.nama, ...tandaBaru() });
      }
      if (biaya && KOLOM_BIAYA.some((k) => (biayaLama[k] || 0) !== biaya[k])) {
        batch.set(doc(collection(dbase, "tipe_motor", ref.id, "rahasia")), { riwayat: true, ...biaya, lama: biayaLama,
          olehNama: sesi.nama, pada: serverTimestamp() });
      }
      await batch.commit();
      await catat(id ? "tipe_diubah" : "tipe_ditambah", {
        koleksi: "tipe_motor", docId: ref.id,
        ringkas: `${merek} ${tipe}`,
      });
      await sinkronKatalog();
      formEl.innerHTML = "";
      await gambar();
      kabar(id ? "Tipe diperbarui." : "Tipe ditambahkan.", "netral");
    } catch (err) {
      kabar("Gagal menyimpan: " + err.message, "rem");
    }
  }

  // ── Hapus tipe (Owner) ───────────────────────────────────────
  // Ditolak kalau tipe ini masih dipakai unit (stok, termasuk yang
  // sudah terjual) atau SPK — kalau dihapus, data unit/SPK itu
  // kehilangan acuan tipenya (nama, BBN, harga). Tipe seperti itu
  // cukup DIUBAH, tidak dihapus.
  async function hapusTipe(t, tombol) {
    if (!t) return;
    const nama = `${t.merek || ""} ${t.tipe || ""} ${t.varian || ""}`.replace(/\s+/g, " ").trim();
    tombol.disabled = true;
    try {
      const [snapUnit, snapSpk] = await Promise.all([
        getDocs(query(collection(dbase, "units"), where("tipeId", "==", t.id), limit(1))),
        getDocs(query(collection(dbase, "transaksi"), where("tipeId", "==", t.id), limit(1))),
      ]);
      if (!snapUnit.empty || !snapSpk.empty) {
        const dipakai = [!snapUnit.empty && "Data Unit", !snapSpk.empty && "SPK"]
          .filter(Boolean).join(" dan ");
        await beritahu({
          judul: "Tipe tidak bisa dihapus",
          pesan: `"${aman(nama)}" masih dipakai di ${dipakai}. Menghapusnya akan ` +
            "membuat data tersebut kehilangan acuan tipe (nama, harga, BBN). " +
            "Kalau datanya salah, gunakan tombol Ubah saja.",
          oke: "Mengerti",
        });
        return;
      }
      const yakin = await konfirmasi({
        judul: "Hapus tipe motor",
        pesan: `Hapus "${aman(nama)}" dari Master Tipe Motor? Tipe ini juga akan ` +
          "hilang dari katalog publik. Tindakan ini tidak bisa dibatalkan.",
        oke: "Hapus", bahaya: true,
      });
      if (!yakin) return;
      const password = await tanya({
        judul: "Konfirmasi Password",
        pesan: "Langkah terakhir — masukkan password untuk benar-benar menghapus.",
        petunjuk: "Password", tipeIsian: "password",
      });
      if (password === null) return;
      try {
        await konfirmasiPassword(password);
      } catch {
        kabar("Password salah. Penghapusan dibatalkan.", "rem");
        return;
      }
      await deleteDoc(refBiaya(t.id));
      await deleteDoc(doc(dbase, "tipe_motor", t.id));
      await catat("tipe_dihapus", {
        koleksi: "tipe_motor", docId: t.id, ringkas: nama,
      });
      await sinkronKatalog();
      if (sedangDiubah && sedangDiubah.id === t.id) formEl.innerHTML = "";
      await gambar();
      kabar(`Tipe "${nama}" dihapus.`, "netral");
    } catch (err) {
      kabar("Gagal menghapus: " + err.message, "rem");
    } finally {
      if (tombol.isConnected) tombol.disabled = false;
    }
  }

  if (bisaUbah) {
    wadah.querySelector("#tambah-tipe")
      .addEventListener("click", () => bukaForm(null));
  }
  await gambar();
}
