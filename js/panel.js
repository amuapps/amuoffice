// panel.js — panel kerja geser dari kanan (penuh di HP).
//
// Dipakai untuk semua serah terima: isinya ceklis, kakinya satu tombol
// persetujuan. Tidak ada password: identitas yang menyetujui diambil
// dari akun yang sedang login dan dicatat server.

import { aman } from "./ui.js?v=4.0.0";

let tutupAktif = null;

// opsi:
//   judul, sub           teks kepala
//   isi                  HTML isi (sudah diamankan pemanggil)
//   pernyataan           kalimat di atas tombol setuju
//   oke                  label tombol setuju (kosong = panel baca saja)
//   pasang(el)           dipanggil setelah HTML terpasang
//   setuju(el)           async; lempar Error untuk menahan panel tetap buka
export function bukaPanel({ judul, sub = "", isi, pernyataan = "", oke = "", pasang, setuju }) {
  if (tutupAktif) tutupAktif();
  const asalFokus = document.activeElement;
  const wadah = document.createElement("div");
  wadah.className = "panel-geser";
  wadah.innerHTML = `
    <div class="pg-tirai"></div>
    <form class="pg-kotak" role="dialog" aria-modal="true" aria-label="${aman(judul)}" novalidate>
      <header class="pg-kop">
        <div>
          <h2 class="pg-judul">${aman(judul)}</h2>
          ${sub ? `<p class="pg-sub">${aman(sub)}</p>` : ""}
        </div>
        <button type="button" class="pg-tutup" aria-label="Tutup">×</button>
      </header>
      <div class="pg-isi">${isi}</div>
      <footer class="pg-kaki">
        <p class="pg-galat" role="alert" hidden></p>
        ${pernyataan ? `<p class="pg-pernyataan">${aman(pernyataan)}</p>` : ""}
        <div class="pg-tombol">
          <button type="button" class="tombol pg-batal">${oke ? "Batal" : "Tutup"}</button>
          ${oke ? `<button type="submit" class="tombol tombol--isi pg-oke">${aman(oke)}</button>` : ""}
        </div>
      </footer>
    </form>`;
  document.body.appendChild(wadah);

  const kotak = wadah.querySelector(".pg-kotak");
  const galat = wadah.querySelector(".pg-galat");
  let sibuk = false;

  function tutup() {
    document.removeEventListener("keydown", papan);
    wadah.remove();
    tutupAktif = null;
    if (asalFokus && asalFokus.isConnected && !document.querySelector(".bast-layar")) asalFokus.focus();
  }
  function papan(e) {
    // Dialog konfirmasi di atas panel ini menangani tombolnya sendiri.
    if (!document.getElementById("dialog-wadah")?.hidden) return;
    if (e.key === "Escape" && !sibuk) tutup();
  }
  document.addEventListener("keydown", papan);
  tutupAktif = tutup;

  wadah.querySelector(".pg-tirai").addEventListener("click", () => { if (!sibuk) tutup(); });
  wadah.querySelector(".pg-tutup").addEventListener("click", () => { if (!sibuk) tutup(); });
  wadah.querySelector(".pg-batal").addEventListener("click", () => { if (!sibuk) tutup(); });

  kotak.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!setuju || sibuk) return;
    const tombol = wadah.querySelector(".pg-oke");
    const label = tombol.textContent;
    galat.hidden = true;
    sibuk = true;
    tombol.disabled = true;
    tombol.textContent = "Memproses…";
    try {
      await setuju(kotak);
      sibuk = false;
      tutup();
    } catch (err) {
      sibuk = false;
      tombol.disabled = false;
      tombol.textContent = label;
      galat.textContent = err.message || "Gagal diproses. Coba lagi.";
      galat.hidden = false;
    }
  });

  if (pasang) pasang(kotak);
  (kotak.querySelector(".pg-isi input:not([type=checkbox]), .pg-isi select") ||
    wadah.querySelector(".pg-tutup")).focus({ preventScroll: true });
  return { tutup, el: kotak };
}
