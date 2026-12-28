// bulanan.js — satu halaman untuk semua laporan bulanan: penjualan, laba
// (Superadmin), piutang, stok, kas, dan Biro Jasa.

import { dbase, collection, getDocs, getDoc, doc, query, where } from "./db.js?v=5.2.1";
import { sesi } from "./auth.js?v=5.2.1";
import { aman, rupiah, tanggal, kunciBulan, kunciHari, keTanggal } from "./ui.js?v=5.2.1";
import { sudahLunas, hargaEfektif, uangDiterima } from "./cetak.js?v=5.2.1";
import { muatPosisiKas, muatKas } from "./kas.js?v=5.2.1";
import { KAS_MULAI, kategoriBiaya } from "./kasdata.js?v=5.2.1";
import { hitungLaba } from "./laba.js?v=5.2.1";
import { statusBiaya } from "./biayabiro.js?v=5.2.1";
import { tampilDokumen, kopCetak } from "./bast.js?v=5.2.1";

const umur = (d) => Math.max(0, Math.floor((Date.now() - (keTanggal(d)?.getTime() || Date.now())) / 864e5));
const namaBulan = (b) => new Date(`${b}-15T12:00:00`).toLocaleDateString("id-ID", { month: "long", year: "numeric" });
const diBulan = (nilai, b) => { const d = keTanggal(nilai); return !!d && kunciHari(d).startsWith(b); };
const kredit = (t) => (t.caraBayar || []).includes("kredit");
const jumlah = (x, f) => x.reduce((s, y) => s + f(y), 0);
const kelompok = (x, f) => { const m = new Map(); x.forEach((y) => { const k = f(y) || "-"; if (!m.has(k)) m.set(k, []); m.get(k).push(y); }); return [...m].sort((a, b) => b[1].length - a[1].length); };

const tabel = (kepala, baris, kaki) => `<div class="gulir"><table class="tabel"><thead><tr>${kepala.map((k, i) => `<th class="${i ? "k angka-kanan" : ""}">${k}</th>`).join("")}</tr></thead>
  <tbody>${baris.length ? [...baris, ...(kaki ? [kaki.map((x) => `<b>${x}</b>`)] : [])].map((b) => `<tr>${b.map((s, i) => `<td class="${i ? "k angka-kanan" : ""}">${s}</td>`).join("")}</tr>`).join("")
    : `<tr><td colspan="${kepala.length}">Tidak ada data.</td></tr>`}</tbody></table></div>`;

async function modalUnit(units) {
  const isi = await Promise.all(units.map(async (u) => { try { const s = await getDoc(doc(dbase, "units", u.id, "rahasia", "harga"));
    return s.exists() ? Number(s.data().hargaTebus) || 0 : 0; } catch { return 0; } }));
  return { nilai: isi.reduce((a, b) => a + b, 0), kosong: isi.filter((x) => !x).length };
}
export { modalUnit };

