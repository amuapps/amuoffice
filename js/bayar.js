// bayar.js — satu formulir untuk semua uang keluar yang terkait data lain:
// cashback, fee agen, dan biaya Biro Jasa. Statusnya dan buku kas berubah
// dalam satu transaksi, jadi tidak perlu dicatat dua kali.

import { sertakanLog } from "./db.js?v=5.2.1";
import { aman, rupiah, kabar, kunciHari, tanggal } from "./ui.js?v=5.2.1";
import { bukaPanel } from "./panel.js?v=5.2.1";
import { KAS_MULAI, muatAkun, denganKas } from "./kasdata.js?v=5.2.1";

// o: { judul, sub, jumlah, kategori, sumber, refIds, refNo, pihak, aksi, isi?,
//      periksa?(trx) baca & validasi, tulis(trx, { tanggal, akun, catatan, noKas }), selesai() }
export async function panelBayarKeluar(o) {
  const akun = await muatAkun();
  const hariIni = kunciHari();
  bukaPanel({
    judul: o.judul, sub: o.sub,
    isi: `<dl class="rinci"><div><dt>Jumlah</dt><dd><b>${rupiah(o.jumlah)}</b></dd></div></dl>${o.isi || ""}
      <label class="label" for="bk-akun">Dibayar dari</label>
      <select class="isian" id="bk-akun">${akun.map((a) => `<option value="${aman(a.id)}">${aman(a.nama)}</option>`).join("")}</select>
      <label class="label" for="bk-tgl">Tanggal dibayar</label>
      <input class="isian" type="date" id="bk-tgl" max="${hariIni}" value="${hariIni}">
      <label class="label" for="bk-catatan">Catatan (opsional)</label>
      <input class="isian" id="bk-catatan" placeholder="mis. nomor referensi transfer">
      ${hariIni < KAS_MULAI ? `<p class="petunjuk">Buku kas baru mulai ${tanggal(KAS_MULAI)}, jadi pembayaran ini hanya mengubah statusnya.</p>` : ""}`,
    pernyataan: hariIni < KAS_MULAI ? "" : "Pengeluaran ini otomatis masuk buku kas.",
    oke: "Tandai sudah dibayar",
    async setuju(p) {
      const tgl = p.querySelector("#bk-tgl").value;
      const pilihan = akun.find((a) => a.id === p.querySelector("#bk-akun").value);
      const catatan = p.querySelector("#bk-catatan").value.trim();
      if (!tgl || tgl > hariIni) throw new Error("Tanggal dibayar tidak boleh kosong atau lewat dari hari ini.");
      await denganKas(async (trx, kas) => {
        if (o.periksa) await o.periksa(trx);
        const noKas = kas.tambah({ arah: "keluar", jumlah: o.jumlah, akun: pilihan, tanggal: tgl,
          kategori: o.kategori, sumber: o.sumber, refIds: o.refIds, refNo: o.refNo, pihak: o.pihak, keterangan: catatan });
        o.tulis(trx, { tanggal: tgl, akun: pilihan, catatan, noKas });
        sertakanLog(trx, o.aksi, { koleksi: "kas", docId: o.refIds[0] || "",
          ringkas: `${o.refNo} · ${rupiah(o.jumlah)} · ${pilihan.nama} · ${tgl}` });
      });
      kabar("Tercatat sudah dibayar.", "netral");
      await o.selesai();
    },
  });
}
