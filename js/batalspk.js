// batalspk.js — pembatalan SPK. Status SPK, unit kembali Ready, uang yang
// dikembalikan ke konsumen, dan log berubah dalam satu transaksi.

import { dbase, doc, getDoc, serverTimestamp, increment, sertakanLog } from "./db.js?v=5.2.1";
import { sesi, konfirmasiPassword } from "./auth.js?v=5.2.1";
import { aman, rupiah, tanggal, kunciHari, pasangFormatUang, bacaAngka } from "./ui.js?v=5.2.1";
import { bukaPanel } from "./panel.js?v=5.2.1";
import { uangDiterima, sudahLunas } from "./cetak.js?v=5.2.1";
import { KAS_MULAI, muatAkun, akunPembayaranAwal, porsiAkun, denganKas } from "./kasdata.js?v=5.2.1";

const diterima = uangDiterima;

// Bagi jumlah pengembalian ke akun tempat uangnya dulu diterima.
async function akunAsal(t, jumlah) {
  const peta = new Map(), tambah = (a) => peta.set(a.id, { id: a.id, nama: a.nama, jumlah: (peta.get(a.id)?.jumlah || 0) + a.jumlah });
  for (const r of (Array.isArray(t.riwayatBayar) && t.riwayatBayar.length ? t.riwayatBayar : [{ jumlah: diterima(t) }])) {
    if (r.akun?.length) {
      porsiAkun(r).forEach(tambah);
    } else (await akunPembayaranAwal(t, r.jumlah || 0)).forEach(tambah);
  }
  let sisa = jumlah;
  return [...peta.values()].map((a) => { const n = Math.max(Math.min(a.jumlah, sisa), 0); sisa -= n; return { ...a, jumlah: n }; }).filter((a) => a.jumlah > 0);
}

async function jalankan(t, { alasan, kembali, akunId, daftarAkun, pengajuanId }) {
  const pilihan = daftarAkun.find((a) => a.id === akunId);
  const akun = !kembali ? [] : pilihan ? [{ ...pilihan, jumlah: kembali }] : await akunAsal(t, kembali);
  await denganKas(async (trx, kas) => {
    const ref = doc(dbase, "transaksi", t.id), s = await trx.get(ref);
    if (!s.exists()) throw new Error("SPK ini sudah tidak ada.");
    const segar = s.data();
    if (segar.status === "batal") throw new Error("SPK ini sudah dibatalkan.");
    if (sudahLunas(segar)) throw new Error("SPK ini sudah lunas, tidak bisa dibatalkan lewat sistem.");
    if (diterima(segar) !== diterima(t)) throw new Error("Pembayaran SPK ini baru saja berubah. Muat ulang halaman.");
    const refUnit = segar.unitId ? doc(dbase, "units", segar.unitId) : null;
    const unit = refUnit ? await trx.get(refUnit) : null;
    trx.update(ref, { status: "batal", alasanBatal: alasan, dibatalkanPada: serverTimestamp(), dibatalkanOleh: sesi.uid,
      uangDikembalikan: kembali, uangHangus: diterima(segar) - kembali });
    if (unit?.exists() && unit.data().status === "booked") {
      trx.update(refUnit, { status: "ready", spkId: null });
      trx.update(doc(dbase, "tipe_motor", unit.data().tipeId || segar.tipeId), { jumlahReady: increment(1) });
    }
    akun.forEach((a) => kas.tambah({ arah: "keluar", jumlah: a.jumlah, akun: a, kategori: "Pengembalian uang muka",
      sumber: "refund", refId: t.id, refNo: t.spkNo, pihak: t.pembeli?.nama || "", keterangan: `SPK batal: ${alasan}` }));
    if (pengajuanId) trx.update(doc(dbase, "pengajuan", pengajuanId), { status: "disetujui" });
    sertakanLog(trx, "spk_dibatalkan", { koleksi: "transaksi", docId: t.id,
      ringkas: `${t.spkNo} · ${alasan}${diterima(t) ? ` · dikembalikan ${rupiah(kembali)}` : ""}` });
  });
}