export async function halamanBulanan(wadah) {
  const owner = sesi.peran === "owner";
  wadah.innerHTML = `<section class="lembar"><div class="lembar-atas"><h2 class="judul">Laporan Bulanan</h2>
      <div class="aksi-kas"><input class="isian" type="month" id="rb-bulan" aria-label="Bulan" value="${kunciBulan()}" max="${kunciBulan()}">
      <button type="button" class="tombol tombol--isi" id="rb-cetak">Cetak / simpan PDF</button></div></div>
    <div id="rb-isi" class="laporan-isi"><p class="hampa">Memuat…</p></div></section>`;
  const el = wadah.querySelector("#rb-isi"), pilih = wadah.querySelector("#rb-bulan");
  let html = "";

  async function gambar() {
    const b = pilih.value;
    if (!b) return;
    el.innerHTML = `<p class="hampa">Memuat…</p>`;
    const [sT, sU, sD] = await Promise.all([getDocs(collection(dbase, "transaksi")),
      getDocs(query(collection(dbase, "units"), where("status", "in", ["ready", "booked"]))), getDocs(collection(dbase, "dokumen_kendaraan"))]);
    const semua = sT.docs.map((d) => ({ id: d.id, ...d.data() })), stok = sU.docs.map((d) => ({ id: d.id, ...d.data() })), dok = sD.docs.map((d) => ({ id: d.id, ...d.data() }));
    const spk = semua.filter((t) => diBulan(t.dibuatPada, b)), jual = spk.filter((t) => t.status !== "batal");
    const bagian = [];

    bagian.push(["Penjualan", `<p>${jual.length} SPK senilai <b>${rupiah(jumlah(jual, hargaEfektif))}</b>. ${jual.filter((t) => sudahLunas(t)).length} lunas, ${jual.filter(kredit).length} kredit,
        ${jual.filter((t) => !t.unitId).length} indent, ${spk.length - jual.length} batal.</p>
      ${tabel(["Tipe motor", "SPK", "Nilai"], kelompok(jual, (t) => t.tipeNama).map(([k, x]) => [aman(k), x.length, rupiah(jumlah(x, hargaEfektif))]))}
      ${tabel(["Sales", "SPK", "Nilai"], kelompok(jual, (t) => t.salesNama).map(([k, x]) => [aman(k), x.length, rupiah(jumlah(x, hargaEfektif))]))}`]);

    const adaKas = b >= KAS_MULAI.slice(0, 7);
    let kas = [], posisi = null, galatKas = "";
    try { posisi = await muatPosisiKas(); if (adaKas) kas = (await muatKas(`${b}-01`, `${b}-31`)).filter((k) => k.status === "sah"); }
    catch (err) { galatKas = err.message; }
    const biaya = kas.filter((k) => k.arah === "keluar" && kategoriBiaya.has(k.kategori));

    if (owner) {
      const l = await hitungLaba(jual), kotor = l.lunas + l.belum, totalBiaya = jumlah(biaya, (k) => k.jumlah);
      const lain = jumlah(kas.filter((k) => k.arah === "masuk" && k.kategori === "Pendapatan lain"), (k) => k.jumlah);
      const hangus = jumlah(semua.filter((t) => t.status === "batal" && diBulan(t.dibatalkanPada, b)), (t) => t.uangHangus || 0);
      bagian.push(["Laba", tabel(["Uraian", "Jumlah"], [
        [`Laba kotor SPK lunas (${l.nLunas} SPK)`, rupiah(l.lunas)], [`Laba kotor SPK belum lunas (${l.nBelum} SPK)`, rupiah(l.belum)],
        ["Pendapatan lain dari buku kas", rupiah(lain)], ["Uang muka hangus dari SPK batal", rupiah(hangus)], ["Biaya operasional dari buku kas", `−${rupiah(totalBiaya)}`]],
        ["Laba bersih", `${kotor + lain + hangus - totalBiaya < 0 ? "−" : ""}${rupiah(Math.abs(kotor + lain + hangus - totalBiaya))}`]) +
        (l.kosong + l.indent ? `<p class="petunjuk">${l.kosong + l.indent} SPK belum ikut dihitung (${l.kosong} harga modal kosong, ${l.indent} indent).</p>` : "") +
        (adaKas ? "" : `<p class="petunjuk">Buku kas mulai ${tanggal(KAS_MULAI)}, jadi biaya operasional bulan ini belum tercatat.</p>`), "Khusus Superadmin"]);
    }

    const tagihan = semua.filter((t) => t.status !== "batal" && !sudahLunas(t)).map((t) => ({ t, sisa: Math.max(hargaEfektif(t) - uangDiterima(t), 0), hari: umur(t.dibuatPada) }))
      .filter((x) => x.sisa > 0).sort((x, y) => y.hari - x.hari);
    const kel = (nama, f) => { const x = tagihan.filter(f), n = (g) => rupiah(jumlah(x.filter(g), (y) => y.sisa)); return [nama, x.length, n((y) => y.hari <= 30), n((y) => y.hari > 30 && y.hari <= 60), n((y) => y.hari > 60), `<b>${n(() => true)}</b>`]; };
    bagian.push(["Piutang", `${tabel(["Penagihan ke", "SPK", "0-30 hari", "31-60 hari", "Di atas 60 hari", "Total"], [kel("Konsumen (cash)", (x) => !kredit(x.t)), kel("Leasing (kredit)", (x) => kredit(x.t))])}
      ${tagihan.some((x) => x.hari > 30) ? `<h3>Lewat 30 hari</h3>${tabel(["Pembeli", "Umur", "Sisa"], tagihan.filter((x) => x.hari > 30).slice(0, 30).map((x) => [`${aman(x.t.pembeli?.nama || "-")}<small class="mono">${aman(x.t.spkNo)}</small>`, `${x.hari} hari`, rupiah(x.sisa)]))}` : ""}`, "Posisi hari ini"]);

    const ready = stok.filter((u) => u.status === "ready"), modal = owner ? await modalUnit(stok) : null;
    bagian.push(["Stok", `<p>${ready.length} unit ready, ${stok.length - ready.length} dipesan. ${ready.filter((u) => umur(u.tglMasuk) > 90).length} unit ready lebih dari 90 hari.
      ${modal ? `Nilai modal stok <b>${rupiah(modal.nilai)}</b>${modal.kosong ? ` (${modal.kosong} unit modalnya belum diisi)` : ""}.` : ""}</p>
      ${tabel(["Tipe motor", "Ready", "Dipesan", "Umur tertua"], kelompok(stok, (u) => u.tipeNama).map(([k, x]) => [aman(k), x.filter((u) => u.status === "ready").length, x.filter((u) => u.status === "booked").length, `${Math.max(...x.map((u) => umur(u.tglMasuk)))} hari`]))}`, "Posisi hari ini"]);

    bagian.push(["Kas", galatKas ? `<p>Buku kas gagal dimuat: ${aman(galatKas)}</p>` : !adaKas ? `<p>Buku kas mulai ${tanggal(KAS_MULAI)}.</p>` : (() => {
      const a = posisi.akun.map((x) => { const awal = posisi.saldoSebelum(x.id, b), m = jumlah(kas.filter((k) => k.akunId === x.id && k.arah === "masuk"), (k) => k.jumlah), k2 = jumlah(kas.filter((k) => k.akunId === x.id && k.arah === "keluar"), (k) => k.jumlah); return [x.nama, awal, m, k2, awal + m - k2]; });
      return tabel(["Akun", "Saldo awal", "Masuk", "Keluar", "Saldo akhir"], a.map(([n, ...x]) => [aman(n), ...x.map(rupiah)]), ["Total", ...[1, 2, 3, 4].map((i) => rupiah(jumlah(a, (x) => x[i])))]) +
        `<h3>Per kategori</h3>` + tabel(["Kategori", "Masuk", "Keluar"], kelompok(kas.filter((k) => k.kategori !== "Pindah kas"), (k) => k.kategori).map(([n, x]) => [aman(n), rupiah(jumlah(x.filter((k) => k.arah === "masuk"), (k) => k.jumlah)), rupiah(jumlah(x.filter((k) => k.arah === "keluar"), (k) => k.jumlah))])) +
        `<p class="petunjuk">Pindah kas antar akun ada di tabel atas, tapi tidak ditampilkan per kategori.</p>`; })()]);

    const biro = dok.filter((d) => d.biroJasaId && !d.spkBatal), urus = biro.filter((d) => d.berkasStatus === "dikonfirmasi" && ["stnk", "plat", "bpkb"].some((k) => ["belum", "diproses", "selesai"].includes(d[`${k}Status`] || "belum")));
    bagian.push(["Biro Jasa", `<p>${urus.length} SPK sedang diurus, ${urus.filter((d) => umur(d.berkasDikonfirmasiPada) > 30).length} di antaranya lebih dari 30 hari.</p>
      ${tabel(["Biro Jasa", "Sedang diurus", "Biaya belum dibayar", `Dibayar ${namaBulan(b)}`], kelompok(biro, (d) => d.biroJasaNama).map(([n, x]) => [aman(n), x.filter((d) => urus.includes(d)).length, rupiah(jumlah(x.filter((d) => statusBiaya(d) === "belum"), (d) => d.biayaBiro)), rupiah(jumlah(x.filter((d) => statusBiaya(d) === "dibayar" && String(d.biayaBiroTanggal).startsWith(b)), (d) => d.biayaBiro))]))}`]);

    if (pilih.value !== b || !el.isConnected) return;
    el.innerHTML = `<nav class="laporan-nav" aria-label="Bagian laporan">${bagian.map(([j], i) => `<button type="button" class="chip" data-ke="${i}">${j}</button>`).join("")}</nav>` +
      bagian.map(([j, h, ket], i) => `<section id="rb-${i}"><h2>${j}${ket ? ` <small>${ket}</small>` : ""}</h2>${h}</section>`).join("");
    html = kopCetak("LAPORAN BULANAN", namaBulan(b), true) + bagian.map(([j, h, ket]) => `<h2>${j}${ket ? ` (${ket.toLowerCase()})` : ""}</h2>${h}`).join("") + `<p class="setuju">Dicetak ${aman(sesi.nama)}, ${tanggal(new Date())}.</p>`;
  }
  const jalan = () => gambar().catch((err) => { el.innerHTML = `<div class="hampa"><p>Laporan gagal dimuat: ${aman(err.message)}</p></div>`; });
  pilih.addEventListener("change", jalan);
  el.addEventListener("click", (e) => { const t = e.target.closest("[data-ke]"); if (t) el.querySelector(`#rb-${t.dataset.ke}`).scrollIntoView({ behavior: "smooth", block: "start" }); });
  wadah.querySelector("#rb-cetak").addEventListener("click", () => { if (html) tampilDokumen({ judul: `Laporan ${namaBulan(pilih.value)}`, sub: "Semua bagian", html }); });
  await jalan();
}
