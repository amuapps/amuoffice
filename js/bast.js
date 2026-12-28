// bast.js — bentuk & tampilan BAST (Berita Acara Serah Terima).
//
// Satu bentuk dipakai untuk kelima arah serah terima:
//   admin_biro      berkas (KTP, faktur, dst)   Admin → Biro Jasa
//   biro_admin      STNK / plat / BPKB          Biro Jasa → Admin
//   admin_konsumen  STNK / plat / BPKB (cash)   Admin → Konsumen
//   admin_leasing   BPKB (kredit)               Admin → Leasing
//   motor_konsumen  motor & perlengkapannya     Showroom → Konsumen
//
// File ini hanya MENAMPILKAN. Penerbitan dan perubahan status ada di
// serah.js, supaya nomor & status dokumen selalu berubah bersamaan.

import { SHOWROOM, ZONA } from "./config.js?v=5.2.1";
import { aman, keTanggal, tanggal, tanggalJam } from "./ui.js?v=5.2.1";

export const JENIS = [["stnk", "STNK"], ["plat", "Plat (kaleng)"], ["bpkb", "BPKB"]];
export const BERKAS = [
  ["ktp", "KTP pembeli"], ["faktur", "Faktur kendaraan"],
  ["cekfisik", "Hasil cek fisik"], ["kuasa", "Surat kuasa"],
];
// Yang ikut diserahkan bersama motornya.
export const PERLENGKAPAN = [
  ["kunci", "Kunci utama dan cadangan"], ["helm", "Helm"], ["toolkit", "Toolkit"],
  ["buku", "Buku servis dan garansi"], ["manual", "Buku panduan pemilik"],
];
const NAMA = Object.fromEntries([...JENIS, ...BERKAS, ["motor", "Sepeda motor"], ...PERLENGKAPAN]);
export const namaDokumen = (k) => NAMA[k] || k;

export const ARAH = {
  admin_biro: { label: "Admin → Biro Jasa", judul: "BERKAS PENGURUSAN KE BIRO JASA" },
  biro_admin: { label: "Biro Jasa → Admin", judul: "DOKUMEN JADI DARI BIRO JASA" },
  admin_konsumen: { label: "Admin → Konsumen", judul: "DOKUMEN KENDARAAN KE KONSUMEN" },
  admin_leasing: { label: "Admin → Leasing", judul: "BPKB KE LEASING" },
  motor_konsumen: { label: "Motor → Konsumen", judul: "SEPEDA MOTOR KE KONSUMEN" },
};
export const STATUS_BAST = {
  menunggu: { label: "Menunggu diterima", warna: "booked" },
  diterima: { label: "Diterima", warna: "ready" },
  selesai: { label: "Selesai", warna: "ready" },
  ditolak: { label: "Tidak diterima", warna: "belum" },
  dibatalkan: { label: "Dibatalkan", warna: "batal" },
};

const CSS = `
  @page { size: A4 portrait; margin: 14mm 14mm 12mm; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 26px 30px; background: #fff; color: #000;
    font: 12px/1.5 "Segoe UI", Arial, Helvetica, sans-serif; }
  .kop { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #000;
    padding-bottom: 9px; }
  .kop img { width: 50px; height: 50px; object-fit: contain; }
  .kop b { font-size: 16.5px; display: block; }
  .kop span { font-size: 11px; }
  h1 { font-size: 16px; text-align: center; margin: 18px 0 1px; }
  .sub { text-align: center; margin: 0; font-weight: 600; }
  .no { text-align: center; margin: 2px 0 14px; }
  .kode { font-family: Consolas, "Courier New", monospace; white-space: nowrap; }
  .pihak { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 10px 0 12px; }
  .pihak > div { border: 1px solid #000; padding: 7px 10px; }
  .pihak small { display: block; font-size: 10.5px; }
  .pihak b { font-size: 13px; }
  table { width: 100%; border-collapse: collapse; margin: 6px 0 10px; }
  th, td { border: 1px solid #000; padding: 5px 7px; text-align: left; vertical-align: top; }
  th { background: #e4e4e4; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  .rinci th { width: 32%; }
  .coret { text-decoration: line-through; }
  .ttd { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; text-align: center;
    margin-top: 22px; break-inside: avoid; }
  .ttd .ruang { height: 68px; }
  .ttd .nama { border-top: 1px solid #000; padding-top: 3px; font-weight: 600; }
  .setuju { font-size: 10.5px; margin-top: 16px; border-top: 1px solid #999; padding-top: 6px; }
  .k { text-align: right; white-space: nowrap; }
  h2 { font-size: 13px; margin: 16px 0 4px; break-after: avoid; }
  .cap { border: 2px solid #000; text-align: center; font-weight: 700; padding: 5px;
    margin: 0 0 10px; }
`;

