/* Lớp dữ liệu: cùng một giao diện cho 2 nơi lưu.
 * - ApiStore: khi chạy bằng app.py trên máy -> lưu vào tệp SQLite (data/papers.db).
 * - LocalStore: khi mở trên GitHub Pages / web -> lưu trong trình duyệt (localStorage).
 */
(function (global) {
  "use strict";

  // Thứ tự quy trình. Giữ các mã cũ (dang_viet, da_nop, phan_bien, sua_bai…) để dữ liệu cũ vẫn đọc được.
  const STATUSES = [
    ["y_tuong", "Ý tưởng"],
    ["dang_viet", "Đang viết"],
    ["da_nop", "Đã nộp, chờ xét"],
    ["phan_bien", "Đang phản biện"],
    ["sua_bai", "Cần sửa (revise)"],
    ["da_nop_sua", "Đã nộp bản sửa, chờ"],
    ["chap_nhan", "Được chấp nhận"],
    ["da_dang", "Đã đăng"],
    ["tu_choi", "Bị từ chối"],
  ];
  const STATUS_KEYS = new Set(STATUSES.map((s) => s[0]));
  const NOT_SUBMITTED = new Set(["y_tuong", "dang_viet"]);
  const SUBMITTED = new Set([...STATUS_KEYS].filter((k) => !NOT_SUBMITTED.has(k)));
  const STATUS_ORDER = Object.fromEntries(STATUSES.map(([k], i) => [k, i]));
  const ACCEPTED = new Set(["chap_nhan", "da_dang"]);
  const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  class ValidationError extends Error {}

  function todayISO() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function toInt(value, label) {
    if (value === null || value === undefined || value === "") return 0;
    if (typeof value === "boolean") throw new ValidationError(`${label} phải là số.`);
    let n;
    if (typeof value === "number") n = Math.trunc(value);
    else {
      const digits = String(value).replace(/[\s.,_đĐ₫]|VND|vnd/g, "");
      if (!/^-?\d+$/.test(digits)) throw new ValidationError(`${label} phải là số.`);
      n = parseInt(digits, 10);
    }
    if (!Number.isFinite(n)) throw new ValidationError(`${label} phải là số.`);
    if (n < 0) throw new ValidationError(`${label} không được âm.`);
    if (n > 1e13) throw new ValidationError(`${label} quá lớn.`);
    return n;
  }

  function cleanDate(value, label) {
    if (!value) return null;
    const v = String(value).trim();
    const d = new Date(v + "T00:00:00Z");
    if (!DATE_RE.test(v) || isNaN(d) || d.toISOString().slice(0, 10) !== v) {
      throw new ValidationError(`${label} không hợp lệ.`);
    }
    return v;
  }


  /* ---------------- Ô tiền nhập được công thức như Excel ----------------
   * Hỗ trợ + - * / ( ) và %, dấu "=" ở đầu, "x" / "×" là nhân, "÷" là chia.
   * Số kiểu Việt Nam: 1.500.000 (chấm ngăn nghìn), 1,5 (phẩy thập phân); 1,500,000 cũng hiểu.
   * Không dùng eval: tự phân tích từng ký tự.
   */
  function parseNumberToken(tok) {
    const hasDot = tok.includes("."), hasComma = tok.includes(",");
    const groups3 = (sep) => tok.split(sep).slice(1).every((g) => g.length === 3);
    let t = tok;
    if (hasDot && hasComma) {
      t = tok.lastIndexOf(",") > tok.lastIndexOf(".") ? tok.replace(/\./g, "").replace(",", ".") : tok.replace(/,/g, "");
    } else if (hasDot) {
      t = groups3(".") && tok.split(".").length > 1 && !/^0\./.test(tok) ? tok.replace(/\./g, "") : tok;
      if ((t.match(/\./g) || []).length > 1) throw new ValidationError("Số không hợp lệ: " + tok);
    } else if (hasComma) {
      t = groups3(",") && !/^0,/.test(tok) ? tok.replace(/,/g, "") : tok.replace(",", ".");
      if ((t.match(/,/g) || []).length) throw new ValidationError("Số không hợp lệ: " + tok);
    }
    const n = Number(t);
    if (!Number.isFinite(n)) throw new ValidationError("Số không hợp lệ: " + tok);
    return n;
  }

  function evalExpression(src) {
    const s = String(src).replace(/\s+/g, "").replace(/^=/, "").replace(/[xX×]/g, "*").replace(/÷/g, "/")
      .replace(/(đ|₫|vnd)$/i, "");
    let i = 0;
    const peek = () => s[i];
    function number() {
      const m = /^\d[\d.,]*/.exec(s.slice(i));
      if (!m) throw new ValidationError("Công thức không hợp lệ.");
      i += m[0].length;
      return parseNumberToken(m[0]);
    }
    function primary() {
      if (peek() === "(") {
        i++;
        const v = expr();
        if (peek() !== ")") throw new ValidationError("Thiếu dấu đóng ngoặc.");
        i++;
        return v;
      }
      if (peek() === "-") { i++; return -primary(); }
      if (peek() === "+") { i++; return primary(); }
      return number();
    }
    function postfix() {
      let v = primary();
      while (peek() === "%") { i++; v /= 100; }
      return v;
    }
    function term() {
      let v = postfix();
      while (peek() === "*" || peek() === "/") {
        const op = s[i++];
        const r = postfix();
        if (op === "/" && r === 0) throw new ValidationError("Không chia được cho 0.");
        v = op === "*" ? v * r : v / r;
      }
      return v;
    }
    function expr() {
      let v = term();
      while (peek() === "+" || peek() === "-") {
        const op = s[i++];
        const r = term();
        v = op === "+" ? v + r : v - r;
      }
      return v;
    }
    if (!s) return 0;
    const v = expr();
    if (i !== s.length) throw new ValidationError("Công thức có ký tự lạ ở “" + s.slice(i, i + 5) + "”.");
    return v;
  }

  const isFormula = (v) => typeof v === "string" && /[+*/×÷%()xX=]|\d\s*-\s*\d/.test(v.trim());

  /* Trả về { value: số nguyên đồng, expr: công thức (nếu là công thức) }. */
  function evalMoney(value, label) {
    if (value === null || value === undefined || value === "") return { value: 0, expr: "" };
    if (typeof value === "number") return { value: toInt(value, label), expr: "" };
    const raw = String(value).trim().slice(0, 300);
    if (!raw) return { value: 0, expr: "" };
    let n;
    try {
      n = evalExpression(raw);
    } catch (e) {
      throw new ValidationError(`${label}: ${e.message}`);
    }
    if (!Number.isFinite(n)) throw new ValidationError(`${label}: kết quả không hợp lệ.`);
    n = Math.round(n);
    if (n < 0) throw new ValidationError(`${label} không được âm.`);
    if (n > 1e13) throw new ValidationError(`${label} quá lớn.`);
    return { value: n, expr: isFormula(raw) ? raw : "" };
  }

  const ROLES = ["admin", "boss", "member"];
  /* Hạng báo (Scimago / Scopus): q1–q4, none = chưa xếp hạng, rỗng = chưa nhập. */
  const RANKS = [["q1", "Q1"], ["q2", "Q2"], ["q3", "Q3"], ["q4", "Q4"], ["none", "Chưa xếp hạng"]];
  const RANK_LABEL = Object.fromEntries(RANKS);
  function rankOf(v) {
    const r = String(v ?? "").trim().toLowerCase();
    if (r && !RANK_LABEL[r]) throw new ValidationError("Hạng báo không hợp lệ (Q1, Q2, Q3, Q4 hoặc chưa xếp hạng).");
    return r;
  }
  /* Hạng hiển thị: hạng đã chọn, hoặc đoán từ loại sản phẩm (VD "Scopus Q2") khi chưa chọn. */
  function rankShown(a) {
    if (a && a.journal_rank) return a.journal_rank;
    const m = /\bQ([1-4])\b/i.exec(String((a && a.product_type) || ""));
    return m ? "q" + m[1] : "";
  }
  const normName = (n) => String(n || "").trim().toLowerCase().replace(/\s+/g, " ");
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  /* Các ô tài chính (chỉ quản trị xem ở chế độ dùng chung). */
  const FIN_FIELDS = [
    ["submission_fee", "Phí nộp"],
    ["bonus_amount", "Thưởng mục tiêu"],
    ["tax_amount", "Thuế"],
  ];
  /* Tác giả chính / tác giả liên hệ: theo ô tick; bài cũ chưa tick thì đoán từ vai trò đã ghi. */
  const plainRole = (r) => String(r || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
  const roleIsFirst = (r) => /\b(chinh|first|dung dau|thu nhat)\b/.test(plainRole(r)) && !/\bdong tac gia\b/.test(plainRole(r));
  const roleIsCorr = (r) => /\b(lien he|corresponding|corr)\b/.test(plainRole(r));
  const authorFlags = (p) => ({
    first: typeof p.first === "boolean" ? p.first : roleIsFirst(p.role),
    corr: typeof p.corr === "boolean" ? p.corr : roleIsCorr(p.role),
  });
  const authorKeep = (src, out) => {
    for (const k of ["first", "corr"]) if (typeof src[k] === "boolean") out[k] = src[k];
    return out;
  };
  const personnelCost = (a) => (a.participants || []).reduce((s, p) => s + (Number(p.pay) || 0), 0) + (Number(a.writer_pay) || 0);
  const netAmount = (a) => (Number(a.bonus_amount) || 0) - (Number(a.submission_fee) || 0) - personnelCost(a) - (Number(a.tax_amount) || 0);

  const ISSN_RE = /^(\d{4})-?(\d{3}[\dXx])$/;
  function normIssn(v) {
    const m = ISSN_RE.exec(String(v ?? "").trim());
    return m ? `${m[1]}-${m[2].toUpperCase()}` : "";
  }

  /* Thông tin tạp chí tra được (bản 2), lưu kèm bài. Nằm trong dữ liệu bài nên ở chế độ dùng chung
   * cũng được mã hóa như các ô khác. Giữ đúng các quy tắc như clean_journal trong app.py. */
  function cleanJournal(j) {
    if (!j || typeof j !== "object" || Array.isArray(j)) return null;
    const str = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
    let homepage = str(j.homepage, 1000);
    if (homepage && !/^https?:\/\/[^\s/]+\.[^\s]*$/i.test(homepage)) homepage = "";
    const int = (v, max) => (Number.isInteger(v) && v >= 0 && v < max ? v : null);
    const issn = (Array.isArray(j.issn) ? j.issn : []).map(normIssn).filter(Boolean);
    const out = {
      source: ["openalex", "crossref"].includes(j.source) ? j.source : "",
      source_id: /^S\d{1,15}$/.test(String(j.source_id ?? "")) ? String(j.source_id) : "",
      issn_l: normIssn(j.issn_l),
      issn: [...new Set(issn)].slice(0, 4),
      publisher: str(j.publisher, 200),
      homepage,
      type: str(j.type, 30),
      country: /^[A-Z]{2}$/.test(String(j.country ?? "")) ? String(j.country) : "",
      is_oa: j.is_oa === true,
      in_doaj: j.in_doaj === true,
      core: j.core === true,
      hijacked: j.hijacked === true,
      apc_usd: int(j.apc_usd, 1e6),
      h_index: int(j.h_index, 1e5),
      topics: (Array.isArray(j.topics) ? j.topics : []).map((t) => str(t, 120)).filter(Boolean).slice(0, 5),
      checked_at: DATE_RE.test(String(j.checked_at ?? "")) ? String(j.checked_at) : "",
      // Số liệu thời gian xử lý bài (ngày) và tỉ lệ chấp nhận (%): người dùng nhập, hoặc ước tính từ Crossref.
      days_first_decision: int(j.days_first_decision, 3650),
      days_first_review: int(j.days_first_review, 3650),
      days_to_accept: int(j.days_to_accept, 3650),
      days_accept_to_pub: int(j.days_accept_to_pub, 3650),
      acceptance_rate: int(j.acceptance_rate, 101),
      est_n: int(j.est_n, 1e4) || 0, // >0: days_to_accept là ước tính từ bấy nhiêu bài trên Crossref
      est_pub_n: int(j.est_pub_n, 1e4) || 0,
      est_at: DATE_RE.test(String(j.est_at ?? "")) ? String(j.est_at) : "",
    };
    if (!out.source && !out.issn_l && !out.issn.length && !out.publisher && !out.homepage) return null;
    return out;
  }

  /* ---------------- Tiến độ: các mốc và vòng sửa ---------------- */
  const PROGRESS_DATES = [
    ["idea_date", "Ngày có ý tưởng"],
    ["draft_due", "Dự kiến xong bản thảo"],
    ["draft_done", "Xong bản thảo"],
    ["submit_plan", "Dự kiến nộp"],
    ["accepted_date", "Ngày chấp nhận"],
    ["published_date", "Ngày đăng"],
  ];
  const REVISION_KINDS = [["minor", "Sửa nhỏ (minor)"], ["major", "Sửa lớn (major)"], ["khac", "Khác"]];

  function cleanProgress(p) {
    const src = p && typeof p === "object" && !Array.isArray(p) ? p : {};
    const out = {};
    for (const [k, label] of PROGRESS_DATES) {
      const v = cleanDate(src[k], label);
      if (v) out[k] = v;
    }
    const revisions = (Array.isArray(src.revisions) ? src.revisions : []).slice(0, 20).map((r, i) => {
      const n = i + 1;
      const row = {
        received: cleanDate(r && r.received, `Vòng sửa ${n}: ngày nhận yêu cầu`),
        kind: REVISION_KINDS.some(([k]) => k === (r && r.kind)) ? r.kind : "khac",
        due: cleanDate(r && r.due, `Vòng sửa ${n}: hạn nộp lại`),
        submitted: cleanDate(r && r.submitted, `Vòng sửa ${n}: ngày nộp lại`),
        note: String((r && r.note) ?? "").trim().slice(0, 500),
      };
      if (row.received && row.submitted && row.submitted < row.received) {
        throw new ValidationError(`Vòng sửa ${n}: ngày nộp lại đang trước ngày nhận yêu cầu.`);
      }
      return row;
    }).filter((r) => r.received || r.due || r.submitted || r.note);
    if (revisions.length) out.revisions = revisions;
    const ownerName = String(src.owner_name ?? "").trim().slice(0, 200);
    const ownerEmail = String(src.owner_email ?? "").trim().toLowerCase().slice(0, 200);
    if (ownerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) throw new ValidationError("Email người phụ trách không hợp lệ.");
    if (ownerName) out.owner_name = ownerName;
    if (ownerEmail) out.owner_email = ownerEmail;
    // Lần nhắc gần nhất cho từng hạn: { "submit|2027-01-10": "2027-01-05", ... }
    if (src.reminded && typeof src.reminded === "object" && !Array.isArray(src.reminded)) {
      const rem = {};
      for (const [k, v] of Object.entries(src.reminded).slice(-50)) {
        if (/^(draft|submit|revision\d{1,2})\|\d{4}-\d{2}-\d{2}$/.test(k) && DATE_RE.test(String(v))) rem[k] = String(v);
      }
      if (Object.keys(rem).length) out.reminded = rem;
    }
    return out;
  }

  /* Trạng thái gợi ý theo các ngày đã nhập; chỉ đi tới, không lùi, không đổi khi đã từ chối. */
  function suggestStatus(current, a) {
    if (current === "tu_choi") return current;
    const p = a.progress || {};
    const revs = p.revisions || [];
    const last = revs[revs.length - 1];
    let s = "y_tuong";
    if (a.start_date || p.draft_done) s = "dang_viet";
    if (a.submit_date) s = "da_nop";
    if (last && last.received) s = "sua_bai";
    if (last && last.submitted) s = "da_nop_sua";
    if (p.accepted_date) s = "chap_nhan";
    if (p.published_date) s = "da_dang";
    const cur = STATUS_ORDER[current] ?? 0;
    // "Đang phản biện" nằm giữa đã nộp và cần sửa: giữ nếu chưa có vòng sửa.
    return STATUS_ORDER[s] > cur ? s : current;
  }

  /* Các hạn còn mở của một bài: bản thảo, nộp bài, nộp bản sửa. */
  function openDeadlines(a) {
    const p = a.progress || {};
    const out = [];
    const closed = a.status === "tu_choi" || a.status === "chap_nhan" || a.status === "da_dang";
    if (closed) return out;
    if (p.draft_due && !p.draft_done && NOT_SUBMITTED.has(a.status)) out.push({ kind: "draft", key: `draft|${p.draft_due}`, date: p.draft_due, label: "Xong bản thảo" });
    if (p.submit_plan && !a.submit_date) out.push({ kind: "submit", key: `submit|${p.submit_plan}`, date: p.submit_plan, label: "Nộp bài" });
    (p.revisions || []).forEach((r, i) => {
      if (r.due && !r.submitted) out.push({ kind: "revision", key: `revision${i + 1}|${r.due}`, date: r.due, label: `Nộp bản sửa vòng ${i + 1}` });
    });
    return out;
  }

  /* Gợi ý nhắc: hạn còn ≤ withinDays ngày (gồm quá hạn), bài có người phụ trách,
   * và chưa nhắc cho hạn đó trong cooldown ngày gần đây. */
  function reminderSuggestions(articles, today, withinDays = 7, cooldown = 2) {
    const out = [];
    for (const a of articles) {
      const p = a.progress || {};
      if (!p.owner_name && !p.owner_email) continue;
      for (const d of openDeadlines(a)) {
        const days = daysBetween(today, d.date);
        if (days > withinDays) continue;
        const last = (p.reminded || {})[d.key] || "";
        if (last && daysBetween(last, today) < cooldown) continue;
        out.push({ ...d, a, days, last, owner_name: p.owner_name || "", owner_email: p.owner_email || "" });
      }
    }
    return out.sort((x, y) => x.date.localeCompare(y.date));
  }
  function daysBetween(fromISO, toISO) {
    return Math.round((Date.parse(toISO + "T00:00:00Z") - Date.parse(fromISO + "T00:00:00Z")) / 86400000);
  }

  /* Giữ đúng các quy tắc như app.py để hai nơi lưu cho cùng kết quả. */
  function cleanArticle(data) {
    if (!data || typeof data !== "object") throw new ValidationError("Dữ liệu không hợp lệ.");
    const text = (k, limit = 300) => String(data[k] ?? "").trim().slice(0, limit);
    const title = text("title", 500);
    if (!title) throw new ValidationError("Cần nhập tên bài / sản phẩm.");
    const status = text("status") || "dang_viet";
    if (!STATUS_KEYS.has(status)) throw new ValidationError("Trạng thái không hợp lệ.");
    const start_date = cleanDate(data.start_date, "Ngày bắt đầu");
    const submit_date = cleanDate(data.submit_date, "Ngày nộp");
    if (start_date && submit_date && submit_date < start_date) {
      throw new ValidationError("Ngày nộp đang trước ngày bắt đầu.");
    }
    let goal_month = text("goal_month");
    if (!goal_month) goal_month = (submit_date || start_date || todayISO()).slice(0, 7);
    if (!MONTH_RE.test(goal_month)) throw new ValidationError("Tháng mục tiêu không hợp lệ.");
    let journal_url = text("journal_url", 1000);
    if (journal_url && !/^https?:\/\//i.test(journal_url)) journal_url = "https://" + journal_url;
    const finance_expr = {};
    const prevExpr = data.finance_expr && typeof data.finance_expr === "object" ? data.finance_expr : {};
    const money = (k, label) => {
      // Ô có thể là số đã tính + công thức gốc (finance_expr) hoặc chuỗi công thức người dùng gõ.
      const r = evalMoney(data[k], label);
      const expr = r.expr || (typeof data[k] === "number" && typeof prevExpr[k] === "string" ? prevExpr[k].slice(0, 300) : "");
      if (expr) finance_expr[k] = expr;
      return r.value;
    };
    const participants = (Array.isArray(data.participants) ? data.participants : [])
      .filter((p) => p && typeof p === "object")
      .map((p) => {
        const name = String(p.name ?? "").trim().slice(0, 200);
        const r = evalMoney(p.pay, `Chi trả cho ${name || "người tham gia"}`);
        const pexpr = r.expr || (typeof p.pay === "number" && typeof p.pay_expr === "string" ? p.pay_expr.slice(0, 300) : "");
        const out = { name, role: String(p.role ?? "").trim().slice(0, 100), pay: r.value };
        if (pexpr) out.pay_expr = pexpr;
        const email = String(p.email ?? "").trim().toLowerCase().slice(0, 200);
        if (email && !EMAIL_RE.test(email)) throw new ValidationError(`Email của ${name || "người tham gia"} không hợp lệ.`);
        if (email) out.email = email;
        for (const k of ["first", "corr"]) if (typeof p[k] === "boolean") out[k] = p[k]; // tác giả chính / liên hệ
        return out;
      })
      .filter((p) => p.name)
      .slice(0, 50);
    return {
      title,
      product_type: text("product_type", 200),
      journal_rank: rankOf(data.journal_rank),
      journal_name: text("journal_name", 300),
      journal_url,
      status,
      goal_month,
      start_date,
      submit_date,
      info: text("info", 5000),
      abstract: text("abstract", 10000),
      submission_fee: money("submission_fee", "Phí nộp"),
      bonus_amount: money("bonus_amount", "Thưởng mục tiêu"),
      tax_amount: money("tax_amount", "Thuế"),
      writer_pay: money("writer_pay", "Chi cho người viết"),
      finance_expr,
      participants,
      journal: cleanJournal(data.journal),
      progress: cleanProgress(data.progress),
    };
  }

  function totals(arts, target) {
    const submitted = arts.filter((a) => SUBMITTED.has(a.status)).length;
    const accepted = arts.filter((a) => ACCEPTED.has(a.status)).length;
    const sum = (f) => arts.reduce((s, a) => s + (Number(a[f]) || 0), 0);
    return {
      target,
      total: arts.length,
      writing: arts.filter((a) => NOT_SUBMITTED.has(a.status)).length,
      revising: arts.filter((a) => a.status === "sua_bai").length,
      submitted,
      accepted,
      fees: sum("submission_fee"),
      bonus: sum("bonus_amount"),
      bonus_earned: arts.filter((a) => ACCEPTED.has(a.status)).reduce((s, a) => s + (Number(a.bonus_amount) || 0), 0),
      personnel: arts.reduce((s, a) => s + personnelCost(a), 0),
      personnel_earned: arts.filter((a) => ACCEPTED.has(a.status)).reduce((s, a) => s + personnelCost(a), 0),
      tax: sum("tax_amount"),
      net: arts.reduce((s, a) => s + netAmount(a), 0),
      net_earned: arts.filter((a) => ACCEPTED.has(a.status)).reduce((s, a) => s + netAmount(a), 0),
      percent: target ? Math.round(Math.min(submitted / target, 1) * 100) : null,
    };
  }

  function sortArticles(list) {
    const key = (a) => a.submit_date || a.start_date || a.created_at || "";
    return list.sort((a, b) =>
      b.goal_month.localeCompare(a.goal_month) || key(b).localeCompare(key(a)) || b.id - a.id);
  }

  /* ---------------- Lưu trong trình duyệt ---------------- */
  class LocalStore {
    constructor(key = "paper-tracker-v1") {
      this.key = key;
      this.kind = "browser";
    }
    _load() {
      try {
        const raw = localStorage.getItem(this.key);
        const db = raw ? JSON.parse(raw) : null;
        if (db && Array.isArray(db.articles)) return db;
      } catch (e) { /* hỏng thì tạo mới */ }
      return { schema: 1, nextId: 1, articles: [], goals: {} };
    }
    _save(db) {
      localStorage.setItem(this.key, JSON.stringify(db));
    }
    async info() {
      return { storage: "browser" };
    }
    async listArticles() {
      return sortArticles(this._load().articles.map((a) => ({ ...a, participants: [...a.participants] })));
    }
    async saveArticle(data, id) {
      const clean = cleanArticle(data);
      const db = this._load();
      const now = new Date().toISOString().slice(0, 19);
      if (id) {
        const i = db.articles.findIndex((a) => a.id === id);
        if (i < 0) throw new ValidationError("Không tìm thấy bài.");
        db.articles[i] = { ...db.articles[i], ...clean, updated_at: now };
        this._save(db);
        return db.articles[i];
      }
      const row = { id: db.nextId++, ...clean, created_at: now, updated_at: now };
      db.articles.push(row);
      this._save(db);
      return row;
    }
    async deleteArticle(id) {
      const db = this._load();
      db.articles = db.articles.filter((a) => a.id !== id);
      this._save(db);
    }
    async listGoals() {
      return Object.values(this._load().goals).sort((a, b) => a.month.localeCompare(b.month));
    }
    async setGoal(month, data) {
      if (!MONTH_RE.test(month)) throw new ValidationError("Tháng không hợp lệ (dạng YYYY-MM).");
      const db = this._load();
      db.goals[month] = {
        month,
        target_count: toInt(data.target_count, "Số bài mục tiêu"),
        note: String(data.note ?? "").trim().slice(0, 500),
      };
      this._save(db);
      return db.goals[month];
    }
    async replaceAll(backup) {
      const { articles, goals } = parseBackup(backup);
      const db = { schema: 1, nextId: 1, articles: [], goals: {} };
      const now = new Date().toISOString().slice(0, 19);
      for (const a of articles) {
        db.articles.push({ id: db.nextId++, ...cleanArticle(a), created_at: a.created_at || now, updated_at: a.updated_at || now });
      }
      for (const g of goals) {
        db.goals[g.month] = { month: g.month, target_count: toInt(g.target_count, "Số bài mục tiêu"), note: String(g.note ?? "").slice(0, 500) };
      }
      this._save(db);
      return { articles: db.articles.length, goals: goals.length };
    }
  }

  /* ---------------- Lưu trên máy qua app.py ---------------- */
  class ApiStore {
    constructor(meta) {
      this.kind = "sqlite";
      this.meta = meta;
    }
    async _req(method, path, body) {
      const res = await fetch("api/" + path, {
        method,
        headers: body !== undefined ? { "Content-Type": "application/json" } : {},
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new ValidationError(out.error || `Lỗi ${res.status}`);
      return out;
    }
    async info() {
      return this.meta;
    }
    async listArticles() {
      return this._req("GET", "articles");
    }
    async saveArticle(data, id) {
      const clean = cleanArticle(data); // công thức tính ở đây, máy chủ nhận số đã tính
      return id ? this._req("PUT", `articles/${id}`, clean) : this._req("POST", "articles", clean);
    }
    async deleteArticle(id) {
      return this._req("DELETE", `articles/${id}`);
    }
    async listGoals() {
      return this._req("GET", "goals");
    }
    async setGoal(month, data) {
      return this._req("PUT", `goals/${month}`, data);
    }
    async replaceAll(backup) {
      const { articles, goals } = parseBackup(backup);
      return this._req("POST", "import", { articles: articles.map(cleanArticle), goals });
    }
  }



  /* ---------------- Mã hóa đầu-cuối (AES-256-GCM, khóa từ mật khẩu nhóm) ----------------
   * - Khóa dữ liệu (DEK) ngẫu nhiên 256 bit, chỉ tồn tại trên máy thành viên.
   * - DEK được "bọc" bằng khóa suy ra từ mật khẩu nhóm (PBKDF2-SHA256) rồi lưu ở paper_vault.
   * - Trên máy, DEK giữ dạng không xuất được (non-extractable) trong IndexedDB; đăng xuất là xóa.
   */
  const VAULT_ITERATIONS = 600000;
  const KEY_CHECK_TEXT = "paper-tracker-key-ok";
  const MIN_GROUP_PASS = 10;
  // Tạo khi cần, để trình duyệt cũ vẫn chạy được bản cá nhân.
  const te = { encode: (x) => new global.TextEncoder().encode(x) };
  const td = { decode: (x) => new global.TextDecoder().decode(x) };
  const subtle = () => {
    const c = global.crypto && global.crypto.subtle;
    if (!c) throw new ValidationError("Trình duyệt này không hỗ trợ mã hóa (cần mở bằng https).");
    return c;
  };
  function b64(bytes) {
    const u = new Uint8Array(bytes);
    let s = "";
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function unb64(str) {
    const bin = atob(str);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  const randomBytes = (n) => global.crypto.getRandomValues(new Uint8Array(n));

  async function deriveKek(pass, saltB64, iterations) {
    const base = await subtle().importKey("raw", te.encode(String(pass).normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
    return subtle().deriveKey({ name: "PBKDF2", salt: unb64(saltB64), iterations, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function seal(key, bytes, aad) {
    const iv = randomBytes(12);
    const ct = await subtle().encrypt({ name: "AES-GCM", iv, additionalData: te.encode(aad) }, key, bytes);
    return `v1.${b64(iv)}.${b64(ct)}`;
  }
  async function unseal(key, str, aad) {
    const parts = String(str || "").split(".");
    if (parts.length !== 3 || parts[0] !== "v1") throw new Error("bad payload");
    const pt = await subtle().decrypt({ name: "AES-GCM", iv: unb64(parts[1]), additionalData: te.encode(aad) }, key, unb64(parts[2]));
    return new Uint8Array(pt);
  }
  const importDek = (raw) => subtle().importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  const sealJson = async (key, obj, aad) => seal(key, te.encode(JSON.stringify(obj)), aad);
  const unsealJson = async (key, str, aad) => JSON.parse(td.decode(await unseal(key, str, aad)));

  /* Lưu khóa (CryptoKey không xuất được) trong IndexedDB của trình duyệt. */
  const keyDb = {
    _open() {
      return new Promise((resolve, reject) => {
        if (!global.indexedDB) return reject(new Error("no idb"));
        const req = global.indexedDB.open("paper-tracker", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("keys");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    },
    async _tx(mode, fn) {
      const db = await this._open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction("keys", mode);
        const req = fn(tx.objectStore("keys"));
        tx.oncomplete = () => { db.close(); resolve(req && req.result); };
        tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
      });
    },
    get(id) { return this._tx("readonly", (st) => st.get(id)).catch(() => null); },
    put(id, key) { return this._tx("readwrite", (st) => st.put(key, id)).catch(() => null); },
    clear() { return this._tx("readwrite", (st) => st.clear()).catch(() => null); },
  };

  /* ---------------- Bản thảo, revision ---------------- */
  const FILE_BUCKET = "paper-files";
  const FILE_MAX_MB = 48; // gói miễn phí Supabase: 50 MB mỗi file (đã trừ phần mã hóa)
  const FILE_KINDS = [
    ["draft", "Bản thảo"], ["submission", "Bản nộp tạp chí"], ["reviewer", "Nhận xét phản biện"],
    ["decision", "Thư quyết định của tạp chí"], ["revision", "Bản sửa"], ["response", "Thư trả lời phản biện"], ["other", "Khác"],
  ];
  const REVIEW_STATUS = { pending: "Chờ duyệt", approved: "Đã duyệt nộp", changes: "Cần sửa thêm", cancelled: "Đã rút lại" };
  const readBytes = (f) => (typeof f.arrayBuffer === "function" ? f.arrayBuffer() : new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new ValidationError("Không đọc được file trên máy."));
    r.readAsArrayBuffer(f);
  }));
  function fileSize(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + " KB";
    return (n / 1024 / 1024).toFixed(1).replace(".", ",") + " MB";
  }

  /* ---------------- Dùng chung qua Supabase ---------------- */
  const SESSION_KEY = "paper-tracker-session";
  /* Giới hạn thời gian chờ mỗi yêu cầu, để app không đứng im khi mạng hoặc Supabase chậm. */
  const timeoutSignal = (ms) => (global.AbortSignal && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);
  function oauthMessage(raw) {
    const t = String(raw || "").replace(/\+/g, " ");
    if (/access_denied|cancel/i.test(t)) return "Bạn đã hủy đăng nhập bằng Google.";
    if (/not enabled|unsupported provider/i.test(t)) return "Nhóm chưa bật đăng nhập bằng Google. Nhờ quản trị bật, hoặc đăng nhập bằng email và mật khẩu.";
    if (/signups? not allowed/i.test(t)) return "Email Google này chưa có tài khoản và nhóm đang tắt tự tạo tài khoản. Nhờ quản trị gửi lời mời trước.";
    return "Đăng nhập không thành công: " + t.slice(0, 200);
  }
  function netError(e) {
    const timeout = e && (e.name === "TimeoutError" || e.name === "AbortError");
    const err = new ValidationError(timeout
      ? "Supabase phản hồi quá chậm (quá 30 giây). Kiểm tra mạng rồi bấm Thử lại."
      : "Không kết nối được tới Supabase. Kiểm tra mạng rồi bấm Thử lại.");
    err.network = true;
    return err;
  }

  function authMessage(out, status) {
    const raw = (out && (out.error_description || out.msg || out.message || out.error)) || "";
    const map = [
      [/invalid login credentials/i, "Sai email hoặc mật khẩu."],
      [/email not confirmed/i, "Email chưa xác nhận. Mở hộp thư và bấm link xác nhận trước."],
      [/already registered|already been registered|user_already_exists/i, "Email này đã có tài khoản, hãy đăng nhập."],
      [/password should be at least|weak_password|password is too weak/i, "Mật khẩu quá ngắn hoặc quá yếu (ít nhất 8 ký tự)."],
      [/rate limit|too many|over_email_send_rate_limit/i, "Gửi quá nhiều yêu cầu, đợi một lúc rồi thử lại."],
      [/unable to validate email|invalid email|email_address_invalid/i, "Email không hợp lệ."],
      [/signups not allowed|signup is disabled/i, "Nhóm đang tắt tự tạo tài khoản. Nhờ quản trị tạo giúp."],
      [/row-level security|permission denied/i, "Bạn không có quyền làm việc này."],
      [/Không thể tự/i, raw],
      [/violates check constraint/i, "Dữ liệu không hợp lệ."],
      [/JWT expired|invalid JWT|jwt/i, "Phiên đăng nhập đã hết hạn, hãy đăng nhập lại."],
    ];
    for (const [re, msg] of map) if (re.test(raw)) return msg;
    return raw ? `Lỗi máy chủ: ${raw}` : `Lỗi ${status}`;
  }

  class CloudStore {
    constructor(cfg) {
      this.kind = "cloud";
      this.url = String(cfg.supabaseUrl).replace(/\/+$/, "");
      this.key = String(cfg.supabaseAnonKey);
      this.session = null;
      this.me = null; // dòng trong bảng members của người đang đăng nhập
      this.vault = null; // dòng paper_vault (khóa đã bọc)
      this.dek = null; // khóa dữ liệu đã mở trên máy này
      try { this.session = JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch (e) { this.session = null; }
      // Tab khác đăng nhập lại hoặc làm mới phiên: dùng phiên mới đó.
      if (global.addEventListener) global.addEventListener("storage", (ev) => {
        if (ev.key !== SESSION_KEY || !ev.newValue || !this.session) return;
        try {
          const s2 = JSON.parse(ev.newValue);
          if (s2 && s2.email === this.session.email && s2.access_token) this.session = s2;
        } catch (e) { /* bỏ qua */ }
      });
    }
    redirectUrl() {
      return location.origin + location.pathname;
    }
    _setSession(out) {
      if (!out || !out.access_token) return;
      const expiresIn = Number(out.expires_in) || 3600;
      this.session = {
        access_token: out.access_token,
        refresh_token: out.refresh_token,
        expires_at: Number(out.expires_at) || Math.floor(Date.now() / 1000) + expiresIn,
        email: (out.user && out.user.email) || (this.session && this.session.email) || "",
      };
      localStorage.setItem(SESSION_KEY, JSON.stringify(this.session));
    }
    /* Đăng xuất hẳn (bấm Đăng xuất): xóa phiên và khóa đã lưu trên máy. */
    _clearSession() {
      this.session = null;
      this.me = null;
      this.dek = null;
      localStorage.removeItem(SESSION_KEY);
      keyDb.clear();
    }
    /* Phiên của tab này hết hạn: chỉ xóa phiên trong máy nếu đó đúng là phiên này,
       để không đá văng tab khác vừa đăng nhập lại; giữ khóa nhóm đã lưu. */
    _dropSession(dead) {
      const stored = this._storedSession();
      if (stored && dead && stored.refresh_token === dead.refresh_token) localStorage.removeItem(SESSION_KEY);
      this.session = null;
      this.me = null;
      this.dek = null;
    }
    _storedSession() {
      try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch (e) { return null; }
    }
    /* Tab khác (hoặc lần làm mới trước) đã có phiên mới hơn cho cùng email thì dùng luôn. */
    _adoptStored() {
      const stored = this._storedSession();
      if (stored && stored.access_token && this.session && stored.email === this.session.email
          && stored.refresh_token !== this.session.refresh_token && stored.expires_at >= this.session.expires_at) {
        this.session = stored;
        return true;
      }
      return false;
    }
    /* Link trong email (xác nhận, đặt lại mật khẩu) trả về #access_token=... */
    async consumeRedirect() {
      const h = location.hash.replace(/^#/, "");
      const q = new URLSearchParams(location.search);
      // Đăng nhập Google bị hủy / lỗi: Supabase có thể trả lỗi ở phần ?query.
      if (q.get("error_description") || q.get("error")) {
        history.replaceState(null, "", location.pathname);
        return { error: oauthMessage(q.get("error_description") || q.get("error")) };
      }
      if (!h.includes("access_token=") && !h.includes("error")) return null;
      const p = new URLSearchParams(h);
      history.replaceState(null, "", location.pathname + location.search);
      if (p.get("error_description") || p.get("error")) return { error: oauthMessage(p.get("error_description") || p.get("error")) };
      this._setSession({
        access_token: p.get("access_token"), refresh_token: p.get("refresh_token"),
        expires_in: p.get("expires_in"), expires_at: p.get("expires_at"),
      });
      try {
        const user = await this._auth("GET", "user", undefined, true);
        this.session.email = user.email || "";
        localStorage.setItem(SESSION_KEY, JSON.stringify(this.session));
      } catch (e) { /* bỏ qua */ }
      return { type: p.get("type") || "" };
    }
    async _auth(method, path, body, withToken) {
      const headers = { apikey: this.key };
      if (body !== undefined) headers["Content-Type"] = "application/json";
      if (withToken && this.session) headers.Authorization = "Bearer " + this.session.access_token;
      let res;
      try {
        res = await fetch(`${this.url}/auth/v1/${path}`, {
          method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: timeoutSignal(30000),
        });
      } catch (e) {
        throw netError(e);
      }
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new ValidationError(authMessage(out, res.status));
      return out;
    }
    /* Đăng nhập bằng Google: Supabase đã bật Google chưa (đọc cấu hình công khai). */
    async googleEnabled() {
      try {
        const res = await fetch(`${this.url}/auth/v1/settings`, { headers: { apikey: this.key }, signal: timeoutSignal(10000) });
        const out = await res.json();
        return !!(out && out.external && out.external.google);
      } catch (e) {
        return false;
      }
    }
    googleSignInUrl() {
      return `${this.url}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(this.redirectUrl())}`;
    }
    async signIn(email, password) {
      const out = await this._auth("POST", "token?grant_type=password", { email: email.trim(), password });
      this._setSession(out);
      return this.loadMe();
    }
    async signUp(email, password) {
      const out = await this._auth("POST", "signup?redirect_to=" + encodeURIComponent(this.redirectUrl()),
        { email: email.trim(), password });
      if (out.access_token) { this._setSession(out); return { signedIn: true }; }
      return { signedIn: false };
    }
    async sendReset(email) {
      await this._auth("POST", "recover?redirect_to=" + encodeURIComponent(this.redirectUrl()), { email: email.trim() });
    }
    async setPassword(password) {
      await this._ensureFresh();
      await this._auth("PUT", "user", { password }, true);
    }
    async signOut() {
      if (this.session) await this._auth("POST", "logout", {}, true).catch(() => {});
      this._clearSession();
    }
    async _ensureFresh(force) {
      if (!this.session) throw new ValidationError("Bạn cần đăng nhập.");
      const fresh = () => this.session && this.session.expires_at - 60 > Date.now() / 1000;
      if (!force && fresh()) return;
      // Nhiều yêu cầu, nhiều tab cùng lúc chỉ làm mới phiên một lần: refresh token dùng lại sẽ bị
      // Supabase thu hồi cả phiên (đó là lý do app hay tự đăng xuất trước đây).
      if (this._refreshing) return this._refreshing;
      const run = async () => {
        if (this._adoptStored() && fresh()) return;
        const dead = this.session;
        const used = dead.refresh_token;
        try {
          const out = await this._auth("POST", "token?grant_type=refresh_token", { refresh_token: used });
          this._setSession(out);
        } catch (e) {
          if (e && e.network) throw e; // mạng chập chờn: giữ phiên, lần sau thử lại
          if (this._adoptStored() && fresh()) return; // tab khác vừa làm mới xong
          this._dropSession(dead);
          throw new ValidationError("Phiên đăng nhập đã hết hạn, hãy đăng nhập lại.");
        }
      };
      const locks = global.navigator && global.navigator.locks;
      this._refreshing = (locks && locks.request ? locks.request("paper-tracker-refresh", run) : run())
        .finally(() => { this._refreshing = null; });
      return this._refreshing;
    }
    async _rest(method, path, body, prefer, retried, attempt = 0) {
      await this._ensureFresh();
      const headers = { apikey: this.key, Authorization: "Bearer " + this.session.access_token };
      if (body !== undefined) headers["Content-Type"] = "application/json";
      if (prefer) headers.Prefer = prefer;
      let res;
      try {
        res = await fetch(`${this.url}/rest/v1/${path}`, {
          method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: timeoutSignal(30000),
        });
      } catch (e) {
        // Đọc dữ liệu thì tự thử lại khi mạng chập chờn; ghi thì báo để người dùng bấm lại.
        if (method === "GET" && attempt < 2) {
          await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
          return this._rest(method, path, body, prefer, retried, attempt + 1);
        }
        throw netError(e);
      }
      if (res.status >= 500 && method === "GET" && attempt < 2) {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        return this._rest(method, path, body, prefer, retried, attempt + 1);
      }
      if (res.status === 401 && !retried) {
        await this._ensureFresh(true);
        return this._rest(method, path, body, prefer, true);
      }
      const text = await res.text();
      const out = text ? JSON.parse(text) : null;
      if (!res.ok) throw new ValidationError(authMessage(out, res.status));
      return out;
    }
    async loadMe() {
      if (!this.session) return null;
      const email = (this.session.email || "").toLowerCase();
      const rows = await this._rest("GET", "members?select=*&email=eq." + encodeURIComponent(email));
      this.me = rows && rows[0] ? rows[0] : null;
      return this.me;
    }
    async info() {
      return { storage: "cloud", email: this.session && this.session.email, role: this.me && this.me.role };
    }
    /* ---- mật khẩu nhóm ---- */
    _keyId() {
      return `${this.url}|${this.vault ? this.vault.salt : ""}`;
    }
    async loadVault() {
      const rows = await this._rest("GET", "paper_vault?select=*&id=eq.1");
      this.vault = rows && rows[0] ? rows[0] : null;
      return this.vault;
    }
    /* Mở khóa bằng khóa đã lưu trên máy (nếu còn đúng với nhóm hiện tại). */
    async tryCachedKey() {
      if (!this.vault) return false;
      const key = await keyDb.get(this._keyId());
      if (!key) return false;
      try {
        const txt = td.decode(await unseal(key, this.vault.key_check, "pt1:check"));
        if (txt !== KEY_CHECK_TEXT) return false;
        this.dek = key;
        return true;
      } catch (e) {
        return false;
      }
    }
    async _unwrapRaw(pass) {
      const kek = await deriveKek(pass, this.vault.salt, this.vault.iterations);
      try {
        return await unseal(kek, this.vault.wrapped_key, "pt1:vault");
      } catch (e) {
        throw new ValidationError("Mật khẩu nhóm không đúng.");
      }
    }
    async unlock(pass) {
      await this.loadVault();
      if (!this.vault) throw new ValidationError("Nhóm chưa có mật khẩu nhóm.");
      const raw = await this._unwrapRaw(pass);
      this.dek = await importDek(raw);
      raw.fill(0);
      await keyDb.put(this._keyId(), this.dek);
    }
    async createVault(pass) {
      if (String(pass).length < MIN_GROUP_PASS) throw new ValidationError(`Mật khẩu nhóm cần ít nhất ${MIN_GROUP_PASS} ký tự.`);
      await this.loadVault();
      if (this.vault) throw new ValidationError("Nhóm đã có mật khẩu nhóm. Hãy nhập mật khẩu đó.");
      const raw = randomBytes(32);
      const salt = b64(randomBytes(16));
      const kek = await deriveKek(pass, salt, VAULT_ITERATIONS);
      const dek = await importDek(raw);
      const row = {
        id: 1, salt, iterations: VAULT_ITERATIONS,
        wrapped_key: await seal(kek, raw, "pt1:vault"),
        key_check: await seal(dek, te.encode(KEY_CHECK_TEXT), "pt1:check"),
      };
      raw.fill(0);
      const out = await this._rest("POST", "paper_vault", row, "return=representation");
      this.vault = out[0];
      this.dek = dek;
      await keyDb.put(this._keyId(), dek);
    }
    /* Đổi mật khẩu nhóm: bọc lại cùng khóa dữ liệu, không phải mã hóa lại dữ liệu. */
    async changeGroupPassword(oldPass, newPass) {
      if (String(newPass).length < MIN_GROUP_PASS) throw new ValidationError(`Mật khẩu nhóm cần ít nhất ${MIN_GROUP_PASS} ký tự.`);
      await this.loadVault();
      const raw = await this._unwrapRaw(oldPass);
      const salt = b64(randomBytes(16));
      const kek = await deriveKek(newPass, salt, VAULT_ITERATIONS);
      const patch = { salt, iterations: VAULT_ITERATIONS, wrapped_key: await seal(kek, raw, "pt1:vault") };
      raw.fill(0);
      const out = await this._rest("PATCH", "paper_vault?id=eq.1", patch, "return=representation");
      if (!out || !out.length) throw new ValidationError("Chỉ quản trị đổi được mật khẩu nhóm.");
      this.vault = out[0];
      await keyDb.clear();
      await keyDb.put(this._keyId(), this.dek);
    }
    _needKey() {
      if (!this.dek) throw new ValidationError("Cần nhập mật khẩu nhóm trước.");
      return this.dek;
    }
    /* Quyền: admin (toàn quyền), boss (quản lý như admin, không xem chi nhân sự / nhận ròng), member. */
    get isManager() {
      return !!(this.me && (this.me.role === "admin" || this.me.role === "boss"));
    }
    get isFullAdmin() {
      return !!(this.me && this.me.role === "admin");
    }
    get isAdmin() {
      return this.isManager;
    }
    /* Tách bài thành 3 phần: phần chung (người được giao), phí / thưởng / thuế (admin, boss),
       chi trả từng người (chỉ admin). */
    _split(clean) {
      const pub = { ...clean, participants: clean.participants.map((p) => authorKeep(p, p.email ? { name: p.name, role: p.role, email: p.email } : { name: p.name, role: p.role })) };
      for (const [k] of FIN_FIELDS) delete pub[k];
      delete pub.finance_expr;
      delete pub.writer_pay;
      const fexpr = { ...(clean.finance_expr || {}) };
      const writerExpr = fexpr.writer_pay || "";
      delete fexpr.writer_pay;
      const fin = {
        submission_fee: clean.submission_fee, bonus_amount: clean.bonus_amount, tax_amount: clean.tax_amount,
        finance_expr: fexpr,
      };
      const staff = {
        pays: clean.participants.filter((p) => p.pay || p.pay_expr).map((p) => ({ name: p.name, pay: p.pay, pay_expr: p.pay_expr || "" })),
        writer_pay: clean.writer_pay || 0, writer_pay_expr: writerExpr,
      };
      return { pub, fin, staff };
    }
    _merge(a, fin, staff) {
      if (fin) {
        for (const [k] of FIN_FIELDS) a[k] = Number(fin[k]) || 0;
        a.finance_expr = fin.finance_expr && typeof fin.finance_expr === "object" ? fin.finance_expr : {};
      } else {
        a.finance_hidden = !this.isManager;
      }
      // Chi cho người viết: chỉ admin (nằm cùng phần chi trả từng người).
      delete a.writer_pay;
      if (this.isFullAdmin && staff) {
        a.writer_pay = Number(staff.writer_pay) || 0;
        if (staff.writer_pay_expr) a.finance_expr = { ...(a.finance_expr || {}), writer_pay: staff.writer_pay_expr };
      }
      // Bản trước để chi trả chung với phí; chỉ admin mới dùng phần đó.
      const pays = this.isFullAdmin ? (staff && Array.isArray(staff.pays) ? staff.pays : fin && Array.isArray(fin.pays) ? fin.pays : []) : [];
      const used = new Set();
      a.participants = a.participants.map((p) => {
        const base = authorKeep(p, { name: p.name, role: p.role, ...(p.email ? { email: p.email } : {}) });
        const i = pays.findIndex((x, j) => !used.has(j) && x.name === p.name);
        if (i < 0) return base;
        used.add(i);
        return { ...base, pay: Number(pays[i].pay) || 0, pay_expr: pays[i].pay_expr || "" };
      });
      return a;
    }
    async _openArticle(r, fin, staff) {
      const data = await unsealJson(this._needKey(), r.payload, "pt1:article");
      const a = {
        ...data,
        participants: Array.isArray(data.participants) ? data.participants : [],
        id: r.id, created_by: r.created_by, updated_by: r.updated_by, created_at: r.created_at, updated_at: r.updated_at,
        assignees: Array.isArray(r.assignees) ? r.assignees : [],
      };
      // Bài lưu từ trước khi tách tài chính: số tiền còn nằm trong phần chung.
      a._legacyFinance = FIN_FIELDS.some(([k]) => Number(data[k])) || a.participants.some((p) => p.pay);
      if (!fin && !staff && a._legacyFinance && this.isFullAdmin) return a;
      if (!this.isManager) {
        for (const [k] of FIN_FIELDS) delete a[k];
        delete a.finance_expr;
      } else if (!fin && a._legacyFinance) {
        fin = { submission_fee: data.submission_fee, bonus_amount: data.bonus_amount, tax_amount: data.tax_amount, finance_expr: data.finance_expr };
      }
      return this._merge(a, fin, staff);
    }
    async _finRows(ids, table, aad) {
      if (!ids.length) return {};
      const rows = await this._rest("GET", table + "?select=*");
      const out = {};
      for (const r of rows) {
        try { out[r.article_id] = await unsealJson(this._needKey(), r.payload, aad + r.article_id); } catch (e) { /* bỏ qua */ }
      }
      return out;
    }
    async _writeFinance(id, fin) {
      const payload = await sealJson(this._needKey(), fin, "pt1:finance:" + id);
      await this._rest("POST", "paper_finance?on_conflict=article_id", { article_id: id, payload }, "resolution=merge-duplicates,return=minimal");
    }
    async _writeStaff(id, staff) {
      const payload = await sealJson(this._needKey(), staff, "pt1:staffpay:" + id);
      await this._rest("POST", "paper_staffpay?on_conflict=article_id", { article_id: id, payload }, "resolution=merge-duplicates,return=minimal");
    }
    /* Email những người được giao bài: email ghi ở người tham gia, người tham gia trùng tên thành viên,
       và người phụ trách. Máy chủ dùng danh sách này để thành viên thường chỉ thấy bài của mình. */
    assigneesFor(a) {
      const out = new Set();
      const byName = new Map();
      for (const m of this.memberCache || []) if (m.name) byName.set(normName(m.name), m.email);
      for (const p of a.participants || []) {
        if (p.email) out.add(String(p.email).toLowerCase());
        else if (byName.has(normName(p.name))) out.add(byName.get(normName(p.name)));
      }
      const prog = a.progress || {};
      if (prog.owner_email) out.add(String(prog.owner_email).toLowerCase());
      else if (prog.owner_name && byName.has(normName(prog.owner_name))) out.add(byName.get(normName(prog.owner_name)));
      return [...out].filter((e) => EMAIL_RE.test(e)).sort();
    }

    /* ---- dữ liệu (mã hóa trước khi gửi, giải mã sau khi nhận) ---- */
    async listArticles() {
      this._needKey();
      const rows = await this._rest("GET", "paper_articles?select=*&order=id.desc");
      let fins = {}, staffs = {};
      this.financeError = "";
      const ids = rows.map((r) => r.id);
      try {
        if (this.isManager) fins = await this._finRows(ids, "paper_finance", "pt1:finance:");
        if (this.isFullAdmin) staffs = await this._finRows(ids, "paper_staffpay", "pt1:staffpay:");
      } catch (e) { this.financeError = e.message; }
      const out = [];
      this.unreadable = 0;
      for (const r of rows) {
        try {
          const a = await this._openArticle(r, fins[r.id], staffs[r.id]);
          if (this.isFullAdmin && !this.financeError) await this._upgradeRow(r, a, fins[r.id], staffs[r.id]);
          if (this.isManager && this.memberCache) {
            const want = this.assigneesFor(a);
            if (want.join(",") !== [...(r.assignees || [])].sort().join(",")) {
              try {
                await this._rest("PATCH", `paper_articles?id=eq.${r.id}`, { assignees: want }, "return=minimal");
                a.assignees = want;
              } catch (e) { /* để lần sau */ }
            }
          }
          delete a._legacyFinance;
          out.push(a);
        } catch (e) { this.unreadable++; }
      }
      return sortArticles(out);
    }
    /* Admin mở dữ liệu cũ: chuyển tiền ra khỏi phần chung, chuyển chi trả ra khỏi phần boss xem được. */
    async _upgradeRow(r, a, fin, staff) {
      try {
        if (a._legacyFinance && !fin && !staff) {
          const parts = this._split(cleanArticle(a));
          await this._writeFinance(r.id, parts.fin);
          await this._writeStaff(r.id, parts.staff);
          await this._rest("PATCH", `paper_articles?id=eq.${r.id}`, { payload: await sealJson(this._needKey(), parts.pub, "pt1:article") }, "return=minimal");
        } else if (fin && Array.isArray(fin.pays)) {
          if (!staff) await this._writeStaff(r.id, { pays: fin.pays });
          const rest = { ...fin };
          delete rest.pays;
          await this._writeFinance(r.id, rest);
        }
      } catch (e) { /* để lần sau */ }
    }
    async saveArticle(data, id) {
      const clean = cleanArticle(data);
      const { pub, fin, staff } = this._split(clean);
      const body = { payload: await sealJson(this._needKey(), pub, "pt1:article") };
      if (this.isManager) body.assignees = this.assigneesFor(clean);
      else if (!id) throw new ValidationError("Chỉ quản trị thêm được bài mới.");
      const rows = id
        ? await this._rest("PATCH", `paper_articles?id=eq.${Number(id)}`, body, "return=representation")
        : await this._rest("POST", "paper_articles", body, "return=representation");
      if (!rows || !rows.length) throw new ValidationError("Không lưu được (bài đã bị xóa hoặc bạn không được giao bài này).");
      // Ai không xem được phần tiền thì không gửi phần đó (máy chủ cũng chặn), nên không xóa được số của người khác.
      if (this.isManager) await this._writeFinance(rows[0].id, fin);
      if (this.isFullAdmin) await this._writeStaff(rows[0].id, staff);
      return this._openArticle(rows[0], this.isManager ? fin : null, this.isFullAdmin ? staff : null);
    }
    async deleteArticle(id) {
      await this._rest("DELETE", `paper_articles?id=eq.${Number(id)}`);
    }
    async listGoals() {
      const key = this._needKey();
      const rows = await this._rest("GET", "paper_goals?select=*&order=month");
      const out = [];
      for (const r of rows) {
        try {
          const g = await unsealJson(key, r.payload, "pt1:goal:" + r.month);
          out.push({ month: r.month, target_count: toInt(g.target_count, "Số bài"), note: String(g.note || "") });
        } catch (e) { /* bỏ qua dòng không giải mã được */ }
      }
      return out;
    }
    async _goalRow(g) {
      const target_count = toInt(g.target_count, "Số bài mục tiêu");
      const note = String(g.note ?? "").trim().slice(0, 500);
      return { month: g.month, payload: await sealJson(this._needKey(), { target_count, note }, "pt1:goal:" + g.month) };
    }
    async setGoal(month, data) {
      if (!MONTH_RE.test(month)) throw new ValidationError("Tháng không hợp lệ (dạng YYYY-MM).");
      const row = await this._goalRow({ month, ...data });
      await this._rest("POST", "paper_goals?on_conflict=month", row, "resolution=merge-duplicates,return=minimal");
      return { month, target_count: toInt(data.target_count, "Số bài mục tiêu"), note: String(data.note ?? "").trim().slice(0, 500) };
    }
    /* Dữ liệu dùng chung: khôi phục = THÊM bài từ tệp vào, không xóa dữ liệu của nhóm. */
    async replaceAll(backup) {
      const { articles, goals } = parseBackup(backup);
      const key = this._needKey();
      const cleaned = articles.map(cleanArticle);
      const rows = [];
      if (!this.isManager) throw new ValidationError("Chỉ quản trị khôi phục được dữ liệu.");
      for (const c of cleaned) rows.push({ payload: await sealJson(key, this._split(c).pub, "pt1:article"), assignees: this.assigneesFor(c) });
      if (rows.length) {
        const made = await this._rest("POST", "paper_articles", rows, "return=representation");
        for (let i = 0; i < made.length && i < cleaned.length; i++) {
          const parts = this._split(cleaned[i]);
          await this._writeFinance(made[i].id, parts.fin);
          if (this.isFullAdmin) await this._writeStaff(made[i].id, parts.staff);
        }
      }
      const goalRows = [];
      for (const g of goals) goalRows.push(await this._goalRow(g));
      if (goalRows.length) await this._rest("POST", "paper_goals?on_conflict=month", goalRows, "resolution=merge-duplicates,return=minimal");
      return { articles: rows.length, goals: goalRows.length };
    }
    async listMembers() {
      this.memberCache = await this._rest("GET", "members?select=*&order=role.asc,email.asc");
      return this.memberCache;
    }
    async addMember(email, name, role) {
      const e = String(email || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new ValidationError("Email không hợp lệ.");
      const row = { email: e, name: String(name || "").trim().slice(0, 200), role: ROLES.includes(role) ? role : "member" };
      return this._rest("POST", "members?on_conflict=email", row, "resolution=merge-duplicates,return=representation");
    }
    async setMemberRole(email, role) {
      const out = await this._rest("PATCH", "members?email=eq." + encodeURIComponent(String(email).toLowerCase()),
        { role: ROLES.includes(role) ? role : "member" }, "return=representation");
      if (!out || !out.length) throw new ValidationError("Không đổi được quyền.");
      return out[0];
    }
    async setMemberName(email, name) {
      await this._rest("PATCH", "members?email=eq." + encodeURIComponent(String(email).toLowerCase()),
        { name: String(name || "").trim().slice(0, 200) }, "return=minimal");
    }
    /* Ai đã tham gia. Trả null nếu Supabase chưa có hàm member_status (chạy setup.sql bản cũ). */
    async memberStatus() {
      try {
        const rows = await this._rest("POST", "rpc/member_status", {});
        return Object.fromEntries((rows || []).map((r) => [r.email, r]));
      } catch (e) {
        return null;
      }
    }
    /* Gửi email mời: link đăng nhập một lần, tự tạo tài khoản nếu chưa có. */
    async inviteMember(email) {
      const e = String(email || "").trim().toLowerCase();
      await this._auth("POST", "otp?redirect_to=" + encodeURIComponent(this.redirectUrl()), { email: e, create_user: true });
    }
    /* ---- lời nhắc trong app ---- */
    async sendReminder(toEmail, data) {
      const to = String(toEmail || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new ValidationError("Cần email người phụ trách để nhắc trong app.");
      const payload = await sealJson(this._needKey(), {
        article_id: Number(data.article_id) || null, title: String(data.title || "").slice(0, 500),
        label: String(data.label || "").slice(0, 200), date: DATE_RE.test(String(data.date)) ? data.date : "",
        message: String(data.message || "").slice(0, 3000),
      }, "pt1:reminder:" + to);
      await this._rest("POST", "paper_reminders", { to_email: to, payload }, "return=minimal");
    }
    /* Gửi email qua hàm send-reminder trên Supabase (quản trị). messages: [{to, name, subject, text}] */
    /* Tab Ngày đẹp: chat với Gemini qua hàm ask-gemini trên Supabase (khóa Gemini nằm ở đó).
     * opts.onText(đoạn chữ) nhận câu trả lời chạy dần; opts.signal để dừng. Trả về { text, model }. */
    async askGemini(payload, opts = {}) {
      await this._ensureFresh();
      let res;
      try {
        res = await fetch(`${this.url}/functions/v1/ask-gemini`, {
          method: "POST", signal: opts.signal,
          headers: { apikey: this.key, Authorization: "Bearer " + this.session.access_token, "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      } catch (e) {
        if (e && e.name === "AbortError") throw e;
        throw new ValidationError("Không gọi được hàm ask-gemini. Kiểm tra hàm đã Deploy với đúng tên ask-gemini, và secret ALLOWED_ORIGINS có " + location.origin + ".");
      }
      if (res.status === 404) throw new ValidationError("Chưa có hàm ask-gemini trên Supabase (tên hàm phải đúng là ask-gemini, xem README mục Ngày đẹp nộp bài).");
      const type = res.headers.get("content-type") || "";
      if (!res.ok || !/event-stream/.test(type) || !res.body || !res.body.getReader) {
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new ValidationError(out.error || out.message || `Hỏi Gemini lỗi ${res.status}`);
        if (out.text && opts.onText) opts.onText(String(out.text));
        return out; // { text, model } hoặc { ok, model, ms } khi kiểm tra kết nối
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "", text = "", model = "", err = "";
      const take = (chunk) => {
        for (const line of chunk.split(/\r?\n/)) {
          if (!line.startsWith("data:")) continue;
          let o;
          try { o = JSON.parse(line.slice(5).trim()); } catch (e) { continue; }
          if (o.t) { text += o.t; if (opts.onText) opts.onText(o.t); }
          if (o.error) err = o.error;
          if (o.done) model = o.model || model;
        }
      };
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const cut = buf.lastIndexOf("\n\n");
        if (cut >= 0) { take(buf.slice(0, cut)); buf = buf.slice(cut + 2); }
      }
      take(buf + dec.decode());
      if (err && !text) throw new ValidationError(err);
      return { text, model, warning: err };
    }
    async sendEmails(messages) {
      await this._ensureFresh();
      let res;
      try {
        res = await fetch(`${this.url}/functions/v1/send-reminder`, {
          method: "POST",
          headers: { apikey: this.key, Authorization: "Bearer " + this.session.access_token, "Content-Type": "application/json" },
          body: JSON.stringify({ messages }),
        });
      } catch (e) {
        throw new ValidationError("Không gọi được hàm gửi mail. Kiểm tra đã cài hàm send-reminder và ALLOWED_ORIGINS trên Supabase.");
      }
      const out = await res.json().catch(() => ({}));
      if (res.status === 404) throw new ValidationError("Chưa cài hàm gửi mail send-reminder trên Supabase (xem README, mục Gửi email nhắc việc).");
      if (!res.ok && !(out && out.results)) throw new ValidationError(out.error || out.message || `Gửi mail lỗi ${res.status}`);
      return out; // { sent, results: [{to, ok, error}] }
    }
    async listMyReminders() {
      if (!this.session || !this.dek) return [];
      const me = (this.session.email || "").toLowerCase();
      let rows;
      try {
        rows = await this._rest("GET", "paper_reminders?select=*&seen_at=is.null&order=created_at.desc&to_email=eq." + encodeURIComponent(me));
      } catch (e) {
        return []; // Supabase chưa có bảng paper_reminders
      }
      const out = [];
      for (const r of rows || []) {
        try { out.push({ id: r.id, created_by: r.created_by, created_at: r.created_at, ...(await unsealJson(this.dek, r.payload, "pt1:reminder:" + r.to_email)) }); } catch (e) { /* bỏ qua */ }
      }
      return out;
    }
    async markReminderSeen(id) {
      await this._rest("PATCH", `paper_reminders?id=eq.${Number(id)}`, { seen_at: new Date().toISOString() }, "return=minimal");
    }
    async removeMember(email) {
      await this._rest("DELETE", "members?email=eq." + encodeURIComponent(String(email).toLowerCase()));
    }

    /* ---- bản thảo, revision (file mã hóa trong kho paper-files) ---- */
    _filesErr(e) {
      if (/does not exist|PGRST205|could not find the table|schema cache/i.test(String(e && e.message))) {
        return new ValidationError("Supabase chưa có phần bản thảo. Quản trị chạy lại supabase/setup.sql (bản mới) rồi thử lại.");
      }
      return e;
    }
    async _storage(method, path, body) {
      await this._ensureFresh();
      const headers = { apikey: this.key, Authorization: "Bearer " + this.session.access_token };
      if (body !== undefined) { headers["Content-Type"] = "application/octet-stream"; headers["x-upsert"] = "false"; }
      let res;
      try {
        res = await fetch(`${this.url}/storage/v1/object/${method === "GET" ? "authenticated/" : ""}${FILE_BUCKET}/${path}`, { method, headers, body });
      } catch (e) {
        throw new ValidationError("Không kết nối được kho file trên Supabase. Kiểm tra mạng rồi thử lại.");
      }
      if (!res.ok) {
        const out = await res.json().catch(() => ({}));
        const raw = String(out.message || out.error || "");
        if (res.status === 413 || /too large|exceeded the maximum/i.test(raw)) throw new ValidationError(`File quá lớn. Mỗi file tối đa ${FILE_MAX_MB} MB.`);
        if (/bucket not found/i.test(raw)) throw new ValidationError("Supabase chưa có kho file paper-files. Quản trị chạy lại supabase/setup.sql (bản mới).");
        if (res.status === 403 || /row-level security|unauthorized/i.test(raw)) throw new ValidationError("Bạn không có quyền với file của bài này.");
        if (res.status === 404 || /not found/i.test(raw)) throw new ValidationError("Không tìm thấy file trong kho.");
        throw new ValidationError(raw ? `Lỗi kho file: ${raw}` : `Lỗi kho file ${res.status}`);
      }
      return res;
    }
    async _openFile(r) {
      let meta = {};
      try { meta = await unsealJson(this._needKey(), r.payload, "pt1:file:" + r.id); } catch (e) { meta = { name: "(không giải mã được)" }; }
      return {
        id: r.id, article_id: r.article_id, round: r.round, kind: r.kind, version: r.version, size: r.size,
        uploaded_by: r.uploaded_by, created_at: r.created_at,
        name: String(meta.name || "file"), mime: String(meta.mime || ""), note: String(meta.note || ""),
      };
    }
    async listFiles(articleId) {
      let rows;
      try { rows = await this._rest("GET", `paper_files?select=*&article_id=eq.${Number(articleId)}&order=version.desc`); } catch (e) { throw this._filesErr(e); }
      return Promise.all((rows || []).map((r) => this._openFile(r)));
    }
    async uploadFile(articleId, file, opts = {}) {
      const key = this._needKey();
      if (!file || !file.name) throw new ValidationError("Chọn file cần tải lên.");
      if (file.size > FILE_MAX_MB * 1024 * 1024) throw new ValidationError(`File quá lớn (${fileSize(file.size)}). Mỗi file tối đa ${FILE_MAX_MB} MB. File lớn hơn có thể để trên Google Drive và dán link vào ghi chú.`);
      const kind = FILE_KINDS.some(([k]) => k === opts.kind) ? opts.kind : "other";
      const round = Math.max(0, Math.min(20, Number(opts.round) || 0));
      const id = global.crypto.randomUUID();
      const iv = randomBytes(12);
      const ct = await subtle().encrypt({ name: "AES-GCM", iv, additionalData: te.encode("pt1:filedata:" + id) }, key, await readBytes(file));
      const blob = new Uint8Array(12 + ct.byteLength);
      blob.set(iv, 0); blob.set(new Uint8Array(ct), 12);
      const payload = await sealJson(key, {
        name: String(file.name).slice(0, 300), mime: String(file.type || "").slice(0, 200), note: String(opts.note || "").trim().slice(0, 1000),
      }, "pt1:file:" + id);
      await this._storage("POST", `${Number(articleId)}/${id}`, blob);
      let rows;
      try {
        rows = await this._rest("POST", "paper_files", { id, article_id: Number(articleId), round, kind, size: file.size, payload }, "return=representation");
      } catch (e) {
        throw this._filesErr(e);
      }
      return this._openFile(rows[0]);
    }
    async downloadFile(f) {
      const res = await this._storage("GET", `${Number(f.article_id)}/${f.id}`);
      const buf = new Uint8Array(await res.arrayBuffer());
      let pt;
      try {
        pt = await subtle().decrypt({ name: "AES-GCM", iv: buf.subarray(0, 12), additionalData: te.encode("pt1:filedata:" + f.id) }, this._needKey(), buf.subarray(12));
      } catch (e) {
        throw new ValidationError("Không giải mã được file này (file hỏng hoặc khác mật khẩu nhóm).");
      }
      return new Blob([pt], { type: f.mime || "application/octet-stream" });
    }
    async deleteFile(f) {
      if (!this.isFullAdmin) throw new ValidationError("Chỉ Quản trị xóa được file.");
      await this._storage("DELETE", `${Number(f.article_id)}/${f.id}`).catch((e) => { if (!/Không tìm thấy/.test(e.message)) throw e; });
      await this._rest("DELETE", `paper_files?id=eq.${f.id}`);
    }
    async _openReview(r) {
      const key = this._needKey();
      let req = {}, dec = {};
      try { req = await unsealJson(key, r.request_payload, "pt1:review:req:" + r.article_id); } catch (e) { req = {}; }
      if (r.decision_payload) { try { dec = await unsealJson(key, r.decision_payload, "pt1:review:dec:" + r.id); } catch (e) { dec = {}; } }
      return {
        id: r.id, article_id: r.article_id, round: r.round, file_ids: r.file_ids || [], status: r.status,
        requested_by: r.requested_by, requested_at: r.requested_at, decided_by: r.decided_by || "", decided_at: r.decided_at || "",
        message: String(req.message || ""), files: Array.isArray(req.files) ? req.files : [], title: String(req.title || ""),
        comment: String(dec.comment || ""),
      };
    }
    async listReviews() {
      if (!this.dek) return [];
      let rows;
      try { rows = await this._rest("GET", "paper_reviews?select=*&order=requested_at.desc"); } catch (e) { return []; }
      return Promise.all((rows || []).map((r) => this._openReview(r)));
    }
    async requestReview(articleId, data) {
      const files = (data.files || []).slice(0, 20);
      if (!files.length) throw new ValidationError("Tick ít nhất một file để gửi duyệt.");
      const request_payload = await sealJson(this._needKey(), {
        title: String(data.title || "").slice(0, 500), message: String(data.message || "").trim().slice(0, 3000),
        files: files.map((f) => ({ id: f.id, version: f.version, name: String(f.name).slice(0, 300), kind: f.kind })),
      }, "pt1:review:req:" + Number(articleId));
      let rows;
      try {
        rows = await this._rest("POST", "paper_reviews", {
          article_id: Number(articleId), round: Math.max(0, Math.min(20, Number(data.round) || 0)), file_ids: files.map((f) => f.id), request_payload,
        }, "return=representation");
      } catch (e) { throw this._filesErr(e); }
      return this._openReview(rows[0]);
    }
    async decideReview(review, status, comment) {
      if (!["approved", "changes", "cancelled"].includes(status)) throw new ValidationError("Quyết định không hợp lệ.");
      const body = { status };
      if (status !== "cancelled") {
        body.decision_payload = await sealJson(this._needKey(), { comment: String(comment || "").trim().slice(0, 3000) }, "pt1:review:dec:" + review.id);
      }
      const rows = await this._rest("PATCH", `paper_reviews?id=eq.${Number(review.id)}`, body, "return=representation");
      if (!rows || !rows.length) throw new ValidationError("Không cập nhật được yêu cầu duyệt (có thể đã có người duyệt trước).");
      return this._openReview(rows[0]);
    }
  }

  /* Khóa bí mật (service_role / sb_secret_) bỏ qua phân quyền: không bao giờ được để trên web. */
  function isSecretKey(key) {
    const k = String(key || "");
    if (k.startsWith("sb_secret_")) return true;
    const parts = k.split(".");
    if (parts.length !== 3) return false;
    try {
      const json = atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"));
      return JSON.parse(json).role === "service_role";
    } catch (e) { return false; }
  }

  function parseBackup(backup) {
    if (!backup || typeof backup !== "object" || !Array.isArray(backup.articles)) {
      throw new ValidationError("Tệp sao lưu không đúng định dạng.");
    }
    const goals = Array.isArray(backup.goals) ? backup.goals : [];
    for (const g of goals) {
      if (!g || !MONTH_RE.test(String(g.month))) throw new ValidationError("Tệp sao lưu có tháng mục tiêu sai.");
    }
    return { articles: backup.articles, goals };
  }

  /* Thứ tự chọn nơi lưu: app.py (SQLite) → Supabase nếu config.js có khóa → trình duyệt. */
  async function openStore() {
    if (location.protocol === "http:" || location.protocol === "https:") {
      try {
        const res = await fetch("api/meta", { cache: "no-store" });
        if (res.ok) {
          const meta = await res.json();
          if (meta && meta.storage === "sqlite") return new ApiStore(meta);
        }
      } catch (e) { /* không có máy chủ -> bản web */ }
    }
    const cfg = global.PAPER_CONFIG || {};
    if (cfg.supabaseUrl && cfg.supabaseAnonKey) return new CloudStore(cfg);
    return new LocalStore();
  }

  global.PaperStore = {
    STATUSES, SUBMITTED, NOT_SUBMITTED, ACCEPTED, MONTH_RE, ValidationError,
    PROGRESS_DATES, REVISION_KINDS, cleanProgress, suggestStatus, openDeadlines, daysBetween, reminderSuggestions,
    RANKS, RANK_LABEL, rankShown, authorFlags, roleIsFirst, roleIsCorr, FILE_KINDS, FILE_MAX_MB, REVIEW_STATUS, fileSize,
    cleanArticle, cleanJournal, normIssn, totals, toInt, evalMoney, isFormula, personnelCost, netAmount, todayISO, openStore, LocalStore, ApiStore, CloudStore, isSecretKey, MIN_GROUP_PASS,
  };
})(typeof window !== "undefined" ? window : globalThis);
