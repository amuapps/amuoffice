// tema.js — suasana layar masuk mengikuti kalender, otomatis tiap tahun.
//
// Hari besar Islam dihitung browser dari kalender Umm al-Qura, bisa
// berbeda satu hari dari ketetapan pemerintah; karena itu ucapannya
// tampil dalam rentang beberapa hari, bukan tepat satu tanggal.
//
// Untuk melihat tema tanggal lain: tambahkan ?tema=2027-03-10 di alamat.

const garis = (d, w = 2) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
function letup(x, y, r, n, warna, tunda) {
  let s = "";
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, c = Math.cos(a), d = Math.sin(a);
    s += `<path d="M${(x + c * r * .34).toFixed(1)} ${(y + d * r * .34).toFixed(1)}L${(x + c * r * .82).toFixed(1)} ${(y + d * r * .82).toFixed(1)}" stroke="${warna}" stroke-width="2.4" stroke-linecap="round"/>
      <circle cx="${(x + c * r).toFixed(1)}" cy="${(y + d * r).toFixed(1)}" r="2.3" fill="${warna}"/>`;
  }
  return `<g class="tm-letup" style="animation-delay:${tunda}s;transform-origin:${x}px ${y}px">${s}</g>`;
}
const lentera = (x, y, s, t) => `<g class="tm-ayun" style="animation-delay:${t}s;transform-origin:${x}px 0px">
  <path d="M${x} 0V${y}" stroke="#F6D98B" stroke-width="1.6"/>
  <g transform="translate(${x} ${y}) scale(${s})"><path d="M-7 0h14l5 9H-12z" fill="#F6D98B"/>
  <path d="M-12 9h24l-4 26H-8z" fill="#FFC629" fill-opacity=".9"/><path d="M0 9v26M-6 9l2 26M6 9l-2 26" stroke="#8A5A00" stroke-width="1.4"/>
  <path d="M-8 35H8l-3 6H-5z" fill="#F6D98B"/></g></g>`;
const ketupat = (x, y, s, t) => `<g class="tm-ayun" style="animation-delay:${t}s;transform-origin:${x}px 0px">
  <path d="M${x} 0V${y}" stroke="#D9EFC9" stroke-width="1.6"/><g transform="translate(${x} ${y}) scale(${s})">
  <path d="M0 0L26 26 0 52-26 26z" fill="#7FB55A"/><path d="M-13 13L13 39M-6.500 6.500L19.500 32.500M-19.500 19.500L6.500 45.500" stroke="#DFF2C8" stroke-width="5"/>
  <path d="M13 13L-13 39M6.500 6.500L-19.500 32.500M19.500 19.500L-6.500 45.500" stroke="#4E8A35" stroke-width="3"/>
  <path d="M0 52v16M-3 52l-6 14M3 52l6 14" stroke="#DFF2C8" stroke-width="2"/></g></g>`;

const MOTIF = {
  kembangapi: letup(96, 78, 52, 14, "#FFC629", 0) + letup(236, 58, 38, 12, "#FFFFFF", .7) +
    letup(338, 122, 58, 16, "#FF9E7A", 1.3) + letup(190, 156, 28, 10, "#9FE3DA", 1.9),
  ramadan: `<path d="M330 34a50 50 0 1 0 34 86 42 42 0 1 1-34-86z" fill="#FFE39A"/>` + lentera(70, 46, 1.2, 0) + lentera(150, 86, .9, .6) + lentera(224, 30, 1, 1.1),
  lebaran: ketupat(80, 44, 1.1, 0) + ketupat(178, 84, .85, .5) + ketupat(270, 34, .95, 1) + `<path d="M356 44a34 34 0 1 0 22 58 28 28 0 1 1-22-58z" fill="#FFE39A"/>`,
  qurban: `<path d="M316 40a50 50 0 1 0 34 86 42 42 0 1 1-34-86z" fill="#FFE39A"/><g fill="#fff"><circle cx="96" cy="60" r="3"/><circle cx="190" cy="38" r="2.500"/><circle cx="236" cy="104" r="3"/><circle cx="140" cy="120" r="2"/><circle cx="52" cy="124" r="2.500"/></g>`,
  hujan: `<g class="tm-hujan" stroke="#CFE6F2" stroke-width="2.4" stroke-linecap="round">${Array.from({ length: 26 }, (_, i) =>
    `<path d="M${(i * 53) % 400 + 10} ${(i * 37) % 170 + 6}l-7 22"/>`).join("")}</g>`,
  matahari: `<g class="tm-putar" style="transform-origin:320px 86px" stroke="#FFD978" stroke-width="4" stroke-linecap="round">${Array.from({ length: 12 }, (_, i) => {
    const a = i / 12 * Math.PI * 2; return `<path d="M${(320 + Math.cos(a) * 48).toFixed(1)} ${(86 + Math.sin(a) * 48).toFixed(1)}L${(320 + Math.cos(a) * 64).toFixed(1)} ${(86 + Math.sin(a) * 64).toFixed(1)}"/>`; }).join("")}</g>
    <circle cx="320" cy="86" r="36" fill="#FFC629"/>`,
  melati: [[90, 70, 1.2], [180, 120, .8], [300, 66, 1.4], [366, 142, .8]].map(([x, y, s]) => `<g transform="translate(${x} ${y}) scale(${s})">${
    [0, 72, 144, 216, 288].map((a) => `<ellipse cx="0" cy="-17" rx="9" ry="16" fill="#fff" fill-opacity=".92" transform="rotate(${a})"/>`).join("")}<circle r="6" fill="#FFC629"/></g>`).join(""),
  bendera: `<path d="M0 22Q200 74 400 22" stroke="#fff" stroke-width="1.6" fill="none"/>${Array.from({ length: 11 }, (_, i) => {
    const x = 18 + i * 36, y = 22 + 26 * (1 - ((x - 200) / 200) ** 2);
    return `<path d="M${x - 12} ${y.toFixed(1)}h24l-12 26z" fill="${i % 2 ? "#fff" : "#D7382B"}"/>`; }).join("")}`,
  jalan: `<g color="#CFE6F2">${garis("M20 150q60-70 130-40t120-30 130-40", 3)}</g><g stroke="#fff" stroke-width="3" stroke-dasharray="14 14" fill="none"><path d="M20 172q60-70 130-40t120-30 130-40"/></g>`,
};

