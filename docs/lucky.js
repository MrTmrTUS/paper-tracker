/* Lịch âm Việt Nam và các mốc xem ngày (dùng cho tab Ngày đẹp nộp bài).
 * Đổi dương sang âm theo thuật toán thiên văn của Hồ Ngọc Đức (múi giờ +7).
 * Can chi, nạp âm, hoàng đạo / hắc đạo (12 sao), xung / hợp tuổi tính theo quy tắc phổ biến.
 * Chỉ để tham khảo theo phong tục.
 */
(function () {
  "use strict";
  const TZ = 7;
  const CAN = ["Giáp", "Ất", "Bính", "Đinh", "Mậu", "Kỷ", "Canh", "Tân", "Nhâm", "Quý"];
  const CHI = ["Tý", "Sửu", "Dần", "Mão", "Thìn", "Tỵ", "Ngọ", "Mùi", "Thân", "Dậu", "Tuất", "Hợi"];
  const THU = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
  // 12 sao theo thứ tự; true = hoàng đạo.
  const SAO = [
    ["Thanh Long", true], ["Minh Đường", true], ["Thiên Hình", false], ["Chu Tước", false],
    ["Kim Quỹ", true], ["Kim Đường", true], ["Bạch Hổ", false], ["Ngọc Đường", true],
    ["Thiên Lao", false], ["Huyền Vũ", false], ["Tư Mệnh", true], ["Câu Trận", false],
  ];
  // Chi bắt đầu sao Thanh Long theo chi của tháng (hoặc của ngày khi tính giờ).
  const THANH_LONG = { 2: 0, 8: 0, 3: 2, 9: 2, 4: 4, 10: 4, 5: 6, 11: 6, 6: 8, 0: 8, 7: 10, 1: 10 };
  // Nạp âm 30 cặp can chi (theo thứ tự lục thập hoa giáp).
  const NAP_AM = [
    "Hải Trung Kim", "Lư Trung Hỏa", "Đại Lâm Mộc", "Lộ Bàng Thổ", "Kiếm Phong Kim", "Sơn Đầu Hỏa",
    "Giản Hạ Thủy", "Thành Đầu Thổ", "Bạch Lạp Kim", "Dương Liễu Mộc", "Tuyền Trung Thủy", "Ốc Thượng Thổ",
    "Tích Lịch Hỏa", "Tùng Bách Mộc", "Trường Lưu Thủy", "Sa Trung Kim", "Sơn Hạ Hỏa", "Bình Địa Mộc",
    "Bích Thượng Thổ", "Kim Bạch Kim", "Phú Đăng Hỏa", "Thiên Hà Thủy", "Đại Trạch Thổ", "Thoa Xuyến Kim",
    "Tang Đố Mộc", "Đại Khê Thủy", "Sa Trung Thổ", "Thiên Thượng Hỏa", "Thạch Lựu Mộc", "Đại Hải Thủy",
  ];

  function jdFromDate(dd, mm, yy) {
    const a = Math.floor((14 - mm) / 12);
    const y = yy + 4800 - a;
    const m = mm + 12 * a - 3;
    let jd = dd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
    if (jd < 2299161) jd = dd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - 32083;
    return jd;
  }
  function newMoonDay(k) {
    const T = k / 1236.85, T2 = T * T, T3 = T2 * T, dr = Math.PI / 180;
    let jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
    jd1 += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
    const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
    const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
    const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
    let c1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M);
    c1 = c1 - 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr);
    c1 = c1 - 0.0004 * Math.sin(dr * 3 * Mpr);
    c1 = c1 + 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr));
    c1 = c1 - 0.0074 * Math.sin(dr * (M - Mpr)) + 0.0004 * Math.sin(dr * (2 * F + M));
    c1 = c1 - 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr));
    c1 = c1 + 0.001 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M));
    const deltat = T < -11
      ? 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3
      : -0.000278 + 0.000265 * T + 0.000262 * T2;
    return Math.floor(jd1 + c1 - deltat + 0.5 + TZ / 24);
  }
  function sunLongitude(jdn) {
    const T = (jdn - 2451545.5 - TZ / 24) / 36525, T2 = T * T, dr = Math.PI / 180;
    const M = 357.5291 + 35999.0503 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
    const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
    let DL = (1.9146 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M);
    DL += (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.00029 * Math.sin(dr * 3 * M);
    let L = (L0 + DL) * dr;
    L -= Math.PI * 2 * Math.floor(L / (Math.PI * 2));
    return Math.floor((L / Math.PI) * 6);
  }
  function lunarMonth11(yy) {
    const off = jdFromDate(31, 12, yy) - 2415021;
    const k = Math.floor(off / 29.530588853);
    const nm = newMoonDay(k);
    return sunLongitude(nm) >= 9 ? newMoonDay(k - 1) : nm;
  }
  function leapMonthOffset(a11) {
    const k = Math.floor((a11 - 2415021.076998695) / 29.530588853 + 0.5);
    let last, i = 1, arc = sunLongitude(newMoonDay(k + i));
    do { last = arc; i++; arc = sunLongitude(newMoonDay(k + i)); } while (arc !== last && i < 14);
    return i - 1;
  }
  /* Dương lịch -> âm lịch: { day, month, year, leap } */
  function solarToLunar(dd, mm, yy) {
    const dayNumber = jdFromDate(dd, mm, yy);
    const k = Math.floor((dayNumber - 2415021.076998695) / 29.530588853);
    let monthStart = newMoonDay(k + 1);
    if (monthStart > dayNumber) monthStart = newMoonDay(k);
    let a11 = lunarMonth11(yy), b11 = a11, year;
    if (a11 >= monthStart) { year = yy; a11 = lunarMonth11(yy - 1); } else { year = yy + 1; b11 = lunarMonth11(yy + 1); }
    const day = dayNumber - monthStart + 1;
    const diff = Math.floor((monthStart - a11) / 29);
    let leap = false, month = diff + 11;
    if (b11 - a11 > 365) {
      const lm = leapMonthOffset(a11);
      if (diff >= lm) { month = diff + 10; if (diff === lm) leap = true; }
    }
    if (month > 12) month -= 12;
    if (month >= 11 && diff < 4) year -= 1;
    return { day, month, year, leap };
  }

  const canChi = (c, ch) => `${CAN[((c % 10) + 10) % 10]} ${CHI[((ch % 12) + 12) % 12]}`;
  const yearCan = (y) => (y + 6) % 10;
  const yearChi = (y) => (y + 8) % 12;
  const napAm = (c, ch) => NAP_AM[Math.floor((((6 * c - 5 * ch) % 60) + 60) % 60 / 2)];
  const monthChi = (lunarMonth) => (lunarMonth + 1) % 12; // tháng 1 = Dần
  const sao = (startChi, chi) => SAO[(chi - startChi + 12) % 12];
  const lucXung = (a, b) => (a - b + 12) % 12 === 6;
  const lucHop = (a, b) => (a + b) % 12 === 1;
  const tamHop = (a, b) => a !== b && a % 4 === b % 4;
  const hoursOf = (dayChi) => {
    const start = THANH_LONG[dayChi];
    return CHI.filter((_, h) => sao(start, h)[1]);
  };

  function parseISO(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    return m ? [Number(m[3]), Number(m[2]), Number(m[1])] : null;
  }

  /* Thông tin tuổi của người sinh ngày iso (tuổi tính theo năm âm lịch). */
  function person(iso) {
    const d = parseISO(iso);
    if (!d) return null;
    const lu = solarToLunar(d[0], d[1], d[2]);
    const c = yearCan(lu.year), ch = yearChi(lu.year);
    return { lunar: lu, can: c, chi: ch, tuoi: canChi(c, ch), menh: napAm(c, ch) };
  }

  /* Một ngày: lịch âm, can chi, sao, hoàng đạo, xung / hợp tuổi, giờ hoàng đạo. */
  function day(iso, who) {
    const d = parseISO(iso);
    if (!d) return null;
    const jd = jdFromDate(d[0], d[1], d[2]);
    const lu = solarToLunar(d[0], d[1], d[2]);
    const dc = (jd + 9) % 10, dch = (jd + 1) % 12;
    const mch = monthChi(lu.month);
    const s = sao(THANH_LONG[mch], dch);
    const out = {
      date: iso,
      thu: THU[(jd + 1) % 7],
      lunar: `${lu.day}/${lu.month}${lu.leap ? " nhuận" : ""}`,
      lunarYear: canChi(yearCan(lu.year), yearChi(lu.year)),
      canchi: canChi(dc, dch),
      napam: napAm(dc, dch),
      sao: s[0],
      hoangdao: s[1],
      gio: hoursOf(dch),
      xung: false, hop: "",
    };
    if (who) {
      out.xung = lucXung(dch, who.chi);
      out.hop = lucHop(dch, who.chi) ? "lục hợp" : tamHop(dch, who.chi) ? "tam hợp" : "";
    }
    return out;
  }

  function addDays(iso, n) {
    const d = parseISO(iso);
    const t = new Date(Date.UTC(d[2], d[1] - 1, d[0] + n));
    return t.toISOString().slice(0, 10);
  }
  /* Các ngày từ from đến to (tối đa max ngày). */
  function range(from, to, who, max = 62) {
    if (!parseISO(from) || !parseISO(to) || to < from) return [];
    const out = [];
    for (let i = 0, cur = from; cur <= to && i < max; i++, cur = addDays(from, i)) out.push(day(cur, who));
    return out;
  }

  const api = { solarToLunar, person, day, range, addDays, CHI, CAN };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.PaperLucky = api;
})();
