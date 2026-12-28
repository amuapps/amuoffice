// kas.js — halaman Buku Kas (Admin & Superadmin).

import { dbase, collection, doc, getDoc, getDocs, setDoc, query, where, serverTimestamp,
  sertakanLog, catat, tandaBaru } from "./db.js?v=5.2.1";
import { sesi, bolehAkses } from "./auth.js?v=5.2.1";
import { aman, rupiah, kabar, tanggal, kunciHari, kunciBulan, pasangFormatUang, bacaAngka,
  pasangHurufBesar } from "./ui.js?v=5.2.1";
import { tanya } from "./dialog.js?v=5.2.1";
import { bukaPanel } from "./panel.js?v=5.2.1";
import { tampilDokumen, kopCetak } from "./bast.js?v=5.2.1";
import { KAS_MULAI, TUNAI, KATEGORI_MASUK, KATEGORI_KELUAR, muatAkun, denganKas } from "./kasdata.js?v=5.2.1";

const BULAN_MULAI = KAS_MULAI.slice(0, 7);
const namaBulan = (b) => new Date(`${b}-15T12:00:00`).toLocaleDateString("id-ID", { month: "long", year: "numeric" });

// Saldo awal + rekap semua bulan. Dipakai juga oleh laporan & beranda.
export async function muatPosisiKas() {
  const [akunAktif, snapS, snapB] = await Promise.all([
    muatAkun(), getDocs(collection(dbase, "kas_saldo")), getDocs(collection(dbase, "kas_bulan"))]);
  const awal = new Map(snapS.docs.map((d) => [d.id, d.data()]));
  const bulan = snapB.docs.map((d) => ({ id: d.id, akun: d.data().akun || {} }));
  const akun = [...akunAktif];
  // Akun yang sudah nonaktif tapi masih punya saldo/riwayat tetap dihitung.
  [...awal.keys(), ...bulan.flatMap((b) => Object.keys(b.akun))].forEach((id) => {
    if (!akun.some((a) => a.id === id)) akun.push({ id, nama: awal.get(id)?.nama || (id === "transfer" ? "Transfer (rekening belum dipilih)" : "Rekening nonaktif"), nonaktif: true });
  });
  const saldoSebelum = (id, bln) => (awal.get(id)?.jumlah || 0) + bulan.filter((b) => !bln || b.id < bln)
    .reduce((s, b) => s + (b.akun[id]?.masuk || 0) - (b.akun[id]?.keluar || 0), 0);
  return { akun, awal, saldoSebelum, saldo: (id) => saldoSebelum(id, null),
    total: akun.reduce((s, a) => s + saldoSebelum(a.id, null), 0) };
}

