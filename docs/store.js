/* Lớp dữ liệu: cùng một giao diện cho 2 nơi lưu.
 * - ApiStore: khi chạy bằng app.py trên máy -> lưu vào tệp SQLite (data/papers.db).
 * - LocalStore: khi mở trên GitHub Pages / web -> lưu trong trình duyệt (localStorage).
 */
(function (global) {
  "use strict";

  const STATUSES = [
    ["dang_viet", "Đang viết"],
    ["da_nop", "Đã nộp"],
    ["phan_bien", "Đang phản biện"],
    ["sua_bai", "Sửa bài"],
    ["chap_nhan", "Được chấp nhận"],
    ["da_dang", "Đã đăng"],
    ["tu_choi", "Bị từ chối"],
  ];
  const STATUS_KEYS = new Set(STATUSES.map((s) => s[0]));
  const SUBMITTED = new Set([...STATUS_KEYS].filter((k) => k !== "dang_viet"));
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
    const participants = (Array.isArray(data.participants) ? data.participants : [])
      .filter((p) => p && typeof p === "object")
      .map((p) => ({ name: String(p.name ?? "").trim().slice(0, 200), role: String(p.role ?? "").trim().slice(0, 100) }))
      .filter((p) => p.name)
      .slice(0, 50);
    return {
      title,
      product_type: text("product_type", 200),
      journal_name: text("journal_name", 300),
      journal_url,
      status,
      goal_month,
      start_date,
      submit_date,
      info: text("info", 5000),
      submission_fee: toInt(data.submission_fee, "Phí nộp"),
      bonus_amount: toInt(data.bonus_amount, "Tiền thưởng"),
      participants,
    };
  }

  function totals(arts, target) {
    const submitted = arts.filter((a) => SUBMITTED.has(a.status)).length;
    const accepted = arts.filter((a) => ACCEPTED.has(a.status)).length;
    const sum = (f) => arts.reduce((s, a) => s + (Number(a[f]) || 0), 0);
    return {
      target,
      total: arts.length,
      writing: arts.filter((a) => a.status === "dang_viet").length,
      submitted,
      accepted,
      fees: sum("submission_fee"),
      bonus: sum("bonus_amount"),
      bonus_earned: arts.filter((a) => ACCEPTED.has(a.status)).reduce((s, a) => s + a.bonus_amount, 0),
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
      cleanArticle(data); // báo lỗi ngay, giống bản web
      return id ? this._req("PUT", `articles/${id}`, data) : this._req("POST", "articles", data);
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
      articles.forEach(cleanArticle);
      return this._req("POST", "import", { articles, goals });
    }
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

  /* Nếu trang được app.py phục vụ thì dùng SQLite, ngược lại lưu trong trình duyệt. */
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
    return new LocalStore();
  }

  global.PaperStore = {
    STATUSES, SUBMITTED, ACCEPTED, MONTH_RE, ValidationError,
    cleanArticle, totals, toInt, todayISO, openStore, LocalStore, ApiStore,
  };
})(typeof window !== "undefined" ? window : globalThis);