function hariTanggal(nilai) {
  const d = keTanggal(nilai) || new Date();
  return d.toLocaleDateString("id-ID", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: ZONA,
  });
}

const daftarDok = (i) => (i.dokumen || []).map((k) => {
  const nomor = k === "stnk" || k === "plat" ? i.noPolisi : k === "bpkb" ? i.noBpkb : "";
  const tolak = Array.isArray(i.diterima) && !i.diterima.includes(k);
  return `<span class="${tolak ? "coret" : ""}">${aman(namaDokumen(k))}${
    nomor ? ` <span class="kode">${aman(nomor)}</span>` : ""}</span>${
    tolak ? " (tidak diterima)" : ""}`;
}).join("<br>");

const namaStnk = (i) => i.namaStnk && i.namaStnk !== i.pembeliNama
  ? `<br>Pemakai: ${aman(i.namaStnk)}` : "";

export function kopCetak(judul, sub, bungkus = false) {
  const kop = [SHOWROOM.alamat, SHOWROOM.kota, SHOWROOM.telepon].filter(Boolean).join(" · ");
  return `<div class="kop"><img src="${location.origin}${location.pathname.replace(/[^/]*$/, "")}logo.png"
      alt="" onerror="this.remove()"><div><b>${aman(SHOWROOM.nama)}</b>${
      kop ? `<span>${aman(kop)}</span>` : ""}</div></div>
    <h1>${aman(judul)}</h1><p class="sub">${aman(sub || "")}</p>${bungkus ? "<br>" : ""}`;
}

