// stokharga.js — "Stok & Harga": posisi & umur stok, kartu stok, stok
// opname, dan riwayat harga. Kartu stok disusun dari data yang sudah ada
// (tanggal masuk, transfer, SPK, BAST), jadi unit lama pun langsung punya
// riwayat.

import { dbase, collection, doc, addDoc, getDocs, query, where, orderBy, limit, catat, tandaBaru } from "./db.js?v=5.2.1";
import { sesi, bolehAkses } from "./auth.js?v=5.2.1";
import { aman, rupiah, tanggal, tanggalJam, keTanggal, kunciBulan, kunciHari, kabar } from "./ui.js?v=5.2.1";
import { sudahLunas } from "./cetak.js?v=5.2.1";
import { bukaPanel } from "./panel.js?v=5.2.1";
import { modalUnit } from "./bulanan.js?v=5.2.1";
import { tampilDokumen, kopCetak } from "./bast.js?v=5.2.1";

const TAB = [["posisi", "Posisi & umur"], ["kartu", "Kartu stok"], ["opname", "Stok opname"], ["harga", "Riwayat harga"]];
const umur = (u) => Math.max(0, Math.floor((Date.now() - (keTanggal(u.tglMasuk)?.getTime() || Date.now())) / 864e5));
const STATUS = { ready: ["Ready", "ready"], booked: ["Dipesan", "booked"], terjual: ["Terjual", "batal"] };
const lokasi = (u) => u.lokasiNama || "Showroom";
const kunciTgl = (n) => { const d = keTanggal(n); return d ? kunciHari(d) : ""; };

