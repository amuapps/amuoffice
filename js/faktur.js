// faktur.js — Dokumen → Pengajuan Faktur.
//
// Daftar SPK (yang tidak batal) untuk dicetakkan lembar "Pengajuan
// Faktur Kendaraan" — isinya seperti SPK tapi TANPA No. HP, harga,
// diskon, DP, dan hal lain yang tidak perlu untuk faktur (lihat
// cetakPengajuanFaktur di cetak.js). Bisa centang banyak SPK dan
// dicetak sekaligus (satu SPK satu halaman).
//
// Tanggal terakhir diajukan dicatat di dokumen_kendaraan/{spkId}
// (fakturDiajukanPada/Oleh) — koleksi yang sama dengan Tracking
// Dokumen, jadi tidak butuh koleksi/rules baru.

import {
  dbase, collection, doc, getDoc, getDocs, setDoc, updateDoc, query, where, limit,
  serverTimestamp, catat, writeBatch, sertakanLog,
} from "./db.js?v=5.2.1";
import { bolehAkses, sesi } from "./auth.js?v=5.2.1";
import { muatLeasing, leasingDari } from "./leasing.js?v=5.2.1";
import { dokumenBaru } from "./serah.js?v=5.2.1";
import { cetakPengajuanFaktur } from "./cetak.js?v=5.2.1";
import { aman, kabar, tanggal, kunciHari, keTanggal } from "./ui.js?v=5.2.1";
import { bukaPanel } from "./panel.js?v=5.2.1";

async function tandaiDiajukan({ t, unit }) {
  const ref = doc(dbase, "dokumen_kendaraan", t.id);
  const snap = await getDoc(ref);
  const tanda = {
    fakturDiajukanPada: serverTimestamp(),
    fakturDiajukanOleh: sesi?.uid || null,
    fakturDiajukanOlehNama: sesi?.nama || "",
  };
  if (snap.exists()) await updateDoc(ref, tanda);
  else await setDoc(ref, { ...dokumenBaru(t, unit, leasingDari(t.kredit?.leasingId)?.nama || ""), ...tanda });
}

