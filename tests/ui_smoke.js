/* Kiểm tra giao diện bằng jsdom (không cần trình duyệt).
 * Cách chạy:  npm i jsdom   rồi   node tests/ui_smoke.js [http://127.0.0.1:8770/]
 * - Không có tham số: chạy bản web, lưu trong trình duyệt (như GitHub Pages).
 * - Có địa chỉ app.py: chạy với máy chủ SQLite.
 */
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");
const assert = require("assert");
const { makeJournalFetch } = require("./fixtures/journal_fake_fetch");
const journalCalls = [];

const DOCS = path.join(__dirname, "..", "docs");
const serverUrl = process.argv[2];

async function boot() {
  const html = fs.readFileSync(path.join(DOCS, "index.html"), "utf8")
    .replace(/<script src="[^"]+"><\/script>/g, "");
  const dom = new JSDOM(html, {
    url: serverUrl || "https://namu.github.io/paper-tracker/",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const w = dom.window;
  // jsdom chưa có <dialog>, confirm, Blob URL: thêm bản giả đơn giản.
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  w.confirm = () => true;
  w.URL.createObjectURL = () => "blob:x";
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () {
    if (this.download) w.__downloads = (w.__downloads || []).concat(this.download);
    w.__hrefs = (w.__hrefs || []).concat(this.getAttribute("href"));
  };
  const journalFetch = makeJournalFetch(journalCalls);
  w.fetch = (u, o) => {
    const fake = journalFetch(new URL(u, w.location.href));
    if (fake) return fake;
    return serverUrl ? fetch(new URL(u, w.location.href), o) : Promise.reject(new Error("không có máy chủ"));
  };
  for (const f of ["store.js", "journals.js", "lucky.js", "app.js"]) w.eval(fs.readFileSync(path.join(DOCS, f), "utf8"));
  await tick(w, 300);
  return w;
}
const tick = (w, ms = 60) => new Promise((r) => w.setTimeout(r, ms));
const $ = (w, s) => w.document.querySelector(s);

function fill(w, values) {
  const f = $(w, "#articleForm");
  for (const [k, v] of Object.entries(values)) {
    f.elements[k].value = v;
    f.elements[k].dispatchEvent(new w.Event("change", { bubbles: true }));
  }
}
function submit(w, sel) {
  $(w, sel).dispatchEvent(new w.Event("submit", { cancelable: true }));
}

(async () => {
  const w = await boot();
  const doc = w.document;
  const mode = serverUrl ? "sqlite" : "browser";
  const note = $(w, "#storageNote").textContent;
  assert(mode === "sqlite" ? note.includes("Lưu trên máy") : note.includes("trình duyệt"), note);

  const thisMonth = w.PaperStore.todayISO().slice(0, 7);
  assert.strictEqual($(w, "#monthPicker").value, thisMonth);
  assert.strictEqual(doc.querySelectorAll("#yearGrid .month-cell").length, 12);

  // Lỗi khi thiếu tên bài.
  $(w, "#btnAdd").click();
  assert($(w, "#articleDialog").open);
  assert($(w, "#filesBody").hidden, "bản một người không có mục tải file");
  assert.match($(w, "#filesNote").textContent, /bản dùng chung/);
  submit(w, "#articleForm");
  await tick(w);
  assert.match($(w, "#formError").textContent, /tên bài/);

  // Thêm bài đã nộp tháng này, 2 người tham gia.
  const day = thisMonth + "-05";
  fill(w, { title: "Bài thử 1", product_type: "Scopus Q2", journal_name: "Tạp chí X", submit_date: day,
    submission_fee: "1.200.000", bonus_amount: "3000000", abstract: "Bài này nghiên cứu mạng lưới cộng tác.", info: "Mã bài JX-2027" });
  assert.strictEqual($(w, "#articleForm").elements.status.value, "da_nop", "tự chuyển Đã nộp khi có ngày nộp");
  doc.querySelector('#peopleRows [name="p_name"]').value = "Namu";
  $(w, "#addPerson").click();
  const names = doc.querySelectorAll('#peopleRows [name="p_name"]');
  names[1].value = "Đồng tác giả A";
  doc.querySelectorAll('#peopleRows [name="p_role"]')[1].value = "Đồng tác giả";
  submit(w, "#articleForm");
  await tick(w, 200);
  assert(!$(w, "#articleDialog").open, $(w, "#formError").textContent);
  assert.strictEqual(doc.querySelectorAll("#rows tr").length, 1);
  // Bảng theo dõi có cột Abstract và Ghi chú, tắt bật được.
  assert.match(doc.querySelector("#rows .col-abstract").textContent, /mạng lưới cộng tác/);
  assert.match(doc.querySelector("#rows .col-info").textContent, /JX-2027/);
  const colBox = doc.querySelector('[data-col="abstract"]');
  colBox.checked = false; colBox.dispatchEvent(new w.Event("change"));
  assert($(w, "#trackTable").classList.contains("hide-abstract"), "tắt cột Abstract");
  assert.strictEqual(JSON.parse(w.localStorage.getItem("paper-tracker-cols")).abstract, false, "nhớ lựa chọn cột");
  colBox.checked = true; colBox.dispatchEvent(new w.Event("change"));
  assert(!$(w, "#trackTable").classList.contains("hide-abstract"));
  // Biểu đồ: cột đã nộp (đậm) và mục tiêu (nhạt) cùng một thang.
  const curCell = doc.querySelector("#yearGrid .month-cell.current");
  assert(curCell.querySelector(".bar-goal") && curCell.querySelector(".mini-fill"), "cột có hai phần");
  assert.strictEqual(curCell.querySelector(".mini-fill").style.height, "100%", "1 bài đã nộp, thang 1");
  // Chi cho người viết ở mục Tiến độ: cộng vào Chi nhân sự, có dòng riêng trong bảng chi nhân sự.
  doc.querySelector("#rows tr").click();
  const fw = $(w, "#articleForm");
  fw.elements.owner_name.value = "Người Viết";
  fw.elements.writer_pay.value = "2*1000000";
  fw.elements.writer_pay.dispatchEvent(new w.Event("input", { bubbles: true }));
  assert.match(fw.querySelector(".writer-pay .calc").textContent, /2\.000\.000/);
  submit(w, "#articleForm");
  await tick(w, 200);
  assert(!$(w, "#articleDialog").open, $(w, "#formError").textContent);
  assert.match(doc.querySelector("#rows tr td:nth-child(11)").textContent, /^2$/, "cột Chi nhân sự gồm chi người viết (triệu đồng)");
  assert.match($(w, "#staffRows").textContent, /Người Viết.*Phụ trách viết.*2\.000\.000/s);
  doc.querySelector("#rows tr").click();
  $(w, "#articleForm").elements.writer_pay.value = "";
  submit(w, "#articleForm");
  await tick(w, 200);
  // Hạng báo: chưa chọn thì đoán từ "Scopus Q2" (viền đứt), chọn Q1 thì hiện Q1.
  let rk = doc.querySelector("#rows tr td:nth-child(2) .rank");
  assert(rk && rk.textContent === "Q2" && rk.classList.contains("r-q2") && rk.classList.contains("guess"), "đoán hạng từ loại sản phẩm");
  doc.querySelector("#rows tr").click();
  $(w, "#articleForm").elements.journal_rank.value = "q1";
  submit(w, "#articleForm");
  await tick(w, 200);
  rk = doc.querySelector("#rows tr td:nth-child(2) .rank");
  assert(rk.textContent === "Q1" && rk.classList.contains("r-q1") && !rk.classList.contains("guess"), "hạng đã chọn");
  assert.strictEqual(doc.querySelector("thead tr").children[1].textContent, "Hạng báo", "cột nằm giữa Bài và Trạng thái");
  assert.strictEqual(doc.querySelector("thead tr").children[2].textContent, "Trạng thái");
  assert.strictEqual($(w, "#sSubmitted").textContent, "1");
  // Tác giả chính / liên hệ: tick trong Người tham gia, thống kê theo hạng trên trang chính.
  assert($(w, "#authorEmpty").hidden === false, "chưa có tác giả chính thì báo cách tick");
  doc.querySelector("#rows tr").click();
  const pr = doc.querySelectorAll("#peopleRows .person");
  pr[0].querySelector('[name="p_first"]').checked = true;
  pr[0].querySelector('[name="p_corr"]').checked = true;
  const role2 = pr[1].querySelector('[name="p_role"]');
  role2.value = "Tác giả liên hệ"; role2.dispatchEvent(new w.Event("change"));
  assert(pr[1].querySelector('[name="p_corr"]').checked && !pr[1].querySelector('[name="p_first"]').checked, "gõ vai trò thì tự tick");
  submit(w, "#articleForm");
  await tick(w, 200);
  assert(!$(w, "#articleDialog").open, $(w, "#formError").textContent);
  const arow = (n) => [...doc.querySelectorAll("#authorRows .author-row")].find((r) => r.textContent.includes(n));
  const acells = (n) => [...arow(n).querySelectorAll("td")].slice(1).map((t) => t.textContent);
  assert.deepStrictEqual(acells("Namu"), ["1", "·", "·", "·", "·", "1", "1", "·", "·", "·", "·", "1"], "Namu: chính Q1 và liên hệ Q1");
  assert.deepStrictEqual(acells("Đồng tác giả A"), ["·", "·", "·", "·", "·", "·", "1", "·", "·", "·", "·", "1"], "A: liên hệ Q1");
  arow("Namu").click();
  assert.match(doc.querySelector("#authorRows .author-detail").textContent, /Q1.*Bài thử 1.*tác giả chính, tác giả liên hệ/s);
  $(w, "#authorStatus").value = "accepted"; $(w, "#authorStatus").dispatchEvent(new w.Event("change"));
  assert.strictEqual(doc.querySelectorAll("#authorRows .author-row").length, 0, "chưa có bài chấp nhận");
  $(w, "#authorStatus").value = "submitted"; $(w, "#authorStatus").dispatchEvent(new w.Event("change"));
  $(w, "#btnAuthorCsv").click();
  assert((w.__downloads || []).some((n) => n.startsWith("tac-gia-theo-hang")), "xuất Excel");
  doc.querySelector("#rows tr").click();
  assert(doc.querySelectorAll("#peopleRows .person")[0].querySelector('[name="p_first"]').checked, "mở lại vẫn giữ tick");
  $(w, "#articleDialog").close();
  assert.match($(w, "#sFees").textContent, /1\.200\.000/);

  // Đặt mục tiêu 2 bài -> 1/2, 50%.
  $(w, "#btnGoal").click();
  $(w, "#goalForm").elements.target_count.value = "2";
  submit(w, "#goalForm");
  await tick(w, 200);
  assert.strictEqual($(w, "#goalTarget").textContent.trim(), "/ 2");
  assert.strictEqual($(w, "#goalBar").style.width, "50%");

  // Sửa bài: được chấp nhận -> thưởng đã đạt 3.000.000.
  doc.querySelector("#rows tr").click();
  assert.strictEqual($(w, "#dlgTitle").textContent, "Sửa bài");
  assert.strictEqual(doc.querySelectorAll("#peopleRows .person").length, 2);
  fill(w, { status: "chap_nhan" });
  submit(w, "#articleForm");
  await tick(w, 200);
  assert.strictEqual($(w, "#sAccepted").textContent, "1");
  assert.match($(w, "#sBonus").textContent, /3\.000\.000/);

  // Tài chính: ô tiền nhập công thức, chi nhân sự, thuế, nhận ròng.
  doc.querySelector("#rows tr").click();
  const ff = $(w, "#articleForm");
  const typeMoney = (inp, v) => { inp.value = v; inp.dispatchEvent(new w.Event("input", { bubbles: true })); };
  typeMoney(ff.elements.submission_fee, "2*600000");
  typeMoney(ff.elements.tax_amount, "3000000*10%");
  typeMoney(doc.querySelector('#peopleRows [name="p_pay"]'), "500.000+200000");
  assert.match(ff.elements.tax_amount.parentElement.querySelector(".calc").textContent, /= 300\.000/);
  assert.match(doc.querySelector('#peopleRows .calc').textContent, /= 700\.000/);
  assert.match($(w, "#fPersonnel").textContent, /700\.000/);
  assert.match($(w, "#fNet").textContent, /^800\.000/);
  typeMoney(ff.elements.bonus_amount, "3000000*");
  assert.match(ff.elements.bonus_amount.parentElement.querySelector(".calc").textContent, /chưa đúng/);
  submit(w, "#articleForm");
  await tick(w, 200);
  assert($(w, "#articleDialog").open, "công thức sai thì không lưu");
  assert.match($(w, "#formError").textContent, /Thưởng mục tiêu/);
  typeMoney(ff.elements.bonus_amount, "3.000.000");
  submit(w, "#articleForm");
  await tick(w, 200);
  assert(!$(w, "#articleDialog").open, $(w, "#formError").textContent);
  assert.match($(w, "#sNet").textContent, /^800\.000/);
  const netCell = [...doc.querySelector("#rows tr").querySelectorAll("td.num")].pop();
  assert.strictEqual(netCell.textContent, "0,8", "nhận ròng theo triệu đồng");
  assert.match(netCell.title, /800\.000 đ/, "rê chuột thấy đủ số");
  doc.querySelector("#rows tr").click();
  assert.strictEqual(ff.elements.submission_fee.value, "2*600000", "giữ công thức khi mở lại");
  assert.strictEqual(doc.querySelector('#peopleRows [name="p_pay"]').value, "500.000+200000");
  $(w, "#articleDialog").close();

  // Bảng chi nhân sự theo người.
  const staffRows = () => [...doc.querySelectorAll("#staffRows tr.staff-row")];
  assert.strictEqual(staffRows().length, 2, "2 người tham gia");
  assert.match(staffRows()[0].textContent, /^Namu.*1.*1.*700\.000 đ$/);
  assert.match($(w, "#staffSummary").textContent, /2 người · tổng 700\.000 đ/);
  assert.strictEqual($(w, "#sStaff").textContent, "700.000 đ", "thẻ Chi nhân sự ở trang chính");
  assert.match($(w, "#sStaffNote").textContent, /bài đã chấp nhận: 700\.000 đ/);
  assert.match(doc.querySelector("#staffRows tr.staff-total").textContent, /Tổng700\.000 đ/);
  const det = staffRows()[0].nextElementSibling;
  assert(det.hidden);
  staffRows()[0].click();
  assert(!det.hidden && /Bài thử 1.*700\.000 đ/s.test(det.textContent));
  assert.strictEqual(det.querySelector("td.num").title, "Công thức: 500.000+200000");
  const staffCell = [...doc.querySelector("#rows tr").querySelectorAll("td.num")].slice(-2)[0];
  assert.strictEqual(staffCell.textContent, "0,7", "cột chi nhân sự trong danh sách");
  assert.match(staffCell.title, /700\.000 đ/);
  $(w, "#btnStaffCsv").click();
  assert(w.__downloads.some((n) => n.startsWith("chi-nhan-su-")));

  // Bài tháng sau không lẫn vào tháng này, nhưng có trong "Tất cả".
  $(w, "#btnAdd").click();
  const next = (() => { const [y, m] = thisMonth.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; })();
  fill(w, { title: "Bài thử 2", goal_month: next });
  submit(w, "#articleForm");
  await tick(w, 200);
  assert.strictEqual($(w, "#monthPicker").value, next, "nhảy tới tháng của bài vừa lưu");
  assert.strictEqual(doc.querySelectorAll("#rows tr").length, 1);
  $(w, "#prevMonth").click();
  assert.strictEqual(doc.querySelectorAll("#rows tr").length, 1);
  doc.querySelector('.seg-btn[data-view="all"]').click();
  assert.strictEqual(doc.querySelectorAll("#rows tr").length, 2);

  // Tìm kiếm và lọc.
  const search = $(w, "#search");
  search.value = "đồng tác giả a";
  search.dispatchEvent(new w.Event("input"));
  assert.strictEqual(doc.querySelectorAll("#rows tr").length, 1);
  search.value = "";
  search.dispatchEvent(new w.Event("input"));
  const sf = $(w, "#statusFilter");
  sf.value = "y_tuong";
  sf.dispatchEvent(new w.Event("change", { bubbles: true }));
  assert.strictEqual(doc.querySelectorAll("#rows tr").length, 1);
  sf.value = "";
  sf.dispatchEvent(new w.Event("change", { bubbles: true }));

  // Xuất CSV và sao lưu.
  $(w, "#btnCsv").click();
  $(w, "#btnExport").click();
  assert.deepStrictEqual(w.__downloads.slice(-2).map((n) => n.split("-").slice(0, 2).join("-")), ["bai-bao", "sao-luu"]);

  // Xóa bài 2.
  [...doc.querySelectorAll("#rows tr")].find((r) => r.textContent.includes("Bài thử 2")).click();
  $(w, "#btnDelete").click();
  await tick(w, 200);
  assert.strictEqual(doc.querySelectorAll("#rows tr").length, 1);

  // Tiến độ: mốc dự kiến, vòng sửa, tự gợi ý trạng thái, khung việc sắp tới.
  const plusDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  // (dùng giờ máy; todayISO cũng dùng giờ máy, chênh múi giờ không ảnh hưởng vì so theo ngày cục bộ)
  const localISO = (n) => { const d = new Date(); d.setDate(d.getDate() + n); const p = (x) => String(x).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  $(w, "#btnAdd").click();
  const pf = $(w, "#articleForm");
  assert.strictEqual(pf.elements.status.value, "y_tuong", "bài mới bắt đầu ở Ý tưởng");
  const setDate = (name, v) => { pf.elements[name].value = v; pf.elements[name].dispatchEvent(new w.Event("change", { bubbles: true })); };
  pf.elements.title.value = "Bài tiến độ";
  setDate("idea_date", localISO(-20));
  assert.strictEqual(pf.elements.status.value, "y_tuong");
  setDate("start_date", localISO(-10));
  assert.strictEqual(pf.elements.status.value, "dang_viet");
  assert.match($(w, "#statusHint").textContent, /Đang viết/);
  setDate("draft_due", localISO(3));
  setDate("submit_plan", localISO(-2));
  pf.elements.owner_name.value = "Trần B";
  pf.elements.owner_email.value = "B@Example.com";
  pf.elements.goal_month.value = thisMonth;
  submit(w, "#articleForm");
  await tick(w, 200);
  assert(!$(w, "#articleDialog").open, $(w, "#formError").textContent);
  const dueItems = () => [...doc.querySelectorAll("#dueList li")].map((li) => li.textContent);
  assert.strictEqual(dueItems().length, 2, dueItems().join(" | "));
  assert.match(dueItems()[0], /Quá hạn 2 ngày.*Nộp bài.*Bài tiến độ/);
  assert.match(dueItems()[1], /Còn 3 ngày.*Xong bản thảo/);
  assert(doc.querySelector("#dueList li").classList.contains("over"));
  assert.match($(w, "#dueSummary").textContent, /1 việc quá hạn/);
  const progRow = () => [...doc.querySelectorAll("#rows tr")].find((r) => r.textContent.includes("Bài tiến độ"));
  assert.match(progRow().textContent, /Nộp bài: .*quá hạn 2 ngày/);

  // Gợi ý nhắc người phụ trách: 2 việc (quá hạn và còn 3 ngày).
  assert(!$(w, "#remindBox").hidden, "có gợi ý nhắc");
  assert.strictEqual(doc.querySelectorAll("#remindList li").length, 2);
  const firstSugg = doc.querySelector("#remindList li");
  assert.match(firstSugg.textContent, /Nộp bài.*Bài tiến độ.*Trần B \(b@example\.com\).*chưa nhắc/s);
  assert.match(firstSugg.querySelector("textarea").value, /Chào Trần B,[\s\S]*đã quá hạn 2 ngày/);
  assert($(w, "#btnRemindAll").hidden, "bản cá nhân không có gửi email trực tiếp");
  firstSugg.querySelector("textarea").value = "Nhắc riêng: nộp bài nhé";
  [...firstSugg.querySelectorAll("button")].find((b) => b.textContent === "Mở hộp thư").click();
  await tick(w, 300);
  const mail = w.__hrefs.find((h) => h.startsWith("mailto:"));
  assert(mail && mail.startsWith("mailto:b%40example.com?subject=") && decodeURIComponent(mail).includes("Nhắc riêng: nộp bài nhé"), mail);
  assert.strictEqual(doc.querySelectorAll("#remindList li").length, 1, "việc vừa nhắc rời khỏi gợi ý");
  assert.match(doc.querySelector("#remindList li").textContent, /Xong bản thảo/);

  // Bấm vào việc trong khung -> mở bài. Nộp bài, nhận yêu cầu sửa, rồi nộp lại.
  doc.querySelector("#dueList li").click();
  assert.strictEqual(pf.elements.title.value, "Bài tiến độ");
  setDate("draft_done", localISO(-3));
  setDate("submit_date", localISO(-1));
  assert.strictEqual(pf.elements.status.value, "da_nop");
  $(w, "#addRevision").click();
  assert.strictEqual(pf.elements.status.value, "sua_bai", "có vòng sửa -> Cần sửa");
  const rev = doc.querySelector("#revRows .rev");
  rev.querySelector('[name="r_kind"]').value = "major";
  rev.querySelector('[name="r_due"]').value = localISO(10);
  rev.querySelector('[name="r_note"]').value = "Bổ sung thí nghiệm";
  submit(w, "#articleForm");
  await tick(w, 200);
  assert(!$(w, "#articleDialog").open, $(w, "#formError").textContent);
  assert.strictEqual(dueItems().length, 1);
  assert.match(dueItems()[0], /Còn 10 ngày.*Nộp bản sửa vòng 1/);
  assert.match($(w, "#dueSummary").textContent, /1 bài cần sửa/);
  progRow().click();
  assert.strictEqual(doc.querySelectorAll("#revRows .rev").length, 1, "giữ vòng sửa khi mở lại");
  assert.strictEqual(doc.querySelector('#revRows [name="r_kind"]').value, "major");
  assert.strictEqual(doc.querySelector('#revRows [name="r_note"]').value, "Bổ sung thí nghiệm");
  const r1 = doc.querySelector("#revRows .rev");
  r1.querySelector('[name="r_submitted"]').value = localISO(-5);
  r1.querySelector('[name="r_submitted"]').dispatchEvent(new w.Event("change", { bubbles: true }));
  submit(w, "#articleForm");
  await tick(w, 200);
  assert.match($(w, "#formError").textContent, /nộp lại đang trước ngày nhận/, "kiểm thứ tự ngày vòng sửa");
  r1.querySelector('[name="r_submitted"]').value = localISO(0);
  r1.querySelector('[name="r_submitted"]').dispatchEvent(new w.Event("change", { bubbles: true }));
  assert.strictEqual(pf.elements.status.value, "da_nop_sua");
  submit(w, "#articleForm");
  await tick(w, 200);
  assert(!$(w, "#articleDialog").open, $(w, "#formError").textContent);
  assert.match(progRow().textContent, /Đã nộp bản sửa, chờ/);
  assert.match(doc.querySelector("#dueList").textContent, /Chưa có hạn nào|Không có hạn/);
  // Dọn bài thử tiến độ để phần sau đếm như cũ.
  progRow().click();
  $(w, "#btnDelete").click();
  await tick(w, 200);
  assert.strictEqual(doc.querySelectorAll("#rows tr").length, 1);


  // Bản 2: tra tạp chí từ form bài, điền sẵn, ghi APC theo tỉ giá, lưu kèm bài.
  $(w, "#btnAdd").click();
  fill(w, { title: "Bài có tạp chí", journal_name: "energy reports" });
  $(w, "#btnLookup").click();
  assert($(w, "#journalDialog").open);
  await tick(w, 120);
  const results = doc.querySelectorAll("#journalResults li button");
  assert.strictEqual(results.length, 2, "2 kết quả");
  assert.match(results[1].textContent, /nghi giả mạo/);
  assert(journalCalls.every((u) => !u.includes("B%C3%A0i") && !u.includes("Bài")), "không gửi tên bài đi");
  assert(journalCalls.every((u) => u.startsWith("https://api.openalex.org/")), journalCalls.join("\n"));
  results[0].click();
  const detail = $(w, "#journalDetail").textContent;
  assert.match(detail, /Elsevier BV/);
  assert.match(detail, /APC 3,700 USD/);
  const hrefs = [...doc.querySelectorAll("#journalDetail a")].map((a) => a.href);
  assert(hrefs.includes("https://www.sciencedirect.com/journal/energy-reports/publish/guide-for-authors"), hrefs.join("\n"));
  assert(hrefs.some((h) => h.startsWith("https://www.overleaf.com/latex/templates?q=")), "link template Overleaf");
  assert(hrefs.includes("https://www.scimagojr.com/journalsearch.php?q=2352-4847"));
  assert(!$(w, "#jlApcWrap").hidden);
  // Số liệu thời gian: ước tính từ Crossref (chỉ gửi ISSN), nhập tay quyết định đầu tiên và tỉ lệ chấp nhận.
  const est = [...doc.querySelectorAll("#journalDetail button")].find((b) => b.textContent === "Ước tính từ Crossref");
  est.click();
  await tick(w, 120);
  const stat = (k, root = "#journalDetail") => doc.querySelector(`${root} [data-stat="${k}"]`);
  assert.strictEqual(stat("days_to_accept").value, "90", $(w, "#journalDetail .jl-stat-status").textContent);
  assert.strictEqual(stat("days_accept_to_pub").value, "15");
  assert.match($(w, "#journalDetail .jl-stat-status").textContent, /3 bài/);
  assert(journalCalls.some((u) => u.startsWith("https://api.crossref.org/journals/2352-4847/works?")));
  stat("days_first_decision").value = "21";
  stat("days_first_decision").dispatchEvent(new w.Event("input"));
  stat("acceptance_rate").value = "28";
  stat("acceptance_rate").dispatchEvent(new w.Event("input"));
  $(w, "#jlApc").checked = true;
  $(w, "#jlRate").value = "26.000";
  $(w, "#jlUse").click();
  assert(!$(w, "#journalDialog").open);
  const af = $(w, "#articleForm");
  assert.strictEqual(af.elements.journal_name.value, "Energy Reports");
  assert.strictEqual(af.elements.journal_url.value, "https://www.journals.elsevier.com/energy-reports");
  assert.strictEqual(af.elements.submission_fee.value, "96.200.000");
  assert(!$(w, "#journalCard").hidden);
  assert.match($(w, "#journalCard").textContent, /Hướng dẫn tác giả/);
  submit(w, "#articleForm");
  await tick(w, 200);
  assert(!$(w, "#articleDialog").open, $(w, "#formError").textContent);
  let saved = state();
  async function state() {
    const arts = serverUrl ? await (await fetch(new URL("api/articles", serverUrl))).json()
      : JSON.parse(w.localStorage.getItem("paper-tracker-v1")).articles;
    return arts.find((a) => a.title === "Bài có tạp chí");
  }
  saved = await state();
  assert.strictEqual(saved.journal.issn_l, "2352-4847");
  assert.strictEqual(saved.journal.publisher, "Elsevier BV");
  assert.strictEqual(saved.journal.apc_usd, 3700);
  assert.strictEqual(saved.submission_fee, 96200000);
  assert.strictEqual(saved.journal.days_to_accept, 90);
  assert.strictEqual(saved.journal.est_n, 3);
  assert.strictEqual(saved.journal.days_first_decision, 21);
  assert.strictEqual(saved.journal.acceptance_rate, 28);
  assert.strictEqual(saved.journal.days_first_review, null);

  // Mở lại bài: thẻ tạp chí còn; gõ sang tạp chí khác thì bỏ thông tin cũ.
  [...doc.querySelectorAll("#rows tr")].find((r) => r.textContent.includes("Bài có tạp chí")).click();
  assert(!$(w, "#journalCard").hidden);
  af.elements.journal_name.value = "Tạp chí khác";
  af.elements.journal_name.dispatchEvent(new w.Event("input"));
  assert($(w, "#journalCard").hidden);
  $(w, "#articleDialog").close();

  // Tra theo ISSN từ nút trên cùng, rồi "Thêm bài với tạp chí này".
  $(w, "#btnJournal").click();
  $(w, "#journalForm").elements.q.value = "23524847";
  $(w, "#journalForm").dispatchEvent(new w.Event("submit", { cancelable: true }));
  await tick(w, 120);
  assert(journalCalls.includes("https://api.openalex.org/sources/issn:2352-4847"));
  doc.querySelector("#journalResults li button").click();
  assert.strictEqual($(w, "#jlUse").textContent, "Thêm bài với tạp chí này");
  $(w, "#jlUse").click();
  assert($(w, "#articleDialog").open);
  assert.strictEqual($(w, "#articleForm").elements.journal_name.value, "Energy Reports");
  assert.strictEqual($(w, "#articleForm").elements.submission_fee.value, "", "không ghi APC khi không chọn");
  assert.strictEqual(doc.querySelector('#journalCard [data-stat="acceptance_rate"]').value, "28", "dùng lại số đã nhập ở bài khác cùng ISSN");
  assert.strictEqual(doc.querySelector('#journalCard [data-stat="days_to_accept"]').value, "90");
  $(w, "#articleDialog").close();

  // IEEE: link template IEEE; không thấy thì báo rõ.
  const links = w.PaperJournals.links("IEEE Access", w.PaperStore.cleanJournal({ source: "openalex", publisher: "Institute of Electrical and Electronics Engineers", homepage: "http://ieeexplore.ieee.org/x" }));
  assert(links.some((l) => l.group === "template" && l.url.includes("ieeeauthorcenter.ieee.org")));
  $(w, "#btnJournal").click();
  $(w, "#journalForm").elements.q.value = "ieee access";
  $(w, "#journalForm").dispatchEvent(new w.Event("submit", { cancelable: true }));
  await tick(w, 120);
  doc.querySelector("#journalResults li button").click();
  [...doc.querySelectorAll("#journalDetail button")].find((b) => b.textContent === "Ước tính từ Crossref").click();
  await tick(w, 120);
  assert.match($(w, "#journalDetail .jl-stat-status").textContent, /không công bố/);
  $(w, "#journalDialog").close();
  assert.strictEqual(w.PaperJournals.parseDay("25 Mar. 2026"), Date.UTC(2026, 2, 25));
  $(w, "#btnJournal").click();
  $(w, "#journalForm").elements.q.value = "khong co tap chi nay";
  $(w, "#journalForm").dispatchEvent(new w.Event("submit", { cancelable: true }));
  await tick(w, 120);
  assert.match($(w, "#journalResults").textContent, /Không tìm thấy|Crossref/);
  $(w, "#journalDialog").close();
  assert.strictEqual(w.PaperStore.cleanJournal({ homepage: "javascript:alert(1)", source: "x" }), null, "chặn link lạ");
  assert.strictEqual(w.PaperStore.cleanJournal({ source: "openalex", homepage: "javascript:alert(1)" }).homepage, "");

  // Mở lại trang: dữ liệu còn nguyên.
  if (mode === "browser") {
    const saved = JSON.parse(w.localStorage.getItem("paper-tracker-v1"));
    assert.strictEqual(saved.articles.length, 2);
    assert.strictEqual(saved.articles.find((a) => a.title === "Bài thử 1").participants.length, 2);
    assert.strictEqual(saved.goals[thisMonth].target_count, 2);
  } else {
    const arts = await (await fetch(new URL("api/articles", serverUrl))).json();
    assert.strictEqual(arts.length, 2);
    assert.strictEqual(arts.find((a) => a.title === "Bài thử 1").status, "chap_nhan");
  }
  const goalH = parseFloat(doc.querySelector("#yearGrid .month-cell.current .bar-goal").style.height);
  assert(goalH > 0, "có phần mục tiêu trên cột tháng này");
  assert.match(doc.querySelector("#yearGrid .y-lines").textContent, /^\d+.*0$/, "thang số bài bên trái");
  // Soạn email nhắc ở bản một người: mở cửa sổ, chưa có email người phụ trách thì báo cách thêm.
  $(w, "#btnCompose").click();
  assert($(w, "#composeDialog").open, "mở cửa sổ soạn email");
  assert.match($(w, "#composeList").textContent, /Ghi email ở mục Tiến độ/);
  assert($(w, "#composeSend").disabled, "chưa chọn ai thì không gửi");
  $(w, "#composeDialog").close();

  // Tab Ngày đẹp ở bản một người: bảng lịch dùng được, hỏi Gemini cần bản dùng chung.
  $(w, "#btnLucky").click();
  assert(!$(w, "#luckyView").hidden, "mở tab Ngày đẹp");
  const lf = $(w, "#luckyForm");
  lf.elements.birth.value = "1990-01-20";
  lf.elements.from.value = "2027-02-05";
  lf.elements.to.value = "2027-02-07";
  lf.elements.to.dispatchEvent(new w.Event("change", { bubbles: true }));
  assert.match($(w, "#luckyWho").textContent, /Kỷ Tỵ/);
  assert.match($(w, "#luckyRows").textContent, /1\/1.*Bính Thìn/s, "mùng 1 Tết 2027 là ngày Bính Thìn");
  lf.dispatchEvent(new w.Event("submit", { cancelable: true }));
  await new Promise((r) => setTimeout(r, 50));
  assert.match($(w, "#luckyError").textContent, /cần bản dùng chung/);
  $(w, "#btnLuckyBack").click();

  // Biểu đồ 12 tháng trượt được, xem được sang năm sau.
  await tick(w, 200);
  const cells = () => [...doc.querySelectorAll("#yearGrid .month-cell")];
  assert.strictEqual(cells().length, 12);
  assert(cells().some((c) => c.classList.contains("current")), "tháng đang xem nằm trong biểu đồ");
  const nextYear = String(Number(thisMonth.slice(0, 4)) + 1);
  for (let i = 0; i < 12; i++) $(w, "#chartNext").click();
  assert.match($(w, "#yearTitle").textContent, new RegExp(nextYear), "trượt được sang năm sau");
  assert(cells().some((c) => c.title.includes("/" + nextYear)), "có ô tháng của năm sau");
  const sl = $(w, "#chartSlider");
  sl.value = sl.min; sl.dispatchEvent(new w.Event("input", { bubbles: true }));
  assert($(w, "#chartPrev").disabled, "về đầu thì nút lùi tắt");
  $(w, "#chartNow").click();
  assert(cells().some((c) => c.classList.contains("current")), "nút về tháng đang xem");

  // KPI nhân sự: đếm bài theo người phụ trách / tham gia.
  $(w, "#btnKpi").click();
  assert(!$(w, "#kpiView").hidden, "mở tab KPI");
  const kf = $(w, "#kpiForm");
  doc.querySelector('[data-kpi-range="all"]').click();
  kf.elements.role.value = "any"; kf.dispatchEvent(new w.Event("change", { bubbles: true }));
  const kpiText = $(w, "#kpiRows").textContent;
  w.__kpi = kpiText;
  assert(doc.querySelectorAll("#kpiRows .kpi-person").length >= 1, "có người trong bảng KPI: " + kpiText);
  const firstRow = $(w, "#kpiRows .kpi-person");
  firstRow.click();
  assert($(w, "#kpiRows .kpi-detail"), "bấm người thì hiện từng bài");
  assert($(w, "#kpiRows .kpi-detail").textContent.length > 5);
  const personOpt = [...kf.elements.person.options].find((o) => o.value);
  kf.elements.person.value = personOpt.value; kf.dispatchEvent(new w.Event("change", { bubbles: true }));
  assert.strictEqual(doc.querySelectorAll("#kpiRows .kpi-person").length <= 1, true, "lọc theo một người");
  assert.match($(w, "#kpiTitle").textContent, /KPI của/);
  $(w, "#btnKpiCsv").click();
  assert((w.__downloads || []).some((n) => n.startsWith("kpi-nhan-su")), "xuất Excel KPI");
  console.log("KPI rows:", kpiText.slice(0, 200));
  // Bấm logo khi đang ở KPI: về trang chính, tháng này.
  $(w, "#brandHome").click();
  await tick(w, 200);
  assert(!$(w, "#mainView").hidden && $(w, "#kpiView").hidden, "logo về trang chính");
  assert.strictEqual($(w, "#monthPicker").value, thisMonth);
  $(w, "#btnKpi").click();
  $(w, "#btnKpiBack").click();
  console.log(`UI smoke (${mode}): OK`);
  w.close();
})().catch((e) => { console.error(e); process.exit(1); });