export async function muatKas(dari, sampai) {
  const snap = await getDocs(query(collection(dbase, "kas"), where("tanggal", ">=", dari), where("tanggal", "<=", sampai)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.noKas.localeCompare(b.noKas));
}

export async function halamanKas(wadah) {
  const bisaInput = bolehAkses("kas.input"), bisaBatal = bolehAkses("kas.batal");
  const hariIni = kunciHari();
  const sudahMulai = hariIni >= KAS_MULAI;
  let bulan = sudahMulai ? kunciBulan() : BULAN_MULAI, akunDipilih = "", posisi, daftar = [], tutup = [];

  wadah.innerHTML = `<section class="lembar">
    <div class="lembar-atas"><h2 class="judul">Buku Kas</h2>
      ${bisaInput ? `<div class="aksi-kas"><button type="button" class="tombol tombol--isi" data-buat="masuk">Uang masuk</button>
        <button type="button" class="tombol tombol--isi" data-buat="keluar">Uang keluar</button>
        <button type="button" class="tombol" data-buat="pindah">Pindah kas</button></div>` : ""}</div>
    <div id="k-pesan"></div>
    <div id="k-akun" class="akun-kas"><p class="hampa">Memuat…</p></div>
    <div class="alat-baris alat-baris--kas">
      <input class="isian" type="month" id="k-bulan" aria-label="Bulan" min="${BULAN_MULAI}" value="${bulan}">
      <input class="isian" type="search" id="k-cari" aria-label="Cari" placeholder="Cari keterangan, No. SPK, atau pihak">
      ${bisaInput ? `<button type="button" class="tombol" id="k-tutup">Hitung kas tunai</button>` : ""}
      <button type="button" class="tombol" id="k-cetak">Cetak</button>
    </div>
    <div id="k-daftar"></div></section>`;
  const el = (s) => wadah.querySelector(s);

  async function muat() {
    [posisi, daftar] = await Promise.all([muatPosisiKas(), muatKas(`${bulan}-01`, `${bulan}-31`)]);
    const snap = await getDocs(query(collection(dbase, "kas_tutup"), where("tanggal", ">=", `${bulan}-01`), where("tanggal", "<=", `${bulan}-31`)));
    tutup = snap.docs.map((d) => d.data()).sort((a, b) => b.tanggal.localeCompare(a.tanggal));
    gambar();
  }

  function saringan() {
    const kata = el("#k-cari").value.trim().toLowerCase();
    return daftar.filter((k) => (!akunDipilih || k.akunId === akunDipilih) && (!kata ||
      [k.keterangan, k.refNo, k.pihak, k.kategori, k.noKas].some((v) => String(v || "").toLowerCase().includes(kata))));
  }

  function gambar() {
    const belumAwal = posisi.akun.filter((a) => !a.nonaktif && !posisi.awal.has(a.id));
    el("#k-pesan").innerHTML = `${sudahMulai ? "" : `<p class="peringatan">Buku kas mulai mencatat ${tanggal(KAS_MULAI)}.
        Sekarang isi dulu saldo awalnya. Pembayaran sebelum tanggal itu tidak ikut masuk.</p>`}
      ${belumAwal.length && bisaInput ? `<div class="ajakan"><div><b>Isi saldo awal per ${tanggal(KAS_MULAI)}</b>
        <span>Belum diisi: ${belumAwal.map((a) => aman(a.nama)).join(", ")}</span></div>
        <button type="button" class="tombol tombol--isi" id="k-awal">Isi saldo awal</button></div>` : ""}
      ${sesi.peran === "owner" && posisi.awal.size && !belumAwal.length ? `<p class="petunjuk">Saldo awal per ${tanggal(KAS_MULAI)} sudah diisi.
        <button type="button" class="tautan" id="k-ubah-awal">Ubah saldo awal</button></p>` : ""}`;
    el("#k-awal")?.addEventListener("click", () => panelSaldoAwal(belumAwal));
    el("#k-ubah-awal")?.addEventListener("click", () => panelSaldoAwal(posisi.akun.filter((a) => !a.nonaktif)));
    el("#k-akun").innerHTML = `<button type="button" class="kas-kartu ${akunDipilih ? "" : "kas-kartu--aktif"}" data-akun="">
        <span>Total saldo</span><b>${rupiah(posisi.total)}</b></button>${posisi.akun.map((a) => `
      <button type="button" class="kas-kartu ${akunDipilih === a.id ? "kas-kartu--aktif" : ""}" data-akun="${aman(a.id)}">
        <span>${aman(a.nama)}</span><b class="${posisi.saldo(a.id) < 0 ? "turun" : ""}">${rupiah(posisi.saldo(a.id))}</b></button>`).join("")}`;

    const akunHitung = akunDipilih ? posisi.akun.filter((a) => a.id === akunDipilih) : posisi.akun;
    const awal = akunHitung.reduce((s, a) => s + posisi.saldoSebelum(a.id, bulan), 0);
    const tampil = saringan();
    const mencari = !!el("#k-cari").value.trim();
    let saldo = awal, masuk = 0, keluar = 0;
    const baris = tampil.map((k) => {
      const sah = k.status === "sah";
      if (sah) { saldo += k.arah === "masuk" ? k.jumlah : -k.jumlah;
        if (k.arah === "masuk") masuk += k.jumlah; else keluar += k.jumlah; }
      const bisa = bisaDibatalkan(k);
      return `<tr class="${sah ? "" : "baris-batal"}"><td>${tanggal(k.tanggal)}<small class="mono">${aman(k.noKas)}</small></td>
        <td><b>${aman(k.kategori)}</b><small>${aman([k.keterangan, k.refNo, k.pihak].filter(Boolean).join(" · "))}</small>
          ${sah ? "" : `<small>Dibatalkan ${aman(k.dibatalkanOlehNama || "")}: ${aman(k.alasanBatal || "")}</small>`}</td>
        <td>${aman(k.akunNama)}</td>
        <td class="angka-kanan naik">${k.arah === "masuk" ? rupiah(k.jumlah) : ""}</td>
        <td class="angka-kanan turun">${k.arah === "keluar" ? rupiah(k.jumlah) : ""}</td>
        <td class="angka-kanan">${mencari || !sah ? "" : rupiah(saldo)}</td>
        <td>${bisa ? `<button type="button" class="tombol tombol--kecil tombol--polos" data-batal="${k.id}">Batalkan</button>` : ""}</td></tr>`;
    }).join("");
    el("#k-daftar").innerHTML = `
      <div class="angka-baris angka-baris--empat"><div><span>Saldo awal ${namaBulan(bulan)}</span><b>${rupiah(awal)}</b></div>
        <div><span>Masuk</span><b class="naik">${rupiah(masuk)}</b></div><div><span>Keluar</span><b class="turun">${rupiah(keluar)}</b></div>
        <div><span>Saldo akhir</span><b>${rupiah(awal + masuk - keluar)}</b></div></div>
      ${baris ? `<div class="gulir"><table class="tabel tabel--kas"><thead><tr><th>Tanggal</th><th>Uraian</th><th>Akun</th>
        <th class="angka-kanan">Masuk</th><th class="angka-kanan">Keluar</th><th class="angka-kanan">Saldo</th><th></th></tr></thead><tbody>${baris}</tbody></table></div>`
        : `<div class="hampa"><p>${mencari ? "Tidak ada yang cocok." : `Belum ada catatan kas ${namaBulan(bulan)}.`}</p></div>`}
      ${tutup.length ? `<h3 class="judul judul--kecil">Hitungan kas tunai</h3><div class="gulir"><table class="tabel"><thead><tr><th>Tanggal</th>
        <th class="angka-kanan">Menurut sistem</th><th class="angka-kanan">Uang fisik</th><th class="angka-kanan">Selisih</th><th>Catatan</th><th>Oleh</th></tr></thead><tbody>
        ${tutup.map((x) => `<tr><td>${tanggal(x.tanggal)}</td><td class="angka-kanan">${rupiah(x.sistem)}</td><td class="angka-kanan">${rupiah(x.fisik)}</td>
          <td class="angka-kanan ${x.selisih ? "turun" : "naik"}">${rupiah(x.selisih)}</td><td>${aman(x.catatan || "-")}</td><td>${aman(x.olehNama)}</td></tr>`).join("")}</tbody></table></div>` : ""}`;
  }

  const pilihanAkun = (id, label, bawaan) => `<label class="label" for="${id}">${label}</label><select class="isian" id="${id}">
    ${posisi.akun.filter((a) => !a.nonaktif).map((a) => `<option value="${aman(a.id)}" ${a.id === bawaan ? "selected" : ""}>${aman(a.nama)} (${rupiah(posisi.saldo(a.id))})</option>`).join("")}</select>`;
  const akunDari = (id) => posisi.akun.find((a) => a.id === id);

  function panelSaldoAwal(akun) {
    bukaPanel({
      judul: "Saldo awal", sub: `Uang yang ada per ${tanggal(KAS_MULAI)}, sebelum transaksi hari itu`,
      isi: akun.map((a) => `<label class="label" for="sa-${a.id}">${aman(a.nama)}</label>
        <input class="isian" id="sa-${a.id}" data-akun="${aman(a.id)}" placeholder="0" value="${posisi.awal.has(a.id) ? posisi.awal.get(a.id).jumlah.toLocaleString("id-ID") : ""}">`).join(""),
      pernyataan: "Setelah disimpan, saldo awal hanya bisa diubah Superadmin.",
      oke: "Simpan saldo awal",
      pasang(p) { p.querySelectorAll("[data-akun]").forEach(pasangFormatUang); },
      async setuju(p) {
        // Kosong = dilewati, supaya bisa diisi menyusul. Ketik 0 kalau memang nol.
        const isi = [...p.querySelectorAll("[data-akun]")].filter((i) => i.value.trim() !== "");
        if (!isi.length) throw new Error("Isi minimal satu akun. Ketik 0 kalau saldonya memang nol.");
        for (const i of isi) {
          const a = akunDari(i.dataset.akun);
          await setDoc(doc(dbase, "kas_saldo", a.id), { jumlah: bacaAngka(i), nama: a.nama, tanggal: KAS_MULAI, olehNama: sesi.nama, ...tandaBaru() });
        }
        await catat("kas_saldo_awal", { koleksi: "kas_saldo", ringkas: isi.map((i) => `${akunDari(i.dataset.akun).nama} ${rupiah(bacaAngka(i))}`).join(", ") });
        kabar("Saldo awal tersimpan.", "netral");
        await muat();
      },
    });
  }

  function panelCatat(jenis) {
    if (!sudahMulai) { kabar(`Buku kas baru bisa diisi mulai ${tanggal(KAS_MULAI)}. Untuk sekarang, isi saldo awalnya.`, "rem"); return; }
    const masuk = jenis === "masuk", pindah = jenis === "pindah";
    const kategori = masuk ? KATEGORI_MASUK : KATEGORI_KELUAR.filter((k) => !k.khusus || sesi.peran === "owner").map((k) => k.nama);
    bukaPanel({
      judul: pindah ? "Pindah kas" : masuk ? "Uang masuk" : "Uang keluar",
      sub: pindah ? "Mis. setor tunai ke bank. Total saldo tidak berubah" : masuk ? "Pembayaran SPK masuk otomatis, tidak perlu dicatat di sini" : "Fee agen, cashback, dan biaya biro masuk otomatis dari menunya",
      isi: `<label class="label" for="kc-jumlah">Jumlah (Rp)</label><input class="isian isian--uang" id="kc-jumlah" placeholder="0">
        ${pindah ? "" : `<label class="label" for="kc-kategori">Kategori</label><select class="isian" id="kc-kategori">${kategori.map((k) => `<option>${aman(k)}</option>`).join("")}</select>`}
        ${pindah ? pilihanAkun("kc-akun", "Dari", "tunai") + pilihanAkun("kc-ke", "Ke", posisi.akun.find((a) => a.id !== "tunai" && !a.nonaktif)?.id)
          : pilihanAkun("kc-akun", masuk ? "Masuk ke" : "Dibayar dari", akunDipilih || "tunai")}
        <label class="label" for="kc-ket">Keterangan</label><input class="isian" id="kc-ket" placeholder="${pindah ? "mis. setoran ke bank" : masuk ? "mis. jual aksesoris" : "mis. beli kertas NCR"}">
        ${pindah ? "" : `<label class="label" for="kc-pihak">${masuk ? "Diterima dari" : "Dibayar kepada"} (opsional)</label><input class="isian" id="kc-pihak">`}
        <label class="label" for="kc-tgl">Tanggal</label><input class="isian" type="date" id="kc-tgl" min="${KAS_MULAI}" max="${hariIni}" value="${hariIni}">
        <p class="peringatan" id="kc-kurang" hidden></p><p class="petunjuk" id="kc-dealer" hidden>Baris ini terlihat juga oleh Admin.
          Supaya harga modal per unit tidak terbaca, catat gabungan beberapa unit dan jangan menulis rinciannya.</p>`,
      oke: "Simpan",
      pasang(p) {
        const jml = p.querySelector("#kc-jumlah"), akun = p.querySelector("#kc-akun"), w = p.querySelector("#kc-kurang");
        pasangFormatUang(jml);
        if (p.querySelector("#kc-pihak")) pasangHurufBesar(p.querySelector("#kc-pihak"));
        const cek = () => {
          const kurang = !masuk && bacaAngka(jml) > posisi.saldo(akun.value);
          w.hidden = !kurang;
          w.textContent = kurang ? `Lebih besar dari saldo ${akunDari(akun.value).nama} (${rupiah(posisi.saldo(akun.value))}). Saldonya akan minus.` : "";
        };
        p.addEventListener("input", cek);
        p.addEventListener("change", () => { p.querySelector("#kc-dealer").hidden = p.querySelector("#kc-kategori")?.value !== "Pembayaran ke main dealer"; });
      },
      async setuju(p) {
        const v = (id) => p.querySelector(id)?.value.trim() || "";
        const jumlah = bacaAngka(p.querySelector("#kc-jumlah")), tgl = v("#kc-tgl"), akun = akunDari(v("#kc-akun"));
        if (!jumlah) throw new Error("Isi jumlahnya.");
        if (!pindah && v("#kc-kategori") === "Lain-lain" && v("#kc-ket").length < 4) throw new Error("Kategori Lain-lain: tulis keterangan yang jelas.");
        if (!v("#kc-ket")) throw new Error("Isi keterangannya.");
        if (!tgl || tgl < KAS_MULAI || tgl > hariIni) throw new Error(`Tanggal harus antara ${tanggal(KAS_MULAI)} dan hari ini.`);
        const ke = pindah ? akunDari(v("#kc-ke")) : null;
        if (pindah && (!ke || ke.id === akun.id)) throw new Error("Pilih dua akun yang berbeda.");
        await denganKas(async (trx, kas) => {
          let no;
          if (pindah) {
            const pasangan = doc(collection(dbase, "kas")).id;
            no = kas.tambah({ arah: "keluar", jumlah, akun, tanggal: tgl, kategori: "Pindah kas", sumber: "pindah", pasangan, keterangan: v("#kc-ket"), pihak: `ke ${ke.nama}` });
            kas.tambah({ arah: "masuk", jumlah, akun: ke, tanggal: tgl, kategori: "Pindah kas", sumber: "pindah", pasangan, keterangan: v("#kc-ket"), pihak: `dari ${akun.nama}` });
          } else {
            no = kas.tambah({ arah: jenis, jumlah, akun, tanggal: tgl, kategori: v("#kc-kategori"), keterangan: v("#kc-ket"), pihak: v("#kc-pihak") });
          }
          sertakanLog(trx, "kas_dicatat", { koleksi: "kas", ringkas: `${no} · ${jenis} ${rupiah(jumlah)} · ${v("#kc-ket")}` });
        });
        kabar("Tercatat di buku kas.", "netral");
        bulan = tgl.slice(0, 7); el("#k-bulan").value = bulan;
        await muat();
      },
    });
  }

  // Pembayaran cashback, fee agen, dan biaya biro bisa dibatalkan di sini:
  // status di menu asalnya kembali "belum dibayar".
  const ASAL = {
    cashback: ["transaksi", { cashbackDibayarStatus: null, cashbackTanggalBayar: null, cashbackBank: null, cashbackCatatan: null }],
    agen: ["transaksi", { feeAgenStatus: null, feeAgenTanggalBayar: null, feeAgenBank: null, feeAgenCatatan: null }],
    biro: ["dokumen_kendaraan", { biayaBiroStatus: "belum", biayaBiroTanggal: null, biayaBiroAkun: null, biayaBiroNoKas: null }],
  };
  const bisaDibatalkan = (k) => k.status === "sah" && bisaBatal && (["manual", "pindah", "cashback"].includes(k.sumber) || (k.sumber === "refund" && sesi.peran === "owner") ||
    (k.sumber === "biro" && bolehAkses("biro.bayar")) || (k.sumber === "agen" && sesi.peran === "owner"));

  async function batalkan(k) {
    const pasangan = k.pasangan ? daftar.filter((x) => x.pasangan === k.pasangan) : [k];
    const alasan = await tanya({ judul: "Batalkan catatan kas", pesan: `${aman(k.noKas)} · ${aman(k.kategori)} ${rupiah(k.jumlah)}${
      pasangan.length > 1 ? " beserta pasangannya di akun lain" : ""}.${ASAL[k.sumber] ? ` Status di ${k.refNo} kembali "belum dibayar".` : ""} Barisnya tetap terlihat, tapi tidak dihitung.`, petunjuk: "Alasan", oke: "Batalkan catatan" });
    if (alasan === null) return;
    try {
      await denganKas(async (trx, kas) => {
        const isi = [];
        for (const x of pasangan) {
          const s = await trx.get(doc(dbase, "kas", x.id));
          if (!s.exists() || s.data().status !== "sah") throw new Error("Catatan ini sudah dibatalkan. Muat ulang halaman.");
          isi.push([x.id, s.data()]);
        }
        const asal = [];
        if (ASAL[k.sumber]) {
          for (const id of k.refIds) { const r = doc(dbase, ASAL[k.sumber][0], id);
            if ((await trx.get(r)).exists()) asal.push(r); }
        }
        isi.forEach(([id, d]) => kas.batalkan(id, d, alasan.trim()));
        asal.forEach((r) => trx.update(r, ASAL[k.sumber][1]));
        sertakanLog(trx, "kas_dibatalkan", { koleksi: "kas", docId: k.id, ringkas: `${k.noKas} · ${rupiah(k.jumlah)} · ${alasan.trim()}` });
      });
      kabar("Catatan kas dibatalkan.", "netral");
      await muat();
    } catch (err) { kabar(err.message, "rem"); }
  }

  function panelTutup() {
    if (!sudahMulai) { kabar(`Bisa dipakai mulai ${tanggal(KAS_MULAI)}.`, "rem"); return; }
    const sistem = posisi.saldo(TUNAI.id);
    bukaPanel({
      judul: "Hitung kas tunai", sub: `${tanggal(hariIni)} · cocokkan uang di laci dengan sistem`,
      isi: `<dl class="rinci"><div><dt>Saldo tunai menurut sistem</dt><dd>${rupiah(sistem)}</dd></div></dl>
        <label class="label" for="kt-fisik">Uang tunai yang dihitung (Rp)</label><input class="isian isian--uang" id="kt-fisik" placeholder="0">
        <p class="petunjuk" id="kt-selisih"></p><label class="label" for="kt-catatan">Catatan <span class="kunci">wajib kalau ada selisih</span></label><input class="isian" id="kt-catatan">`,
      oke: "Simpan hitungan",
      pasang(p) {
        const f = p.querySelector("#kt-fisik"); pasangFormatUang(f);
        f.addEventListener("input", () => { const s = bacaAngka(f) - sistem;
          p.querySelector("#kt-selisih").textContent = s ? `Selisih ${s > 0 ? "lebih" : "kurang"} ${rupiah(Math.abs(s))}` : "Cocok, tidak ada selisih."; });
      },
      async setuju(p) {
        const f = p.querySelector("#kt-fisik"), catatan = p.querySelector("#kt-catatan").value.trim();
        if (f.value.trim() === "") throw new Error("Isi jumlah uang yang dihitung.");
        const fisik = bacaAngka(f), selisih = fisik - sistem;
        if (selisih && !catatan) throw new Error("Ada selisih. Isi catatannya.");
        await setDoc(doc(dbase, "kas_tutup", hariIni), { tanggal: hariIni, sistem, fisik, selisih, catatan, olehNama: sesi.nama, oleh: sesi.uid, pada: serverTimestamp() });
        await catat("kas_dihitung", { koleksi: "kas_tutup", docId: hariIni, ringkas: `Sistem ${rupiah(sistem)}, fisik ${rupiah(fisik)}` });
        kabar("Hitungan kas tersimpan.", "netral");
        await muat();
      },
    });
  }

  function cetak() {
    const akun = akunDipilih ? akunDari(akunDipilih) : null;
    const awal = (akun ? [akun] : posisi.akun).reduce((s, a) => s + posisi.saldoSebelum(a.id, bulan), 0);
    let saldo = awal, m = 0, k2 = 0;
    const baris = daftar.filter((k) => k.status === "sah" && (!akun || k.akunId === akun.id)).map((k) => {
      if (k.arah === "masuk") { saldo += k.jumlah; m += k.jumlah; } else { saldo -= k.jumlah; k2 += k.jumlah; }
      return `<tr><td>${tanggal(k.tanggal)}</td><td>${aman(k.noKas)}</td><td>${aman([k.kategori, k.keterangan, k.refNo, k.pihak].filter(Boolean).join(" · "))}</td><td>${aman(k.akunNama)}</td>
        <td class="k">${k.arah === "masuk" ? rupiah(k.jumlah) : ""}</td><td class="k">${k.arah === "keluar" ? rupiah(k.jumlah) : ""}</td><td class="k">${rupiah(saldo)}</td></tr>`;
    }).join("");
    tampilDokumen({ judul: `Buku Kas ${namaBulan(bulan)}`, sub: akun ? akun.nama : "Semua akun", html: kopCetak(`BUKU KAS ${namaBulan(bulan).toUpperCase()}`, akun ? akun.nama : "Semua akun", true) +
      `<table><thead><tr><th>Tanggal</th><th>No.</th><th>Uraian</th><th>Akun</th><th class="k">Masuk</th><th class="k">Keluar</th><th class="k">Saldo</th></tr></thead><tbody>
      <tr><td colspan="6"><b>Saldo awal</b></td><td class="k"><b>${rupiah(awal)}</b></td></tr>${baris}
      <tr><td colspan="4"><b>Jumlah</b></td><td class="k"><b>${rupiah(m)}</b></td><td class="k"><b>${rupiah(k2)}</b></td><td class="k"><b>${rupiah(saldo)}</b></td></tr></tbody></table>` });
  }

  wadah.querySelectorAll("[data-buat]").forEach((b) => b.addEventListener("click", () => panelCatat(b.dataset.buat)));
  el("#k-akun").addEventListener("click", (e) => { const b = e.target.closest("[data-akun]"); if (b) { akunDipilih = b.dataset.akun; gambar(); } });
  el("#k-daftar").addEventListener("click", (e) => { const b = e.target.closest("[data-batal]"); if (b) batalkan(daftar.find((k) => k.id === b.dataset.batal)); });
  el("#k-bulan").addEventListener("change", async (e) => { if (e.target.value >= BULAN_MULAI) { bulan = e.target.value; await muat(); } });
  el("#k-cari").addEventListener("input", gambar);
  el("#k-tutup")?.addEventListener("click", panelTutup);
  el("#k-cetak").addEventListener("click", cetak);
  try { await muat(); } catch (err) {
    el("#k-akun").innerHTML = `<div class="hampa"><p><b>Buku kas gagal dimuat.</b></p><p>${aman(err.message)}</p>${err.code === "permission-denied"
      ? "<p>Kemungkinan firestore.rules terbaru belum di-Publish di Firebase Console.</p>" : ""}</div>`;
  }
}
