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


  /* ---------------- Dùng chung qua Supabase ---------------- */
  const SESSION_KEY = "paper-tracker-session";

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
      try { this.session = JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch (e) { this.session = null; }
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
    _clearSession() {
      this.session = null;
      this.me = null;
      localStorage.removeItem(SESSION_KEY);
    }
    /* Link trong email (xác nhận, đặt lại mật khẩu) trả về #access_token=... */
    async consumeRedirect() {
      const h = location.hash.replace(/^#/, "");
      if (!h.includes("access_token=") && !h.includes("error")) return null;
      const p = new URLSearchParams(h);
      history.replaceState(null, "", location.pathname + location.search);
      if (p.get("error_description")) return { error: p.get("error_description") };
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
      const res = await fetch(`${this.url}/auth/v1/${path}`, {
        method, headers, body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new ValidationError(authMessage(out, res.status));
      return out;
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
      if (!force && this.session.expires_at - 60 > Date.now() / 1000) return;
      try {
        const out = await this._auth("POST", "token?grant_type=refresh_token", { refresh_token: this.session.refresh_token });
        this._setSession(out);
      } catch (e) {
        this._clearSession();
        throw new ValidationError("Phiên đăng nhập đã hết hạn, hãy đăng nhập lại.");
      }
    }
    async _rest(method, path, body, prefer, retried) {
      await this._ensureFresh();
      const headers = { apikey: this.key, Authorization: "Bearer " + this.session.access_token };
      if (body !== undefined) headers["Content-Type"] = "application/json";
      if (prefer) headers.Prefer = prefer;
      const res = await fetch(`${this.url}/rest/v1/${path}`, {
        method, headers, body: body !== undefined ? JSON.stringify(body) : undefined,
      });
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
    async listArticles() {
      const rows = await this._rest("GET", "articles?select=*&order=goal_month.desc,id.desc");
      return sortArticles(rows.map((r) => ({ ...r, participants: Array.isArray(r.participants) ? r.participants : [] })));
    }
    async saveArticle(data, id) {
      const clean = cleanArticle(data);
      const rows = id
        ? await this._rest("PATCH", `articles?id=eq.${Number(id)}`, clean, "return=representation")
        : await this._rest("POST", "articles", clean, "return=representation");
      if (!rows || !rows.length) throw new ValidationError("Không lưu được (có thể bài đã bị người khác xóa).");
      return rows[0];
    }
    async deleteArticle(id) {
      await this._rest("DELETE", `articles?id=eq.${Number(id)}`);
    }
    async listGoals() {
      return this._rest("GET", "goals?select=month,target_count,note&order=month");
    }
    async setGoal(month, data) {
      if (!MONTH_RE.test(month)) throw new ValidationError("Tháng không hợp lệ (dạng YYYY-MM).");
      const row = { month, target_count: toInt(data.target_count, "Số bài mục tiêu"), note: String(data.note ?? "").trim().slice(0, 500) };
      const out = await this._rest("POST", "goals?on_conflict=month", row, "resolution=merge-duplicates,return=representation");
      return out[0];
    }
    /* Dữ liệu dùng chung: khôi phục = THÊM bài từ tệp vào, không xóa dữ liệu của nhóm. */
    async replaceAll(backup) {
      const { articles, goals } = parseBackup(backup);
      const rows = articles.map(cleanArticle);
      if (rows.length) await this._rest("POST", "articles", rows, "return=minimal");
      const goalRows = goals.map((g) => ({ month: g.month, target_count: toInt(g.target_count, "Số bài mục tiêu"), note: String(g.note ?? "").slice(0, 500) }));
      if (goalRows.length) await this._rest("POST", "goals?on_conflict=month", goalRows, "resolution=merge-duplicates,return=minimal");
      return { articles: rows.length, goals: goalRows.length };
    }
    async listMembers() {
      return this._rest("GET", "members?select=*&order=role.asc,email.asc");
    }
    async addMember(email, name, role) {
      const e = String(email || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new ValidationError("Email không hợp lệ.");
      const row = { email: e, name: String(name || "").trim().slice(0, 200), role: role === "admin" ? "admin" : "member" };
      return this._rest("POST", "members?on_conflict=email", row, "resolution=merge-duplicates,return=representation");
    }
    async removeMember(email) {
      await this._rest("DELETE", "members?email=eq." + encodeURIComponent(String(email).toLowerCase()));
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
    STATUSES, SUBMITTED, ACCEPTED, MONTH_RE, ValidationError,
    cleanArticle, totals, toInt, todayISO, openStore, LocalStore, ApiStore, CloudStore, isSecretKey,
  };
})(typeof window !== "undefined" ? window : globalThis);