export async function halamanStokHarga(wadah) {
  const owner = bolehAkses("laba.lihat");
  let tab = "posisi", data = null;
  wadah.innerHTML = `<section class="lembar"><div class="lembar-atas"><h2 class="judul">Stok &amp; Harga</h2></div>
    <div class="chip-baris" id="sh-tab" role="tablist">${TAB.map(([k, l]) => `<button type="button" role="tab" class="chip ${k === tab ? "aktif" : ""}" data-tab="${k}">${l}</button>`).join("")}</div>
    <div id="sh-isi"><p class="hampa">Memuat…</p></div></section>`;
  const isi = wadah.querySelector("#sh-isi");

  async function muat() {
    const [sU, sT, sD] = await Promise.all([getDocs(collection(dbase, "units")), getDocs(collection(dbase, "transaksi")), getDocs(collection(dbase, "dokumen_kendaraan"))]);
    const spk = sT.docs.map((d) => ({ id: d.id, ...d.data() })), dok = new Map(sD.docs.map((d) => [d.id, d.data()]));
    const perUnit = new Map();
    spk.filter((t) => t.unitId && t.status !== "batal").forEach((t) => perUnit.set(t.unitId, t));
    const units = sU.docs.map((d) => { const u = { id: d.id, ...d.data() }, t = perUnit.get(d.id), r = t?.riwayatBayar || [];
      // Tanggal terjual = pembayaran yang membuat SPK-nya lunas.
      return { ...u, spk: t || null, dok: t ? dok.get(t.id) || null : null,
        tglTerjual: u.status === "terjual" ? r[r.length - 1]?.tanggal || t?.dibuatPada || u.tglMasuk : null }; });
    data = { units, stok: units.filter((u) => u.status === "ready" || u.status === "booked") };
  }

  async function posisi() {
    const { stok } = data, ready = stok.filter((u) => u.status === "ready");
    const modal = owner ? await modalUnit(stok) : null;
    const rentang = [["0-30 hari", 0, 30], ["31-60 hari", 31, 60], ["61-90 hari", 61, 90], ["Di atas 90 hari", 91, 1e9]].map(([l, a, b]) => [l, ready.filter((u) => umur(u) >= a && umur(u) <= b).length]);
    const tipe = new Map(); stok.forEach((u) => { if (!tipe.has(u.tipeNama)) tipe.set(u.tipeNama, []); tipe.get(u.tipeNama).push(u); });
    isi.innerHTML = `<div class="angka-baris ${owner ? "" : "angka-baris--dua"}"><div><span>Unit ready</span><b>${ready.length}</b></div><div><span>Dipesan</span><b>${stok.length - ready.length}</b></div>
        ${modal ? `<div><span>Nilai modal stok</span><b>${rupiah(modal.nilai)}</b><small>${modal.kosong ? `${modal.kosong} unit modalnya belum diisi` : "Semua unit sudah ada modalnya"}</small></div>` : ""}</div>
      <h3 class="judul judul--kecil">Umur unit ready</h3><div class="umur-baris">${rentang.map(([l, n], i) => `<div class="umur umur--${i}"><b>${n}</b><span>${l}</span></div>`).join("")}</div>
      <div class="gulir"><table class="tabel"><thead><tr><th>Tipe motor</th><th class="angka-kanan">Ready</th><th class="angka-kanan">Dipesan</th><th class="angka-kanan">Rata-rata umur</th><th class="angka-kanan">Tertua</th></tr></thead><tbody>
      ${[...tipe].sort((a, b) => b[1].length - a[1].length).map(([n, x]) => { const h = x.map(umur); return `<tr><td>${aman(n)}</td><td class="angka-kanan">${x.filter((u) => u.status === "ready").length}</td><td class="angka-kanan">${x.filter((u) => u.status === "booked").length}</td>
        <td class="angka-kanan">${Math.round(h.reduce((a, b) => a + b, 0) / h.length)} hari</td><td class="angka-kanan">${Math.max(...h)} hari</td></tr>`; }).join("") || `<tr><td colspan="5">Tidak ada stok.</td></tr>`}</tbody></table></div>
      ${ready.some((u) => umur(u) > 60) ? `<h3 class="judul judul--kecil">Ready lebih dari 60 hari</h3><div class="gulir"><table class="tabel"><thead><tr><th>Unit</th><th>No. Rangka</th><th>Lokasi</th><th class="angka-kanan">Umur</th></tr></thead><tbody>
      ${ready.filter((u) => umur(u) > 60).sort((a, b) => umur(b) - umur(a)).slice(0, 50).map((u) => `<tr><td>${aman(u.tipeNama)}<small>${aman(u.warna)}</small></td><td class="mono">${aman(u.noRangka)}</td><td>${aman(lokasi(u))}</td><td class="angka-kanan">${umur(u)} hari</td></tr>`).join("")}</tbody></table></div>` : ""}`;
  }

  function kartu() {
    isi.innerHTML = `<div class="alat-baris"><input class="isian" type="search" id="ks-cari" aria-label="Cari unit" placeholder="Cari No. Rangka, No. Mesin, tipe, atau nama pembeli">
        <input class="isian" type="month" id="ks-bulan" aria-label="Bulan mutasi" value="${kunciBulan()}" max="${kunciBulan()}"></div><div id="ks-isi"></div>`;
    const cari = isi.querySelector("#ks-cari"), bulan = isi.querySelector("#ks-bulan"), el = isi.querySelector("#ks-isi");
    function gambar() {
      const kata = cari.value.trim().toLowerCase(), b = bulan.value || kunciBulan();
      if (kata) {
        const h = data.units.filter((u) => [u.noRangka, u.noMesin, u.tipeNama, u.spk?.pembeli?.nama].some((v) => String(v || "").toLowerCase().includes(kata)));
        el.innerHTML = h.length ? `<div class="gulir"><table class="tabel"><thead><tr><th>Unit</th><th>No. Rangka</th><th>Status</th><th>Lokasi</th><th></th></tr></thead><tbody>${h.slice(0, 40).map((u) => `<tr><td>${aman(u.tipeNama)}<small>${aman(u.warna)}</small></td>
          <td class="mono">${aman(u.noRangka)}</td><td><span class="tanda tanda--${STATUS[u.status]?.[1] || "batal"}">${STATUS[u.status]?.[0] || aman(u.status)}</span></td><td>${aman(lokasi(u))}</td>
          <td><button type="button" class="tombol tombol--kecil" data-unit="${u.id}">Lihat kartu</button></td></tr>`).join("")}</tbody></table></div>${h.length > 40 ? `<p class="petunjuk">Menampilkan 40 dari ${h.length}. Persempit pencarian.</p>` : ""}` : `<div class="hampa"><p>Tidak ada unit yang cocok.</p></div>`;
        return;
      }
      const tipe = new Map(), awalBln = `${b}-01`, akhirBln = `${b}-31`;
      data.units.forEach((u) => { const m = kunciTgl(u.tglMasuk), k = kunciTgl(u.tglTerjual); if (!m || m > akhirBln) return;
        const r = tipe.get(u.tipeNama) || [0, 0, 0]; if (m < awalBln && (!k || k >= awalBln)) r[0]++; if (m >= awalBln) r[1]++; if (k && k >= awalBln && k <= akhirBln) r[2]++; tipe.set(u.tipeNama, r); });
      const baris = [...tipe].filter(([, r]) => r.some(Boolean)).sort((x, y) => String(x[0]).localeCompare(y[0])), jml = (i) => baris.reduce((s, [, r]) => s + r[i], 0);
      el.innerHTML = `<div class="gulir"><table class="tabel"><thead><tr><th>Tipe motor</th><th class="angka-kanan">Stok awal</th><th class="angka-kanan">Masuk</th><th class="angka-kanan">Terjual</th><th class="angka-kanan">Stok akhir</th></tr></thead><tbody>
        ${baris.map(([n, r]) => `<tr><td>${aman(n)}</td><td class="angka-kanan">${r[0]}</td><td class="angka-kanan">${r[1]}</td><td class="angka-kanan">${r[2]}</td><td class="angka-kanan"><b>${r[0] + r[1] - r[2]}</b></td></tr>`).join("")}
        <tr><td><b>Total</b></td><td class="angka-kanan"><b>${jml(0)}</b></td><td class="angka-kanan"><b>${jml(1)}</b></td><td class="angka-kanan"><b>${jml(2)}</b></td><td class="angka-kanan"><b>${jml(0) + jml(1) - jml(2)}</b></td></tr></tbody></table></div>
        <p class="petunjuk">Unit dihitung terjual saat SPK-nya lunas. Cari No. Rangka di atas untuk melihat riwayat satu unit.</p>`;
    }
    cari.addEventListener("input", gambar); bulan.addEventListener("change", gambar);
    el.addEventListener("click", (e) => { const t = e.target.closest("[data-unit]"); if (t) kartuUnit(data.units.find((u) => u.id === t.dataset.unit)); });
    gambar();
  }

  async function kartuUnit(u) {
    const [sTr, sSpk, sOp] = await Promise.all([getDocs(query(collection(dbase, "transfer_unit"), orderBy("dibuatPada", "desc"), limit(500))),
      getDocs(query(collection(dbase, "transaksi"), where("unitId", "==", u.id))), getDocs(query(collection(dbase, "opname"), where("unitIds", "array-contains", u.id)))]);
    const j = [[u.tglMasuk, "Masuk stok", [u.supplierNama && `dari ${u.supplierNama}`, u.noDo && `DO ${u.noDo}`].filter(Boolean).join(", ")]];
    sTr.docs.map((d) => d.data()).filter((t) => (t.unit || []).some((x) => x.unitId === u.id)).forEach((t) => j.push([t.tanggal, t.jenis === "tarik" ? "Ditarik" : "Dipindah", `${t.dariNama || "Showroom"} ke ${t.channelNama || "Showroom"} · ${t.noTransfer}`]));
    sSpk.docs.map((d) => ({ id: d.id, ...d.data() })).forEach((t) => { const ket = `${t.pembeli?.nama || "-"} · ${t.spkNo}`;
      j.push([t.dibuatPada, "Dipesan", ket + (t.status === "batal" ? " (batal)" : "")]);
      if (t.status !== "batal" && sudahLunas(t) && u.status === "terjual") j.push([u.tglTerjual, "Terjual (lunas)", ket]); });
    if (u.dok?.motorKeluarPada) j.push([u.dok.motorKeluarPada, "Diserahkan ke konsumen", [u.dok.motorKeluarNama, u.dok.motorKeluarBastNo].filter(Boolean).join(" · ")]);
    sOp.docs.map((d) => d.data()).forEach((o) => { const x = o.item.find((i) => i.unitId === u.id); j.push([o.dibuatPada, x?.ada ? "Opname: ada" : "Opname: tidak ditemukan", `${o.lokasi} · oleh ${o.olehNama}`]); });
    j.sort((a, b) => (keTanggal(a[0])?.getTime() || 0) - (keTanggal(b[0])?.getTime() || 0));
    bukaPanel({ judul: "Kartu stok", sub: `${u.tipeNama} · ${u.warna} · ${u.noRangka}`, isi: `<ol class="linimasa">${j.map(([t, l, k]) => `<li><time>${tanggal(t)}</time><span><b>${aman(l)}</b>${k ? `<br>${aman(k)}` : ""}</span></li>`).join("")}</ol>` });
  }

  async function opname() {
    const snap = await getDocs(query(collection(dbase, "opname"), orderBy("dibuatPada", "desc"), limit(50)));
    const lama = snap.docs.map((d) => d.data());
    isi.innerHTML = `${bolehAkses("opname.buat") ? `<p><button type="button" class="tombol tombol--isi" id="op-mulai">Mulai stok opname</button></p>` : ""}
      ${lama.length ? `<div class="gulir"><table class="tabel"><thead><tr><th>Tanggal</th><th>Lokasi</th><th class="angka-kanan">Menurut sistem</th><th class="angka-kanan">Ditemukan</th><th>Catatan</th><th></th></tr></thead><tbody>${lama.map((o, i) => `<tr><td>${tanggalJam(o.dibuatPada)}<small>${aman(o.olehNama)}</small></td><td>${aman(o.lokasi)}</td>
        <td class="angka-kanan">${o.item.length}</td><td class="angka-kanan ${o.jumlahAda < o.item.length ? "turun" : "naik"}">${o.jumlahAda}</td><td>${aman(o.catatan || "-")}</td><td><button type="button" class="tombol tombol--kecil" data-op="${i}">Lihat</button></td></tr>`).join("")}</tbody></table></div>`
        : `<div class="hampa"><p>Belum pernah stok opname.</p></div>`}`;
    isi.querySelectorAll("[data-op]").forEach((b) => b.addEventListener("click", () => cetakOpname(lama[b.dataset.op])));
    isi.querySelector("#op-mulai")?.addEventListener("click", formOpname);
  }
  function cetakOpname(o) {
    tampilDokumen({ judul: `Stok opname ${tanggal(o.dibuatPada)}`, sub: o.lokasi, html: kopCetak("HASIL STOK OPNAME", `${o.lokasi} · ${tanggal(o.dibuatPada)}`, true) +
      `<p>Menurut sistem ${o.item.length} unit, ditemukan ${o.jumlahAda}, tidak ditemukan ${o.item.length - o.jumlahAda}.</p><table><thead><tr><th>No.</th><th>Unit</th><th>No. Rangka</th><th>No. Mesin</th><th>Status</th><th>Fisik</th></tr></thead><tbody>
      ${o.item.map((x, i) => `<tr><td>${i + 1}</td><td>${aman(x.tipeNama)} ${aman(x.warna)}</td><td class="kode">${aman(x.noRangka)}</td><td class="kode">${aman(x.noMesin || "-")}</td><td>${STATUS[x.status]?.[0] || ""}</td><td>${x.ada ? "Ada" : "<b>TIDAK ADA</b>"}</td></tr>`).join("")}</tbody></table>
      ${o.catatan ? `<p><b>Catatan:</b> ${aman(o.catatan)}</p>` : ""}<section class="ttd"><div>Dihitung oleh<div class="ruang"></div><div class="nama">${aman(o.olehNama)}</div></div><div>Diperiksa oleh<div class="ruang"></div><div class="nama">&nbsp;</div></div></section>` });
  }
  function formOpname() {
    // Yang motornya sudah dibawa konsumen (mis. masih DP/kredit) tidak dicari.
    const ada = data.stok.filter((u) => u.dok?.motorStatus !== "keluar"), tempat = [...new Set(ada.map(lokasi))].sort((a, b) => (b === "Showroom") - (a === "Showroom"));
    if (!ada.length) { kabar("Tidak ada unit yang perlu dihitung.", "rem"); return; }
    const cek = new Set();
    isi.innerHTML = `<div class="alat-baris"><select class="isian" id="op-lokasi" aria-label="Lokasi">${tempat.map((l) => `<option>${aman(l)}</option>`).join("")}</select>
        <input class="isian mono" id="op-cari" aria-label="No. Rangka" placeholder="Ketik ujung No. Rangka, lalu Enter untuk centang" autocomplete="off"></div>
      <div id="op-daftar"></div><label class="label" for="op-catatan">Catatan <span class="kunci">wajib kalau ada yang tidak ditemukan</span></label><input class="isian" id="op-catatan">
      <div class="aksi"><button type="button" class="tombol tombol--isi" id="op-simpan">Simpan hasil opname</button><button type="button" class="tombol tombol--polos" id="op-batal">Batal</button></div>`;
    const el = (s) => isi.querySelector(s), daftar = () => ada.filter((u) => lokasi(u) === el("#op-lokasi").value).sort((a, b) => String(a.tipeNama).localeCompare(b.tipeNama) || String(a.noRangka).localeCompare(b.noRangka));
    const gambar = () => { const d = daftar(), kata = el("#op-cari").value.trim().toLowerCase(); el("#op-daftar").innerHTML = `<p><b>${d.filter((u) => cek.has(u.id)).length} dari ${d.length} unit ditemukan</b></p><fieldset class="cek-grup">${d.filter((u) => !kata || `${u.noRangka} ${u.noMesin}`.toLowerCase().includes(kata)).map((u) => `<label class="centang"><input type="checkbox" value="${u.id}" ${cek.has(u.id) ? "checked" : ""}>
      <span><span class="mono">${aman(u.noRangka)}</span><small>${aman(u.tipeNama)} · ${aman(u.warna)}${u.status === "booked" ? " · dipesan" : ""}</small></span></label>`).join("") || "<p>Tidak ada yang cocok.</p>"}</fieldset>`; };
    el("#op-lokasi").addEventListener("change", () => { cek.clear(); gambar(); });
    el("#op-daftar").addEventListener("change", (e) => { if (e.target.checked) cek.add(e.target.value); else cek.delete(e.target.value); gambar(); });
    el("#op-cari").addEventListener("input", gambar);
    el("#op-cari").addEventListener("keydown", (e) => { if (e.key !== "Enter") return; e.preventDefault(); const kata = e.target.value.trim().toLowerCase(); if (!kata) return;
      const h = daftar().filter((u) => `${u.noRangka} ${u.noMesin}`.toLowerCase().includes(kata));
      if (h.length === 1) { cek.add(h[0].id); e.target.value = ""; gambar(); } else kabar(h.length ? `${h.length} unit cocok. Ketik lebih lengkap.` : "Tidak ada di daftar lokasi ini.", "rem"); });
    el("#op-batal").addEventListener("click", opname);
    el("#op-simpan").addEventListener("click", async (e) => {
      const d = daftar(), item = d.map((u) => ({ unitId: u.id, tipeNama: u.tipeNama || "", warna: u.warna || "", noRangka: u.noRangka || "", noMesin: u.noMesin || "", status: u.status, ada: cek.has(u.id) })), n = item.filter((x) => x.ada).length, catatan = el("#op-catatan").value.trim();
      if (n < item.length && !catatan) { kabar(`${item.length - n} unit tidak ditemukan. Isi catatannya.`, "rem"); el("#op-catatan").focus(); return; }
      e.target.disabled = true;
      const o = { lokasi: el("#op-lokasi").value, item, unitIds: item.map((x) => x.unitId), jumlahAda: n, catatan, olehNama: sesi.nama };
      try { await addDoc(collection(dbase, "opname"), { ...o, ...tandaBaru() }); await catat("stok_opname", { koleksi: "opname", ringkas: `${o.lokasi}: ${n} dari ${item.length} ditemukan` });
        kabar("Hasil opname tersimpan.", "netral"); await opname(); cetakOpname({ ...o, dibuatPada: new Date() }); }
      catch (err) { e.target.disabled = false; kabar("Gagal menyimpan: " + err.message, "rem"); } });
    gambar();
  }

  async function harga() {
    const snap = await getDocs(query(collection(dbase, "harga_riwayat"), orderBy("dibuatPada", "desc"), limit(200)));
    const h = snap.docs.map((d) => d.data());
    let modal = [];
    if (owner) {
      const tipe = await getDocs(collection(dbase, "tipe_motor"));
      modal = (await Promise.all(tipe.docs.map(async (t) => (await getDocs(collection(dbase, "tipe_motor", t.id, "rahasia"))).docs.map((d) => d.data()).filter((d) => d.riwayat)
        .map((d) => ({ ...d, nama: `${t.data().merek} ${t.data().tipe} ${t.data().varian || ""}` }))))).flat().sort((a, b) => (b.pada?.seconds || 0) - (a.pada?.seconds || 0));
    }
    const uang = (n) => (n === null || n === undefined ? "-" : rupiah(n)), beda = (a, b) => (a === null || a === undefined ? "Harga pertama" : `${b >= a ? "Naik" : "Turun"} ${rupiah(Math.abs(b - a))}`);
    const jml = (d) => ["hargaTebusTipe", "biayaKirim", "aksesoris", "lainLain"].reduce((s, k) => s + (d?.[k] || 0), 0);
    isi.innerHTML = `${h.length ? `<div class="gulir"><table class="tabel"><thead><tr><th>Tanggal</th><th>Tipe motor</th><th class="angka-kanan">BBN</th><th class="angka-kanan">OTR lama</th><th class="angka-kanan">OTR baru</th><th>Perubahan</th></tr></thead><tbody>${h.map((x) => `<tr><td>${tanggal(x.dibuatPada)}<small>${aman(x.olehNama)}</small></td><td>${aman(x.tipeNama)}</td>
        <td class="angka-kanan">${uang(x.bbnBaru)}${x.bbnLama !== null && x.bbnLama !== x.bbnBaru ? `<small>dari ${uang(x.bbnLama)}</small>` : ""}</td><td class="angka-kanan">${uang(x.otrLama)}</td><td class="angka-kanan"><b>${uang(x.otrBaru)}</b></td><td>${beda(x.otrLama, x.otrBaru)}</td></tr>`).join("")}</tbody></table></div>`
        : `<div class="hampa"><p>Belum ada perubahan harga. Riwayat mulai tercatat saat harga di Master Tipe Motor diubah.</p></div>`}
      ${owner && modal.length ? `<h3 class="judul judul--kecil">Riwayat modal standar per tipe <small class="kunci">khusus Superadmin</small></h3><div class="gulir"><table class="tabel"><thead><tr><th>Tanggal</th><th>Tipe motor</th><th class="angka-kanan">Tebus</th><th class="angka-kanan">Kirim + aksesoris + lain</th><th class="angka-kanan">Total</th><th>Perubahan</th></tr></thead><tbody>
        ${modal.map((x) => `<tr><td>${tanggal(x.pada)}</td><td>${aman(x.nama)}</td><td class="angka-kanan">${rupiah(x.hargaTebusTipe || 0)}</td><td class="angka-kanan">${rupiah(jml(x) - (x.hargaTebusTipe || 0))}</td><td class="angka-kanan"><b>${rupiah(jml(x))}</b></td><td>${beda(jml(x.lama), jml(x))}</td></tr>`).join("")}</tbody></table></div>` : ""}`;
  }

  async function buka() {
    isi.innerHTML = `<p class="hampa">Memuat…</p>`;
    try { if (!data) await muat(); await { posisi, kartu, opname, harga }[tab](); }
    catch (err) { isi.innerHTML = `<div class="hampa"><p>Gagal memuat: ${aman(err.message)}</p></div>`; }
  }
  wadah.querySelector("#sh-tab").addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (!b) return; tab = b.dataset.tab;
    wadah.querySelectorAll("#sh-tab .chip").forEach((c) => c.classList.toggle("aktif", c === b)); buka(); });
  await buka();
}
