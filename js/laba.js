// laba.js — laba kotor per SPK, KHUSUS Superadmin. Rumusnya sama dengan
// Report Excel/PDF (hitungKeuangan di cetak.js), jadi angkanya cocok:
//   OTR − harga modal unit − BBN − diskon − fee agen − cashback

import { aman, rupiah, tanggal, keTanggal } from "./ui.js?v=5.2.1";
import { hitungKeuangan, siapkanDataEkspor, sudahLunas, hargaEfektif } from "./cetak.js?v=5.2.1";

const BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

// Hanya boleh dipanggil dari halaman Superadmin; server juga menolak
// pembacaan harga modal dari peran lain.
export async function hitungLaba(daftar) {
  const aktif = daftar.filter((t) => t.status !== "batal");
  const d = await siapkanDataEkspor(aktif);
  const baris = aktif.map((t) => ({ t, k: hitungKeuangan(t, d), lunas: sudahLunas(t) }));
  return ringkasLaba(baris);
}
export function ringkasLaba(baris) {
  const jml = (x) => x.reduce((s, b) => s + b.k.profit, 0);
  const ada = baris.filter((b) => b.k.profit !== null);
  return { baris, nLunas: ada.filter((b) => b.lunas).length, lunas: jml(ada.filter((b) => b.lunas)),
    nBelum: ada.filter((b) => !b.lunas).length, belum: jml(ada.filter((b) => !b.lunas)),
    kosong: baris.filter((b) => b.k.profit === null && b.t.unitId).length,
    indent: baris.filter((b) => !b.t.unitId).length };
}
function tabelKelompok(baris, kunci, judul, urut) {
  const peta = new Map();
  baris.forEach((b) => { const k = kunci(b); if (!peta.has(k)) peta.set(k, []); peta.get(k).push(b); });
  const isi = [...peta].map(([k, x]) => [k, ringkasLaba(x)]).sort(urut);
  return `<table class="tabel"><thead><tr><th>${judul}</th><th class="angka-kanan">SPK</th><th class="angka-kanan">Lunas</th><th class="angka-kanan">Belum lunas</th><th class="angka-kanan">Total laba</th></tr></thead>
    <tbody>${isi.map(([k, r]) => `<tr><td>${typeof k === "number" ? BULAN[k] : aman(k)}${r.kosong + r.indent ? `<small>${r.kosong + r.indent} belum bisa dihitung</small>` : ""}</td><td class="angka-kanan">${r.baris.length}</td>
      <td class="angka-kanan">${rupiah(r.lunas)}</td><td class="angka-kanan">${rupiah(r.belum)}</td><td class="angka-kanan"><b>${rupiah(r.lunas + r.belum)}</b></td></tr>`).join("")}</tbody></table>`;
}
export function htmlLaba(r) {
  const minus = (n) => (n ? `−${rupiah(n)}` : "-");
  return `<div class="angka-baris"><div><span>Laba SPK lunas</span><b class="${r.lunas < 0 ? "turun" : "naik"}">${rupiah(r.lunas)}</b><small>${r.nLunas} SPK</small></div>
      <div><span>Laba SPK belum lunas</span><b>${rupiah(r.belum)}</b><small>${r.nBelum} SPK, terealisasi setelah lunas</small></div>
      <div><span>Belum bisa dihitung</span><b>${r.kosong + r.indent}</b><small>${r.kosong} harga beli belum diisi, ${r.indent} indent</small></div></div>
    ${r.kosong ? `<div class="ajakan"><div><b>${r.kosong} SPK belum bisa dihitung labanya</b><span>Harga beli unitnya dari main dealer belum diisi. Setelah diisi, labanya langsung muncul.</span></div><a class="tombol tombol--isi" href="#/stok" data-isi-modal>Isi harga modal</a></div>` : ""}
    ${r.baris.length ? `<div class="dua laba-dua"><div class="gulir"><h4>Per bulan</h4>${tabelKelompok(r.baris, (b) => keTanggal(b.t.dibuatPada)?.getMonth() ?? 0, "Bulan SPK", (a, b) => a[0] - b[0])}</div>
      <div class="gulir"><h4>Per tipe motor</h4>${tabelKelompok(r.baris, (b) => b.t.tipeNama || "-", "Tipe", (a, b) => (b[1].lunas + b[1].belum) - (a[1].lunas + a[1].belum))}</div></div>
    <details class="lipat"><summary>Laba per SPK (${r.baris.length})</summary><div class="gulir"><table class="tabel"><thead><tr><th>SPK</th><th>Unit</th><th class="angka-kanan">Harga jual</th><th class="angka-kanan">Modal</th>
      <th class="angka-kanan">BBN</th><th class="angka-kanan">Fee agen</th><th class="angka-kanan">Cashback</th><th class="angka-kanan">Laba</th></tr></thead><tbody>${r.baris.map(({ t, k, lunas }) => `<tr>
      <td><b>${aman(t.pembeli?.nama || "-")}</b><small class="mono">${aman(t.spkNo)} · ${tanggal(t.dibuatPada)}</small></td><td>${aman(t.tipeNama)}</td>
      <td class="angka-kanan">${rupiah(hargaEfektif(t))}</td><td class="angka-kanan">${k.hargaTebus === null ? "-" : minus(k.hargaTebus)}</td><td class="angka-kanan">${minus(k.bbn)}</td>
      <td class="angka-kanan">${minus(k.komisi)}</td><td class="angka-kanan">${minus(k.cashback)}</td>
      <td class="angka-kanan">${k.profit === null ? `<small>${aman(k.ketProfit)}</small>` : `<b class="${k.profit < 0 ? "turun" : "naik"}">${rupiah(k.profit)}</b><small>${lunas ? "Lunas" : "Belum lunas"}</small>`}</td></tr>`).join("")}</tbody></table></div></details>` : ""}
    <p class="petunjuk">Harga jual sudah dikurangi diskon. Laba = harga jual − modal − BBN − fee agen − cashback. Biaya operasional belum dikurangi; lihat laba bersih di Laporan Bulanan.</p>`;
}