function hijriah(d) {
  try {
    const p = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", { day: "numeric", month: "numeric", year: "numeric", timeZone: "Asia/Jakarta" }).formatToParts(d);
    const a = (k) => parseInt(p.find((x) => x.type === k)?.value, 10);
    return { hari: a("day"), bulan: a("month"), tahun: a("year") };
  } catch { return {}; }
}

export function temaHari(d = new Date()) {
  const [thn, bln, tgl] = d.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }).split("-").map(Number);
  const h = hijriah(d);
  // Hari besar menang atas tema bulanan.
  if (bln === 12 && tgl >= 20) return { judul: `Selamat Tahun Baru ${thn + 1}`, isi: `Terima kasih untuk kerja keras sepanjang ${thn}. Mari mulai ${thn + 1} dengan semangat baru.`, motif: "kembangapi", aksen: "#B4530A" };
  if (bln === 1 && tgl <= 10) return { judul: `Selamat Tahun Baru ${thn}`, isi: "Tahun baru, target baru. Semoga lancar rezekinya.", motif: "kembangapi", aksen: "#B4530A" };
  if (h.bulan === 10 && h.hari <= 14) return { judul: `Selamat Idul Fitri ${h.tahun} H`, isi: "Mohon maaf lahir dan batin.", motif: "lebaran", aksen: "#3F7A2A" };
  if (h.bulan === 9) return { judul: "Marhaban ya Ramadan", isi: `Selamat menunaikan ibadah puasa ${h.tahun} H.`, motif: "ramadan", aksen: "#0F6B5C" };
  if (h.bulan === 12 && h.hari >= 8 && h.hari <= 14) return { judul: `Selamat Idul Adha ${h.tahun} H`, isi: "Semoga setiap pengorbanan membawa berkah.", motif: "qurban", aksen: "#0F6B5C" };
  if (h.bulan === 1 && h.hari <= 3) return { judul: `Selamat Tahun Baru Islam ${h.tahun} H`, isi: "Semoga menjadi tahun yang lebih baik.", motif: "ramadan", aksen: "#0F6B5C" };
  return {
    1: { judul: "Semangat awal tahun", isi: "Rapikan data, susun target, lalu melaju.", motif: "jalan" },
    2: { judul: "Musim hujan, tetap waspada", isi: "Ingatkan konsumen cek rem dan ban sebelum berkendara.", motif: "hujan" },
    3: { judul: "Kejar target triwulan pertama", isi: "Pastikan setiap SPK dan dokumennya tuntas.", motif: "jalan" },
    4: { judul: "Selamat Hari Kartini", isi: "Untuk semua perempuan hebat di tim ini.", motif: "melati", aksen: "#A23B5E" },
    5: { judul: "Bangkit bersama", isi: "Selamat Hari Pendidikan dan Hari Kebangkitan Nasional.", motif: "bendera", aksen: "#B93226" },
    6: { judul: "Selamat Hari Lahir Pancasila", isi: "Bekerja bersama, melayani dengan hati.", motif: "bendera", aksen: "#B93226" },
    7: { judul: "Musim liburan, saatnya riding", isi: "Banyak yang mencari teman jalan baru. Siapkan unit terbaik.", motif: "matahari", aksen: "#B4530A" },
    8: { judul: `Dirgahayu Republik Indonesia ke-${thn - 1945}`, isi: "Merdeka! Terus melaju untuk Indonesia.", motif: "bendera", aksen: "#B93226", kemerdekaan: true },
    9: { judul: "Selamat Hari Pelanggan Nasional", isi: "Satu pelayanan baik akan selalu diingat konsumen.", motif: "matahari", aksen: "#B4530A" },
    10: { judul: "Semangat Sumpah Pemuda", isi: "Satu tim, satu tujuan.", motif: "bendera", aksen: "#B93226" },
    11: { judul: "Selamat Hari Pahlawan", isi: "Hargai jasa mereka dengan karya terbaik.", motif: "bendera", aksen: "#B93226" },
    12: { judul: "Tutup tahun dengan tuntas", isi: "Selesaikan SPK, dokumen, dan tagihan sebelum tahun berganti.", motif: "jalan" },
  }[bln];
}

export function pasangTema() {
  const minta = new URLSearchParams(location.search).get("tema");
  const uji = minta && /^\d{4}-\d{2}-\d{2}$/.test(minta) ? new Date(`${minta}T12:00:00+07:00`) : null;
  const t = temaHari(uji && !isNaN(uji) ? uji : new Date());
  document.documentElement.classList.toggle("tema-kemerdekaan", !!t.kemerdekaan);
  const masuk = document.getElementById("layar-masuk");
  masuk.style.setProperty("--aksen-tema", t.aksen || "#0A737D");
  document.getElementById("tema-judul").textContent = t.judul;
  document.getElementById("tema-isi").textContent = t.isi;
  document.getElementById("tema-motif").innerHTML =
    `<svg viewBox="0 0 400 200" preserveAspectRatio="${t.motif === "bendera" ? "xMidYMin slice" : "xMaxYMin meet"}" aria-hidden="true">${MOTIF[t.motif]}</svg>`;
}