// Khusus Superadmin. Dipakai tombol Batalkan dan Persetujuan Perubahan.
// selesai() dipanggil setelah berhasil.
export async function panelBatalSpk(t, { alasan = "", pengajuan = null, selesai }) {
  const total = diterima(t), daftarAkun = await muatAkun();
  const asal = total ? await akunAsal(t, total) : [];
  let motorKeluar = false;
  try { const d = await getDoc(doc(dbase, "dokumen_kendaraan", t.id)); motorKeluar = d.exists() && d.data().motorStatus === "keluar"; } catch { /* hanya peringatan */ }
  const perluSandi = t.kuitansiTercetak && !pengajuan;
  bukaPanel({
    judul: pengajuan ? "Setujui pembatalan SPK" : "Batalkan SPK", sub: `${t.pembeli?.nama || "-"} · ${t.spkNo}`,
    isi: `${pengajuan ? `<p class="petunjuk">Diajukan ${aman(pengajuan.diajukanOlehNama || "-")}.</p>` : ""}
      ${motorKeluar ? `<p class="peringatan">Motor SPK ini tercatat sudah di konsumen. Pastikan motornya sudah kembali, karena unitnya akan jadi Ready lagi.</p>` : ""}
      <label class="label" for="bs-alasan">Alasan pembatalan</label>
      <input class="isian" id="bs-alasan" value="${aman(alasan)}" placeholder="mis. konsumen batal">
      ${total ? `<dl class="rinci"><div><dt>Uang yang sudah diterima</dt><dd><b>${rupiah(total)}</b></dd></div></dl>
        <label class="label" for="bs-kembali">Dikembalikan ke konsumen (Rp)</label>
        <input class="isian isian--uang" id="bs-kembali" value="${total.toLocaleString("id-ID")}">
        <p class="petunjuk" id="bs-hangus">Kurangi kalau ada yang hangus. Isi 0 kalau tidak dikembalikan.</p>
        <label class="label" for="bs-akun">Dikeluarkan dari</label>
        <select class="isian" id="bs-akun"><option value="">Sama seperti saat diterima (${aman(asal.map((a) => a.nama).join(" + "))})</option>
          ${daftarAkun.map((a) => `<option value="${aman(a.id)}">${aman(a.nama)}</option>`).join("")}</select>` : ""}
      ${t.feeAgenStatus === "sudah_dibayar" || t.cashbackDibayarStatus === "sudah_dibayar" ? `<p class="peringatan">${[
        t.feeAgenStatus === "sudah_dibayar" && `Fee agen ${rupiah(t.feeAgen || 0)}`, t.cashbackDibayarStatus === "sudah_dibayar" && `Cashback ${rupiah(t.cashbackDisetujui || 0)}`]
        .filter(Boolean).join(" dan ")} sudah dibayar. Kalau uangnya kembali, batalkan barisnya di Buku Kas.</p>` : ""}
      ${perluSandi ? `<label class="label" for="bs-sandi">Password Anda</label><input class="isian" type="password" id="bs-sandi" autocomplete="current-password">` : ""}`,
    pernyataan: `Unit kembali Ready.${total ? (kunciHari() < KAS_MULAI ? ` Buku kas baru mulai ${tanggal(KAS_MULAI)}, jadi pengembalian ini tidak masuk buku kas.`
      : " Uang yang dikembalikan otomatis tercatat keluar di Buku Kas.") : ""} Tidak bisa diurungkan.`,
    oke: pengajuan ? "Setujui & batalkan SPK" : "Batalkan SPK",
    pasang(p) {
      const k = p.querySelector("#bs-kembali");
      if (!k) return;
      pasangFormatUang(k);
      k.addEventListener("input", () => { const h = total - bacaAngka(k);
        p.querySelector("#bs-hangus").textContent = h > 0 ? `Hangus ${rupiah(h)}, tetap di kas perusahaan.` : h < 0 ? "Melebihi uang yang diterima." : "Dikembalikan seluruhnya."; });
    },
    async setuju(p) {
      const isi = p.querySelector("#bs-alasan").value.trim(), k = p.querySelector("#bs-kembali");
      if (!isi) throw new Error("Isi alasan pembatalannya.");
      if (k && k.value.trim() === "") throw new Error("Isi jumlah yang dikembalikan. Ketik 0 kalau tidak ada.");
      const kembali = k ? bacaAngka(k) : 0;
      if (kembali > total) throw new Error("Jumlah yang dikembalikan melebihi uang yang diterima.");
      if (perluSandi) {
        try { await konfirmasiPassword(p.querySelector("#bs-sandi").value); }
        catch { throw new Error("Password salah."); }
      }
      await jalankan(t, { alasan: isi, kembali, akunId: p.querySelector("#bs-akun")?.value || "", daftarAkun, pengajuanId: pengajuan?.id });
      await selesai(isi);
    },
  });
}
