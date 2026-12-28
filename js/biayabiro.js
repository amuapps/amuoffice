// biayabiro.js — biaya pengurusan STNK/BPKB per SPK dan pembayarannya ke
// Biro Jasa. Tersimpan di dokumen_kendaraan; pembayaran otomatis masuk
// buku kas.

import { dbase, collection, doc, getDocs, writeBatch, sertakanLog } from "./db.js?v=5.2.1";
import { bolehAkses } from "./auth.js?v=5.2.1";
import { aman, rupiah, tanggal, kabar, pasangFormatUang, bacaAngka } from "./ui.js?v=5.2.1";
import { bukaPanel } from "./panel.js?v=5.2.1";
import { panelBayarKeluar } from "./bayar.js?v=5.2.1";

export const statusBiaya = (d) => !(d.biayaBiro > 0) ? "kosong" : d.biayaBiroStatus === "dibayar" ? "dibayar" : "belum";
const SARING = [["kosong", "Biaya belum diisi"], ["belum", "Belum dibayar"], ["dibayar", "Sudah dibayar"]];

export async function halamanBiayaBiro(wadah) {
  const bisa = bolehAkses("biro.bayar");
  wadah.innerHTML = `<section class="lembar"><div class="lembar-atas"><h2 class="judul">Biaya Biro Jasa</h2></div>
    <div class="tahap-baris" id="bb-saring"></div>
    <div class="alat-baris"><input class="isian" type="search" id="bb-cari" aria-label="Cari" placeholder="Cari nama, No. SPK, atau No. Polisi">
      <select class="isian" id="bb-biro" aria-label="Biro Jasa"></select></div>
    <div id="bb-daftar"><p class="hampa">Memuat…</p></div><div class="bilah-pilih" id="bb-massal" hidden></div></section>`;
  const el = (s) => wadah.querySelector(s);
  let semua = [], saring = null;
  const pilih = new Set();

  async function muat() {
    const snap = await getDocs(collection(dbase, "dokumen_kendaraan"));
    semua = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((d) => d.biroJasaId)
      .sort((a, b) => (b.berkasDiserahkanPada?.seconds || 0) - (a.berkasDiserahkanPada?.seconds || 0));
    pilih.clear();
    if (!saring) saring = semua.some((d) => statusBiaya(d) === "belum") ? "belum" : "kosong";
    const biro = new Map(semua.map((d) => [d.biroJasaId, d.biroJasaNama])), lama = el("#bb-biro").value;
    el("#bb-biro").innerHTML = `<option value="">Semua biro</option>${[...biro].map(([id, n]) => `<option value="${aman(id)}">${aman(n)}</option>`).join("")}`;
    el("#bb-biro").value = biro.has(lama) ? lama : "";
    gambar();
  }

  function gambar() {
    const kata = el("#bb-cari").value.trim().toLowerCase(), biro = el("#bb-biro").value;
    const cocok = semua.filter((d) => (!biro || d.biroJasaId === biro) && (!kata ||
      [d.pembeliNama, d.spkNo, d.noPolisi].some((v) => String(v || "").toLowerCase().includes(kata))));
    el("#bb-saring").innerHTML = SARING.map(([k, l]) => { const x = cocok.filter((d) => statusBiaya(d) === k);
      return `<button type="button" class="tahap ${k === saring ? "tahap--aktif" : ""} ${k === "belum" && x.length ? "tahap--perlu" : ""}" data-saring="${k}">
        <b>${x.length}</b><span>${l}${k === "kosong" ? "" : `<br>${rupiah(x.reduce((s, d) => s + d.biayaBiro, 0))}`}</span></button>`; }).join("");
    const isi = cocok.filter((d) => statusBiaya(d) === saring);
    const cek = bisa && saring !== "dibayar";
    el("#bb-daftar").innerHTML = isi.length ? `<div class="gulir"><table class="tabel"><thead><tr>${cek ? "<th></th>" : ""}<th>Pembeli</th><th>Biro Jasa</th><th>No. Polisi</th>
      <th class="angka-kanan">Biaya</th><th>${saring === "dibayar" ? "Dibayar" : ""}</th></tr></thead><tbody>${isi.map((d) => `<tr>
      ${cek ? `<td><input type="checkbox" value="${d.id}" ${pilih.has(d.id) ? "checked" : ""} aria-label="Pilih ${aman(d.spkNo)}"></td>` : ""}
      <td><b>${aman(d.pembeliNama)}</b><small class="mono">${aman(d.spkNo)}</small></td><td>${aman(d.biroJasaNama)}</td><td class="mono">${aman(d.noPolisi || "-")}</td>
      <td class="angka-kanan">${d.biayaBiro ? rupiah(d.biayaBiro) : "-"}</td>
      <td>${saring === "dibayar" ? `${tanggal(d.biayaBiroTanggal)}<small>${aman(d.biayaBiroAkun || "")} ${aman(d.biayaBiroNoKas || "")}</small>`
        : bisa ? `<button type="button" class="tombol tombol--kecil" data-isi="${d.id}">${d.biayaBiro ? "Ubah" : "Isi biaya"}</button>` : ""}</td></tr>`).join("")}</tbody></table></div>`
      : `<div class="hampa"><p>Tidak ada SPK di bagian ini.</p></div>`;
    massal();
  }
  function massal() {
    const n = pilih.size, m = el("#bb-massal"); m.hidden = !n;
    if (!n) return;
    const baris = semua.filter((d) => pilih.has(d.id));
    m.innerHTML = `<b>${n} SPK dipilih${saring === "belum" ? ` · ${rupiah(baris.reduce((s, d) => s + d.biayaBiro, 0))}` : ""}</b>
      <button type="button" class="tombol tombol--isi" id="bb-jalan">${saring === "belum" ? "Bayar" : "Isi biaya"}</button>`;
    m.querySelector("#bb-jalan").addEventListener("click", () => (saring === "belum" ? bayar(baris) : isiBiaya(baris)));
  }

  function isiBiaya(baris) {
    bukaPanel({
      judul: "Biaya Biro Jasa", sub: baris.length === 1 ? `${baris[0].pembeliNama} · ${baris[0].spkNo}` : `${baris.length} SPK, biaya sama untuk masing-masing`,
      isi: `<label class="label" for="bb-jml">Biaya per SPK (Rp)</label><input class="isian isian--uang" id="bb-jml" value="${baris.length === 1 && baris[0].biayaBiro ? baris[0].biayaBiro.toLocaleString("id-ID") : ""}">
        <p class="petunjuk">Total tagihan biro untuk STNK, plat, dan BPKB satu motor.</p>`,
      oke: "Simpan biaya",
      pasang(p) { pasangFormatUang(p.querySelector("#bb-jml")); },
      async setuju(p) {
        const n = bacaAngka(p.querySelector("#bb-jml"));
        if (!n) throw new Error("Isi biayanya.");
        const batch = writeBatch(dbase);
        baris.forEach((d) => batch.update(doc(dbase, "dokumen_kendaraan", d.id), { biayaBiro: n, biayaBiroStatus: "belum" }));
        sertakanLog(batch, "biaya_biro_diisi", { koleksi: "dokumen_kendaraan", docId: baris[0].id, ringkas: `${baris.map((d) => d.spkNo).join(", ").slice(0, 800)} · ${rupiah(n)}` });
        await batch.commit();
        kabar("Biaya tersimpan.", "netral");
        await muat();
      },
    });
  }
  function bayar(baris) {
    if (baris.some((d) => d.biroJasaId !== baris[0].biroJasaId)) { kabar("Satu pembayaran untuk satu Biro Jasa. Pilih SPK dari biro yang sama.", "rem"); return; }
    const total = baris.reduce((s, d) => s + d.biayaBiro, 0);
    panelBayarKeluar({
      judul: "Bayar Biro Jasa", sub: `${baris[0].biroJasaNama} · ${baris.length} SPK`, jumlah: total,
      kategori: "Biaya Biro Jasa", sumber: "biro", refIds: baris.map((d) => d.id), pihak: baris[0].biroJasaNama, aksi: "biaya_biro_dibayar",
      refNo: baris.length === 1 ? baris[0].spkNo : `${baris.length} SPK: ${baris.map((d) => d.spkNo).join(", ")}`.slice(0, 600),
      isi: `<ul class="pg-daftar">${baris.map((d) => `<li><b>${aman(d.pembeliNama)}</b><span class="mono">${aman(d.spkNo)}</span><span>${rupiah(d.biayaBiro)}</span></li>`).join("")}</ul>`,
      async periksa(trx) {
        for (const d of baris) { const s = await trx.get(doc(dbase, "dokumen_kendaraan", d.id));
          if (!s.exists() || statusBiaya(s.data()) !== "belum" || s.data().biayaBiro !== d.biayaBiro) throw new Error(`${d.spkNo}: datanya baru saja berubah. Muat ulang halaman.`); }
      },
      tulis: (trx, i) => baris.forEach((d) => trx.update(doc(dbase, "dokumen_kendaraan", d.id), { biayaBiroStatus: "dibayar",
        biayaBiroTanggal: i.tanggal, biayaBiroAkun: i.akun.nama, biayaBiroNoKas: i.noKas })),
      selesai: muat,
    });
  }
  el("#bb-saring").addEventListener("click", (e) => { const b = e.target.closest("[data-saring]"); if (b) { saring = b.dataset.saring; pilih.clear(); gambar(); } });
  el("#bb-daftar").addEventListener("change", (e) => { if (e.target.type !== "checkbox") return; if (e.target.checked) pilih.add(e.target.value); else pilih.delete(e.target.value); massal(); });
  el("#bb-daftar").addEventListener("click", (e) => { const b = e.target.closest("[data-isi]"); if (b) isiBiaya([semua.find((d) => d.id === b.dataset.isi)]); });
  el("#bb-cari").addEventListener("input", gambar);
  el("#bb-biro").addEventListener("change", gambar);
  try { await muat(); } catch (err) { el("#bb-daftar").innerHTML = `<div class="hampa"><p>Gagal memuat: ${aman(err.message)}</p></div>`; }
}
