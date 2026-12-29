/* Kiểm tra giao diện bằng jsdom (không cần trình duyệt).
 * Cách chạy:  npm i jsdom   rồi   node tests/ui_smoke.js [http://127.0.0.1:8770/]
 * - Không có tham số: chạy bản web, lưu trong trình duyệt (như GitHub Pages).
 * - Có địa chỉ app.py: chạy với máy chủ SQLite.
 */
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");
const assert = require("assert");

const DOCS = path.join(__dirname, "..", "docs");
const serverUrl = process.argv[2];

async function boot() {
  const html = fs.readFileSync(path.join(DOCS, "index.html"), "utf8")
    .replace('<script src="store.js"></script>', "")
    .replace('<script src="app.js"></script>', "");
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
  w.HTMLAnchorElement.prototype.click = function () { w.__downloads = (w.__downloads || []).concat(this.download); };
  w.fetch = serverUrl
    ? (u, o) => fetch(new URL(u, w.location.href), o)
    : () => Promise.reject(new Error("không có máy chủ"));
  w.eval(fs.readFileSync(path.join(DOCS, "store.js"), "utf8"));
  w.eval(fs.readFileSync(path.join(DOCS, "app.js"), "utf8"));
  await tick(w, 300);
  return w;
}
const tick = (w, ms = 60) => new Promise((r) => w.setTimeout(r, ms));
const $ = (w, s) => w.document.querySelector(s);

function fill(w, values) {
  const f = $(w, "#articleForm");
  for (const [k, v] of Object.entries(values)) {
    f.elements[k].value = v;
    f.elements[k].dispatchEvent(new w.Event("change"));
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
  submit(w, "#articleForm");
  await tick(w);
  assert.match($(w, "#formError").textContent, /tên bài/);

  // Thêm bài đã nộp tháng này, 2 người tham gia.
  const day = thisMonth + "-05";
  fill(w, { title: "Bài thử 1", product_type: "Scopus Q2", journal_name: "Tạp chí X", submit_date: day,
    submission_fee: "1.200.000", bonus_amount: "3000000" });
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
  assert.strictEqual($(w, "#sSubmitted").textContent, "1");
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
  sf.value = "dang_viet";
  sf.dispatchEvent(new w.Event("change"));
  assert.strictEqual(doc.querySelectorAll("#rows tr").length, 1);
  sf.value = "";
  sf.dispatchEvent(new w.Event("change"));

  // Xuất CSV và sao lưu.
  $(w, "#btnCsv").click();
  $(w, "#btnExport").click();
  assert.deepStrictEqual(w.__downloads.map((n) => n.split("-").slice(0, 2).join("-")), ["bai-bao", "sao-luu"]);

  // Xóa bài 2.
  [...doc.querySelectorAll("#rows tr")].find((r) => r.textContent.includes("Bài thử 2")).click();
  $(w, "#btnDelete").click();
  await tick(w, 200);
  assert.strictEqual(doc.querySelectorAll("#rows tr").length, 1);

  // Mở lại trang: dữ liệu còn nguyên.
  if (mode === "browser") {
    const saved = JSON.parse(w.localStorage.getItem("paper-tracker-v1"));
    assert.strictEqual(saved.articles.length, 1);
    assert.strictEqual(saved.articles[0].participants.length, 2);
    assert.strictEqual(saved.goals[thisMonth].target_count, 2);
  } else {
    const arts = await (await fetch(new URL("api/articles", serverUrl))).json();
    assert.strictEqual(arts.length, 1);
    assert.strictEqual(arts[0].status, "chap_nhan");
  }
  console.log(`UI smoke (${mode}): OK`);
  w.close();
})().catch((e) => { console.error(e); process.exit(1); });
