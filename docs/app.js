(function () {
  "use strict";
  const S = window.PaperStore;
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
  const fmtDate = (d) => (d ? d.split("-").reverse().join("/") : "");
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
    state.articles = arts;
    state.goals = Object.fromEntries(goals.map((g) => [g.month, g]));
    render();
  }

  function visibleArticles() {
    const q = state.search.trim().toLowerCase();
    return state.articles.filter((a) => {
      if (state.view === "month" && a.goal_month !== state.month) return false;
      if (state.status && a.status !== state.status) return false;
      if (!q) return true;
      const hay = [a.title, a.product_type, a.journal_name, a.info, ...a.participants.map((p) => p.name + " " + p.role)]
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
    $("#sFees").textContent = fmtMoney(st.fees);
    $("#sBonus").textContent = fmtMoney(st.bonus_earned);
    $("#sBonusNote").textContent = st.bonus ? `đã đạt / dự kiến ${fmtMoney(st.bonus)}` : "";

    renderYear();
    renderRows();
  }

  function renderYear() {
    const year = state.month.slice(0, 4);
    $("#yearTitle").textContent = `Năm ${year}`;
    const grid = $("#yearGrid");
    grid.replaceChildren();
    for (let m = 1; m <= 12; m++) {
      const key = `${year}-${String(m).padStart(2, "0")}`;
      const arts = state.articles.filter((a) => a.goal_month === key);
      const target = state.goals[key]?.target_count || 0;
      const t = S.totals(arts, target);
      const fill = el("div", { class: "mini-fill" + (t.percent === 100 ? " done" : "") });
      fill.style.height = (target ? t.percent : t.submitted ? 100 : 0) + "%";
      if (!target && t.submitted) fill.classList.add("nogoal");
      grid.append(
        el("button", {
          class: "month-cell" + (key === state.month ? " current" : ""),
          title: `Tháng ${m}: ${t.submitted} bài đã nộp${target ? " / mục tiêu " + target : ""}`,
          onclick: () => { state.month = key; state.view = "month"; render(); },
        },
        el("div", { class: "mini-bar" }, fill),
        el("span", { class: "mc-label", text: "T" + m }),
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
            el("div", { class: "t-sub muted small", text: [a.product_type, a.journal_name, state.view === "all" ? "Tháng " + monthLabel(a.goal_month) : ""].filter(Boolean).join(" · ") })),
          el("td", {}, el("span", { class: `pill s-${a.status}`, text: STATUS_LABEL[a.status] })),
          el("td", { text: fmtDate(a.start_date) }),
          el("td", { text: fmtDate(a.submit_date) }),
          el("td", { class: "people-cell", text: people, title: a.participants.map((p) => p.name + (p.role ? ` (${p.role})` : "")).join("\n") }),
          el("td", { class: "num", text: a.submission_fee ? fmtMoney(a.submission_fee) : "" }),
          el("td", { class: "num", text: a.bonus_amount ? fmtMoney(a.bonus_amount) : "" }))
      );
    }
    const empty = $("#empty");
    empty.hidden = list.length > 0;
    if (!list.length && (state.search || state.status)) empty.textContent = "Không có bài nào khớp bộ lọc.";
    else if (!list.length) empty.replaceChildren("Chưa có bài nào. Bấm ", el("strong", { text: "+ Thêm bài" }), " để bắt đầu.");
  }

  /* ---------------- article dialog ---------------- */
  function personRow(p = { name: "", role: "" }) {
    const row = el("div", { class: "person" },
      el("input", { name: "p_name", placeholder: "Họ tên", value: p.name, "aria-label": "Họ tên" }),
      el("input", { name: "p_role", placeholder: "Vai trò", list: "roles", value: p.role, "aria-label": "Vai trò" }),
      el("button", { type: "button", class: "icon-btn", "aria-label": "Bỏ người này", text: "×", onclick: () => row.remove() }));
    return row;
  }

  function openArticle(a) {
    const f = $("#articleForm");
    f.reset();
    state.editingId = a ? a.id : null;
    $("#dlgTitle").textContent = a ? "Sửa bài" : "Thêm bài";
    $("#btnDelete").hidden = !a;
    $("#formError").textContent = "";
    const data = a || { status: "dang_viet", goal_month: state.month, participants: [] };
    for (const name of ["title", "product_type", "journal_name", "journal_url", "status", "goal_month", "start_date", "submit_date", "info"]) {
      f.elements[name].value = data[name] || (name === "status" ? "dang_viet" : "");
    }
    f.elements.submission_fee.value = data.submission_fee ? money.format(data.submission_fee) : "";
    f.elements.bonus_amount.value = data.bonus_amount ? money.format(data.bonus_amount) : "";
    const rows = $("#peopleRows");
    rows.replaceChildren(...(data.participants.length ? data.participants : [{ name: "", role: "" }]).map(personRow));
    $("#articleDialog").showModal();
    f.elements.title.focus();
  }

  function readArticleForm() {
    const f = $("#articleForm");
    const v = (n) => f.elements[n].value;
    return {
      title: v("title"), product_type: v("product_type"), journal_name: v("journal_name"),
      journal_url: v("journal_url"), status: v("status"), goal_month: v("goal_month"),
      start_date: v("start_date"), submit_date: v("submit_date"), info: v("info"),
      submission_fee: v("submission_fee"), bonus_amount: v("bonus_amount"),
      participants: [...document.querySelectorAll("#peopleRows .person")].map((r) => ({
        name: r.querySelector('[name="p_name"]').value, role: r.querySelector('[name="p_role"]').value,
      })),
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

  /* ---------------- export / import ---------------- */
  function exportBackup() {
    const data = {
      app: "paper-tracker", schema: 1, exported_at: new Date().toISOString(),
      articles: state.articles, goals: Object.values(state.goals),
    };
    download(`sao-luu-bai-bao-${S.todayISO()}.json`, JSON.stringify(data, null, 2), "application/json");
  }

  async function importBackup(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const n = Array.isArray(data.articles) ? data.articles.length : 0;
      if (!confirm(`Khôi phục ${n} bài từ tệp này? Dữ liệu hiện có sẽ bị thay thế. Nên bấm “Sao lưu” trước.`)) return;
      const r = await state.store.replaceAll(data);
      toast(`Đã khôi phục ${r.articles} bài, ${r.goals} mục tiêu.`);
      await reload();
    } catch (err) {
      toast("Không đọc được tệp sao lưu: " + (err.message || err), true);
    }
  }

  function exportCsv() {
    const head = ["Tên bài / sản phẩm", "Loại sản phẩm", "Tạp chí", "Link tạp chí", "Trạng thái", "Tháng mục tiêu",
      "Ngày bắt đầu", "Ngày nộp", "Người tham gia", "Phí nộp (VND)", "Thưởng mục tiêu (VND)", "Thông tin"];
    const esc = (v) => {
      let s = String(v ?? "");
      if (/^[=+\-@]/.test(s)) s = "'" + s; // tránh Excel hiểu thành công thức
      return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [head.map(esc).join(",")];
    for (const a of visibleArticles()) {
      lines.push([a.title, a.product_type, a.journal_name, a.journal_url, STATUS_LABEL[a.status], a.goal_month,
        fmtDate(a.start_date), fmtDate(a.submit_date),
        a.participants.map((p) => p.name + (p.role ? ` (${p.role})` : "")).join("; "),
        a.submission_fee, a.bonus_amount, a.info].map(esc).join(","));
    }
    const name = state.view === "month" ? `bai-bao-${state.month}.csv` : "bai-bao-tat-ca.csv";
    download(name, "\ufeff" + lines.join("\r\n"), "text/csv;charset=utf-8");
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
    document.querySelectorAll("[data-money]").forEach((inp) => inp.addEventListener("blur", () => {
      const d = inp.value.replace(/[^\d]/g, "");
      inp.value = d ? money.format(Number(d)) : "";
    }));
    // Ngày nộp -> gợi ý tháng mục tiêu và trạng thái "Đã nộp".
    $("#articleForm").elements.submit_date.addEventListener("change", (e) => {
      const f = $("#articleForm");
      if (e.target.value && !state.editingId) f.elements.goal_month.value = e.target.value.slice(0, 7);
      if (e.target.value && f.elements.status.value === "dang_viet") f.elements.status.value = "da_nop";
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

    $("#btnExport").addEventListener("click", exportBackup);
    $("#fileImport").addEventListener("change", importBackup);
    $("#btnCsv").addEventListener("click", exportCsv);
  }

  async function start() {
    bind();
    state.store = await S.openStore();
    const info = await state.store.info();
    $("#storageNote").textContent = state.store.kind === "sqlite"
      ? `Lưu trên máy: ${info.db}`
      : "Lưu trong trình duyệt này. Nhớ bấm “Sao lưu” định kỳ.";
    try {
      await reload();
    } catch (err) {
      toast("Không tải được dữ liệu: " + err.message, true);
    }
  }

  start();
})();
