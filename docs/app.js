(function () {
  "use strict";
  const S = window.PaperStore;
  const J = window.PaperJournals;
  const $ = (sel) => document.querySelector(sel);
  const STATUS_LABEL = Object.fromEntries(S.STATUSES);
  const money = new Intl.NumberFormat("vi-VN");

  const state = {
    store: null,
    articles: [],
    goals: {},
    month: S.todayISO().slice(0, 7),
    view: "month", // "month" | "all"
    search: "",
    status: "",
    editingId: null,
    journal: null, // thông tin tạp chí tra được của bài đang mở
    journalName: "", // tên tạp chí lúc gắn thông tin, để biết khi người dùng gõ sang tạp chí khác
  };

  /* ---------------- helpers ---------------- */
  function el(tag, attrs = {}, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat()) if (c !== null && c !== undefined) e.append(c);
    return e;
  }
  const fmtMoney = (n) => (n ? money.format(n) + " đ" : "0 đ");
  const fmtSigned = (n) => (n < 0 ? "−" + fmtMoney(-n) : fmtMoney(n));
  /* Bảng theo dõi: tiền tính bằng triệu đồng (150.000.000 đ -> 150; 18.720.000 đ -> 18,72). */
  const mil = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 3 });
  const fmtMil = (n) => (n < 0 ? "−" + mil.format(-n / 1e6) : mil.format(n / 1e6));
  /* Quyền ở chế độ dùng chung: admin thấy hết; boss thấy phí, thưởng, thuế nhưng không thấy chi nhân sự
     và nhận ròng; thành viên không thấy tiền. Cá nhân và trên máy thì luôn thấy. */
  const myRole = () => {
    const st = state.store;
    return !st || st.kind !== "cloud" ? "admin" : (st.me && st.me.role) || "member";
  };
  const isManager = () => myRole() === "admin" || myRole() === "boss";
  const canSeeFinance = isManager;
  const canSeeStaff = () => myRole() === "admin";
  const ROLE_LABEL = { admin: "quản trị", boss: "boss", member: "thành viên" };
  const fmtDate = (d) => (d ? d.split("-").reverse().join("/") : "");
  const fmtShortDate = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : "");
  const monthLabel = (m) => `${Number(m.slice(5))}/${m.slice(0, 4)}`;
  function shiftMonth(m, delta) {
    let y = Number(m.slice(0, 4));
    let mo = Number(m.slice(5)) + delta;
    while (mo < 1) { mo += 12; y--; }
    while (mo > 12) { mo -= 12; y++; }
    return `${y}-${String(mo).padStart(2, "0")}`;
  }
  function toast(msg, isError) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.toggle("error", !!isError);
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => (t.hidden = true), isError ? 5000 : 2500);
  }
  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = el("a", { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------------- data ---------------- */
  async function reload() {
    const [arts, goals] = await Promise.all([state.store.listArticles(), state.store.listGoals()]);
    state.articles = resolveNames(arts);
    state.goals = Object.fromEntries(goals.map((g) => [g.month, g]));
    state.reviews = state.store.kind === "cloud" ? await state.store.listReviews().catch(() => []) : [];
    render();
    renderMyReminders().catch(() => {});
    renderPendingReviews();
  }

  /* Người trong bài lấy theo danh sách thành viên: có email thành viên thì tên luôn là tên mới nhất
     trong danh sách; bài cũ chưa có email thì khớp theo tên. Chỉ đổi cách hiện, lần lưu sau mới ghi vào bài. */
  const normName = (n) => String(n || "").trim().toLowerCase().replace(/\s+/g, " ");
  function memberBy(email, name) {
    const ms = state.members || [];
    const e = String(email || "").trim().toLowerCase();
    if (e) return ms.find((m) => m.email === e) || null;
    const n = normName(name);
    const hits = n ? ms.filter((m) => m.name && normName(m.name) === n) : [];
    return hits.length === 1 ? hits[0] : null;
  }
  const memberLabel = (m) => m.name || m.email.split("@")[0];
  function resolveNames(arts) {
    if (!state.members || !state.members.length) return arts;
    return arts.map((a) => {
      const participants = (a.participants || []).map((p) => {
        const m = memberBy(p.email, p.name);
        return m ? { ...p, name: memberLabel(m), email: m.email } : p;
      });
      const prog = a.progress || {};
      const om = (prog.owner_email || prog.owner_name) ? memberBy(prog.owner_email, prog.owner_name) : null;
      return { ...a, participants, progress: om ? { ...prog, owner_name: memberLabel(om), owner_email: om.email } : prog };
    });
  }
  const hasMemberList = () => !!(state.store && state.store.kind === "cloud" && state.members && state.members.length);
  /* Ô chọn từ danh sách thành viên (kèm "Người ngoài nhóm…") điều khiển hai ô tên, email bên dưới. */
  function memberSelect(label, current, onPick) {
    const sel = el("select", { "aria-label": label },
      el("option", { value: "", text: "Chọn thành viên…" }),
      ...(state.members || []).map((m) => el("option", { value: m.email, text: m.name ? `${m.name} · ${m.email}` : m.email })),
      el("option", { value: "__other", text: "Người ngoài nhóm…" }));
    sel.value = current;
    sel.addEventListener("change", () => onPick(sel.value));
    return sel;
  }

  function visibleArticles() {
    const q = state.search.trim().toLowerCase();
    return state.articles.filter((a) => {
      if (state.view === "month" && a.goal_month !== state.month) return false;
      if (state.status && a.status !== state.status) return false;
      if (!q) return true;
      const hay = [a.title, a.product_type, a.journal_name, a.info, a.abstract, ...a.participants.map((p) => p.name + " " + p.role)]
        .join(" ").toLowerCase();
      return hay.includes(q);
    });
  }

  /* ---------------- render ---------------- */
  function render() {
    $("#monthPicker").value = state.month;
    document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === state.view));
    document.body.classList.toggle("view-all", state.view === "all");

    const inMonth = state.articles.filter((a) => a.goal_month === state.month);
    const goal = state.goals[state.month] || { target_count: 0, note: "" };
    const t = S.totals(inMonth, goal.target_count);

    $("#goalTitle").textContent = `Mục tiêu tháng ${monthLabel(state.month)}`;
    $("#goalDone").textContent = t.submitted;
    $("#goalTarget").textContent = goal.target_count ? ` / ${goal.target_count}` : " / chưa đặt";
    const bar = $("#goalBar");
    bar.style.width = (t.percent ?? 0) + "%";
    bar.classList.toggle("done", t.percent === 100);
    $("#goalNote").textContent = goal.target_count
      ? (t.submitted >= goal.target_count ? "Đã đạt mục tiêu tháng. " : `Còn ${goal.target_count - t.submitted} bài nữa. `) + (goal.note || "")
      : "Bấm “Đặt mục tiêu” để đặt số bài cần nộp tháng này.";
    $("#btnGoal").textContent = goal.target_count ? "Sửa mục tiêu" : "Đặt mục tiêu";

    // Thẻ số liệu theo phạm vi đang xem (tháng hoặc tất cả).
    const scope = state.view === "month" ? inMonth : state.articles;
    const st = S.totals(scope, 0);
    $("#sWriting").textContent = st.writing;
    $("#sSubmitted").textContent = st.submitted;
    $("#sAccepted").textContent = st.accepted;
    document.body.classList.toggle("no-finance", !canSeeFinance());
    document.body.classList.toggle("no-staff", !canSeeStaff());
    document.body.classList.toggle("member-only", !isManager());
    $("#sFees").textContent = fmtMoney(st.fees);
    $("#sBonus").textContent = fmtMoney(st.bonus_earned);
    $("#sBonusNote").textContent = st.bonus ? `đã đạt / dự kiến ${fmtMoney(st.bonus)}` : "";
    $("#sStaff").textContent = fmtMoney(st.personnel);
    $("#sStaffNote").textContent = st.personnel
      ? `người viết và người tham gia; bài đã chấp nhận: ${fmtMoney(st.personnel_earned)}` : "";
    $("#sNet").textContent = fmtSigned(st.net_earned);
    $("#sNet").classList.toggle("neg", st.net_earned < 0);
    $("#sNetNote").textContent = st.total ? `bài đã chấp nhận; tính cả bài: ${fmtSigned(st.net)}` : "";

    renderDue();
    renderYear();
    renderRows();
    renderStaff();
    renderAuthors();
  }

  /* ---------------- bài theo hạng báo của tác giả chính / tác giả liên hệ ---------------- */
  const AUTHOR_RANKS = ["q1", "q2", "q3", "q4", "other"];
  const authorOpen = new Set();
  function authorScope() {
    const mode = $("#authorStatus").value;
    return staffScope().filter((a) => a.status !== "tu_choi"
      && (mode === "all" || (mode === "accepted" ? S.ACCEPTED.has(a.status) : S.SUBMITTED.has(a.status))));
  }
  function authorStats(arts) {
    const by = new Map();
    for (const a of arts) {
      const r = S.rankShown(a);
      const rk = ["q1", "q2", "q3", "q4"].includes(r) ? r : "other";
      for (const p of a.participants || []) {
        const f = S.authorFlags(p);
        if (!f.first && !f.corr) continue;
        const m = memberBy(p.email, p.name);
        const key = m ? "e:" + m.email : p.email ? "e:" + p.email : "n:" + normName(p.name);
        const e = by.get(key) || { key, name: m ? memberLabel(m) : p.name, email: m ? m.email : p.email || "",
          first: Object.fromEntries(AUTHOR_RANKS.map((k) => [k, 0])), corr: Object.fromEntries(AUTHOR_RANKS.map((k) => [k, 0])), items: [] };
        if (f.first) e.first[rk]++;
        if (f.corr) e.corr[rk]++;
        e.items.push({ a, rk, first: f.first, corr: f.corr });
        by.set(key, e);
      }
    }
    const tot = (o) => AUTHOR_RANKS.reduce((s, k) => s + o[k], 0);
    return [...by.values()].map((e) => ({ ...e, firstTotal: tot(e.first), corrTotal: tot(e.corr) }))
      .sort((x, y) => y.first.q1 + y.corr.q1 - (x.first.q1 + x.corr.q1) || y.firstTotal + y.corrTotal - (x.firstTotal + x.corrTotal) || String(x.name).localeCompare(String(y.name), "vi"));
  }
  function renderAuthors() {
    const list = authorStats(authorScope());
    $("#authorTitle").textContent = `Bài theo hạng báo của tác giả chính và tác giả liên hệ${state.view === "month" ? " tháng " + monthLabel(state.month) : " (tất cả)"}`;
    $("#authorEmpty").hidden = list.length > 0;
    const num = (n, cls) => el("td", { class: "num" + (cls ? " " + cls : "") + (n ? "" : " zero"), text: n ? String(n) : "·" });
    const rows = [];
    for (const e of list) {
      const open = authorOpen.has(e.key);
      rows.push(el("tr", { class: "author-row" + (open ? " open" : ""), tabindex: "0",
        onclick: () => { if (open) authorOpen.delete(e.key); else authorOpen.add(e.key); renderAuthors(); },
        onkeydown: (ev) => { if (ev.key === "Enter") ev.currentTarget.click(); } },
        el("td", {}, el("div", { class: "t-main", text: e.name }), e.email ? el("div", { class: "muted small", text: e.email }) : null),
        ...AUTHOR_RANKS.map((k) => num(e.first[k], k === "q1" ? "q1" : "")), num(e.firstTotal, "tot"),
        ...AUTHOR_RANKS.map((k) => num(e.corr[k], k === "q1" ? "q1" : "")), num(e.corrTotal, "tot")));
      if (open) {
        rows.push(el("tr", { class: "author-detail" }, el("td", { colspan: "13" }, el("table", {}, el("tbody", {}, ...e.items.map(({ a, rk, first, corr }) =>
          el("tr", { onclick: (ev) => { ev.stopPropagation(); openArticle(a); } },
            el("td", {}, el("span", { class: `rank r-${rk === "other" ? "none" : rk}`, text: rk === "other" ? "Khác" : S.RANK_LABEL[rk] })),
            el("td", { class: "t-main", text: a.title }),
            el("td", { class: "muted small", text: [first ? "tác giả chính" : "", corr ? "tác giả liên hệ" : ""].filter(Boolean).join(", ") }),
            el("td", {}, el("span", { class: `pill s-${a.status}`, text: STATUS_LABEL[a.status] || a.status })),
            el("td", { class: "muted small", text: "Tháng " + monthLabel(a.goal_month) }))))))));
      }
    }
    $("#authorRows").replaceChildren(...rows);
  }
  function exportAuthorCsv() {
    const list = authorStats(authorScope());
    const esc = (v) => { let s = String(v ?? ""); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const cols = (p) => ["Q1", "Q2", "Q3", "Q4", "Khác", "Tổng"].map((q) => `${p} ${q}`);
    const lines = [["Tác giả", "Email", ...cols("Tác giả chính"), ...cols("Tác giả liên hệ")].map(esc).join(",")];
    for (const e of list) lines.push([e.name, e.email, ...AUTHOR_RANKS.map((k) => e.first[k]), e.firstTotal, ...AUTHOR_RANKS.map((k) => e.corr[k]), e.corrTotal].map(esc).join(","));
    lines.push("");
    lines.push(["Tác giả", "Hạng", "Bài", "Vai trò", "Trạng thái", "Tháng mục tiêu"].map(esc).join(","));
    for (const e of list) for (const it of e.items) {
      lines.push([e.name, it.rk === "other" ? "Khác" : S.RANK_LABEL[it.rk], it.a.title, [it.first ? "Tác giả chính" : "", it.corr ? "Tác giả liên hệ" : ""].filter(Boolean).join(", "), STATUS_LABEL[it.a.status], it.a.goal_month].map(esc).join(","));
    }
    download(`tac-gia-theo-hang-${state.view === "month" ? state.month : "tat-ca"}.csv`, "\ufeff" + lines.join("\r\n"), "text/csv;charset=utf-8");
    if (state.store.kind === "cloud") toast("Tệp Excel chưa mã hóa. Hãy cất ở chỗ an toàn.", true);
  }

  /* ---------------- chi nhân sự theo người (chỉ quản trị) ---------------- */
  function staffSummary(arts) {
    const by = new Map();
    for (const a of arts) {
      for (const p of a.participants || []) {
        const key = p.email ? "e:" + String(p.email).toLowerCase() : "n:" + p.name.trim().toLowerCase();
        if (!p.name.trim() && !p.email) continue;
        const e = by.get(key) || { name: p.name.trim(), roles: new Set(), total: 0, items: [] };
        if (p.role) e.roles.add(p.role);
        e.total += Number(p.pay) || 0;
        e.items.push({ a, pay: Number(p.pay) || 0, expr: p.pay_expr || "", role: p.role || "" });
        by.set(key, e);
      }
      // Chi cho người phụ trách viết (ô ở mục Tiến độ).
      const prog = a.progress || {};
      const wp = Number(a.writer_pay) || 0;
      if (wp && (prog.owner_name || prog.owner_email)) {
        const key = prog.owner_email ? "e:" + String(prog.owner_email).toLowerCase() : "n:" + String(prog.owner_name).trim().toLowerCase();
        const e = by.get(key) || { name: String(prog.owner_name || prog.owner_email).trim(), roles: new Set(), total: 0, items: [] };
        e.roles.add("Phụ trách viết");
        e.total += wp;
        e.items.push({ a, pay: wp, expr: (a.finance_expr || {}).writer_pay || "", role: "Phụ trách viết" });
        by.set(key, e);
      }
    }
    return [...by.values()].sort((x, y) => y.total - x.total || x.name.localeCompare(y.name, "vi"));
  }

  function staffScope() {
    return state.view === "month" ? state.articles.filter((a) => a.goal_month === state.month) : state.articles;
  }

  function renderStaff() {
    if (!canSeeStaff()) { $("#staffRows").replaceChildren(); return; }
    const list = staffSummary(staffScope());
    const total = list.reduce((s, e) => s + e.total, 0);
    $("#staffTitle").textContent = state.view === "month" ? `Chi nhân sự tháng ${monthLabel(state.month)}` : "Chi nhân sự (tất cả)";
    $("#staffSummary").textContent = list.length ? `${list.length} người · tổng ${fmtMoney(total)}` : "";
    const paid = list.filter((e) => e.total > 0 || e.items.length);
    $("#staffEmpty").hidden = total > 0;
    const body = $("#staffRows");
    const rows = [];
    for (const e of paid) {
      const detail = el("tr", { class: "staff-detail", hidden: true },
        el("td", { colspan: "5" }, el("table", {}, el("tbody", {}, ...e.items.map((it) => el("tr", {},
          el("td", {}, el("a", { href: "#", text: it.a.title, onclick: (ev) => { ev.preventDefault(); openArticle(it.a); } })),
          el("td", { class: "muted small", text: [STATUS_LABEL[it.a.status], "tháng " + monthLabel(it.a.goal_month), it.role].filter(Boolean).join(" · ") }),
          el("td", { class: "num", text: it.pay ? fmtMoney(it.pay) : "—", title: it.expr ? "Công thức: " + it.expr : "" })))))));
      const row = el("tr", { class: "staff-row", tabindex: "0" },
        el("td", { text: e.name }),
        el("td", { class: "muted small", text: [...e.roles].join(", ") }),
        el("td", { class: "num", text: String(new Set(e.items.map((it) => it.a.id)).size) }),
        el("td", { class: "num", text: String(new Set(e.items.filter((it) => S.ACCEPTED.has(it.a.status)).map((it) => it.a.id)).size) }),
        el("td", { class: "num", text: fmtMoney(e.total) }));
      const toggle = () => { detail.hidden = !detail.hidden; row.classList.toggle("open", !detail.hidden); };
      row.addEventListener("click", toggle);
      row.addEventListener("keydown", (ev) => { if (ev.key === "Enter") toggle(); });
      rows.push(row, detail);
    }
    if (paid.length) rows.push(el("tr", { class: "staff-total" }, el("td", { colspan: "4", text: "Tổng" }), el("td", { class: "num", text: fmtMoney(total) })));
    body.replaceChildren(...rows);
  }

  function exportStaffCsv() {
    const esc = (v) => {
      let s = String(v ?? "");
      if (/^[=+\-@]/.test(s)) s = "'" + s;
      return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [["Người", "Vai trò", "Bài", "Trạng thái", "Tháng mục tiêu", "Chi trả (VND)", "Công thức"].map(esc).join(",")];
    for (const e of staffSummary(staffScope())) {
      for (const it of e.items) lines.push([e.name, it.role, it.a.title, STATUS_LABEL[it.a.status], it.a.goal_month, it.pay, it.expr].map(esc).join(","));
      lines.push([e.name, "", "TỔNG", "", "", e.total, ""].map(esc).join(","));
    }
    const name = state.view === "month" ? `chi-nhan-su-${state.month}.csv` : "chi-nhan-su-tat-ca.csv";
    download(name, "\ufeff" + lines.join("\r\n"), "text/csv;charset=utf-8");
    if (state.store.kind === "cloud") toast("Tệp Excel chưa mã hóa. Hãy cất ở chỗ an toàn.", true);
  }

  /* ---------------- việc sắp tới / quá hạn ---------------- */
  function relDays(n) {
    if (n === 0) return "Hôm nay";
    if (n === 1) return "Ngày mai";
    if (n < 0) return `Quá hạn ${-n} ngày`;
    return `Còn ${n} ngày`;
  }

  function nextDeadline(a) {
    const list = S.openDeadlines(a).sort((x, y) => x.date.localeCompare(y.date));
    return list[0] || null;
  }

  function renderDue() {
    const today = S.todayISO();
    const items = [];
    for (const a of state.articles) for (const d of S.openDeadlines(a)) items.push({ ...d, a, days: S.daysBetween(today, d.date) });
    items.sort((x, y) => x.date.localeCompare(y.date));
    const shown = items.filter((x) => x.days <= 30);
    const over = items.filter((x) => x.days < 0).length;
    const revising = state.articles.filter((a) => a.status === "sua_bai").length;
    $("#dueSummary").textContent = [over ? `${over} việc quá hạn` : "", revising ? `${revising} bài cần sửa` : "",
      items.length > shown.length ? `${items.length - shown.length} việc xa hơn 30 ngày` : ""].filter(Boolean).join(" · ");
    const list = $("#dueList");
    renderReminderSuggestions();
    if (!shown.length) {
      list.replaceChildren(el("li", { class: "due-empty", text: items.length ? "Không có hạn nào trong 30 ngày tới." : "Chưa có hạn nào. Nhập ngày dự kiến xong bản thảo, dự kiến nộp hoặc hạn nộp bản sửa trong từng bài để app nhắc." }));
      return;
    }
    list.replaceChildren(...shown.slice(0, 12).map((x) => el("li", {
      class: x.days < 0 ? "over" : x.days <= 7 ? "soon" : "",
      tabindex: "0",
      onclick: () => openArticle(x.a),
      onkeydown: (e) => { if (e.key === "Enter") openArticle(x.a); },
    },
    el("span", { class: "d-date", text: fmtDate(x.date) }),
    el("span", { class: "d-rel", text: relDays(x.days) }),
    el("span", { class: "d-what" }, el("strong", { text: x.label }), " · ", x.a.title))));
  }

  /* ---------------- nhắc việc cho người phụ trách ---------------- */
  const appUrl = () => location.origin + location.pathname;
  function reminderMessage(x) {
    const who = x.owner_name || "bạn";
    const when = x.days < 0 ? `đã quá hạn ${-x.days} ngày (hạn ${fmtDate(x.date)})`
      : x.days === 0 ? `đến hạn hôm nay (${fmtDate(x.date)})` : `đến hạn ngày ${fmtDate(x.date)}, còn ${x.days} ngày`;
    return [
      `Chào ${who},`,
      `Bài “${x.a.title}” có việc “${x.label}” ${when}.`,
      `Bạn cập nhật giúp tiến độ, hoặc báo mình nếu cần lùi hạn nhé. Xem trên app: ${appUrl()}`,
      "Cảm ơn bạn!",
    ].join("\n");
  }
  function openMail(to, subject, body) {
    const a = el("a", { href: `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` });
    document.body.append(a);
    a.click();
    a.remove();
  }
  async function markReminded(x) {
    return markRemindedMany([x]);
  }
  async function markRemindedMany(items) {
    const byArticle = new Map();
    for (const x of items) {
      const e = byArticle.get(x.a.id) || { a: x.a, keys: [] };
      e.keys.push(x.key);
      byArticle.set(x.a.id, e);
    }
    for (const { a, keys } of byArticle.values()) {
      const reminded = { ...((a.progress || {}).reminded || {}) };
      for (const k of keys) reminded[k] = S.todayISO();
      await state.store.saveArticle({ ...a, progress: { ...(a.progress || {}), reminded } }, a.id);
    }
    await reload();
  }
  const emailSubject = (x) => `Nhắc việc: ${x.label} – ${x.a.title}`.slice(0, 200);
  function isGroupMember(email) {
    return !state.members || state.members.some((m) => m.email === String(email || "").toLowerCase());
  }

  function renderReminderSuggestions() {
    const box = $("#remindBox");
    if (!isManager()) { box.hidden = true; return; }
    const sugg = S.reminderSuggestions(state.articles, S.todayISO());
    box.hidden = !sugg.length;
    $("#remindTitle").textContent = `Nên nhắc người phụ trách (${sugg.length})`;
    const cloud = state.store && state.store.kind === "cloud";
    const sendable = sugg.filter((x) => x.owner_email && isGroupMember(x.owner_email));
    const allBtn = $("#btnRemindAll");
    allBtn.hidden = !cloud || !sendable.length;
    allBtn.textContent = `Gửi email tất cả (${sendable.length})`;
    allBtn.onclick = async () => {
      if (!confirm(`Gửi email nhắc tới ${new Set(sendable.map((x) => x.owner_email)).size} người cho ${sendable.length} việc? Nội dung như trong từng ô bên dưới.`)) return;
      allBtn.disabled = true;
      try {
        const msgs = sendable.map((x) => ({ to: x.owner_email, name: x.owner_name, subject: emailSubject(x), text: msgOf(x) }));
        const ok = [];
        for (let i = 0; i < msgs.length; i += 20) {
          const r = await state.store.sendEmails(msgs.slice(i, i + 20));
          r.results.forEach((res, j) => { if (res.ok) ok.push(sendable[i + j]); });
        }
        for (const x of ok) await state.store.sendReminder(x.owner_email, { article_id: x.a.id, title: x.a.title, label: x.label, date: x.date, message: msgOf(x) }).catch(() => {});
        if (ok.length) await markRemindedMany(ok);
        toast(ok.length === sendable.length ? `Đã gửi ${ok.length} email nhắc.` : `Đã gửi ${ok.length}/${sendable.length} email; số còn lại bị lỗi, thử lại sau.`, ok.length !== sendable.length);
      } catch (err) {
        toast(err.message || String(err), true);
      } finally {
        allBtn.disabled = false;
      }
    };
    const texts = new Map();
    const msgOf = (x) => (texts.get(x.a.id + x.key) || { value: reminderMessage(x) }).value;
    $("#remindList").replaceChildren(...sugg.map((x) => {
      const act = async (fn, done) => {
        try {
          await fn();
          await markReminded(x);
          toast(done);
        } catch (err) {
          toast(err.message || String(err), true);
        }
      };
      const box = el("textarea", { class: "r-msg", rows: "4", "aria-label": "Nội dung lời nhắc (sửa được)" });
      box.value = reminderMessage(x);
      texts.set(x.a.id + x.key, box);
      const msg = { toString: () => box.value };
      const inGroup = isGroupMember(x.owner_email);
      return el("li", {},
        el("div", { class: "r-main" },
          el("div", {}, el("strong", { text: x.label }), " · ", x.a.title),
          el("div", { class: "r-sub" + (x.days < 0 ? " over" : ""), text: [
            `Phụ trách: ${x.owner_name || ""}${x.owner_email ? ` (${x.owner_email})` : ""}`.replace("Phụ trách:  (", "Phụ trách: ("),
            `Hạn ${fmtDate(x.date)}, ${relDays(x.days).toLowerCase()}`,
            x.last ? `đã nhắc ${fmtDate(x.last)}` : "chưa nhắc",
          ].join(" · ") })),
        el("div", { class: "r-actions" },
          cloud ? el("button", {
            type: "button", class: "btn primary", text: "Gửi email",
            disabled: !x.owner_email || !inGroup ? true : null,
            title: !x.owner_email ? "Cần email người phụ trách" : !inGroup ? "Email này chưa có trong nhóm (thêm ở tab Quản trị)" : "Gửi email thẳng từ app, kèm lời nhắc trong app",
            onclick: () => act(async () => {
              const r = await state.store.sendEmails([{ to: x.owner_email, name: x.owner_name, subject: emailSubject(x), text: String(msg) }]);
              if (!r.results[0].ok) throw new S.ValidationError(r.results[0].error || "Gửi mail lỗi.");
              await state.store.sendReminder(x.owner_email, { article_id: x.a.id, title: x.a.title, label: x.label, date: x.date, message: String(msg) }).catch(() => {});
            }, `Đã gửi email nhắc tới ${x.owner_email}.`),
          }) : null,
          cloud ? el("button", {
            type: "button", class: "btn ghost", text: "Chỉ nhắc trong app",
            disabled: !x.owner_email || !inGroup ? true : null,
            title: "Người phụ trách thấy lời nhắc khi mở app",
            onclick: () => act(() => state.store.sendReminder(x.owner_email, { article_id: x.a.id, title: x.a.title, label: x.label, date: x.date, message: String(msg) }), `Đã gửi lời nhắc trong app tới ${x.owner_email}.`),
          }) : null,
          el("button", {
            type: "button", class: cloud ? "btn link" : "btn ghost", text: "Mở hộp thư",
            disabled: x.owner_email ? null : true, title: x.owner_email ? "Mở email soạn sẵn trong hộp thư của bạn" : "Cần email người phụ trách",
            onclick: () => act(async () => openMail(x.owner_email, emailSubject(x), String(msg)), "Đã mở email soạn sẵn. Bấm Gửi trong hộp thư của bạn."),
          }),
          el("button", {
            type: "button", class: "btn link", text: "Sao chép",
            onclick: () => act(async () => { await copyPlain(String(msg)); }, "Đã sao chép lời nhắc, dán vào Zalo hoặc tin nhắn để gửi."),
          })),
        box);
    }));
  }

  async function copyPlain(text) {
    try { await navigator.clipboard.writeText(text); } catch (e) { prompt("Sao chép nội dung dưới đây:", text); }
  }

  /* Lời nhắc quản trị gửi cho mình (chế độ dùng chung). */
  async function renderMyReminders() {
    const st = state.store;
    const card = $("#myReminders");
    if (!st || st.kind !== "cloud") { card.hidden = true; return; }
    const list = await st.listMyReminders().catch(() => []);
    card.hidden = !list.length;
    $("#myRemTitle").textContent = `Lời nhắc cho bạn (${list.length})`;
    $("#myRemList").replaceChildren(...list.map((r) => {
      const art = state.articles.find((a) => a.id === r.article_id);
      return el("li", {},
        el("div", { class: "r-main" },
          el("div", {}, el("strong", { text: r.label || "Nhắc việc" }), " · ", r.title || ""),
          el("div", { class: "r-sub", text: `Từ ${r.created_by} · ${new Date(r.created_at).toLocaleString("vi-VN")}${r.date ? ` · hạn ${fmtDate(r.date)}` : ""}` })),
        el("div", { class: "r-actions" },
          art ? el("button", { type: "button", class: "btn ghost", text: "Mở bài", onclick: () => openArticle(art) }) : null,
          el("button", { type: "button", class: "btn primary", text: "Đã xem", onclick: async () => {
            try { await st.markReminderSeen(r.id); await renderMyReminders(); } catch (err) { toast(err.message, true); }
          } })),
        r.message ? el("div", { class: "r-msg", text: r.message }) : null);
    }));
  }

  /* ---------------- Bản thảo, revision và gửi duyệt ---------------- */
  const KIND_LABEL = Object.fromEntries(S.FILE_KINDS);
  const roundLabel = (r) => (Number(r) ? `Vòng sửa ${r}` : "Bản nộp lần đầu");
  const whoLabel = (email) => { const m = memberBy(email, ""); return m ? memberLabel(m) : String(email || "").split("@")[0]; };
  const when = (t) => (t ? new Date(t).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }) : "");
  const files = { article: null, list: [], picked: new Set() };

  function renderPendingReviews() {
    const box = $("#reviewBox");
    const pending = (state.reviews || []).filter((r) => r.status === "pending");
    const mine = isManager() ? pending : [];
    box.hidden = !mine.length;
    if (!mine.length) return;
    $("#reviewTitle").textContent = `Bài chờ duyệt (${mine.length})`;
    $("#reviewPending").replaceChildren(...mine.map((r) => {
      const art = state.articles.find((a) => a.id === r.article_id);
      return el("li", {},
        el("div", { class: "r-main" },
          el("div", {}, el("strong", { text: art ? art.title : r.title || "Bài #" + r.article_id }), " · ", roundLabel(r.round)),
          el("div", { class: "r-sub", text: `${whoLabel(r.requested_by)} gửi lúc ${when(r.requested_at)} · ${r.files.map((f) => "v" + f.version).join(", ")}` })),
        el("div", { class: "r-actions" },
          art ? el("button", { type: "button", class: "btn primary", text: "Mở bài để duyệt", onclick: () => { openArticle(art); const fb = $("#filesBox"); if (fb.scrollIntoView) fb.scrollIntoView({ block: "start" }); } }) : null),
        r.message ? el("div", { class: "r-msg", text: r.message }) : null);
    }));
  }

  function setupFiles(a) {
    files.article = a || null;
    files.list = [];
    files.picked = new Set();
    const st = state.store;
    const cloud = st && st.kind === "cloud";
    $("#filesBody").hidden = true;
    if (!cloud) { $("#filesNote").textContent = "Lưu file bản thảo và gửi Quản trị duyệt có ở bản dùng chung (Supabase)."; return; }
    if (!a) { $("#filesNote").textContent = "Lưu bài trước, rồi mở lại bài để tải bản thảo lên."; return; }
    $("#filesNote").textContent = "File được mã hóa bằng mật khẩu nhóm trước khi tải lên. Mỗi lần tải là một phiên bản mới, không ghi đè bản cũ.";
    $("#fileLimit").textContent = `Mỗi file tối đa ${S.FILE_MAX_MB} MB. File lớn hơn (dữ liệu, hình gốc) có thể để trên Google Drive và dán link vào ghi chú.`;
    $("#filesBody").hidden = false;
    const revs = ((a.progress || {}).revisions || []).length;
    const roundSel = $("#fileRound");
    roundSel.replaceChildren(...Array.from({ length: Math.min(20, revs + 1) + 1 }, (_, i) =>
      el("option", { value: String(i), text: i === 0 ? "Bản nộp lần đầu" : i > revs ? `Vòng sửa ${i} (mới)` : `Vòng sửa ${i}` })));
    roundSel.value = String(revs);
    const kindSel = $("#fileKind");
    kindSel.replaceChildren(...S.FILE_KINDS.map(([k, l]) => el("option", { value: k, text: l })));
    kindSel.value = revs ? "revision" : "draft";
    $("#fileNote").value = "";
    $("#fileInput").value = "";
    $("#reviewMsg").value = "";
    $("#fileList").replaceChildren(el("p", { class: "muted small", text: "Đang tải danh sách file…" }));
    $("#reviewList").replaceChildren();
    refreshFiles().catch((e) => {
      try { if (files.article === a) $("#fileList").replaceChildren(el("p", { class: "form-error", text: e.message })); } catch (x) { /* trang đã đóng */ }
    });
  }

  async function refreshFiles() {
    const a = files.article;
    if (!a) return;
    const [list, reviews] = await Promise.all([state.store.listFiles(a.id), state.store.listReviews()]);
    if (files.article !== a) return;
    files.list = list;
    state.reviews = reviews;
    renderFiles();
    renderPendingReviews();
  }

  function renderFiles() {
    const a = files.article;
    const st = state.store;
    const list = files.list;
    const rounds = [...new Set(list.map((f) => f.round))].sort((x, y) => y - x);
    const out = [];
    if (!list.length) out.push(el("p", { class: "muted small", text: "Chưa có file nào. Chọn vòng, loại file rồi bấm Tải lên." }));
    for (const r of rounds) {
      out.push(el("div", { class: "file-round", text: roundLabel(r) }));
      for (const f of list.filter((x) => x.round === r)) {
        const box = el("input", { type: "checkbox", "aria-label": "Chọn để gửi duyệt" });
        box.checked = files.picked.has(f.id);
        box.addEventListener("change", () => { if (box.checked) files.picked.add(f.id); else files.picked.delete(f.id); updateReviewBtn(); });
        out.push(el("div", { class: "file-row" },
          box,
          el("span", { class: "ver", text: "v" + f.version }),
          el("div", { class: "f-main" },
            el("div", {}, el("strong", { text: f.name }), " · ", KIND_LABEL[f.kind] || f.kind),
            el("div", { class: "muted small", text: [S.fileSize(f.size), whoLabel(f.uploaded_by), when(f.created_at)].join(" · ") }),
            f.note ? el("div", { class: "small", text: f.note }) : null),
          el("button", { type: "button", class: "btn ghost small", text: "Tải xuống", onclick: () => downloadOne(f) }),
          st.isFullAdmin ? el("button", { type: "button", class: "btn link danger small", text: "Xóa", onclick: () => deleteOne(f) }) : null));
      }
    }
    $("#fileList").replaceChildren(...out);
    updateReviewBtn();
    // Lịch sử gửi duyệt của bài này.
    const reviews = (state.reviews || []).filter((r) => r.article_id === a.id);
    const me = (st.session && st.session.email || "").toLowerCase();
    $("#reviewList").replaceChildren(...(reviews.length ? [el("div", { class: "file-round", text: "Gửi duyệt" })] : []), ...reviews.map((r) => {
      const comment = el("textarea", { rows: "2", maxlength: "3000", placeholder: "Nhận xét cho người viết (gửi kèm lời nhắc trong app)" });
      const acts = [];
      if (r.status === "pending" && isManager()) {
        acts.push(comment,
          el("div", { class: "rv-btns" },
            el("button", { type: "button", class: "btn ghost", text: "Cần sửa thêm", onclick: () => decide(r, "changes", comment.value) }),
            el("button", { type: "button", class: "btn primary", text: "Duyệt nộp", onclick: () => decide(r, "approved", comment.value) })));
      } else if (r.status === "pending" && r.requested_by === me) {
        acts.push(el("div", { class: "rv-btns" }, el("button", { type: "button", class: "btn ghost", text: "Rút lại", onclick: () => decide(r, "cancelled", "") })));
      }
      return el("div", { class: "review-item rv-" + r.status },
        el("div", {}, el("span", { class: "pill rv-pill rv-" + r.status, text: S.REVIEW_STATUS[r.status] || r.status }), " ",
          el("strong", { text: roundLabel(r.round) }), " · ", r.files.map((f) => `v${f.version} ${f.name}`).join(", ")),
        el("div", { class: "muted small", text: `${whoLabel(r.requested_by)} gửi ${when(r.requested_at)}${r.decided_at ? ` · ${whoLabel(r.decided_by)} ${r.status === "cancelled" ? "rút lại" : "trả lời"} ${when(r.decided_at)}` : ""}` }),
        r.message ? el("div", { class: "rv-msg", text: "Lời nhắn: " + r.message }) : null,
        r.comment ? el("div", { class: "rv-msg strong", text: "Nhận xét: " + r.comment }) : null,
        ...acts);
    }));
  }
  function updateReviewBtn() {
    const pending = (state.reviews || []).some((r) => files.article && r.article_id === files.article.id && r.status === "pending");
    const btn = $("#btnRequestReview");
    btn.disabled = !files.picked.size;
    btn.textContent = files.picked.size ? `Gửi Quản trị duyệt (${files.picked.size} file)` : "Tick file rồi gửi Quản trị duyệt";
    $("#reviewSend").title = pending ? "Bài này đang có một yêu cầu chờ duyệt." : "";
  }
  async function uploadOne() {
    const input = $("#fileInput");
    const file = input.files && input.files[0];
    if (!file) { toast("Chọn file cần tải lên.", true); return; }
    const btn = $("#btnUpload");
    btn.disabled = true; btn.textContent = "Đang mã hóa và tải lên…";
    try {
      const f = await state.store.uploadFile(files.article.id, file, { round: $("#fileRound").value, kind: $("#fileKind").value, note: $("#fileNote").value });
      files.picked.add(f.id);
      input.value = ""; $("#fileNote").value = "";
      await refreshFiles();
      toast(`Đã tải lên v${f.version}: ${f.name}`);
    } catch (e) {
      toast(e.message, true);
    } finally {
      btn.disabled = false; btn.textContent = "Tải lên";
    }
  }
  async function downloadOne(f) {
    try {
      const blob = await state.store.downloadFile(f);
      const url = URL.createObjectURL(blob);
      const link = el("a", { href: url, download: f.name });
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (e) { toast(e.message, true); }
  }
  async function deleteOne(f) {
    if (!confirm(`Xóa hẳn v${f.version} "${f.name}"? Không khôi phục được.`)) return;
    try { await state.store.deleteFile(f); files.picked.delete(f.id); await refreshFiles(); toast("Đã xóa file."); } catch (e) { toast(e.message, true); }
  }
  async function requestReview() {
    const a = files.article;
    const picked = files.list.filter((f) => files.picked.has(f.id));
    const round = picked.length ? Math.max(...picked.map((f) => f.round)) : 0;
    try {
      await state.store.requestReview(a.id, { files: picked, round, message: $("#reviewMsg").value, title: a.title });
      files.picked.clear(); $("#reviewMsg").value = "";
      await refreshFiles();
      toast("Đã gửi Quản trị duyệt.");
    } catch (e) { toast(e.message, true); }
  }
  async function decide(r, status, comment) {
    const a = files.article;
    try {
      const out = await state.store.decideReview(r, status, comment);
      if (status !== "cancelled" && out.requested_by) {
        const label = status === "approved" ? "Bài đã được duyệt nộp" : "Bài cần sửa thêm";
        await state.store.sendReminder(out.requested_by, {
          article_id: a.id, title: a.title, label,
          message: [`${roundLabel(r.round)}: ${r.files.map((f) => "v" + f.version).join(", ")}.`, comment ? "Nhận xét: " + comment.trim() : "",
            status === "approved" ? "Bạn có thể nộp lên tạp chí và ghi ngày nộp vào bài." : "Sửa rồi tải bản mới lên và gửi duyệt lại."].filter(Boolean).join("\n"),
        }).catch((e) => toast("Đã lưu quyết định, nhưng chưa gửi được lời nhắc: " + e.message, true));
      }
      await refreshFiles();
      toast(status === "approved" ? "Đã duyệt nộp và nhắc người viết." : status === "changes" ? "Đã yêu cầu sửa và nhắc người viết." : "Đã rút lại yêu cầu.");
    } catch (e) { toast(e.message, true); }
  }

  /* Biểu đồ 12 tháng trượt được: state.chartStart là tháng đầu cửa sổ. */
  const monthIdx = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1;
  const idxMonth = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
  function chartRange() {
    const months = [...state.articles.map((a) => a.goal_month), ...Object.keys(state.goals || {}), S.todayISO().slice(0, 7), state.month].filter(Boolean);
    const lo = Math.min(...months.map(monthIdx), monthIdx(S.todayISO().slice(0, 7)) - 24);
    const hi = Math.max(...months.map(monthIdx), monthIdx(S.todayISO().slice(0, 7)) + 12);
    return { lo, hi: Math.max(lo, hi - 11) };
  }
  function renderYear() {
    const { lo, hi } = chartRange();
    let start = state.chartStart ? monthIdx(state.chartStart) : monthIdx(state.month) - 8;
    const sel = monthIdx(state.month);
    if (state.chartFor !== state.month) { // vừa đổi tháng đang xem: kéo cửa sổ tới tháng đó
      if (sel < start || sel > start + 11) start = sel - 8;
      state.chartFor = state.month;
    }
    start = Math.min(Math.max(start, lo), hi);
    state.chartStart = idxMonth(start);
    const slider = $("#chartSlider");
    slider.min = String(lo); slider.max = String(hi); slider.value = String(start);
    $("#chartPrev").disabled = start <= lo;
    $("#chartNext").disabled = start >= hi;
    const first = idxMonth(start), last = idxMonth(start + 11);
    $("#yearTitle").textContent = `T${Number(first.slice(5))}/${first.slice(0, 4)} – T${Number(last.slice(5))}/${last.slice(0, 4)}`;
    const grid = $("#yearGrid");
    // Cột hai màu: phần nhạt là mục tiêu, phần đậm là số bài đã nộp, cùng một thang cho cả 12 tháng.
    const months = Array.from({ length: 12 }, (_, i) => {
      const key = idxMonth(start + i);
      const target = state.goals[key]?.target_count || 0;
      return { key, target, t: S.totals(state.articles.filter((a) => a.goal_month === key), target) };
    });
    const top = Math.max(1, ...months.map((x) => Math.max(x.target, x.t.submitted)));
    const step = top <= 4 ? 1 : Math.ceil(top / 4);
    const scale = step * Math.ceil(top / step);
    const lines = [];
    for (let v = scale; v > 0; v -= step) lines.push(el("i", {}, el("b", { text: String(v) })));
    lines.push(el("i", {}, el("b", { text: "0" })));
    grid.replaceChildren(el("div", { class: "y-lines", "aria-hidden": "true" }, ...lines));
    for (let i = 0; i < 12; i++) {
      const key = idxMonth(start + i);
      const m = Number(key.slice(5));
      const newYear = i === 0 || m === 1;
      const { target, t } = months[i];
      const goalBar = el("div", { class: "bar-goal" });
      goalBar.style.height = (target * 100) / scale + "%";
      const fill = el("div", { class: "mini-fill" });
      fill.style.height = (t.submitted * 100) / scale + "%";
      grid.append(
        el("button", {
          class: "month-cell" + (key === state.month ? " current" : ""),
          title: `Tháng ${m}/${key.slice(0, 4)}: ${t.submitted} bài đã nộp${target ? " / mục tiêu " + target : ""}`,
          onclick: () => { state.month = key; state.view = "month"; render(); },
        },
        el("div", { class: "mini-bar" }, goalBar, fill),
        el("span", { class: "mc-label", text: "T" + m }),
        el("span", { class: "mc-year" + (newYear ? "" : " blank"), text: newYear ? key.slice(0, 4) : "·" }),
        el("span", { class: "mc-num", text: target ? `${t.submitted}/${target}` : String(t.submitted || "–") }))
      );
    }
  }

  function renderRows() {
    const list = visibleArticles();
    $("#listTitle").textContent = state.view === "month" ? `Bài tính vào tháng ${monthLabel(state.month)}` : "Tất cả bài";
    const tbody = $("#rows");
    tbody.replaceChildren();
    for (const a of list) {
      const people = a.participants.map((p) => p.name).join(", ");
      tbody.append(
        el("tr", { tabindex: "0", onclick: () => openArticle(a), onkeydown: (e) => { if (e.key === "Enter") openArticle(a); } },
          el("td", { class: "title-cell" },
            el("div", { class: "t-main", text: a.title }),
            el("div", { class: "t-sub muted small", text: [a.product_type, a.journal_name, a.journal && a.journal.hijacked ? "⚠ tạp chí nghi bị giả mạo" : "", state.view === "all" ? "Tháng " + monthLabel(a.goal_month) : "", a.updated_by ? "sửa bởi " + a.updated_by.split("@")[0] : ""].filter(Boolean).join(" · ") })),
          (() => {
            const r = S.rankShown(a);
            return el("td", {}, r ? el("span", { class: `rank r-${r}${a.journal_rank ? "" : " guess"}`, text: S.RANK_LABEL[r], title: a.journal_rank ? "Hạng báo" : "Đoán từ loại sản phẩm; chọn hạng trong bài để chắc chắn" }) : el("span", { class: "muted small", text: "—" }));
          })(),
          el("td", { class: "col-status" }, el("span", { class: `pill s-${a.status}`, text: STATUS_LABEL[a.status] || a.status }), (() => {
            const d = nextDeadline(a);
            if (!d) return null;
            const n = S.daysBetween(S.todayISO(), d.date);
            return el("span", { class: "next-due" + (n < 0 ? " over" : ""), text: `${d.label}: ${fmtDate(d.date)} (${relDays(n).toLowerCase()})` });
          })()),
          el("td", { class: "col-date", text: fmtShortDate(a.start_date), title: fmtDate(a.start_date) }),
          el("td", { class: "col-date", text: fmtShortDate(a.submit_date), title: fmtDate(a.submit_date) }),
          el("td", { class: "people-cell col-people", text: people, title: a.participants.map((p) => p.name + (p.role ? ` (${p.role})` : "")).join("\n") }),
          el("td", { class: "col-abstract" }, a.abstract ? el("div", { class: "clamp", text: a.abstract, title: a.abstract }) : el("span", { class: "muted small", text: "—" })),
          el("td", { class: "col-info" }, a.info ? el("div", { class: "clamp", text: a.info, title: a.info }) : el("span", { class: "muted small", text: "—" })),
          el("td", { class: "num fin", text: a.submission_fee ? fmtMil(a.submission_fee) : "", title: a.submission_fee ? fmtMoney(a.submission_fee) : "" }),
          el("td", { class: "num fin", text: a.bonus_amount ? fmtMil(a.bonus_amount) : "", title: a.bonus_amount ? fmtMoney(a.bonus_amount) : "" }),
          el("td", { class: "num fin staff-fin", text: canSeeStaff() && S.personnelCost(a) ? fmtMil(S.personnelCost(a)) : "", title: canSeeStaff() ? [`Tổng ${fmtMoney(S.personnelCost(a))}`, ...(a.writer_pay ? [`Người viết${(a.progress || {}).owner_name ? " (" + a.progress.owner_name + ")" : ""}: ${fmtMoney(a.writer_pay)}`] : []), ...a.participants.filter((p) => p.pay).map((p) => `${p.name}: ${fmtMoney(p.pay)}`)].join("\n") : "" }),
          el("td", { class: "num fin staff-fin" + (S.netAmount(a) < 0 ? " neg" : ""), text: canSeeStaff() && (a.bonus_amount || a.submission_fee || a.tax_amount || S.personnelCost(a)) ? fmtMil(S.netAmount(a)) : "", title: canSeeStaff() ? `Nhận ròng ${fmtSigned(S.netAmount(a))}: chi nhân sự ${fmtMoney(S.personnelCost(a))}, thuế ${fmtMoney(a.tax_amount || 0)}` : "" }))
      );
    }
    const empty = $("#empty");
    empty.hidden = list.length > 0;
    if (!list.length && (state.search || state.status)) empty.textContent = "Không có bài nào khớp bộ lọc.";
    else if (!list.length) empty.replaceChildren("Chưa có bài nào. Bấm ", el("strong", { text: "+ Thêm bài" }), " để bắt đầu.");
  }

  /* ---------------- article dialog ---------------- */
  function moneyText(value, expr) {
    return expr || (value ? money.format(value) : "");
  }

  function personRow(p = { name: "", role: "" }) {
    const email = el("input", { name: "p_email", class: "p-email", type: "email", placeholder: "Email thành viên (giao bài)", list: "memberEmails", value: p.email || "", "aria-label": "Email thành viên được giao bài", autocomplete: "off" });
    const name = el("input", { name: "p_name", placeholder: "Họ tên", value: p.name, "aria-label": "Họ tên", list: "ownerNames" });
    // Chọn tên hoặc email của thành viên nhóm -> tự điền ô còn lại.
    name.addEventListener("change", () => {
      const m = (state.members || []).find((x) => x.name && x.name.trim().toLowerCase() === name.value.trim().toLowerCase());
      if (m && !email.value) email.value = m.email;
    });
    email.addEventListener("change", () => {
      const m = (state.members || []).find((x) => x.email === email.value.trim().toLowerCase());
      if (m && m.name && !name.value) name.value = m.name;
    });
    let pick = null;
    if (hasMemberList()) {
      const m = memberBy(p.email, p.name);
      const apply = (v) => {
        const mm = (state.members || []).find((x) => x.email === v);
        const outside = v === "__other";
        name.hidden = !outside; email.hidden = !outside;
        if (mm) { name.value = memberLabel(mm); email.value = mm.email; }
        else if (!outside) { name.value = ""; email.value = ""; }
        else { if (memberBy(email.value, "")) { name.value = ""; email.value = ""; } name.focus(); }
      };
      pick = memberSelect("Người tham gia", m ? m.email : p.name ? "__other" : "", apply);
      name.placeholder = "Họ tên người ngoài nhóm";
      email.placeholder = "Email (không bắt buộc)";
      const outside = !m && !!p.name;
      name.hidden = !outside; email.hidden = !outside;
    }
    const flags = S.authorFlags(p);
    const role = el("input", { name: "p_role", placeholder: "Vai trò", list: "roles", value: p.role, "aria-label": "Vai trò" });
    const isFirst = el("input", { type: "checkbox", name: "p_first" });
    const isCorr = el("input", { type: "checkbox", name: "p_corr" });
    isFirst.checked = flags.first; isCorr.checked = flags.corr;
    role.addEventListener("change", () => { if (S.roleIsFirst(role.value)) isFirst.checked = true; if (S.roleIsCorr(role.value)) isCorr.checked = true; });
    const roleCell = el("div", { class: "p-role" }, role,
      el("div", { class: "p-author" },
        el("label", { title: "Tác giả chính (first author)" }, isFirst, " Tác giả chính"),
        el("label", { title: "Tác giả liên hệ (corresponding author)" }, isCorr, " Tác giả liên hệ")));
    const row = el("div", { class: "person" + (pick ? " picker" : "") },
      pick ? el("div", { class: "p-pick" }, pick, name, email) : name,
      roleCell,
      pick ? null : email,
      el("div", { class: "pay-wrap staff-fin" },
        el("input", { name: "p_pay", placeholder: "Chi trả (đ), VD 5*1000000", value: moneyText(p.pay, p.pay_expr), "aria-label": "Chi trả cho người này", "data-money": true, autocomplete: "off" }),
        el("span", { class: "calc" })),
      el("button", { type: "button", class: "icon-btn", "aria-label": "Bỏ người này", text: "×", onclick: () => { row.remove(); updateMoneySummary(); } }));
    return row;
  }

  /* ---------------- tiến độ: vòng sửa ---------------- */
  function revRow(r = {}, i = 0) {
    const kind = el("select", { name: "r_kind", "aria-label": "Loại yêu cầu sửa" }, ...S.REVISION_KINDS.map(([k, l]) => el("option", { value: k, text: l })));
    kind.value = r.kind || "minor";
    const date = (name, label, v) => el("label", {}, label, el("input", { name, type: "date", value: v || "" }));
    const row = el("div", { class: "rev" },
      el("span", { class: "rev-no", text: `Vòng ${i + 1}` }),
      date("r_received", "Nhận yêu cầu sửa", r.received),
      el("label", {}, "Loại", kind),
      date("r_due", "Hạn nộp lại", r.due),
      date("r_submitted", "Đã nộp lại", r.submitted),
      el("button", { type: "button", class: "icon-btn", "aria-label": "Bỏ vòng sửa này", text: "×", onclick: () => { row.remove(); renumberRevs(); autoStatus(); } }),
      el("input", { name: "r_note", class: "rev-note", placeholder: "Ghi chú: yêu cầu chính của phản biện…", value: r.note || "", "aria-label": "Ghi chú vòng sửa" }));
    return row;
  }
  function renumberRevs() {
    document.querySelectorAll("#revRows .rev-no").forEach((e, i) => (e.textContent = `Vòng ${i + 1}`));
  }
  function readProgress() {
    const f = $("#articleForm");
    const out = {};
    for (const [k] of S.PROGRESS_DATES) out[k] = f.elements[k].value;
    out.owner_name = f.elements.owner_name.value;
    out.owner_email = f.elements.owner_email.value;
    const prev = state.editingArticle && state.editingArticle.progress;
    if (prev && prev.reminded) out.reminded = prev.reminded; // giữ lịch sử nhắc
    out.revisions = [...document.querySelectorAll("#revRows .rev")].map((r) => ({
      received: r.querySelector('[name="r_received"]').value, kind: r.querySelector('[name="r_kind"]').value,
      due: r.querySelector('[name="r_due"]').value, submitted: r.querySelector('[name="r_submitted"]').value,
      note: r.querySelector('[name="r_note"]').value,
    }));
    return out;
  }
  /* Nhập ngày tới đâu, gợi ý trạng thái tới đó (chỉ đi tới). */
  function autoStatus() {
    const f = $("#articleForm");
    let prog;
    try { prog = S.cleanProgress(readProgress()); } catch (e) { return; }
    const cur = f.elements.status.value;
    const next = S.suggestStatus(cur, { start_date: f.elements.start_date.value, submit_date: f.elements.submit_date.value, progress: prog });
    if (next !== cur) {
      f.elements.status.value = next;
      $("#statusHint").textContent = `Đã chuyển trạng thái sang “${STATUS_LABEL[next]}” theo ngày bạn nhập. Bạn vẫn đổi lại được ở ô Trạng thái.`;
    }
  }

  /* Xem trước kết quả công thức và tính chi nhân sự, nhận ròng ngay khi gõ. */
  function previewMoney(inp) {
    const calc = inp.parentElement.querySelector(".calc");
    let r = null;
    try { r = S.evalMoney(inp.value, "Số tiền"); } catch (e) { r = null; }
    if (calc) {
      calc.classList.toggle("bad", !r && !!inp.value.trim());
      calc.textContent = !inp.value.trim() ? "" : !r ? "Công thức chưa đúng" : r.expr ? "= " + fmtMoney(r.value) : "";
    }
    return r ? r.value : 0;
  }

  function updateMoneySummary() {
    const f = $("#articleForm");
    let personnel = previewMoney(f.elements.writer_pay);
    document.querySelectorAll('#peopleRows [name="p_pay"]').forEach((inp) => { personnel += previewMoney(inp); });
    const val = (n) => previewMoney(f.elements[n]);
    const net = val("bonus_amount") - val("submission_fee") - personnel - val("tax_amount");
    $("#fPersonnel").textContent = fmtMoney(personnel);
    $("#fNet").textContent = fmtSigned(net);
    $("#fNet").classList.toggle("neg", net < 0);
  }

  function openArticle(a) {
    const f = $("#articleForm");
    f.reset();
    state.editingId = a ? a.id : null;
    state.editingArticle = a || null;
    $("#dlgTitle").textContent = a ? "Sửa bài" : "Thêm bài";
    $("#btnDelete").hidden = !a || !isManager();
    $("#formError").textContent = "";
    const data = a || { status: "y_tuong", goal_month: state.month, participants: [] };
    for (const name of ["title", "product_type", "journal_rank", "journal_name", "journal_url", "status", "goal_month", "start_date", "submit_date", "info", "abstract"]) {
      f.elements[name].value = data[name] || (name === "status" ? "dang_viet" : "");
    }
    const expr = data.finance_expr || {};
    for (const k of ["submission_fee", "bonus_amount", "tax_amount", "writer_pay"]) f.elements[k].value = moneyText(data[k], expr[k]);
    const rows = $("#peopleRows");
    rows.replaceChildren(...(data.participants.length ? data.participants : [{ name: "", role: "" }]).map(personRow));
    updateMoneySummary();
    setArticleJournal(data.journal || null, data.journal_name || "");
    const prog = data.progress || {};
    f.elements.owner_name.value = prog.owner_name || "";
    f.elements.owner_email.value = prog.owner_email || "";
    setupOwnerPick(prog);
    const names = new Set([...(data.participants || []).map((p) => p.name), ...(state.members || []).map((m) => m.name)].filter(Boolean));
    $("#ownerNames").replaceChildren(...[...names].map((n) => el("option", { value: n })));
    $("#ownerEmails").replaceChildren(...(state.members || []).map((m) => el("option", { value: m.email, label: m.name || m.email })));
    $("#memberEmails").replaceChildren(...(state.members || []).map((m) => el("option", { value: m.email, label: m.name || m.email })));
    for (const [k] of S.PROGRESS_DATES) f.elements[k].value = prog[k] || "";
    $("#revRows").replaceChildren(...(prog.revisions || []).map((r, i) => revRow(r, i)));
    $("#statusHint").textContent = "";
    setupFiles(a);
    $("#articleDialog").showModal();
    f.elements.title.focus();
  }

  function setupOwnerPick(prog) {
    const f = $("#articleForm");
    const on = hasMemberList();
    document.querySelector(".owner-pick").hidden = !on;
    const free = document.querySelectorAll(".owner-free");
    if (!on) { free.forEach((x) => (x.hidden = false)); return; }
    const m = memberBy(prog.owner_email, prog.owner_name);
    const outside = !m && !!(prog.owner_name || prog.owner_email);
    const sel = memberSelect("Người phụ trách", m ? m.email : outside ? "__other" : "", (v) => {
      const mm = (state.members || []).find((x) => x.email === v);
      free.forEach((x) => (x.hidden = v !== "__other"));
      if (mm) { f.elements.owner_name.value = memberLabel(mm); f.elements.owner_email.value = mm.email; }
      else if (v !== "__other") { f.elements.owner_name.value = ""; f.elements.owner_email.value = ""; }
      else if (memberBy(f.elements.owner_email.value, "")) { f.elements.owner_name.value = ""; f.elements.owner_email.value = ""; }
    });
    sel.id = "ownerPick";
    $("#ownerPick").replaceWith(sel);
    free.forEach((x) => (x.hidden = !outside));
  }

  function readArticleForm() {
    const f = $("#articleForm");
    const v = (n) => f.elements[n].value;
    return {
      title: v("title"), product_type: v("product_type"), journal_rank: v("journal_rank"), journal_name: v("journal_name"),
      journal_url: v("journal_url"), status: v("status"), goal_month: v("goal_month"),
      start_date: v("start_date"), submit_date: v("submit_date"), info: v("info"), abstract: v("abstract"),
      ...(canSeeFinance() ? { submission_fee: v("submission_fee"), bonus_amount: v("bonus_amount"), tax_amount: v("tax_amount") } : {}),
      ...(canSeeStaff() ? { writer_pay: v("writer_pay") } : {}),
      participants: [...document.querySelectorAll("#peopleRows .person")].map((r) => ({
        name: r.querySelector('[name="p_name"]').value, role: r.querySelector('[name="p_role"]').value,
        email: r.querySelector('[name="p_email"]').value,
        first: r.querySelector('[name="p_first"]').checked, corr: r.querySelector('[name="p_corr"]').checked,
        ...(canSeeStaff() ? { pay: r.querySelector('[name="p_pay"]').value } : {}),
      })),
      journal: state.journal,
      progress: readProgress(),
    };
  }

  async function saveArticle(e) {
    e.preventDefault();
    try {
      const saved = await state.store.saveArticle(readArticleForm(), state.editingId);
      $("#articleDialog").close();
      toast(state.editingId ? "Đã lưu thay đổi." : "Đã thêm bài.");
      if (saved && saved.goal_month && state.view === "month" && saved.goal_month !== state.month) {
        state.month = saved.goal_month; // nhảy tới tháng của bài vừa lưu
      }
      await reload();
    } catch (err) {
      $("#formError").textContent = err.message || String(err);
    }
  }

  async function deleteArticle() {
    if (!state.editingId) return;
    if (!confirm("Xóa bài này? Không hoàn tác được.")) return;
    try {
      await state.store.deleteArticle(state.editingId);
      $("#articleDialog").close();
      toast("Đã xóa bài.");
      await reload();
    } catch (err) {
      $("#formError").textContent = err.message;
    }
  }

  /* ---------------- goal dialog ---------------- */
  function openGoal() {
    const g = state.goals[state.month] || { target_count: "", note: "" };
    const f = $("#goalForm");
    $("#goalDlgTitle").textContent = `Mục tiêu tháng ${monthLabel(state.month)}`;
    f.elements.target_count.value = g.target_count || "";
    f.elements.note.value = g.note || "";
    $("#goalError").textContent = "";
    $("#goalDialog").showModal();
    f.elements.target_count.focus();
  }

  async function saveGoal(e) {
    e.preventDefault();
    const f = $("#goalForm");
    try {
      await state.store.setGoal(state.month, { target_count: f.elements.target_count.value, note: f.elements.note.value });
      $("#goalDialog").close();
      toast("Đã lưu mục tiêu.");
      await reload();
    } catch (err) {
      $("#goalError").textContent = err.message;
    }
  }


  /* ---------------- tra cứu tạp chí (bản 2) ---------------- */
  const GROUPS = [["info", "Thông tin & xếp hạng"], ["guide", "Quy định tác giả"], ["template", "Template"]];
  const RATE_KEY = "paper-tracker-usd-rate";
  const jl = { results: [], picked: null, forArticle: false, source: "" };

  function linkList(name, meta) {
    const all = J.links(name, meta);
    const frag = document.createDocumentFragment();
    for (const [g, label] of GROUPS) {
      const items = all.filter((l) => l.group === g);
      if (!items.length) continue;
      frag.append(el("h4", { text: label }), el("ul", { class: "jl-links" },
        items.map((l) => el("li", {},
          el("a", { href: l.url, target: "_blank", rel: "noopener noreferrer", text: l.label }),
          l.kind === "search" ? el("span", { class: "kind", text: "tìm kiếm" }) : null))));
    }
    return frag;
  }

  function warnings(meta) {
    const out = [];
    if (meta && meta.hijacked) out.push(el("p", { class: "jl-warn", text: "OpenAlex đánh dấu tạp chí này nghi bị giả mạo (hijacked). Chỉ nộp qua trang chính thức, kiểm tra kỹ địa chỉ web và danh sách Scopus/Web of Science trước khi trả phí." }));
    return out;
  }


  /* Số liệu thời gian xử lý bài: ô nhập + nút ước tính từ Crossref. Sửa trực tiếp vào meta. */
  function statsEditor(meta, name) {
    const status = el("p", { class: "muted small jl-stat-status" });
    const inputs = {};
    const describe = () => {
      const bits = [];
      if (meta.est_n && meta.days_to_accept !== null) bits.push(`“Từ nộp tới chấp nhận” là trung vị của ${meta.est_n} bài gần đây trên Crossref`);
      if (meta.est_pub_n && meta.days_accept_to_pub !== null) bits.push(`“Từ chấp nhận tới đăng” từ ${meta.est_pub_n} bài`);
      status.textContent = bits.length ? bits.join("; ") + (meta.est_at ? ` (ước tính ngày ${fmtDate(meta.est_at)}).` : ".") : "";
    };
    const grid = el("div", { class: "jl-stats" }, J.STAT_FIELDS.map(([k, label, en, unit]) => {
      const inp = el("input", { type: "number", min: "0", max: unit === "%" ? "100" : "3650", step: "1", inputmode: "numeric", placeholder: "chưa có", "data-stat": k, "aria-label": label });
      inp.value = meta[k] ?? "";
      inp.addEventListener("input", () => {
        const n = inp.value === "" ? null : Math.round(Number(inp.value));
        meta[k] = Number.isFinite(n) && n >= 0 ? Math.min(n, unit === "%" ? 100 : 3649) : null;
        if (k === "days_to_accept") meta.est_n = 0;
        if (k === "days_accept_to_pub") meta.est_pub_n = 0;
        describe();
      });
      inputs[k] = inp;
      return el("label", {}, el("span", { text: label }), el("span", { class: "hint", text: en }), inp);
    }));
    const issn = meta.issn_l || (meta.issn && meta.issn[0]) || "";
    const btn = el("button", { type: "button", class: "btn ghost", text: "Ước tính từ Crossref", title: "Lấy ngày nhận, ngày chấp nhận, ngày đăng của tối đa 100 bài mới nhất. Chỉ gửi ISSN đi." });
    btn.disabled = !issn;
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      status.textContent = "Đang lấy lịch sử bài trên Crossref…";
      try {
        const r = await J.estimateTimes(issn);
        if (!r.est_n && !r.est_pub_n) {
          status.textContent = r.sampled
            ? "Nhà xuất bản không công bố ngày nhận / chấp nhận bài trên Crossref (thường gặp với Elsevier). Bro xem trang tạp chí và tự nhập nhé."
            : "Crossref chưa có bài nào của tạp chí này.";
          return;
        }
        if (r.est_n) { meta.days_to_accept = r.days_to_accept; meta.est_n = r.est_n; inputs.days_to_accept.value = r.days_to_accept; }
        if (r.est_pub_n) { meta.days_accept_to_pub = r.days_accept_to_pub; meta.est_pub_n = r.est_pub_n; inputs.days_accept_to_pub.value = r.days_accept_to_pub; }
        meta.est_at = r.est_at;
        describe();
      } catch (err) {
        status.textContent = err.message || String(err);
      } finally {
        btn.disabled = !issn;
      }
    });
    describe();
    const links = J.statsLinks(name, meta);
    return el("div", { class: "jl-stat-wrap" },
      el("h4", { text: "Thời gian xử lý & tỉ lệ chấp nhận" }),
      grid,
      el("div", { class: "jl-stat-actions" }, btn,
        links.map((l) => el("a", { href: l.url, target: "_blank", rel: "noopener noreferrer", text: l.label + (l.kind === "search" ? " (tìm kiếm)" : "") }))),
      status,
      el("p", { class: "muted small", text: "Quyết định đầu tiên, phản biện đầu tiên và tỉ lệ chấp nhận không có trong dữ liệu mở: bro lấy từ trang tạp chí rồi nhập vào. Số đã nhập được dùng lại khi tra lại tạp chí này." }));
  }

  /* Lấy số liệu đã nhập ở bài khác cùng tạp chí (cùng ISSN). */
  function knownStats(meta) {
    const keys = new Set([meta.issn_l, ...(meta.issn || [])].filter(Boolean));
    if (!keys.size) return;
    const others = state.articles.map((a) => a.journal).filter((j) => j && [j.issn_l, ...(j.issn || [])].some((x) => keys.has(x)));
    for (const [k] of J.STAT_FIELDS) {
      if (meta[k] !== null && meta[k] !== undefined) continue;
      const src = others.find((j) => j[k] !== null && j[k] !== undefined);
      if (src) {
        meta[k] = src[k];
        if (k === "days_to_accept") meta.est_n = src.est_n || 0;
        if (k === "days_accept_to_pub") meta.est_pub_n = src.est_pub_n || 0;
        if (src.est_at && !meta.est_at) meta.est_at = src.est_at;
      }
    }
  }

  function renderJournalCard() {
    const card = $("#journalCard");
    const meta = state.journal;
    card.hidden = !meta;
    if (!meta) return card.replaceChildren();
    const name = $("#articleForm").elements.journal_name.value.trim() || state.journalName;
    card.replaceChildren(
      el("div", { class: "jcard-head" },
        el("span", { class: "muted small", text: J.summary(meta).join(" · ") || "Đã gắn thông tin tạp chí" }),
        el("button", { type: "button", class: "btn link", text: "Bỏ thông tin tra cứu", onclick: () => setArticleJournal(null, "") })),
      ...warnings(meta),
      linkList(name, meta),
      statsEditor(meta, name));
  }

  function setArticleJournal(meta, name) {
    state.journal = meta ? S.cleanJournal(meta) : null;
    state.journalName = state.journal ? name : "";
    renderJournalCard();
  }

  function openJournal(forArticle) {
    jl.forArticle = forArticle;
    const f = $("#journalForm");
    const q = forArticle ? $("#articleForm").elements.journal_name.value.trim() : "";
    f.elements.q.value = q;
    $("#journalError").textContent = "";
    $("#journalResults").replaceChildren();
    showResults();
    $("#jlUse").textContent = forArticle ? "Dùng cho bài này" : "Thêm bài với tạp chí này";
    const rate = localStorage.getItem(RATE_KEY) || "";
    $("#jlRate").value = rate ? money.format(Number(rate)) : "";
    $("#jlApc").checked = false;
    $("#journalDialog").showModal();
    f.elements.q.focus();
    if (q.length >= 2) runLookup();
  }

  function showResults() {
    $("#journalResults").hidden = false;
    $("#journalDetail").hidden = true;
    $("#journalFoot").hidden = true;
    jl.picked = null;
  }

  async function runLookup(e) {
    if (e) e.preventDefault();
    const q = $("#journalForm").elements.q.value;
    const btn = $("#jlSubmit");
    $("#journalError").textContent = "";
    showResults();
    const list = $("#journalResults");
    list.replaceChildren(el("li", { class: "muted small", text: "Đang tra…" }));
    btn.disabled = true;
    try {
      const r = await J.search(q);
      jl.results = r.results;
      jl.source = r.source;
      renderResults();
    } catch (err) {
      list.replaceChildren();
      $("#journalError").textContent = err.message || String(err);
    } finally {
      btn.disabled = false;
    }
  }

  function renderResults() {
    const list = $("#journalResults");
    if (!jl.results.length) {
      return list.replaceChildren(el("li", { class: "muted small", text: "Không tìm thấy tạp chí nào. Thử tên đầy đủ bằng tiếng Anh, hoặc ISSN (dạng 1234-5678)." }));
    }
    const src = jl.source === "crossref" ? "Kết quả từ Crossref (OpenAlex không trả lời được), thông tin ít hơn." : "";
    list.replaceChildren(
      ...(src ? [el("li", { class: "muted small", text: src })] : []),
      ...jl.results.map((r, i) => el("li", {},
        el("button", { type: "button", onclick: () => pickResult(i) },
          el("div", { class: "jl-name" }, r.name, r.meta.hijacked ? el("span", { class: "tag-warn", text: "  ⚠ nghi giả mạo" }) : null),
          el("div", { class: "jl-sub", text: J.summary(r.meta).join(" · ") })))));
  }

  function pickResult(i) {
    const r = jl.results[i];
    if (!r) return;
    jl.picked = { ...r, meta: S.cleanJournal(r.meta) || { ...r.meta } };
    const m = jl.picked.meta;
    knownStats(m);
    const d = $("#journalDetail");
    const facts = [];
    if (m.topics && m.topics.length) facts.push(el("p", { class: "muted small", text: "Chủ đề chính: " + m.topics.join("; ") }));
    d.replaceChildren(
      el("h3", { text: r.name }),
      el("p", { class: "muted small", text: J.summary(m).join(" · ") }),
      ...facts,
      ...warnings(m),
      linkList(r.name, m),
      statsEditor(m, r.name),
      el("p", { class: "jl-hint", text: "Quy định và phí có thể đã đổi. Luôn đọc trang hướng dẫn tác giả chính thức trước khi nộp. Link có chữ “tìm kiếm” là link tìm, không phải trang chính thức." }));
    $("#journalResults").hidden = true;
    d.hidden = false;
    $("#journalFoot").hidden = false;
    $("#jlApcWrap").hidden = !m.apc_usd;
  }

  async function useJournal() {
    const r = jl.picked;
    if (!r) return;
    let fee = null;
    if ($("#jlApc").checked && r.meta.apc_usd) {
      const rate = Number($("#jlRate").value.replace(/[^\d]/g, ""));
      if (!rate) return ($("#journalError").textContent = "Nhập tỉ giá (số đồng cho 1 USD) để ghi APC vào phí nộp.");
      localStorage.setItem(RATE_KEY, String(rate));
      fee = Math.round(r.meta.apc_usd * rate);
    }
    $("#journalDialog").close();
    if (!jl.forArticle) openArticle(null);
    const f = $("#articleForm");
    f.elements.journal_name.value = r.name;
    if (r.meta.homepage) f.elements.journal_url.value = r.meta.homepage;
    if (fee !== null) f.elements.submission_fee.value = money.format(fee);
    if (fee !== null) updateMoneySummary();
    setArticleJournal(r.meta, r.name);
    toast("Đã điền thông tin tạp chí vào bài. Bấm Lưu để giữ lại.");
  }

  /* ---------------- export / import ---------------- */
  function exportBackup() {
    const data = {
      app: "paper-tracker", schema: 1, exported_at: new Date().toISOString(),
      articles: state.articles, goals: Object.values(state.goals),
    };
    download(`sao-luu-bai-bao-${S.todayISO()}.json`, JSON.stringify(data, null, 2), "application/json");
    if (state.store.kind === "cloud") toast("Tệp sao lưu chưa mã hóa. Hãy cất ở chỗ an toàn, đừng gửi lên mạng.", true);
  }

  async function importBackup(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const n = Array.isArray(data.articles) ? data.articles.length : 0;
      const msg = state.store.kind === "cloud"
        ? `Thêm ${n} bài từ tệp này vào dữ liệu chung của nhóm? Dữ liệu đang có vẫn giữ nguyên.`
        : `Khôi phục ${n} bài từ tệp này? Dữ liệu hiện có sẽ bị thay thế. Nên bấm “Sao lưu” trước.`;
      if (!confirm(msg)) return;
      const r = await state.store.replaceAll(data);
      toast(`Đã ${state.store.kind === "cloud" ? "thêm" : "khôi phục"} ${r.articles} bài, ${r.goals} mục tiêu.`);
      await reload();
    } catch (err) {
      toast("Không đọc được tệp sao lưu: " + (err.message || err), true);
    }
  }

  function exportCsv() {
    const head = ["Tên bài / sản phẩm", "Hạng báo", "Loại sản phẩm", "Tạp chí", "Link tạp chí", "ISSN", "Nhà xuất bản", "Trạng thái", "Tháng mục tiêu",
      "Ngày bắt đầu", "Ngày nộp", "Dự kiến xong bản thảo", "Xong bản thảo", "Dự kiến nộp", "Ngày chấp nhận", "Ngày đăng",
      "Số vòng sửa", "Hạn gần nhất", "Người tham gia",
      ...(canSeeFinance() ? ["Phí nộp (VND)", "Thưởng mục tiêu (VND)"] : []), ...(canSeeStaff() ? ["Chi người viết (VND)", "Chi nhân sự (VND)"] : []),
      ...(canSeeFinance() ? ["Thuế (VND)"] : []), ...(canSeeStaff() ? ["Nhận ròng (VND)"] : []), "Thông tin", "Abstract", ...J.STAT_FIELDS.map(([, label]) => label)];
    const esc = (v) => {
      let s = String(v ?? "");
      if (/^[=+\-@]/.test(s)) s = "'" + s; // tránh Excel hiểu thành công thức
      return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [head.map(esc).join(",")];
    for (const a of visibleArticles()) {
      const j = a.journal || {};
      lines.push([a.title, S.RANK_LABEL[S.rankShown(a)] || "", a.product_type, a.journal_name, a.journal_url, (j.issn || []).join(", "), j.publisher || "",
        STATUS_LABEL[a.status], a.goal_month,
        fmtDate(a.start_date), fmtDate(a.submit_date),
        ...["draft_due", "draft_done", "submit_plan", "accepted_date", "published_date"].map((k) => fmtDate((a.progress || {})[k])),
        ((a.progress || {}).revisions || []).length || "",
        (() => { const d = nextDeadline(a); return d ? `${d.label} ${fmtDate(d.date)}` : ""; })(),
        a.participants.map((p) => p.name + (p.role ? ` (${p.role})` : "") + (canSeeStaff() && p.pay ? `: ${p.pay}` : "")).join("; "),
        ...(canSeeFinance() ? [a.submission_fee || 0, a.bonus_amount || 0] : []), ...(canSeeStaff() ? [a.writer_pay || 0, S.personnelCost(a)] : []),
        ...(canSeeFinance() ? [a.tax_amount || 0] : []), ...(canSeeStaff() ? [S.netAmount(a)] : []),
        a.info, a.abstract || "", ...J.STAT_FIELDS.map(([k]) => j[k] ?? "")].map(esc).join(","));
    }
    const name = state.view === "month" ? `bai-bao-${state.month}.csv` : "bai-bao-tat-ca.csv";
    download(name, "\ufeff" + lines.join("\r\n"), "text/csv;charset=utf-8");
    if (state.store.kind === "cloud") toast("Tệp Excel chưa mã hóa. Hãy cất ở chỗ an toàn.", true);
  }

  /* ---------------- wire up ---------------- */
  function bind() {
    const statusOpts = S.STATUSES.map(([k, l]) => el("option", { value: k, text: l }));
    $("#statusSelect").append(...statusOpts);
    $("#statusFilter").append(...S.STATUSES.map(([k, l]) => el("option", { value: k, text: l })));

    $("#btnAdd").addEventListener("click", () => openArticle(null));
    $("#btnGoal").addEventListener("click", openGoal);
    $("#articleForm").addEventListener("submit", saveArticle);
    $("#goalForm").addEventListener("submit", saveGoal);
    $("#btnDelete").addEventListener("click", deleteArticle);
    $("#addPerson").addEventListener("click", () => {
      const r = personRow();
      $("#peopleRows").append(r);
      r.querySelector("input").focus();
    });
    document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));
    // Ô tiền: xem trước công thức khi gõ; rời ô thì số thường được định dạng lại, công thức giữ nguyên.
    const af = $("#articleForm");
    af.addEventListener("input", (e) => { if (e.target.matches("[data-money]")) updateMoneySummary(); });
    af.addEventListener("focusout", (e) => {
      const inp = e.target;
      if (!inp.matches || !inp.matches("[data-money]")) return;
      try {
        const r = S.evalMoney(inp.value, "Số tiền");
        if (!r.expr) inp.value = r.value ? money.format(r.value) : "";
      } catch (err) { /* giữ nguyên để người dùng sửa */ }
      updateMoneySummary();
    });
    // Ngày nộp -> gợi ý tháng mục tiêu; mọi ngày tiến độ -> gợi ý trạng thái.
    $("#articleForm").elements.submit_date.addEventListener("change", (e) => {
      const f = $("#articleForm");
      if (e.target.value && !state.editingId) f.elements.goal_month.value = e.target.value.slice(0, 7);
    });
    $("#articleForm").addEventListener("change", (e) => {
      if (e.target.type === "date" || e.target.name === "r_kind") autoStatus();
    });
    // Chọn tên người phụ trách là thành viên nhóm -> tự điền email.
    $("#articleForm").elements.owner_name.addEventListener("change", (e) => {
      const f = $("#articleForm");
      const m = (state.members || []).find((x) => x.name && x.name === e.target.value);
      if (m && !f.elements.owner_email.value) f.elements.owner_email.value = m.email;
    });
    $("#addRevision").addEventListener("click", () => {
      const n = document.querySelectorAll("#revRows .rev").length;
      const r = revRow({ received: S.todayISO(), kind: "minor" }, n);
      $("#revRows").append(r);
      autoStatus();
      r.querySelector('[name="r_due"]').focus();
    });

    $("#prevMonth").addEventListener("click", () => { state.month = shiftMonth(state.month, -1); render(); });
    $("#nextMonth").addEventListener("click", () => { state.month = shiftMonth(state.month, 1); render(); });
    $("#thisMonth").addEventListener("click", () => { state.month = S.todayISO().slice(0, 7); render(); });
    $("#monthPicker").addEventListener("change", (e) => {
      if (S.MONTH_RE.test(e.target.value)) { state.month = e.target.value; render(); }
    });
    document.querySelectorAll(".seg-btn").forEach((b) => b.addEventListener("click", () => { state.view = b.dataset.view; render(); }));
    $("#search").addEventListener("input", (e) => { state.search = e.target.value; renderRows(); });
    $("#statusFilter").addEventListener("change", (e) => { state.status = e.target.value; renderRows(); });

    $("#btnJournal").addEventListener("click", () => openJournal(false));
    $("#btnLucky").addEventListener("click", openLucky);
    $("#btnKpi").addEventListener("click", openKpi);
    $("#authorStatus").addEventListener("change", renderAuthors);
    $("#btnAuthorCsv").addEventListener("click", exportAuthorCsv);
    // Bấm logo: về trang chính (tháng này), đóng mọi hộp thoại đang mở.
    const goHome = () => {
      const inside = $("#authView").hidden && $("#lockView").hidden && $("#noAccessView").hidden;
      if (!inside || !state.store) return;
      document.querySelectorAll("dialog[open]").forEach((d) => d.close());
      $("#dataMenu").open = false;
      state.month = S.todayISO().slice(0, 7);
      state.chartFor = null;
      showView("main");
      safeReload();
      try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch (e) { /* trình duyệt cũ */ }
    };
    $("#brandHome").addEventListener("click", goHome);
    $("#brandHome").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goHome(); } });
    // Cột hiển thị của bảng theo dõi (nhớ trên máy này).
    const COLS_KEY = "paper-tracker-cols";
    let cols = {};
    try { cols = JSON.parse(localStorage.getItem(COLS_KEY) || "{}") || {}; } catch (e) { cols = {}; }
    const applyCols = () => {
      const t = $("#trackTable");
      document.querySelectorAll("[data-col]").forEach((box) => {
        const k = box.dataset.col;
        const on = k in cols ? !!cols[k] : k !== "full";
        box.checked = on;
        t.classList.toggle(k === "full" ? "show-full" : "hide-" + k, k === "full" ? on : !on);
      });
    };
    document.querySelectorAll("[data-col]").forEach((box) => box.addEventListener("change", () => {
      cols[box.dataset.col] = box.checked;
      try { localStorage.setItem(COLS_KEY, JSON.stringify(cols)); } catch (e) { /* bỏ qua */ }
      applyCols();
    }));
    applyCols();
    $("#btnUpload").addEventListener("click", uploadOne);
    $("#btnRequestReview").addEventListener("click", requestReview);
    $("#btnKpiBack").addEventListener("click", () => { showView("main"); safeReload(); });
    $("#btnKpiCsv").addEventListener("click", exportKpiCsv);
    $("#kpiForm").addEventListener("change", renderKpi);
    document.querySelectorAll("[data-kpi-range]").forEach((b) => b.addEventListener("click", () => setKpiRange(b.dataset.kpiRange)));
    const moveChart = (i) => { state.chartStart = idxMonth(i); renderYear(); };
    $("#chartPrev").addEventListener("click", () => moveChart(monthIdx(state.chartStart) - 1));
    $("#chartNext").addEventListener("click", () => moveChart(monthIdx(state.chartStart) + 1));
    $("#chartNow").addEventListener("click", () => moveChart(monthIdx(state.month) - 8));
    $("#chartSlider").addEventListener("input", (e) => moveChart(Number(e.target.value)));
    $("#btnCompose").addEventListener("click", openCompose);
    $("#composeForm").addEventListener("submit", sendCompose);
    $("#composeForm").addEventListener("input", (e) => { if (e.target.name === "subject" || e.target.name === "body") updateCompose(); });
    $("#composeOwnersOnly").addEventListener("change", renderCompose);
    $("#composeAll").addEventListener("click", () => { const cloud = state.store.kind === "cloud"; composeState.people.forEach((p) => { if (!cloud || p.member) composeState.picked.add(p.email); }); renderCompose(); });
    $("#composeNone").addEventListener("click", () => { composeState.picked.clear(); renderCompose(); });
    $("#btnLuckyBack").addEventListener("click", () => { showView("main"); safeReload(); });
    $("#luckyForm").addEventListener("submit", askLucky);
    $("#luckyForm").addEventListener("change", (e) => { if (e.target.name === "article") pickLuckyArticle(); else renderLucky(); });
    $("#btnLuckySave").addEventListener("click", saveLucky);
    $("#btnLuckyCopy").addEventListener("click", () => copyText(chatTranscript(), "Đã sao chép đoạn chat."));
    $("#btnGeminiPing").addEventListener("click", pingGemini);
    $("#chatForm").addEventListener("submit", (e) => { e.preventDefault(); const t = $("#chatInput").value; $("#chatInput").value = ""; sendChat(t); });
    $("#chatInput").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#chatForm").requestSubmit ? $("#chatForm").requestSubmit() : $("#chatForm").dispatchEvent(new Event("submit", { cancelable: true })); } });
    $("#btnChatStop").addEventListener("click", () => { if (chat.ctrl) chat.ctrl.abort(); });
    $("#btnChatNew").addEventListener("click", () => { chat.messages = []; $("#chatStatus").textContent = ""; renderChat(); });
    $("#btnLookup").addEventListener("click", () => openJournal(true));
    $("#journalForm").addEventListener("submit", runLookup);
    $("#jlBack").addEventListener("click", () => { showResults(); renderResults(); });
    $("#jlUse").addEventListener("click", useJournal);
    $("#jlRate").addEventListener("blur", (e) => {
      const d = e.target.value.replace(/[^\d]/g, "");
      e.target.value = d ? money.format(Number(d)) : "";
    });
    // Gõ sang tạp chí khác thì bỏ thông tin tra cứu cũ, để khỏi gắn nhầm.
    $("#articleForm").elements.journal_name.addEventListener("input", (e) => {
      if (state.journal && e.target.value.trim().toLowerCase() !== state.journalName.trim().toLowerCase()) setArticleJournal(null, "");
    });

    // Menu Dữ liệu: đóng sau khi chọn, hoặc khi bấm ra ngoài / Esc.
    const dataMenu = $("#dataMenu");
    dataMenu.querySelectorAll("button.menu-item").forEach((b) => b.addEventListener("click", () => { dataMenu.open = false; }));
    $("#fileImport").addEventListener("change", () => { dataMenu.open = false; });
    document.addEventListener("click", (e) => { if (dataMenu.open && !dataMenu.contains(e.target)) dataMenu.open = false; });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && dataMenu.open) { dataMenu.open = false; dataMenu.querySelector("summary").focus(); } });
    $("#btnExport").addEventListener("click", exportBackup);
    $("#fileImport").addEventListener("change", importBackup);
    $("#btnCsv").addEventListener("click", exportCsv);
    $("#btnStaffCsv").addEventListener("click", exportStaffCsv);
  }


  /* ---------------- dùng chung (Supabase): đăng nhập, thành viên ---------------- */
  let authMode = "signin";

  function showView(name) {
    $("#authView").hidden = name !== "auth";
    $("#lockView").hidden = name !== "lock";
    $("#noAccessView").hidden = name !== "noaccess";
    $("#mainView").hidden = name !== "main";
    $("#adminView").hidden = name !== "admin";
    $("#luckyView").hidden = name !== "lucky";
    $("#kpiView").hidden = name !== "kpi";
    document.body.classList.toggle("locked", name !== "main");
    const st = state.store;
    $("#userChip").hidden = !(st && st.kind === "cloud" && st.session && name !== "auth");
    if (st && st.session) $("#userEmail").textContent = st.session.email;
    $("#btnMembers").hidden = !(st && st.kind === "cloud" && isManager());
  }

  function setAuthMode(mode) {
    authMode = mode;
    const f = $("#authForm");
    $("#authTitle").textContent = { signin: "Đăng nhập nhóm", signup: "Tạo tài khoản", reset: "Quên mật khẩu" }[mode];
    $("#authSubmit").textContent = { signin: "Đăng nhập", signup: "Tạo tài khoản", reset: "Gửi link đặt lại mật khẩu" }[mode];
    $("#pwLabel").hidden = mode === "reset";
    f.elements.password.autocomplete = mode === "signup" ? "new-password" : "current-password";
    document.querySelectorAll("[data-auth-mode]").forEach((b) => (b.hidden = b.dataset.authMode === mode || (mode !== "signin" && b.dataset.authMode !== "signin")));
    $("#authError").textContent = "";
    $("#authOk").textContent = "";
  }

  async function submitAuth(e) {
    e.preventDefault();
    const st = state.store;
    const f = $("#authForm");
    const email = f.elements.email.value.trim();
    const password = f.elements.password.value;
    $("#authError").textContent = "";
    $("#authOk").textContent = "";
    if (!email) return ($("#authError").textContent = "Nhập email.");
    if (authMode !== "reset" && password.length < 8) return ($("#authError").textContent = "Mật khẩu cần ít nhất 8 ký tự.");
    const btn = $("#authSubmit");
    btn.disabled = true;
    try {
      if (authMode === "signin") {
        await st.signIn(email, password);
        f.elements.password.value = "";
        await enterCloud();
      } else if (authMode === "signup") {
        const r = await st.signUp(email, password);
        f.elements.password.value = "";
        if (r.signedIn) await enterCloud();
        else { setAuthMode("signin"); $("#authOk").textContent = "Đã tạo tài khoản. Mở email và bấm link xác nhận, rồi đăng nhập."; }
      } else {
        await st.sendReset(email);
        $("#authOk").textContent = "Nếu email có tài khoản, link đặt lại mật khẩu đã được gửi.";
      }
    } catch (err) {
      $("#authError").textContent = err.message || String(err);
    } finally {
      btn.disabled = false;
    }
  }

  async function enterCloud() {
    const st = state.store;
    if (!st.session) { setAuthMode(authMode); return showView("auth"); }
    $("#noAccessError").textContent = "";
    try {
      await st.loadMe();
    } catch (err) {
      if (!st.session) { showView("auth"); $("#authError").textContent = err.message; return; }
      $("#noAccessEmail").textContent = st.session.email;
      $("#noAccessError").textContent = "Không đọc được danh sách thành viên: " + err.message +
        ". Kiểm tra đã chạy tệp supabase/setup.sql trên Supabase chưa.";
      return showView("noaccess");
    }
    if (!st.me) {
      $("#noAccessEmail").textContent = st.session.email;
      return showView("noaccess");
    }
    try {
      await st.loadVault();
    } catch (err) {
      toast("Không đọc được mật khẩu nhóm: " + err.message, true);
      return;
    }
    if (!st.vault) return showLock(isManager() ? "create" : "wait");
    if (!(await st.tryCachedKey())) return showLock("unlock");
    showView("main");
    $("#storageNote").textContent = `Dữ liệu dùng chung, đã mã hóa · ${ROLE_LABEL[myRole()] || "thành viên"}` + (isManager() ? "" : " · chỉ hiện bài được giao cho bạn");
    $("#tagline").title = $("#storageNote").textContent;
    try { state.members = await st.listMembers(); } catch (e) { state.members = null; }
    await safeReload();
    if (st.unreadable) toast(`${st.unreadable} bài không mở được bằng mật khẩu nhóm hiện tại.`, true);
  }
  /* Tải dữ liệu; lỗi thì hiện băng báo lỗi kèm nút Thử lại thay vì đứng im. Hết phiên thì về màn đăng nhập. */
  async function safeReload() {
    const alive = () => typeof document !== "undefined" && !!document;
    try {
      await reload();
      if (alive()) $("#loadError").hidden = true;
      return true;
    } catch (err) {
      if (!alive()) return false; // trang đã đóng
      const st = state.store;
      if (st && st.kind === "cloud" && !st.session) {
        setAuthMode("signin");
        showView("auth");
        $("#authError").textContent = err.message || "Phiên đăng nhập đã hết hạn, hãy đăng nhập lại.";
        return false;
      }
      $("#loadErrorText").textContent = "Chưa tải được dữ liệu: " + (err.message || String(err));
      $("#loadError").hidden = false;
      return false;
    }
  }

  let lockMode = "unlock";
  function showLock(mode) {
    lockMode = mode;
    const f = $("#lockForm");
    f.reset();
    $("#lockError").textContent = "";
    $("#lockTitle").textContent = { unlock: "Nhập mật khẩu nhóm", create: "Tạo mật khẩu nhóm", wait: "Chưa có mật khẩu nhóm" }[mode];
    const intro = $("#lockIntro");
    if (mode === "create") {
      intro.className = "small lock-warn";
      intro.textContent = `Dữ liệu sẽ được mã hóa bằng mật khẩu này ngay trên máy trước khi lưu lên mạng. Ghi lại ở chỗ an toàn và báo cho thành viên. Nếu quên, không ai (kể cả nhà cung cấp) mở lại được dữ liệu. Ít nhất ${S.MIN_GROUP_PASS} ký tự.`;
    } else if (mode === "wait") {
      intro.className = "muted small";
      intro.textContent = "Quản trị nhóm chưa tạo mật khẩu nhóm. Khi quản trị tạo xong, bấm Thử lại.";
    } else {
      intro.className = "muted small";
      intro.textContent = "Dữ liệu của nhóm đã được mã hóa. Nhập mật khẩu nhóm (hỏi quản trị nếu chưa có). Mỗi máy chỉ cần nhập một lần.";
    }
    $("#lockPassLabel").hidden = mode === "wait";
    $("#lockPass2Label").hidden = mode !== "create";
    $("#lockSubmit").textContent = { unlock: "Mở khóa", create: "Tạo mật khẩu nhóm", wait: "Thử lại" }[mode];
    showView("lock");
    if (mode !== "wait") f.elements.pass.focus();
  }

  async function submitLock(e) {
    e.preventDefault();
    const st = state.store;
    const f = $("#lockForm");
    const btn = $("#lockSubmit");
    $("#lockError").textContent = "";
    btn.disabled = true;
    try {
      if (lockMode === "wait") return await enterCloud();
      const pass = f.elements.pass.value;
      if (!pass) throw new S.ValidationError("Nhập mật khẩu nhóm.");
      if (lockMode === "create") {
        if (pass !== f.elements.pass2.value) throw new S.ValidationError("Hai lần nhập không khớp.");
        await st.createVault(pass);
        toast("Đã tạo mật khẩu nhóm.");
      } else {
        btn.textContent = "Đang mở khóa…";
        await st.unlock(pass);
      }
      f.reset();
      await enterCloud();
    } catch (err) {
      $("#lockError").textContent = err.message || String(err);
      if (lockMode === "unlock") btn.textContent = "Mở khóa";
    } finally {
      btn.disabled = false;
    }
  }

  async function changeGroupPass(e) {
    e.preventDefault();
    const f = $("#groupPassForm");
    $("#groupPassError").textContent = "";
    try {
      if (f.elements.pass.value !== f.elements.pass2.value) throw new S.ValidationError("Hai lần nhập mật khẩu mới không khớp.");
      await state.store.changeGroupPassword(f.elements.old.value, f.elements.pass.value);
      f.reset();
      toast("Đã đổi mật khẩu nhóm. Báo mật khẩu mới cho cả nhóm.");
    } catch (err) {
      $("#groupPassError").textContent = err.message;
    }
  }

  async function logout() {
    await state.store.signOut();
    state.articles = [];
    state.goals = {};
    setAuthMode("signin");
    showView("auth");
  }

  /* ---------------- soạn email nhắc việc (nhiều người) ---------------- */
  const CLOSED = new Set(["da_dang", "tu_choi"]);
  const COMPOSE_KEY = "paper-tracker-compose";
  const DEFAULT_SUBJECT = "Nhắc việc: cập nhật tiến độ bài báo";
  const DEFAULT_BODY = "Chào {ten},\n\nMình nhắc bạn cập nhật tiến độ các bài đang phụ trách:\n{bai}\n\nBạn cập nhật trên app giúp mình, hoặc báo nếu cần lùi hạn nhé: {link}\n\nCảm ơn bạn!";
  /* Người nhận: người phụ trách (và người tham gia có email) của các bài chưa đăng / chưa bị từ chối. */
  function composePeople(ownersOnly) {
    const by = new Map();
    const memberName = (e) => ((state.members || []).find((m) => m.email === e) || {}).name || "";
    const add = (email, name, a, role) => {
      const e = String(email || "").trim().toLowerCase();
      if (!e) return;
      const p = by.get(e) || { email: e, name: name || memberName(e), items: [] };
      if (!p.name && name) p.name = name;
      if (!p.items.some((x) => x.a.id === a.id)) {
        const d = nextDeadline(a);
        p.items.push({ a, role, d, days: d ? S.daysBetween(S.todayISO(), d.date) : null });
      }
      by.set(e, p);
    };
    for (const a of state.articles) {
      if (CLOSED.has(a.status)) continue;
      const prog = a.progress || {};
      if (prog.owner_email) add(prog.owner_email, prog.owner_name, a, "phụ trách");
      if (!ownersOnly) for (const p of a.participants || []) if (p.email) add(p.email, p.name, a, p.role || "tham gia");
    }
    for (const p of by.values()) {
      p.items.sort((x, y) => (x.d ? x.d.date : "9999").localeCompare(y.d ? y.d.date : "9999"));
      p.soonest = p.items.find((x) => x.d) || null;
      p.member = isGroupMember(p.email);
    }
    return [...by.values()].sort((x, y) => (x.soonest ? x.soonest.d.date : "9999").localeCompare(y.soonest ? y.soonest.d.date : "9999") || x.email.localeCompare(y.email));
  }
  const relShort = (n) => (n < 0 ? `quá hạn ${-n} ngày` : n === 0 ? "hôm nay" : `còn ${n} ngày`);
  function composeText(tpl, p) {
    const list = p.items.map((x) => `- ${x.a.title}` + (x.d ? `: ${x.d.label} ${fmtDate(x.d.date)} (${relShort(x.days)})` : ": chưa có hạn")).join("\n");
    return String(tpl).replace(/\{ten\}/g, p.name || "bạn").replace(/\{bai\}/g, list).replace(/\{link\}/g, appUrl());
  }
  let composeState = { people: [], picked: new Set() };
  function renderCompose() {
    const f = $("#composeForm");
    const cloud = state.store && state.store.kind === "cloud";
    composeState.people = composePeople($("#composeOwnersOnly").checked);
    const list = $("#composeList");
    if (!composeState.people.length) {
      list.replaceChildren(el("li", { class: "muted small", text: "Chưa có bài nào chưa xong có email người phụ trách. Ghi email ở mục Tiến độ của từng bài (hoặc ở Người tham gia) để nhắc." }));
    } else {
      list.replaceChildren(...composeState.people.map((p) => {
        const can = !cloud || p.member;
        if (!can) composeState.picked.delete(p.email);
        const cb = el("input", { type: "checkbox", disabled: can ? null : true, "aria-label": "Chọn " + p.email });
        cb.checked = composeState.picked.has(p.email);
        cb.addEventListener("change", () => { if (cb.checked) composeState.picked.add(p.email); else composeState.picked.delete(p.email); updateCompose(); });
        return el("li", { class: can ? "" : "off" }, el("label", {}, cb,
          el("span", { class: "c-who" }, el("strong", { text: p.name || p.email }), p.name ? ` · ${p.email}` : "", can ? "" : " · chưa là thành viên nhóm, thêm ở tab Quản trị để gửi"),
          el("span", { class: "c-arts" }, ...p.items.slice(0, 4).flatMap((x, i) => [i ? el("br") : null,
            `${x.a.title.slice(0, 60)}${x.a.title.length > 60 ? "…" : ""} (${x.role})`,
            x.d ? el("span", { class: x.days < 0 ? "over" : x.days <= 7 ? "soon" : "" }, ` · ${x.d.label} ${fmtDate(x.d.date)}, ${relShort(x.days)}`) : " · chưa có hạn"]),
            p.items.length > 4 ? el("span", {}, el("br"), `và ${p.items.length - 4} bài nữa`) : null)));
      }));
    }
    $("#composeInAppWrap").hidden = !cloud;
    $("#composeNote").textContent = cloud ? "" : "Gửi email cần bản dùng chung; ở đây nút gửi sẽ mở hộp thư trên máy cho từng người.";
    updateCompose();
  }
  function updateCompose() {
    const f = $("#composeForm");
    const picked = composeState.people.filter((p) => composeState.picked.has(p.email));
    $("#composeCount").textContent = `Người nhận (${picked.length}/${composeState.people.length})`;
    const cloud = state.store && state.store.kind === "cloud";
    $("#composeSend").textContent = picked.length ? `${cloud ? "Gửi email" : "Mở hộp thư"} (${picked.length} người)` : (cloud ? "Gửi email" : "Mở hộp thư");
    $("#composeSend").disabled = !picked.length;
    const first = picked[0] || composeState.people[0];
    $("#composePreviewTitle").textContent = first ? `Xem trước: email gửi ${first.name || first.email}` : "Xem trước";
    $("#composePreview").textContent = first ? `Tiêu đề: ${composeText(f.elements.subject.value, first).replace(/[\r\n]+/g, " ")}\n\n${composeText(f.elements.body.value, first)}` : "";
    try { localStorage.setItem(COMPOSE_KEY, JSON.stringify({ subject: f.elements.subject.value, body: f.elements.body.value })); } catch (e) { /* bỏ qua */ }
  }
  function openCompose() {
    const f = $("#composeForm");
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(COMPOSE_KEY) || "{}"); } catch (e) { saved = {}; }
    f.elements.subject.value = saved.subject || DEFAULT_SUBJECT;
    f.elements.body.value = saved.body || DEFAULT_BODY;
    composeState.picked = new Set();
    $("#composeError").textContent = "";
    $("#composeResults").hidden = true;
    $("#composeResults").replaceChildren();
    renderCompose();
    // Mặc định chọn sẵn người có việc quá hạn hoặc đến hạn trong 7 ngày.
    const cloud = state.store && state.store.kind === "cloud";
    for (const p of composeState.people) if (p.soonest && p.soonest.days <= 7 && (!cloud || p.member)) composeState.picked.add(p.email);
    renderCompose();
    $("#composeDialog").showModal();
  }
  async function sendCompose(e) {
    e.preventDefault();
    const f = $("#composeForm");
    const picked = composeState.people.filter((p) => composeState.picked.has(p.email));
    $("#composeError").textContent = "";
    if (!picked.length) return ($("#composeError").textContent = "Chọn ít nhất một người.");
    if (!f.elements.subject.value.trim() || !f.elements.body.value.trim()) return ($("#composeError").textContent = "Cần tiêu đề và nội dung.");
    const msgs = picked.map((p) => ({ p, to: p.email, name: p.name, subject: composeText(f.elements.subject.value, p).replace(/[\r\n]+/g, " ").trim().slice(0, 200), text: composeText(f.elements.body.value, p).slice(0, 4000) }));
    if (state.store.kind !== "cloud") {
      for (const m of msgs) openMail(m.to, m.subject, m.text);
      return toast(`Đã mở hộp thư cho ${msgs.length} người.`);
    }
    if (!confirm(`Gửi ${msgs.length} email nhắc tới: ${msgs.map((m) => m.to).join(", ")}?`)) return;
    const btn = $("#composeSend");
    btn.disabled = true;
    const results = [];
    try {
      for (let i = 0; i < msgs.length; i += 20) {
        const chunk = msgs.slice(i, i + 20);
        try {
          const r = await state.store.sendEmails(chunk.map(({ to, name, subject, text }) => ({ to, name, subject, text })));
          r.results.forEach((res, j) => results.push({ m: chunk[j], ok: res.ok, error: res.error }));
        } catch (err) {
          chunk.forEach((m) => results.push({ m, ok: false, error: err.message || String(err) }));
        }
      }
      if (f.elements.inapp.checked) {
        for (const r of results.filter((x) => x.ok)) {
          const it = r.m.p.soonest || r.m.p.items[0];
          await state.store.sendReminder(r.m.to, { article_id: it.a.id, title: r.m.p.items.length > 1 ? `${it.a.title} và ${r.m.p.items.length - 1} bài khác` : it.a.title, label: "Nhắc việc", date: it.d ? it.d.date : "", message: r.m.text }).catch(() => {});
        }
      }
      const okN = results.filter((x) => x.ok).length;
      $("#composeResults").hidden = false;
      $("#composeResults").replaceChildren(...results.map((x) => el("li", { class: x.ok ? "ok" : "bad", text: `${x.ok ? "✓ Đã gửi" : "✗ Chưa gửi được"}: ${x.m.name ? x.m.name + " · " : ""}${x.m.to}${x.ok ? "" : " (" + x.error + ")"}` })));
      for (const x of results) if (x.ok) composeState.picked.delete(x.m.to);
      renderCompose();
      toast(okN === results.length ? `Đã gửi ${okN} email nhắc.` : `Đã gửi ${okN}/${results.length} email; xem lỗi trong cửa sổ.`, okN !== results.length);
    } finally {
      btn.disabled = composeState.picked.size === 0;
    }
  }

  /* ---------------- KPI nhân sự ---------------- */
  const KPI_GROUPS = [
    ["writing", "Ý tưởng / đang viết", ["y_tuong", "dang_viet"]],
    ["waiting", "Đã nộp, chờ / phản biện", ["da_nop", "phan_bien", "da_nop_sua"]],
    ["revise", "Cần sửa", ["sua_bai"]],
    ["accepted", "Chấp nhận / đăng", ["chap_nhan", "da_dang"]],
    ["rejected", "Từ chối", ["tu_choi"]],
  ];
  const groupOf = (st) => (KPI_GROUPS.find((g) => g[2].includes(st)) || KPI_GROUPS[0])[0];
  /* Mốc có hạn đã làm xong: đúng hạn nếu ngày làm xong không trễ hơn ngày dự kiến. */
  function timeliness(a) {
    const p = a.progress || {};
    const done = [], late = [];
    const check = (due, at) => { if (due && at) (at <= due ? done : late).push(1); };
    check(p.draft_due, p.draft_done);
    check(p.submit_plan, a.submit_date);
    for (const r of p.revisions || []) check(r.due, r.submitted);
    return { ontime: done.length, late: late.length };
  }
  function kpiPeople(arts, role) {
    const by = new Map();
    const add = (email, name, a, how) => {
      const key = email ? "e:" + String(email).toLowerCase() : name ? "n:" + normName(name) : "";
      if (!key) return;
      const p = by.get(key) || { key, email: email ? String(email).toLowerCase() : "", name: name || email, arts: new Map() };
      if (!p.arts.has(a.id)) p.arts.set(a.id, { a, how: new Set() });
      p.arts.get(a.id).how.add(how);
      by.set(key, p);
    };
    for (const a of arts) {
      const prog = a.progress || {};
      if (role !== "participant" && (prog.owner_email || prog.owner_name)) add(prog.owner_email, prog.owner_name, a, "phụ trách");
      if (role !== "owner") for (const p of a.participants || []) add(p.email, p.name, a, p.role || "tham gia");
    }
    const today = S.todayISO();
    return [...by.values()].map((p) => {
      const items = [...p.arts.values()];
      const c = { total: items.length, writing: 0, waiting: 0, revise: 0, accepted: 0, rejected: 0, top: 0, overdue: 0, ontime: 0, late: 0, reviews: 0, changes: 0 };
      if (p.email) {
        const ids = new Set(items.map((x) => x.a.id));
        for (const r of state.reviews || []) {
          if (r.requested_by !== p.email || !ids.has(r.article_id) || r.status === "cancelled") continue;
          c.reviews++;
          if (r.status === "changes") c.changes++;
        }
      }
      for (const { a } of items) {
        c[groupOf(a.status)]++;
        const r = S.rankShown(a);
        if (r === "q1" || r === "q2") c.top++;
        if (S.openDeadlines(a).some((d) => d.date < today)) c.overdue++;
        const t = timeliness(a);
        c.ontime += t.ontime; c.late += t.late;
      }
      return { ...p, items, c };
    }).sort((x, y) => y.c.total - x.c.total || y.c.accepted - x.c.accepted || String(x.name).localeCompare(String(y.name), "vi"));
  }
  const kpiState = { open: new Set() };
  function kpiScope() {
    const f = $("#kpiForm");
    const from = f.elements.from.value, to = f.elements.to.value;
    return state.articles.filter((a) => (!from || a.goal_month >= from) && (!to || a.goal_month <= to));
  }
  function renderKpi() {
    const f = $("#kpiForm");
    const role = f.elements.role.value;
    const all = kpiPeople(kpiScope(), role);
    // Danh sách người để lọc: thành viên nhóm + người có trong bài.
    const sel = f.elements.person, keep = sel.value;
    const opts = new Map();
    for (const m of state.members || []) opts.set("e:" + m.email, m.name || m.email);
    for (const p of kpiPeople(state.articles, "any")) if (!opts.has(p.key)) opts.set(p.key, p.name);
    sel.replaceChildren(el("option", { value: "", text: "Tất cả" }), ...[...opts].sort((x, y) => String(x[1]).localeCompare(String(y[1]), "vi")).map(([k, n]) => el("option", { value: k, text: n })));
    sel.value = opts.has(keep) ? keep : "";
    const list = sel.value ? all.filter((p) => p.key === sel.value) : all;
    if (sel.value && !list.length) kpiState.open.add(sel.value);
    // Thẻ tổng.
    const sum = (k) => list.reduce((s, p) => s + p.c[k], 0);
    const uniq = new Set(list.flatMap((p) => p.items.map((x) => x.a.id)));
    const ontime = sum("ontime"), late = sum("late");
    const card = (label, value, note) => el("article", { class: "card stat" }, el("h3", { text: label }), el("p", { class: "stat-num", text: String(value) }), note ? el("p", { class: "muted small", text: note }) : null);
    $("#kpiCards").replaceChildren(
      card(sel.value ? "Số bài" : "Số bài (không trùng)", uniq.size, sel.value ? "" : `${list.length} nhân sự`),
      card("Đang viết", sum("writing"), ""),
      card("Đã nộp, đang chờ", sum("waiting") + sum("revise"), sum("revise") ? `${sum("revise")} bài cần sửa` : ""),
      card("Chấp nhận / đăng", sum("accepted"), sum("rejected") ? `${sum("rejected")} bài bị từ chối` : ""),
      card("Đúng hạn", ontime + late ? Math.round((ontime * 100) / (ontime + late)) + "%" : "—", ontime + late ? `${ontime}/${ontime + late} mốc có hạn` : "chưa có mốc nào để tính"),
    );
    $("#kpiTitle").textContent = sel.value ? `KPI của ${(list[0] && list[0].name) || opts.get(sel.value)}` : "Theo nhân sự";
    $("#kpiSummary").textContent = list.length ? `${list.length} người · bấm một người để xem từng bài` : "";
    $("#kpiEmpty").hidden = list.length > 0;
    const pct = (p) => (p.c.ontime + p.c.late ? Math.round((p.c.ontime * 100) / (p.c.ontime + p.c.late)) + "%" : "—");
    const rows = [];
    for (const p of list) {
      const open = kpiState.open.has(p.key);
      rows.push(el("tr", { class: "kpi-person" + (open ? " open" : ""), tabindex: "0", onclick: () => { if (open) kpiState.open.delete(p.key); else kpiState.open.add(p.key); renderKpi(); } },
        el("td", {}, el("div", { class: "t-main", text: p.name || p.email }), p.email && p.name !== p.email ? el("div", { class: "muted small", text: p.email }) : null),
        el("td", { class: "num", text: String(p.c.total) }),
        el("td", { class: "num", text: String(p.c.writing || "") }),
        el("td", { class: "num", text: String(p.c.waiting || "") }),
        el("td", { class: "num", text: String(p.c.revise || "") }),
        el("td", { class: "num strong", text: String(p.c.accepted || "") }),
        el("td", { class: "num", text: String(p.c.rejected || "") }),
        el("td", { class: "num", text: String(p.c.top || "") }),
        el("td", { class: "num" + (p.c.overdue ? " bad" : ""), text: String(p.c.overdue || "") }),
        el("td", { class: "num", text: pct(p) }),
        el("td", { class: "num", text: String(p.c.reviews || "") }),
        el("td", { class: "num", text: String(p.c.changes || "") })));
      if (open) {
        rows.push(el("tr", { class: "kpi-detail" }, el("td", { colspan: "12" }, el("table", {}, el("tbody", {}, ...p.items
          .sort((x, y) => y.a.goal_month.localeCompare(x.a.goal_month))
          .map(({ a, how }) => {
            const d = nextDeadline(a);
            const r = S.rankShown(a);
            const n = d ? S.daysBetween(S.todayISO(), d.date) : null;
            return el("tr", { onclick: (e) => { e.stopPropagation(); showView("main"); openArticle(a); } },
              el("td", {}, el("div", { class: "t-main", text: a.title }), el("div", { class: "muted small", text: [a.journal_name, "Tháng " + monthLabel(a.goal_month), [...how].join(", ")].filter(Boolean).join(" · ") })),
              el("td", {}, r ? el("span", { class: `rank r-${r}${a.journal_rank ? "" : " guess"}`, text: S.RANK_LABEL[r] }) : ""),
              el("td", {}, el("span", { class: `pill s-${a.status}`, text: STATUS_LABEL[a.status] || a.status })),
              el("td", { class: "small" + (n !== null && n < 0 ? " bad" : ""), text: d ? `${d.label}: ${fmtDate(d.date)} (${relDays(n).toLowerCase()})` : "" }));
          }))))));
      }
    }
    $("#kpiRows").replaceChildren(...rows);
  }
  function setKpiRange(kind) {
    const f = $("#kpiForm");
    const now = S.todayISO().slice(0, 7);
    if (kind === "year") { f.elements.from.value = now.slice(0, 4) + "-01"; f.elements.to.value = now.slice(0, 4) + "-12"; }
    if (kind === "6m") { f.elements.from.value = shiftMonth(now, -5); f.elements.to.value = now; }
    if (kind === "all") { f.elements.from.value = ""; f.elements.to.value = ""; }
    renderKpi();
  }
  function openKpi() {
    const f = $("#kpiForm");
    if (!f.elements.from.value && !f.elements.to.value && !f.dataset.init) { f.dataset.init = "1"; setKpiRange("year"); }
    showView("kpi");
    renderKpi();
  }
  function exportKpiCsv() {
    const f = $("#kpiForm");
    const list = kpiPeople(kpiScope(), f.elements.role.value).filter((p) => !f.elements.person.value || p.key === f.elements.person.value);
    const esc = (v) => { let s = String(v ?? ""); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const lines = [["Nhân sự", "Email", "Số bài", "Ý tưởng / đang viết", "Đã nộp, chờ / phản biện", "Cần sửa", "Chấp nhận / đăng", "Từ chối", "Q1 / Q2", "Quá hạn", "Mốc đúng hạn", "Mốc trễ hạn", "Lần gửi duyệt", "Lần phải sửa lại"].map(esc).join(",")];
    for (const p of list) lines.push([p.name, p.email, p.c.total, p.c.writing, p.c.waiting, p.c.revise, p.c.accepted, p.c.rejected, p.c.top, p.c.overdue, p.c.ontime, p.c.late, p.c.reviews, p.c.changes].map(esc).join(","));
    lines.push("");
    lines.push(["Nhân sự", "Vai trò trong bài", "Bài", "Hạng", "Trạng thái", "Tháng mục tiêu", "Hạn gần nhất"].map(esc).join(","));
    for (const p of list) for (const { a, how } of p.items) {
      const d = nextDeadline(a);
      lines.push([p.name, [...how].join(", "), a.title, S.RANK_LABEL[S.rankShown(a)] || "", STATUS_LABEL[a.status], a.goal_month, d ? `${d.label} ${fmtDate(d.date)}` : ""].map(esc).join(","));
    }
    download(`kpi-nhan-su-${f.elements.from.value || "dau"}-${f.elements.to.value || "nay"}.csv`, "\ufeff" + lines.join("\r\n"), "text/csv;charset=utf-8");
    if (state.store.kind === "cloud") toast("Tệp Excel chưa mã hóa. Hãy cất ở chỗ an toàn.", true);
  }

  /* ---------------- tab Ngày đẹp nộp bài ---------------- */
  const L = window.PaperLucky;
  function luckyInputs() {
    const f = $("#luckyForm");
    const who = L.person(f.elements.birth.value);
    const from = f.elements.from.value, to = f.elements.to.value;
    return { f, who, from, to, days: L.range(from, to, who) };
  }
  function renderLucky() {
    const { who, from, to, days } = luckyInputs();
    $("#luckyError").textContent = "";
    $("#luckyWho").textContent = who ? `Tuổi ${who.tuoi} (âm lịch ${who.lunar.day}/${who.lunar.month}/${who.lunar.year}), mệnh ${who.menh}` : "";
    $("#luckyTableTitle").textContent = days.length ? `Lịch ${fmtDate(from)} đến ${fmtDate(to)}` : "Lịch các ngày";
    const tag = (cls, text) => el("span", { class: "tag " + cls, text });
    $("#luckyRows").replaceChildren(...(days.length ? days.map((d) => el("tr", { class: d.xung ? "bad" : d.hoangdao && d.hop ? "good" : "" },
      el("td", { text: `${d.thu}, ${fmtDate(d.date)}` }),
      el("td", { text: d.lunar }),
      el("td", { text: `${d.canchi} (${d.napam})` }),
      el("td", {}, tag(d.hoangdao ? "hd" : "hk", `${d.sao} · ${d.hoangdao ? "hoàng đạo" : "hắc đạo"}`)),
      el("td", {}, d.xung ? tag("xung", "xung tuổi") : d.hop ? tag("hop", d.hop) : who ? "" : "—"),
      el("td", { class: "small", text: d.gio.join(", ") }))) : [el("tr", {}, el("td", { colspan: "6", class: "muted", text: "Chọn khoảng ngày (tối đa 62 ngày) để xem lịch." }))]));
    if (to && from && L.range(from, to, null, 63).length > 62) $("#luckyError").textContent = "Khoảng ngày dài hơn 62 ngày, app chỉ xét 62 ngày đầu.";
  }
  function openLucky() {
    const f = $("#luckyForm");
    const sel = f.elements.article;
    const keep = sel.value;
    sel.replaceChildren(el("option", { value: "", text: "Không chọn bài" }),
      ...state.articles.filter((a) => !["chap_nhan", "da_dang", "tu_choi"].includes(a.status)).map((a) => el("option", { value: String(a.id), text: a.title.slice(0, 80) })));
    sel.value = keep;
    if (f.elements.hour.options.length === 1) f.elements.hour.append(...L.CHI.map((c, i) => el("option", { value: c, text: `${c} (${String((i * 2 + 23) % 24).padStart(2, "0")}h–${String((i * 2 + 1) % 24).padStart(2, "0")}h)` })));
    if (!f.elements.from.value) f.elements.from.value = S.todayISO();
    if (!f.elements.to.value) f.elements.to.value = L.addDays(S.todayISO(), 30);
    $("#luckyError").textContent = "";
    showView("lucky");
    renderLucky();
  }
  function pickLuckyArticle() {
    const f = $("#luckyForm");
    const a = state.articles.find((x) => String(x.id) === f.elements.article.value);
    if (!a) return;
    const first = (a.participants || [])[0];
    if (first && !f.elements.author.value) f.elements.author.value = first.name;
    const plan = (a.progress || {}).submit_plan;
    if (plan && plan >= S.todayISO()) {
      f.elements.from.value = S.todayISO() > L.addDays(plan, -14) ? S.todayISO() : L.addDays(plan, -14);
      f.elements.to.value = plan;
    }
    renderLucky();
  }
  /* Chat với Gemini: mỗi lượt gửi kèm bối cảnh (ngày sinh, bảng ngày) đang có trên trang. */
  const chat = { messages: [], busy: false, ctrl: null, timer: null, author: "", articleId: "", model: "" };
  const cleanAi = (t) => String(t || "").replace(/\*\*/g, "").replace(/^#+\s*/gm, "");
  function luckyContext() {
    const { f, who, days } = luckyInputs();
    if (!who) throw new S.ValidationError("Nhập ngày sinh của tác giả đứng đầu ở trên trước.");
    if (!days.length) throw new S.ValidationError("Chọn khoảng ngày hợp lệ ở trên (đến ngày không trước từ ngày).");
    return {
      birth_date: f.elements.birth.value, birth_hour: f.elements.hour.value, gender: f.elements.gender.value,
      birth_lunar: `${who.lunar.day}/${who.lunar.month}/${who.lunar.year}`, tuoi: who.tuoi, menh: who.menh,
      note: f.elements.note.value.trim().slice(0, 300),
      days: days.map((d) => ({ date: d.date, thu: d.thu, lunar: d.lunar, canchi: d.canchi, napam: d.napam, sao: d.sao, hoangdao: d.hoangdao, xung: d.xung, hop: d.hop, gio: d.gio })),
    };
  }
  function renderChat() {
    const log = $("#chatLog");
    const items = chat.messages.map((m) => el("div", { class: `chat-msg ${m.role}${m.typing ? " typing" : ""}${m.error ? " error" : ""}` },
      el("span", { class: "who", text: m.error ? "Lỗi" : m.role === "user" ? "Bạn" : "Gemini" }), m.text));
    chat.empty = chat.empty || $("#chatEmpty");
    log.replaceChildren(...(items.length ? items : [chat.empty]));
    log.scrollTop = log.scrollHeight;
    const has = chat.messages.some((m) => m.role === "model" && !m.error && m.text);
    $("#btnLuckyCopy").disabled = !has;
    $("#btnChatNew").disabled = chat.busy || !chat.messages.length;
    $("#btnLuckySave").hidden = !has || !chat.articleId;
    $("#btnChatSend").disabled = chat.busy;
    $("#btnLuckyAsk").disabled = chat.busy;
    $("#btnChatStop").hidden = !chat.busy;
  }
  async function sendChat(text) {
    if (chat.busy) return;
    text = String(text || "").trim();
    if (!text) return;
    if (state.store.kind !== "cloud") { $("#chatStatus").textContent = "Chat với Gemini cần bản dùng chung (Supabase). Bảng lịch bên dưới vẫn dùng được."; return; }
    let context;
    try { context = luckyContext(); } catch (e) { $("#chatStatus").textContent = e.message; return; }
    const f = $("#luckyForm");
    chat.author = f.elements.author.value.trim();
    chat.articleId = f.elements.article.value;
    chat.messages = chat.messages.filter((m) => !m.error);
    const user = { role: "user", text };
    const reply = { role: "model", text: "", typing: true };
    chat.messages.push(user, reply);
    chat.busy = true;
    chat.ctrl = new AbortController();
    const t0 = Date.now();
    let first = false, stopped = false, timedOut = false;
    const tick = () => {
      const sec = Math.round((Date.now() - t0) / 1000);
      $("#chatStatus").textContent = first ? `Gemini đang trả lời… ${sec} giây` : `Đang chờ Gemini… ${sec} giây`;
      if (!first && sec >= 90) { timedOut = true; chat.ctrl.abort(); }
    };
    chat.timer = setInterval(tick, 1000);
    tick();
    renderChat();
    try {
      const history = chat.messages.filter((m) => !m.error && m !== reply && m.text).map((m) => ({ role: m.role, text: m.text }));
      const out = await state.store.askGemini({ ...context, mode: "chat", stream: true, messages: history }, {
        signal: chat.ctrl.signal,
        onText: (t) => { first = true; reply.text = cleanAi(reply.text + t); renderChat(); },
      });
      if (!reply.text) reply.text = cleanAi(out.text);
      chat.model = out.model || chat.model;
      reply.typing = false;
      $("#chatStatus").textContent = `${out.model || "Gemini"} trả lời sau ${Math.round((Date.now() - t0) / 100) / 10} giây. Chỉ để tham khảo theo phong tục.${out.warning ? " " + out.warning : ""}`;
    } catch (e) {
      reply.typing = false;
      stopped = e && e.name === "AbortError";
      if (reply.text) {
        reply.text += stopped ? (timedOut ? "\n(đã dừng vì quá lâu)" : "\n(đã dừng)") : "";
        $("#chatStatus").textContent = stopped ? "Đã dừng." : e.message;
      } else {
        chat.messages = chat.messages.filter((m) => m !== reply && m !== user);
        if (!stopped || timedOut) {
          chat.messages.push({ role: "model", error: true, text: timedOut
            ? "Gemini chưa trả lời sau 90 giây. Bấm Kiểm tra kết nối Gemini ở trên để xem lỗi nằm ở đâu, rồi gửi lại."
            : e.message || String(e) });
        }
        $("#chatInput").value = text;
        $("#chatStatus").textContent = stopped && !timedOut ? "Đã dừng, câu hỏi để lại trong ô nhập." : "Câu hỏi để lại trong ô nhập, bấm Gửi để thử lại.";
      }
    } finally {
      clearInterval(chat.timer);
      chat.busy = false;
      chat.ctrl = null;
      renderChat();
    }
  }
  function askLucky(e) {
    e.preventDefault();
    $("#luckyError").textContent = "";
    if (state.store.kind !== "cloud") { $("#luckyError").textContent = "Chat với Gemini cần bản dùng chung (Supabase). Bảng lịch bên dưới vẫn dùng được."; return; }
    try { luckyContext(); } catch (err) { $("#luckyError").textContent = err.message; return; }
    const note = $("#luckyForm").elements.note.value.trim();
    chat.messages = [];
    const ask = "Hãy tư vấn giúp mình ngày đẹp nộp bài trong bảng: ba ngày nên chọn nhất (ngày dương, ngày âm, lý do ngắn, khung giờ tốt), những ngày nên tránh và lý do." + (note ? "\nLưu ý thêm: " + note : "");
    sendChat(ask);
    const card = $("#luckyChatCard");
    if (card.scrollIntoView) card.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  async function pingGemini() {
    const st = state.store;
    const out = $("#chatStatus");
    if (st.kind !== "cloud") { out.textContent = "Chat với Gemini cần bản dùng chung (Supabase)."; return; }
    const btn = $("#btnGeminiPing");
    btn.disabled = true;
    out.textContent = "Đang kiểm tra kết nối tới Gemini…";
    const t0 = Date.now();
    try {
      const r = await st.askGemini({ mode: "ping" });
      if (r && r.ok) out.textContent = `Kết nối tốt: ${r.model} trả lời "${r.text || "OK"}" sau ${Math.round((r.ms || Date.now() - t0) / 100) / 10} giây.`;
      else out.textContent = "Hàm ask-gemini trên Supabase là bản cũ, chưa có chat. Dán lại tệp supabase/functions/ask-gemini/index.ts mới (xem README).";
    } catch (e) {
      out.textContent = "Chưa kết nối được: " + (e.message || String(e));
    } finally {
      btn.disabled = false;
    }
  }
  function chatTranscript() {
    return chat.messages.filter((m) => !m.error && m.text).map((m) => (m.role === "user" ? "Hỏi: " : "Gemini: ") + m.text.trim()).join("\n\n");
  }
  async function saveLucky() {
    const a = state.articles.find((x) => String(x.id) === chat.articleId);
    if (!a) return;
    const head = `\n\n[Ngày đẹp nộp bài, chat với Gemini ${fmtDate(S.todayISO())}${chat.author ? ", tác giả " + chat.author : ""}]\n`;
    const text = chatTranscript();
    const room = 5000 - (a.info || "").length - head.length;
    if (room < 200) return toast("Ghi chú của bài đã gần đầy, bấm Sao chép rồi dán vào chỗ khác.", true);
    const body = text.length > room ? text.slice(0, room - 1) + "…" : text;
    try {
      await state.store.saveArticle({ ...a, info: ((a.info || "") + head + body).trim() }, a.id);
      toast("Đã lưu đoạn chat vào ghi chú bài.");
      await reload();
    } catch (err) {
      $("#chatStatus").textContent = err.message || String(err);
    }
  }

  /* ---------------- tab Quản trị ---------------- */
  const INVITE_NOTE_KEY = "paper-tracker-invite-note";
  const inviteNote = () => ($("#inviteNote").value || "").trim().slice(0, 2000);
  function inviteText(email) {
    const url = location.origin + location.pathname;
    const note = inviteNote();
    return [
      ...(note ? [note, ""] : []),
      "Mời bạn vào nhóm quản lý bài báo Keel & Needle.",
      `Link: ${url}`,
      `Bạn đăng nhập bằng email ${email || "đã được thêm vào nhóm"}: bấm link trong email mời, hoặc mở link trên và bấm “Tạo tài khoản”.`,
      "Có tài khoản Google cùng email này thì bấm “Đăng nhập bằng Google” cho nhanh, không cần tạo mật khẩu.",
      "Mật khẩu nhóm mình sẽ gửi riêng.",
    ].join("\n");
  }

  async function copyText(text, done) {
    try {
      await navigator.clipboard.writeText(text);
      toast(done || "Đã sao chép lời mời. Dán vào Zalo hoặc tin nhắn để gửi.");
    } catch (e) {
      prompt(done ? "Sao chép nội dung dưới đây:" : "Sao chép lời mời dưới đây:", text);
    }
  }

  async function openAdmin() {
    if (!$("#inviteNote").value) $("#inviteNote").value = localStorage.getItem(INVITE_NOTE_KEY) || "";
    const adminOpt = $("#memberForm").elements.role.querySelector('option[value="admin"]');
    adminOpt.disabled = !canSeeStaff();
    adminOpt.hidden = !canSeeStaff();
    $("#memberError").textContent = "";
    $("#groupPassError").textContent = "";
    showView("admin");
    await renderMembers();
  }

  async function renderMembers() {
    const st = state.store;
    const list = $("#memberList");
    const me = (st.session.email || "").toLowerCase();
    try {
      const [rows, status] = await Promise.all([st.listMembers(), st.memberStatus()]);
      $("#memberCount").textContent = `Thành viên (${rows.length})`;
      list.replaceChildren(...rows.map((m) => {
        const stt = status && status[m.email];
        const isMe = m.email === me;
        // Boss không cấp và không sửa được quyền quản trị (máy chủ cũng chặn).
        const locked = isMe || (!canSeeStaff() && m.role === "admin");
        const role = el("select", { "aria-label": "Quyền của " + m.email, disabled: locked ? true : null },
          el("option", { value: "member", text: "Thành viên" }), el("option", { value: "boss", text: "Boss" }),
          el("option", { value: "admin", text: "Quản trị", disabled: canSeeStaff() || m.role === "admin" ? null : true }));
        role.value = m.role;
        role.addEventListener("change", async () => {
          try {
            await st.setMemberRole(m.email, role.value);
            toast(`Đã đổi quyền ${m.email}.`);
          } catch (err) {
            role.value = m.role;
            $("#memberError").textContent = err.message;
          }
        });
        const statusCell = !status
          ? el("span", { class: "muted small", text: "—" })
          : stt && stt.joined
            ? el("span", { class: "pill ok", text: "Đã tham gia", title: stt.last_sign_in_at ? "Đăng nhập gần nhất: " + new Date(stt.last_sign_in_at).toLocaleString("vi-VN") : "" })
            : el("span", { class: "pill s-sua_bai", text: "Chưa tham gia" });
        const actions = el("div", { class: "actions" },
          el("button", { type: "button", class: "btn link", text: "Sao chép lời mời", onclick: () => copyText(inviteText(m.email)) }),
          isMe ? null : el("button", { type: "button", class: "btn link", text: "Gửi lại email mời", onclick: () => sendInvite(m.email, m.name) }),
          isMe ? el("span", { class: "muted small", text: "(bạn)" }) : locked ? null : el("button", { type: "button", class: "btn link danger", text: "Gỡ", onclick: async () => {
            if (!confirm(`Gỡ ${m.email} khỏi nhóm? Người này sẽ không xem được dữ liệu nữa.`)) return;
            try { await st.removeMember(m.email); toast(`Đã gỡ ${m.email}.`); await renderMembers(); } catch (err) { $("#memberError").textContent = err.message; }
          } }));
        // Sửa tên (chỉ Quản trị; email giữ nguyên). Tên mới hiện ngay ở mọi bài có người này.
        const nameCell = el("td", {});
        const showName = () => nameCell.replaceChildren(
          el("div", { class: "t-main" }, m.name || m.email,
            canSeeStaff() ? el("button", { type: "button", class: "btn link small", text: "Sửa tên", "aria-label": "Sửa tên " + m.email, onclick: editName }) : null),
          m.name ? el("div", { class: "muted small", text: m.email }) : null);
        function editName() {
          const inp = el("input", { value: m.name || "", maxlength: "200", "aria-label": "Tên mới của " + m.email, placeholder: "Họ tên" });
          const save = async () => {
            const v = inp.value.trim();
            if (v === (m.name || "")) return showName();
            try {
              await st.setMemberName(m.email, v);
              toast(`Đã đổi tên ${m.email} thành “${v || m.email}”.`);
              state.members = await st.listMembers();
              await renderMembers();
            } catch (err) {
              $("#memberError").textContent = err.message;
            }
          };
          inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); save(); } if (e.key === "Escape") showName(); });
          nameCell.replaceChildren(el("div", { class: "name-edit" }, inp,
            el("button", { type: "button", class: "btn primary small", text: "Lưu", onclick: save }),
            el("button", { type: "button", class: "btn ghost small", text: "Hủy", onclick: showName })),
            el("div", { class: "muted small", text: m.email }));
          inp.focus();
        }
        showName();
        return el("tr", {},
          nameCell,
          el("td", {}, role),
          el("td", {}, statusCell),
          el("td", { class: "num" }, actions));
      }));
    } catch (err) {
      $("#memberError").textContent = err.message;
    }
  }

  async function addMember(e) {
    e.preventDefault();
    const f = $("#memberForm");
    const invite = document.querySelector('input[name="invite"]').checked;
    $("#memberError").textContent = "";
    const email = f.elements.email.value.trim().toLowerCase();
    const name = f.elements.name.value.trim();
    try {
      await state.store.addMember(email, name, f.elements.role.value);
      f.reset();
      await renderMembers();
      if (!invite) return toast(`Đã thêm ${email}.`);
      await sendInvite(email, name, true);
    } catch (err) {
      $("#memberError").textContent = err.message;
    }
  }

  /* Gửi lời mời: email riêng có lời nhắn quản trị tự soạn (qua hàm gửi mail của nhóm),
     rồi email đăng nhập một lần của Supabase. */
  async function sendInvite(email, name, added) {
    const st = state.store;
    const note = inviteNote();
    $("#memberError").textContent = "";
    localStorage.setItem(INVITE_NOTE_KEY, note);
    const lead = added ? `Đã thêm ${email}` : `Với ${email}`;
    let noteErr = "";
    if (note) {
      try {
        const out = await st.sendEmails([{ to: email, name: name || "", subject: "Mời tham gia nhóm Keel & Needle", text: inviteText(email) + "\n\nBạn sẽ nhận thêm một email đăng nhập; bấm link trong email đó là vào được app." }]);
        const r = out && out.results && out.results[0];
        if (r && !r.ok) noteErr = r.error || "gửi lỗi";
      } catch (err) { noteErr = err.message; }
    }
    let loginErr = "";
    try { await st.inviteMember(email); } catch (err) { loginErr = err.message; }
    if (!noteErr && !loginErr) return toast(note ? `${lead}: đã gửi lời mời của bạn và email đăng nhập.` : `${lead}: đã gửi email mời.`);
    const parts = [];
    if (noteErr) parts.push(`chưa gửi được lời mời bạn soạn (${noteErr})`);
    if (loginErr) parts.push(`chưa gửi được email đăng nhập (${loginErr})`);
    if (note && !noteErr) parts.push("lời mời bạn soạn đã gửi");
    $("#memberError").textContent = `${lead}: ${parts.join("; ")}. Bấm “Sao chép lời mời” để gửi qua Zalo hoặc tin nhắn, lời mời đã có sẵn lời nhắn của bạn.`;
  }

  async function savePassword(e) {
    e.preventDefault();
    const pw = $("#pwForm").elements.password.value;
    if (pw.length < 8) return ($("#pwError").textContent = "Mật khẩu cần ít nhất 8 ký tự.");
    try {
      await state.store.setPassword(pw);
      localStorage.setItem("paper-tracker-pw-set-" + state.store.session.email, "1");
      $("#pwForm").reset();
      $("#pwDialog").close();
      toast("Đã đổi mật khẩu.");
    } catch (err) {
      $("#pwError").textContent = err.message;
    }
  }

  async function startCloud() {
    const st = state.store;
    $("#authForm").addEventListener("submit", submitAuth);
    $("#btnGoogle").addEventListener("click", () => {
      $("#btnGoogle").disabled = true;
      $("#authOk").textContent = "Đang chuyển sang Google…";
      (window.__paperNavigate || ((u) => location.assign(u)))(st.googleSignInUrl());
    });
    st.googleEnabled().then((on) => { try { $("#googleBox").hidden = !on; } catch (e) { /* trang đã đóng */ } });
    document.querySelectorAll("[data-auth-mode]").forEach((b) => b.addEventListener("click", () => setAuthMode(b.dataset.authMode)));
    $("#btnLogout").addEventListener("click", logout);
    $("#btnLogout2").addEventListener("click", logout);
    $("#btnLogout3").addEventListener("click", logout);
    $("#lockForm").addEventListener("submit", submitLock);
    $("#groupPassForm").addEventListener("submit", changeGroupPass);
    $("#btnRetryAccess").addEventListener("click", enterCloud);
    $("#btnMembers").addEventListener("click", openAdmin);
    $("#btnBackToList").addEventListener("click", () => { showView("main"); safeReload(); });
    $("#btnRefreshMembers").addEventListener("click", renderMembers);
    $("#memberForm").addEventListener("submit", addMember);
    $("#pwForm").addEventListener("submit", savePassword);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && st.me && st.dek && !$("#mainView").hidden) safeReload();
    });
    $("#btnReloadData").addEventListener("click", async () => {
      const b = $("#btnReloadData");
      b.disabled = true;
      try { if (st.me && st.dek) await safeReload(); else await enterCloud(); } finally { b.disabled = false; }
    });
    if (S.isSecretKey(st.key)) {
      showView("auth");
      $("#authSubmit").disabled = true;
      $("#authError").textContent = "config.js đang dùng khóa bí mật (service_role / secret). Thay bằng khóa anon / publishable ngay và đổi khóa bí mật trên Supabase.";
      return;
    }
    const r = await st.consumeRedirect();
    setAuthMode("signin");
    if (r && r.error) { showView("auth"); $("#authError").textContent = r.error; return; }
    await enterCloud();
    if (r && r.type && st.session) {
      // recovery: đặt lại mật khẩu; magiclink / signup / invite: vào bằng link mời, gợi ý đặt mật khẩu.
      const fromInvite = r.type !== "recovery";
      if (fromInvite && localStorage.getItem("paper-tracker-pw-set-" + st.session.email)) return;
      $("#pwTitle").textContent = fromInvite ? "Đặt mật khẩu đăng nhập" : "Đặt mật khẩu mới";
      $("#pwIntro").hidden = !fromInvite;
      $("#pwError").textContent = "";
      $("#pwDialog").showModal();
    }
  }

  /* Lỗi không lường trước: báo cho người dùng thay vì im lặng. */
  let lastErrAt = 0;
  function reportError(err) {
    const msg = (err && (err.message || err.reason && err.reason.message)) || "";
    if (!msg || /ResizeObserver|AbortError|The user aborted/i.test(msg) || Date.now() - lastErrAt < 4000) return;
    lastErrAt = Date.now();
    try { toast("Có lỗi: " + msg + ". Nếu màn hình đứng, bấm F5 để tải lại.", true); } catch (e) { /* bỏ qua */ }
  }
  window.addEventListener("error", (e) => reportError(e.error || e));
  window.addEventListener("unhandledrejection", (e) => reportError(e.reason));

  async function start() {
    bind();
    state.store = await S.openStore();
    if (state.store.kind === "cloud") return startCloud();
    showView("main");
    const info = await state.store.info();
    $("#storageNote").textContent = state.store.kind === "sqlite"
      ? `Lưu trên máy: ${info.db}`
      : "Lưu trong trình duyệt này. Nhớ bấm “Sao lưu” định kỳ.";
    $("#tagline").title = $("#storageNote").textContent;
    try {
      await reload();
    } catch (err) {
      toast("Không tải được dữ liệu: " + err.message, true);
    }
  }

  start();
})();
