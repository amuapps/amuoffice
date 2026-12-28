// izin.js — wewenang per tindakan yang bisa dicabut Superadmin dari
// suatu peran. Tersimpan di /pengaturan/akses_kustom → cabut.{peran}, dan
// diperiksa juga oleh firestore.rules (fungsi dicabut).

export const WEWENANG = [
  { kunci: "spk.buat", label: "Membuat SPK baru", peran: ["admin", "sales"] },
  { kunci: "cetak.dokumen", label: "Menerima pembayaran, cetak kuitansi & faktur", peran: ["admin"] },
  { kunci: "stok.ubah", label: "Menambah/mengubah unit, transfer, dan data master", peran: ["admin"] },
  { kunci: "harga.ubah", label: "Mengubah BBN dan harga jual tipe motor", peran: ["admin"] },
  { kunci: "opname.buat", label: "Menyimpan hasil stok opname", peran: ["admin"] },
  { kunci: "dokumen.serah", label: "Serah terima dokumen & motor (menerbitkan BAST)", peran: ["admin", "admin_stnk"] },
  { kunci: "faktur.terima", label: "Mencatat faktur masuk", peran: ["admin", "admin_stnk"] },
  { kunci: "kas.input", label: "Mencatat buku kas", peran: ["admin"] },
  { kunci: "kas.batal", label: "Membatalkan catatan kas", peran: ["admin"] },
  { kunci: "biro.bayar", label: "Mengisi & membayar biaya Biro Jasa", peran: ["admin"] },
];