export async function halamanFaktur(wadah) {
  const bisaAjukan = bolehAkses("cetak.dokumen"), bisaTerima = bolehAkses("faktur.terima");
  if (!bisaAjukan && !bisaTerima) {
    wadah.innerHTML = `<section class="lembar"><div class="hampa">
      <p>Anda tidak punya akses ke Pengajuan Faktur.</p></div></section>`;
    return;
  }
  wadah.innerHTML = `<section class="lembar">
    <div class="lembar-atas">
      <h2 class="judul">${bisaAjukan ? "Pengajuan Faktur" : "Faktur Masuk"}</h2>
      <div class="aksi-kas">${bisaTerima ? `<button class="tombol tombol--isi" id="fk-terima-terpilih" disabled>Catat faktur masuk (0)</button>` : ""}
      <button class="tombol tombol--kecil" id="fk-cetak-terpilih" ${bisaAjukan ? "" : "hidden"}
        style="background:#0F7B0F;color:#fff;border-color:#0F7B0F" disabled>
        Cetak terpilih (0)</button></div>
    </div>
    <p class="petunjuk" ${bisaAjukan ? "hidden" : ""}>Faktur dari main dealer sudah datang? Centang SPK-nya, lalu tekan <b>Catat faktur masuk</b>.
      Setelah itu berkasnya siap diserahkan ke Biro Jasa.</p>
    <p class="petunjuk" ${bisaAjukan ? "" : "hidden"}>Lembar pengajuan faktur (warna <b style="color:#0F7B0F">hijau</b>,
      beda dari SPK) berisi data atas nama sesuai KTP, pemakai, dan unit —
      <b>tanpa</b> No. HP, harga, diskon, dan DP. Centang beberapa SPK untuk
      dicetak sekaligus.</p>
    <div class="chip-baris" id="fk-saring">
      ${bisaAjukan ? `<button class="chip aktif" data-saring="siap">Siap diajukan</button>
      <button class="chip" data-saring="belum">Belum pernah diajukan</button>
      <button class="chip" data-saring="tunggu">Menunggu faktur jadi</button>`
        : `<button class="chip aktif" data-saring="belummasuk">Belum masuk</button>`}
      <button class="chip" data-saring="terima">Faktur diterima</button>
      <button class="chip" data-saring="indent">Indent (belum ada unit)</button>
      <button class="chip" data-saring="semua">Semua</button>
    </div>
    <input class="isian isian--terang" id="fk-cari" style="margin-bottom:10px"
      placeholder="Cari No. SPK / nama / NIK / No. Rangka…">
    <div id="fk-daftar"><p class="hampa">Memuat…</p></div>
  </section>`;

  const daftarEl = wadah.querySelector("#fk-daftar");
  const cariEl = wadah.querySelector("#fk-cari");
  const tombolTerpilih = wadah.querySelector("#fk-cetak-terpilih");
  let semua = [];          // [{ t, unit, dok }]
  let saring = bisaAjukan ? "siap" : "belummasuk";
  const terpilih = new Set();
  const tombolTerima = wadah.querySelector("#fk-terima-terpilih");
  // Faktur bisa dicatat masuk kalau unitnya sudah ada dan belum dicatat.
  const bisaMasuk = (ids) => ids.map((id) => semua.find((x) => x.t.id === id))
    .filter((x) => x?.unit && !x.dok?.fakturDiterimaPada);

  async function muat() {
    daftarEl.innerHTML = `<p class="hampa">Memuat…</p>`;
    const [snapT, snapU, snapD] = await Promise.all([
      getDocs(collection(dbase, "transaksi")),
      getDocs(query(collection(dbase, "units"), where("status", "in", ["booked", "terjual"]), limit(2000))),
      getDocs(collection(dbase, "dokumen_kendaraan")),
      muatLeasing().catch(() => []),
    ]);
    const petaUnit = new Map(snapU.docs.map((d) => [d.id, d.data()]));
    const petaDok = new Map(snapD.docs.map((d) => [d.id, d.data()]));
    semua = snapT.docs.map((d) => ({ id: d.id, ...d.data() }))
      .filter((t) => t.status !== "batal")
      .sort((a, b) => (b.dibuatPada?.seconds || 0) - (a.dibuatPada?.seconds || 0))
      .map((t) => ({ t, unit: t.unitId ? petaUnit.get(t.unitId) || null : null,
        dok: petaDok.get(t.id) || null }));
    tampil();
  }

  function cocok({ t, unit, dok }) {
    const sudah = !!dok?.fakturDiajukanPada;
    if (saring === "siap" && !unit) return false;
    if (saring === "belummasuk" && (!unit || dok?.fakturDiterimaPada)) return false;
    if (saring === "belum" && sudah) return false;
    if (saring === "tunggu" && (!sudah || dok.fakturDiterimaPada)) return false;
    if (saring === "terima" && !dok?.fakturDiterimaPada) return false;
    if (saring === "indent" && unit) return false;
    const kata = cariEl.value.trim().toLowerCase();
    if (!kata) return true;
    return [t.spkNo, t.pembeli?.nama, t.pembeli?.nik, unit?.noRangka, unit?.noMesin, t.tipeNama, dok?.fakturNo]
      .some((x) => String(x || "").toLowerCase().includes(kata));
  }

  function perbaruiTombol() {
    tombolTerpilih.disabled = !terpilih.size;
    tombolTerpilih.textContent = `Cetak terpilih (${terpilih.size})`;
    const masuk = bisaMasuk([...terpilih]).length;
    if (tombolTerima) { tombolTerima.disabled = !masuk; tombolTerima.textContent = `Catat faktur masuk (${masuk})`; }
  }

  function tampil() {
    const hasil = semua.filter(cocok);
    if (!hasil.length) {
      daftarEl.innerHTML = `<div class="hampa"><p>Tidak ada SPK di kategori ini.</p></div>`;
      return;
    }
    daftarEl.innerHTML = `<div style="overflow-x:auto"><table class="tabel">
      <thead><tr>
        <th><input type="checkbox" id="fk-semua" title="Pilih semua yang tampil"></th>
        <th>Atas Nama (KTP)</th><th>No. SPK</th><th>Unit</th><th>No. Rangka / Mesin</th>
        <th>Penjualan</th><th>Faktur</th>${bisaAjukan ? "<th></th>" : ""}
      </tr></thead>
      <tbody>
        ${hasil.map(({ t, unit, dok }) => {
          const kredit = (t.caraBayar || []).includes("kredit");
          return `<tr>
            <td><input type="checkbox" class="fk-pilih" value="${t.id}"
              ${terpilih.has(t.id) ? "checked" : ""}></td>
            <td><b>${aman(t.pembeli?.nama || "-")}</b><small class="mono">${aman(t.pembeli?.nik || "-")}</small></td>
            <td class="mono">${aman(t.spkNo)}<small>${tanggal(t.dibuatPada)}</small></td>
            <td>${aman(t.tipeNama)}<br><span class="petunjuk" style="margin:0">${aman(t.warna || "")}</span></td>
            <td class="mono">${unit ? aman(unit.noRangka || "-") : `<span class="tanda tanda--booked">Indent</span>`}${unit?.noMesin ? `<small>${aman(unit.noMesin)}</small>` : ""}</td>
            <td>${kredit ? `Kredit<br><span class="petunjuk" style="margin:0">${
              aman(leasingDari(t.kredit?.leasingId)?.nama || "-")}</span>` : "Cash"}</td>
            <td style="white-space:nowrap">${dok?.fakturDiajukanPada
              ? `<span class="tanda tanda--${dok.fakturDiterimaPada ? "batal" : "booked"}">Diajukan ${tanggal(dok.fakturDiajukanPada)}</span>`
              : dok?.fakturDiterimaPada ? "" : `<span class="tanda tanda--batal">Belum diajukan</span>`}
              ${dok?.fakturDiterimaPada ? `<br><span class="tanda tanda--ready">Diterima ${tanggal(dok.fakturDiterimaPada)}</span>
                ${dok.fakturNo ? `<br><small class="mono">${aman(dok.fakturNo)}</small>` : ""}`
                : bisaTerima && unit ? `<br><button class="tombol tombol--kecil" data-terima="${t.id}">Catat faktur masuk</button>` : ""}
              ${dok?.fakturDiterimaPada && bisaTerima ? `<br><button class="tautan" data-terima="${t.id}">Ubah</button>` : ""}</td>
            ${bisaAjukan ? `<td><button class="tombol tombol--kecil" data-cetak="${t.id}"
              style="background:#0F7B0F;color:#fff;border-color:#0F7B0F">Cetak</button></td>` : ""}
          </tr>`;
        }).join("")}
      </tbody>
    </table></div>`;

    const kotakSemua = daftarEl.querySelector("#fk-semua");
    const kotak = [...daftarEl.querySelectorAll(".fk-pilih")];
    kotakSemua.checked = kotak.length > 0 && kotak.every((k) => k.checked);
    kotakSemua.addEventListener("change", () => {
      kotak.forEach((k) => {
        k.checked = kotakSemua.checked;
        if (k.checked) terpilih.add(k.value); else terpilih.delete(k.value);
      });
      perbaruiTombol();
    });
    kotak.forEach((k) => k.addEventListener("change", () => {
      if (k.checked) terpilih.add(k.value); else terpilih.delete(k.value);
      kotakSemua.checked = kotak.every((x) => x.checked);
      perbaruiTombol();
    }));
    daftarEl.querySelectorAll("[data-cetak]").forEach((b) =>
      b.addEventListener("click", () => cetak([b.dataset.cetak])));
    daftarEl.querySelectorAll("[data-terima]").forEach((b) =>
      b.addEventListener("click", () => catatDiterima([semua.find((x) => x.t.id === b.dataset.terima)])));
    perbaruiTombol();
  }

  function catatDiterima(baris) {
    if (!baris.length) return;
    const satu = baris.length === 1 ? baris[0] : null;
    const tglLama = keTanggal(satu?.dok?.fakturDiterimaPada);
    bukaPanel({
      judul: "Faktur masuk", sub: satu ? `${satu.t.pembeli?.nama || "-"} · ${satu.t.spkNo}` : `${baris.length} SPK`,
      isi: `<label class="label" for="ft-tgl">Tanggal diterima</label>
        <input class="isian" type="date" id="ft-tgl" max="${kunciHari()}" value="${tglLama ? kunciHari(tglLama) : kunciHari()}">
        ${baris.map(({ t, unit, dok }) => `<label class="label" for="ft-${t.id}">No. faktur${satu ? "" : ` ${aman(t.pembeli?.nama || "-")}`}
          <span class="kunci mono">${aman(unit?.noRangka || "")}</span></label>
          <input class="isian mono" id="ft-${t.id}" data-faktur="${t.id}" value="${aman(dok?.fakturNo || "")}" placeholder="boleh kosong">`).join("")}`,
      oke: "Simpan",
      async setuju(p) {
        const tgl = p.querySelector("#ft-tgl").value;
        if (!tgl || tgl > kunciHari()) throw new Error("Isi tanggal diterima, paling lambat hari ini.");
        for (let i = 0; i < baris.length; i += 200) {
          const batch = writeBatch(dbase);
          baris.slice(i, i + 200).forEach(({ t, unit, dok }) => {
            const ref = doc(dbase, "dokumen_kendaraan", t.id);
            const isi = { fakturDiterimaPada: new Date(`${tgl}T12:00:00`), fakturDiterimaOlehNama: sesi.nama,
              fakturNo: p.querySelector(`[data-faktur="${t.id}"]`).value.trim().toUpperCase() };
            if (dok) batch.update(ref, isi);
            else batch.set(ref, { ...dokumenBaru(t, unit, leasingDari(t.kredit?.leasingId)?.nama || ""), ...isi });
          });
          sertakanLog(batch, "faktur_diterima", { koleksi: "dokumen_kendaraan", docId: satu ? satu.t.id : "",
            ringkas: `${tgl} · ${baris.slice(i, i + 200).map((x) => x.t.spkNo).join(", ")}`.slice(0, 900) });
          await batch.commit();
        }
        kabar(satu ? "Faktur dicatat masuk." : `${baris.length} faktur dicatat masuk.`, "netral");
        terpilih.clear();
        await muat();
      },
    });
  }

  async function cetak(ids) {
    const data = ids.map((id) => semua.find((x) => x.t.id === id)).filter(Boolean);
    if (!data.length) return;
    const indent = data.filter((x) => !x.unit);
    if (indent.length) {
      kabar(`${indent.length} SPK belum punya unit (Indent) — No. Rangka/Mesin di lembarnya masih kosong.`, "rem");
    }
    await cetakPengajuanFaktur(data.map((x) => x.t));
    // Catat tanggal diajukan (gagal mencatat tidak menggagalkan cetak).
    try {
      await Promise.all(data.map((x) => tandaiDiajukan(x)));
      await catat("faktur_diajukan", {
        koleksi: "dokumen_kendaraan", ringkas: data.map((x) => x.t.spkNo).join(", "),
      });
      terpilih.clear();
      await muat();
    } catch (err) {
      kabar("Lembar tercetak, tapi gagal mencatat status diajukan: " + err.message, "rem");
    }
  }

  wadah.querySelector("#fk-saring").addEventListener("click", (e) => {
    const c = e.target.closest("[data-saring]");
    if (!c) return;
    saring = c.dataset.saring;
    wadah.querySelectorAll("#fk-saring .chip").forEach((x) => x.classList.toggle("aktif", x === c));
    tampil();
  });
  cariEl.addEventListener("input", tampil);
  tombolTerpilih.addEventListener("click", () => cetak([...terpilih]));
  tombolTerima?.addEventListener("click", () => catatDiterima(bisaMasuk([...terpilih])));

  try {
    await muat();
  } catch (err) {
    daftarEl.innerHTML = `<div class="hampa"><p>Gagal memuat: ${aman(err.message)}</p></div>`;
  }
}