export function htmlBast(b) {
  const arah = ARAH[b.arah] || { judul: "" };
  const item = b.item || [];
  const satu = item.length === 1 ? item[0] : null;
  const motor = b.arah === "motor_konsumen";
  const th = (l, v, kode) => `<tr><th>${l}</th><td class="${kode ? "kode" : ""}">${v || "-"}</td></tr>`;
  const isi = satu ? `
    <table class="rinci">
      ${th("No. SPK", aman(satu.spkNo), 1)}
      ${th("Nama pembeli (KTP)", aman(satu.pembeliNama) + namaStnk(satu))}
      ${th("NIK", aman(satu.nik), 1)}
      ${th("Kendaraan", aman([satu.tipeNama, satu.warna].filter(Boolean).join(" · ")))}
      ${th("No. Rangka", aman(satu.noRangka), 1)}
      ${th("No. Mesin", aman(satu.noMesin), 1)}
      ${satu.noPolisi ? th("No. Polisi", aman(satu.noPolisi), 1) : ""}
      ${satu.noBpkb ? th("No. BPKB", aman(satu.noBpkb), 1) : ""}
      ${th("Yang diserahterimakan", daftarDok(satu))}
    </table>` : `
    <table>
      <thead><tr><th>No.</th><th>No. SPK / Pembeli</th><th>Kendaraan</th>
        <th>No. Rangka / Mesin</th><th>Yang diserahterimakan</th></tr></thead>
      <tbody>${item.map((i, n) => `<tr>
        <td>${n + 1}</td>
        <td><span class="kode">${aman(i.spkNo)}</span><br>${aman(i.pembeliNama)}${namaStnk(i)}</td>
        <td>${aman(i.tipeNama)}<br>${aman(i.warna || "")}</td>
        <td class="kode">${aman(i.noRangka || "-")}<br>${aman(i.noMesin || "-")}</td>
        <td>${daftarDok(i)}</td></tr>`).join("")}</tbody>
    </table>`;

  const cap = { menunggu: "MENUNGGU PERSETUJUAN PENERIMA", dibatalkan: "DIBATALKAN",
    ditolak: "TIDAK DITERIMA" }[b.status];
  const setuju = [
    b.dibuatOlehNama && `Diserahkan dan disetujui ${b.arah === "biro_admin" && b.dicatatAdmin
      ? "(dicatat Admin) " : ""}oleh ${aman(b.dibuatOlehNama)}, ${tanggalJam(b.dibuatPada)}.`,
    b.diterimaPada && `Diterima dan disetujui ${b.arah === "admin_biro" && b.dicatatAdmin
      ? "(dicatat Admin) " : ""}oleh ${aman(b.diterimaOlehNama)}, ${tanggalJam(b.diterimaPada)}.`,
    b.dibatalkanPada && `Dibatalkan oleh ${aman(b.dibatalkanOlehNama)}, ${
      tanggalJam(b.dibatalkanPada)}. Alasan: ${aman(b.alasanBatal || "-")}`,
  ].filter(Boolean).join("<br>");
  const pihak = (urut, nama, sebagai, ket) => `<div><small>${urut}</small>
    <b>${aman(nama || "-")}</b><br>${aman(sebagai || "")}${ket ? `<br>${aman(ket)}` : ""}</div>`;

  return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8">
    <title>${aman((b.noBast || "BAST").replace(/\//g, "-"))}</title><style>${CSS}</style></head><body>
    ${kopCetak("BERITA ACARA SERAH TERIMA", arah.judul)}
    <p class="no">No. <span class="kode">${aman(b.noBast || "(data sebelum v4, tanpa nomor)")}</span></p>
    ${cap ? `<p class="cap">${cap}</p>` : ""}
    <p>Pada hari ini, ${hariTanggal(b.dibuatPada)}, telah dilakukan serah terima ${motor ? "sepeda motor" : "dokumen kendaraan"} dari Pihak Pertama kepada Pihak Kedua sebagai berikut:</p>
    <div class="pihak">
      ${pihak("Pihak Pertama (menyerahkan)", b.pihak1Nama, b.pihak1Sebagai)}
      ${pihak("Pihak Kedua (menerima)", b.pihak2Nama, b.pihak2Sebagai,
        [b.pihak2Kontak, b.pihak2Ket].filter(Boolean).join(" · "))}
    </div>
    ${isi}
    ${b.catatan ? `<p><b>Catatan:</b> ${aman(b.catatan)}</p>` : ""}
    ${b.catatanTerima ? `<p><b>Catatan penerima:</b> ${aman(b.catatanTerima)}</p>` : ""}
    ${motor ? `<p>Pihak Kedua telah memeriksa kendaraan di atas dan menerimanya dalam keadaan baik,
      lengkap dengan perlengkapan yang tercantum.</p>` : ""}
    <p>Sejak berita acara ini disetujui, tanggung jawab atas ${motor ? "kendaraan" : "dokumen"} tersebut berpindah
      kepada Pihak Kedua.</p>
    <section class="ttd">
      <div>Pihak Pertama<div class="ruang"></div><div class="nama">${aman(b.pihak1Nama || "")}</div></div>
      <div>Pihak Kedua<div class="ruang"></div><div class="nama">${aman(b.pihak2Nama || "")}</div></div>
    </section>
    ${setuju ? `<p class="setuju">${setuju}</p>` : ""}
  </body></html>`;
}

// Pratinjau di dalam aplikasi (bukan tab baru), jadi tidak pernah
// diblokir pemblokir pop-up walau muncul setelah proses simpan.
export function tampilBast(b) {
  tampilLayar(b.noBast || "BAST", `${(ARAH[b.arah] || {}).label || ""} · ${tanggal(b.dibuatPada)}`, htmlBast(b));
}
// Laporan & buku kas: isi saja, kepala HTML dan gayanya sama dengan BAST.
export function tampilDokumen({ judul, sub = "", html }) {
  tampilLayar(judul, sub, `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8">
    <title>${aman(judul)}</title><style>${CSS}</style></head><body>${html}</body></html>`);
}
function tampilLayar(judul, sub, html) {
  document.querySelector(".bast-layar")?.remove();
  const el = document.createElement("div");
  el.className = "bast-layar";
  el.innerHTML = `
    <div class="bast-bilah">
      <div><b>${aman(judul)}</b><span>${aman(sub)}</span></div>
      <button type="button" class="tombol" data-tutup>Tutup</button>
      <button type="button" class="tombol tombol--isi" data-cetak>Cetak / simpan PDF</button>
    </div>
    <iframe title="Pratinjau cetak"></iframe>`;
  document.body.appendChild(el);
  const bingkai = el.querySelector("iframe");
  bingkai.srcdoc = html;
  function tutup() {
    document.removeEventListener("keydown", papan);
    el.remove();
  }
  function papan(e) { if (e.key === "Escape") tutup(); }
  document.addEventListener("keydown", papan);
  el.querySelector("[data-tutup]").addEventListener("click", tutup);
  el.querySelector("[data-cetak]").addEventListener("click", () => {
    bingkai.contentWindow.focus();
    bingkai.contentWindow.print();
  });
  el.querySelector("[data-cetak]").focus();
}
