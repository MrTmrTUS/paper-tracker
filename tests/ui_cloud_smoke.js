/* Kiểm tra bản dùng chung có mã hóa (Supabase) với máy chủ giả tests/mock_supabase.py.
 * Cách chạy:  npm i jsdom fake-indexeddb
 *             python tests/mock_supabase.py 54321 &   rồi   node tests/ui_cloud_smoke.js http://127.0.0.1:54321
 */
const fs = require("fs");
const path = require("path");
const { webcrypto } = require("crypto");
const { JSDOM } = require("jsdom");
const { IDBFactory } = require("fake-indexeddb");
const assert = require("assert");
const { makeJournalFetch } = require("./fixtures/journal_fake_fetch");
const journalCalls = [];
const journalFetch = makeJournalFetch(journalCalls);

const DOCS = path.join(__dirname, "..", "docs");
const MOCK = process.argv[2] || "http://127.0.0.1:54321";
const PAGE = "https://namu.github.io/paper-tracker/";
const html = fs.readFileSync(path.join(DOCS, "index.html"), "utf8").replace(/<script src="[^"]+"><\/script>/g, "");
let storage = {}; // localStorage giữa các lần "mở trang" (cùng một trình duyệt)
let idb = new IDBFactory(); // IndexedDB của cùng trình duyệt đó

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, what, ms = 8000) {
  const t0 = Date.now();
  for (;;) {
    try { if (fn()) return; } catch (e) { /* chưa có */ }
    if (Date.now() - t0 > ms) throw new Error("Hết thời gian chờ: " + what);
    await sleep(50);
  }
}

async function openPage(key = "test-anon-key", hash = "") {
  const dom = new JSDOM(html, { url: PAGE + hash, runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  w.confirm = () => true;
  Object.defineProperty(w, "crypto", { value: webcrypto });
  w.indexedDB = idb;
  w.TextEncoder = TextEncoder;
  w.TextDecoder = TextDecoder;
  w.fetch = (u, o) => {
    const url = new URL(u, w.location.href).href;
    const fake = journalFetch(new URL(url));
    if (fake) return fake;
    if (!url.startsWith(MOCK)) return Promise.reject(new Error("offline: " + url));
    return fetch(url, o);
  };
  w.PAPER_CONFIG = { supabaseUrl: MOCK + "/", supabaseAnonKey: key };
  for (const f of ["store.js", "journals.js", "lucky.js", "app.js"]) w.eval(fs.readFileSync(path.join(DOCS, f), "utf8"));
  await waitFor(() => !w.document.querySelectorAll(".auth, #mainView").length || [...w.document.querySelectorAll(".auth, #mainView")].some((e) => !e.hidden), "trang tải xong");
  await sleep(200);
  return w;
}
function save(w) {
  storage = {};
  for (let i = 0; i < w.localStorage.length; i++) storage[w.localStorage.key(i)] = w.localStorage.getItem(w.localStorage.key(i));
}
const $ = (w, s) => w.document.querySelector(s);
const shown = (w, s) => !$(w, s).hidden;
const rows = (w) => w.document.querySelectorAll("#rows tr").length;
async function submit(w, sel, until, what) {
  $(w, sel).dispatchEvent(new w.Event("submit", { cancelable: true }));
  if (until) await waitFor(until, what || sel); else await sleep(250);
}
async function auth(w, mode, email, password, until) {
  if (mode !== "signin") w.document.querySelector(`[data-auth-mode="${mode}"]`).click();
  const f = $(w, "#authForm");
  f.elements.email.value = email;
  f.elements.password.value = password || "";
  await submit(w, "#authForm", until);
}
async function lock(w, pass, pass2, until) {
  const f = $(w, "#lockForm");
  f.elements.pass.value = pass;
  f.elements.pass2.value = pass2 ?? "";
  await submit(w, "#lockForm", until, "mở khóa");
}
const confirmEmail = (email) => fetch(`${MOCK}/__confirm?email=${encodeURIComponent(email)}`);
const dump = async () => (await fetch(`${MOCK}/__dump`)).json();
const errText = (w) => [$(w, "#authError"), $(w, "#lockError"), $(w, "#formError")].map((e) => e.textContent).join(" | ");
const GROUP = "mat-khau-nhom-2027";
const GROUP2 = "mat-khau-nhom-moi-2027";

(async () => {
  // 1. Chưa đăng nhập: chỉ thấy khung đăng nhập.
  let w = await openPage();
  assert(shown(w, "#authView") && !shown(w, "#mainView"));

  // 2. Quản trị tạo tài khoản, xác nhận email, đăng nhập.
  await auth(w, "signup", "namu@test.com", "short");
  assert.match($(w, "#authError").textContent, /8 ký tự/);
  await auth(w, "signup", "namu@test.com", "matkhau123");
  assert.match($(w, "#authOk").textContent, /xác nhận/);
  await auth(w, "signin", "namu@test.com", "matkhau123");
  assert.match($(w, "#authError").textContent, /chưa xác nhận/);
  await confirmEmail("namu@test.com");
  await auth(w, "signin", "namu@test.com", "sai-mat-khau");
  assert.match($(w, "#authError").textContent, /Sai email hoặc mật khẩu/);
  await auth(w, "signin", "namu@test.com", "matkhau123", () => shown(w, "#lockView"));

  // 3. Chưa có mật khẩu nhóm: quản trị tạo.
  assert.match($(w, "#lockTitle").textContent, /Tạo mật khẩu nhóm/);
  await lock(w, "ngan", "ngan");
  assert.match($(w, "#lockError").textContent, /ít nhất 10/);
  await lock(w, GROUP, GROUP + "x");
  assert.match($(w, "#lockError").textContent, /không khớp/);
  await lock(w, GROUP, GROUP, () => shown(w, "#mainView"));
  assert(shown(w, "#btnMembers"));
  assert.match($(w, "#storageNote").textContent, /mã hóa/);
  const v = (await dump()).vault;
  assert(v && v.wrapped_key.startsWith("v1.") && v.iterations >= 600000);

  // 4. Thêm bài + mục tiêu; Supabase chỉ thấy chuỗi đã mã hóa.
  $(w, "#btnAdd").click();
  const f = $(w, "#articleForm");
  f.elements.title.value = "Bài chung bí mật";
  f.elements.journal_name.value = "Tạp chí Kín";
  f.elements.submit_date.value = w.PaperStore.todayISO();
  f.elements.submit_date.dispatchEvent(new w.Event("change", { bubbles: true }));
  f.elements.submission_fee.value = "2.000.000";
  f.elements.bonus_amount.value = "10000000*2";
  f.elements.tax_amount.value = "20000000*10%";
  w.document.querySelector('#peopleRows [name="p_pay"]').value = "3*1000000";
  w.document.querySelector('#peopleRows [name="p_name"]').value = "Nguyễn Văn A";
  // Bản 2: tra tạp chí rồi gắn vào bài; thông tin tạp chí cũng phải nằm trong phần đã mã hóa.
  f.elements.journal_name.value = "energy reports";
  $(w, "#btnLookup").click();
  await waitFor(() => w.document.querySelectorAll("#journalResults li button").length === 2, "kết quả tra tạp chí");
  w.document.querySelector("#journalResults li button").click();
  $(w, "#jlUse").click();
  assert.strictEqual(f.elements.journal_name.value, "Energy Reports");
  assert(journalCalls.length && journalCalls.every((u) => u.startsWith("https://api.openalex.org/sources?search=energy")), journalCalls.join(" "));
  await submit(w, "#articleForm", () => rows(w) === 1, "lưu bài");
  assert.match(w.document.querySelector("#rows tr").textContent, /Bài chung bí mật.*Energy Reports.*Nguyễn Văn A/s);
  $(w, "#btnGoal").click();
  $(w, "#goalForm").elements.target_count.value = "3";
  $(w, "#goalForm").elements.note.value = "ghi chú kín";
  await submit(w, "#goalForm", () => $(w, "#goalTarget").textContent.trim() === "/ 3", "lưu mục tiêu");
  const d = await dump();
  const raw = JSON.stringify(d);
  for (const secret of ["Bài chung", "Energy Reports", "Elsevier", "2352-4847", "openalex", "3700", "Nguyễn", "2000000", "ghi chú kín", "da_nop"]) {
    assert(!raw.includes(secret), "Supabase không được thấy: " + secret);
  }
  assert(d.articles[0].payload.startsWith("v1.") && d.goals[0].payload.startsWith("v1."));
  assert.strictEqual(d.finance.length, 1, "tài chính lưu riêng");
  assert(d.finance[0].payload.startsWith("v1.") && d.finance[0].article_id === d.articles[0].id);
  assert(!w.document.body.classList.contains("no-finance"), "quản trị thấy tài chính");
  assert.match($(w, "#staffRows").textContent, /Nguyễn Văn A.*3\.000\.000 đ/s, "quản trị thấy chi nhân sự");
  assert.match($(w, "#sFees").textContent, /2\.000\.000/);
  // nhận ròng = 20tr − 2tr − 3tr − 2tr = 13tr (bài chưa chấp nhận nên dòng ghi chú có số)
  assert.match($(w, "#sNetNote").textContent, /13\.000\.000/);

  // 5. Tab Quản trị: thêm b (không gửi mail), thêm c (có gửi email mời), đổi quyền, gỡ.
  const mrows = () => w.document.querySelectorAll("#memberList tr").length;
  $(w, "#btnMembers").click();
  await waitFor(() => shown(w, "#adminView") && mrows() === 1, "tab Quản trị");
  assert(!shown(w, "#mainView"));
  assert.match($(w, "#memberList").textContent, /\(bạn\).*|Đã tham gia/);
  assert($(w, "#memberList select").disabled, "không tự đổi quyền của mình");
  const mf = $(w, "#memberForm");
  w.document.querySelector('input[name="invite"]').checked = false;
  mf.elements.email.value = "khong-phai-email";
  await submit(w, "#memberForm", () => $(w, "#memberError").textContent, "báo email sai");
  assert.match($(w, "#memberError").textContent, /Email không hợp lệ/);
  mf.elements.email.value = "B@Test.com";
  await submit(w, "#memberForm", () => mrows() === 2, "thêm thành viên b");
  w.document.querySelector('input[name="invite"]').checked = true;
  mf.elements.email.value = "c@test.com";
  mf.elements.name.value = "Bạn C";
  $(w, "#inviteNote").value = "Chào C, mời bạn vào team viết bài nhé.";
  await submit(w, "#memberForm", () => mrows() === 3 && /lời mời của bạn và email đăng nhập/.test($(w, "#toast").textContent), "mời c kèm lời nhắn");
  const inv = (await dump()).emails.find((m) => m.to === "c@test.com");
  assert(inv, "có email mời riêng cho c");
  assert.match(inv.subject, /Mời tham gia nhóm Keel & Needle/);
  assert.match(inv.text, /^Chào C, mời bạn vào team viết bài nhé\.\n\n.*https:\/\/namu\.github\.io\/paper-tracker\/.*c@test\.com/s);
  assert.strictEqual(w.localStorage.getItem("paper-tracker-invite-note"), "Chào C, mời bạn vào team viết bài nhé.", "nhớ lời mời cho lần sau");
  $(w, "#inviteNote").value = "";
  const rowOf = (email) => [...w.document.querySelectorAll("#memberList tr")].find((r) => r.textContent.includes(email));
  // Quản trị sửa tên b (email giữ nguyên).
  [...rowOf("b@test.com").querySelectorAll("button")].find((b) => b.textContent === "Sửa tên").click();
  const nameInp = rowOf("b@test.com").querySelector(".name-edit input");
  nameInp.value = "Bạn B";
  [...rowOf("b@test.com").querySelectorAll("button")].find((b) => b.textContent === "Lưu").click();
  await waitFor(() => /Đã đổi tên b@test\.com/.test($(w, "#toast").textContent), "đổi tên b");
  assert.strictEqual((await dump()).members.find((m) => m.email === "b@test.com").name, "Bạn B");
  assert.match(rowOf("c@test.com").textContent, /Bạn C.*Chưa tham gia/s);
  const sel = rowOf("c@test.com").querySelector("select");
  sel.value = "admin";
  sel.dispatchEvent(new w.Event("change", { bubbles: true }));
  await waitFor(() => /Đã đổi quyền/.test($(w, "#toast").textContent), "đổi quyền c");
  assert.strictEqual((await dump()).vault !== null, true);
  $(w, "#btnBackToList").click();
  await waitFor(() => shown(w, "#mainView") && rows(w) === 1, "về danh sách");

  // 6. Tải lại trang: vẫn đăng nhập và không phải nhập lại mật khẩu nhóm.
  save(w); w.close();
  w = await openPage();
  await waitFor(() => shown(w, "#mainView") && rows(w) === 1, "mở lại không cần mật khẩu nhóm");
  $(w, "#btnLogout").click();
  await waitFor(() => shown(w, "#authView"), "đăng xuất");
  save(w); w.close();

  // 7. Đăng xuất xóa khóa: đăng nhập lại phải nhập mật khẩu nhóm.
  w = await openPage();
  await auth(w, "signin", "namu@test.com", "matkhau123", () => shown(w, "#lockView"));
  assert.match($(w, "#lockTitle").textContent, /Nhập mật khẩu nhóm/);
  await lock(w, GROUP, null, () => shown(w, "#mainView") && rows(w) === 1);
  // Mất mạng khi tải: hiện băng báo lỗi kèm Thử lại, không tự đăng xuất; có mạng lại thì bấm Thử lại.
  const realFetch = w.fetch;
  w.fetch = (u, o) => (String(u).includes("/rest/v1/paper_articles") ? Promise.reject(new TypeError("Failed to fetch")) : realFetch(u, o));
  $(w, "#brandHome").click();
  await waitFor(() => !$(w, "#loadError").hidden, "báo lỗi tải dữ liệu", 12000);
  assert.match($(w, "#loadErrorText").textContent, /Không kết nối được tới Supabase/);
  assert(shown(w, "#mainView") && w.localStorage.getItem("paper-tracker-session"), "vẫn đăng nhập khi mất mạng");
  w.fetch = realFetch;
  $(w, "#btnReloadData").click();
  await waitFor(() => $(w, "#loadError").hidden && rows(w) === 1, "thử lại được");

  // 7b. Nhắc việc: giao b phụ trách, có vòng sửa hạn còn 2 ngày -> gợi ý -> gửi email thẳng từ app.
  const ld = (n) => { const d = new Date(); d.setDate(d.getDate() + n); const p = (x) => String(x).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  w.document.querySelector("#rows tr").click();
  const af7 = $(w, "#articleForm");
  // Chọn người phụ trách từ danh sách thành viên: tự điền tên và email.
  const op = $(w, "#ownerPick");
  assert(!op.closest("label").hidden, "có ô chọn người phụ trách");
  op.value = "b@test.com";
  op.dispatchEvent(new w.Event("change", { bubbles: true }));
  assert.strictEqual(af7.elements.owner_name.value, "Bạn B");
  assert.strictEqual(af7.elements.owner_email.value, "b@test.com");
  const pp = w.document.querySelector("#peopleRows .p-pick select");
  assert(pp, "người tham gia có ô chọn thành viên");
  assert.strictEqual(pp.value, "__other", "Nguyễn Văn A không có trong danh sách: người ngoài nhóm");
  w.document.querySelector('#peopleRows [name="p_corr"]').checked = true; // tác giả liên hệ
  $(w, "#addRevision").click();
  w.document.querySelector('#revRows [name="r_due"]').value = ld(2);
  await submit(w, "#articleForm", () => !$(w, "#articleDialog").open, "lưu người phụ trách");
  await waitFor(() => !$(w, "#remindBox").hidden && w.document.querySelectorAll("#remindList li").length === 1, "gợi ý nhắc");
  assert(!$(w, "#btnRemindAll").hidden);
  const sug = w.document.querySelector("#remindList li");
  assert.match(sug.textContent, /Nộp bản sửa vòng 1.*Bạn B \(b@test\.com\)/s);
  sug.querySelector("textarea").value = "Chào B, nộp bản sửa giúp mình trước hạn nhé.";
  [...sug.querySelectorAll("button")].find((b) => b.textContent === "Gửi email").click();
  await waitFor(() => /Đã gửi email nhắc/.test($(w, "#toast").textContent), "gửi email");
  await waitFor(() => $(w, "#remindBox").hidden, "hết gợi ý sau khi nhắc");
  const d7 = await dump();
  d7.emails = d7.emails.filter((m) => /Nhắc việc/.test(m.subject));
  assert.strictEqual(d7.emails.length, 1);
  assert.strictEqual(d7.emails[0].to, "b@test.com");
  assert.match(d7.emails[0].subject, /Nhắc việc: Nộp bản sửa vòng 1/);
  assert.strictEqual(d7.emails[0].text, "Chào B, nộp bản sửa giúp mình trước hạn nhé.");
  assert.strictEqual(d7.reminders.length, 1);
  assert(d7.reminders[0].payload.startsWith("v1.") && !JSON.stringify(d7.reminders).includes("nộp bản sửa"), "lời nhắc trong app được mã hóa");

  // 7c. Cửa sổ Soạn email nhắc: chọn người phụ trách, soạn một lần, mỗi người một email riêng.
  $(w, "#btnCompose").click();
  await waitFor(() => $(w, "#composeDialog").open, "mở cửa sổ soạn email");
  const crow = [...w.document.querySelectorAll("#composeList li")].find((li) => li.textContent.includes("b@test.com"));
  assert(crow, "có b trong danh sách người phụ trách");
  assert(crow.querySelector("input").checked, "tự chọn người có hạn trong 7 ngày");
  assert.match(crow.textContent, /Bài chung bí mật \(phụ trách\).*Nộp bản sửa vòng 1/s);
  const cf = $(w, "#composeForm");
  cf.elements.subject.value = "Nhắc {ten} cập nhật bài";
  cf.elements.body.value = "Chào {ten},\n{bai}\nVào app: {link}";
  cf.elements.body.dispatchEvent(new w.Event("input", { bubbles: true }));
  assert.match($(w, "#composePreview").textContent, /Tiêu đề: Nhắc Bạn B cập nhật bài\s+Chào Bạn B,\n- Bài chung bí mật: Nộp bản sửa vòng 1/);
  cf.elements.inapp.checked = false;
  await submit(w, "#composeForm", () => /Đã gửi 1 email nhắc/.test($(w, "#toast").textContent), "gửi email soạn sẵn");
  const dc = await dump();
  const sentC = dc.emails.find((m) => m.subject === "Nhắc Bạn B cập nhật bài");
  assert(sentC && sentC.to === "b@test.com" && /^Chào Bạn B,\n- Bài chung bí mật: Nộp bản sửa vòng 1 .*\nVào app: https:\/\/namu\.github\.io\/paper-tracker\/$/s.test(sentC.text), JSON.stringify(sentC));
  assert.strictEqual(dc.reminders.length, 1, "bỏ tích thì không thêm lời nhắc trong app");
  assert.match($(w, "#composeResults").textContent, /Đã gửi: Bạn B · b@test\.com/);
  $(w, "#composeDialog").close();

  // 8. Quản trị đổi mật khẩu nhóm (trong tab Quản trị).
  $(w, "#btnMembers").click();
  await waitFor(() => shown(w, "#adminView"), "tab Quản trị");
  const gp = $(w, "#groupPassForm");
  gp.elements.old.value = "sai-mat-khau-nhom";
  gp.elements.pass.value = GROUP2; gp.elements.pass2.value = GROUP2;
  await submit(w, "#groupPassForm", () => $(w, "#groupPassError").textContent, "báo sai mật khẩu cũ");
  assert.match($(w, "#groupPassError").textContent, /không đúng/);
  gp.elements.old.value = GROUP;
  gp.elements.pass.value = GROUP2; gp.elements.pass2.value = GROUP2;
  await submit(w, "#groupPassForm", () => !$(w, "#groupPassError").textContent && !gp.elements.old.value, "đổi mật khẩu nhóm");
  $(w, "#btnLogout").click();
  await waitFor(() => shown(w, "#authView"), "đăng xuất");
  w.close();

  // 9. Thành viên b trên máy khác: mật khẩu cũ không mở được, mật khẩu mới mở được.
  storage = {}; idb = new IDBFactory();
  w = await openPage();
  await auth(w, "signup", "b@test.com", "matkhau456");
  await confirmEmail("b@test.com");
  await auth(w, "signin", "b@test.com", "matkhau456", () => shown(w, "#lockView"));
  await lock(w, GROUP, null, () => $(w, "#lockError").textContent, "báo sai");
  assert.match($(w, "#lockError").textContent, /không đúng/);
  await lock(w, GROUP2, null, () => shown(w, "#mainView") && rows(w) === 1);
  assert(!shown(w, "#btnMembers"));
  assert.strictEqual($(w, "#goalTarget").textContent.trim(), "/ 3");
  // b thấy lời nhắc quản trị gửi, bấm Đã xem.
  await waitFor(() => !$(w, "#myReminders").hidden, "lời nhắc cho b");
  assert.match($(w, "#myRemList").textContent, /Nộp bản sửa vòng 1.*Từ namu@test\.com.*nộp bản sửa giúp mình/s);
  assert($(w, "#remindBox").hidden, "thành viên thường không thấy gợi ý nhắc");
  [...w.document.querySelectorAll("#myRemList button")].find((b) => b.textContent === "Đã xem").click();
  await waitFor(() => $(w, "#myReminders").hidden, "đã xem lời nhắc");
  // Thành viên thường không thấy tiền.
  assert(w.document.body.classList.contains("no-finance"), "thành viên không thấy tài chính");
  assert.strictEqual(w.document.querySelectorAll("#staffRows tr").length, 0, "thành viên không có bảng chi nhân sự");
  const rowText = w.document.querySelector("#rows tr").textContent;
  assert(!/2\.000\.000|13\.000\.000/.test(rowText), "không có số tiền trên dòng: " + rowText);
  w.document.querySelector("#rows tr").click();
  assert.strictEqual($(w, "#articleForm").elements.submission_fee.value, "", "ô phí trống với thành viên");
  assert.strictEqual(w.document.querySelector('#peopleRows [name="p_pay"]').value, "");
  $(w, "#articleForm").elements.status.value = "chap_nhan";
  await submit(w, "#articleForm", () => $(w, "#sAccepted").textContent === "1", "sửa bài");
  assert.match(w.document.querySelector("#rows tr").textContent, /sửa bởi b/);
  assert.strictEqual((await dump()).finance.length, 1, "thành viên sửa bài không xóa tài chính");
  $(w, "#btnLogout").click();
  await waitFor(() => shown(w, "#authView"), "đăng xuất");

  // 10a. Đăng nhập bằng Google: nút hiện khi Supabase bật Google; quay về là vào nhóm (vẫn cần mật khẩu nhóm).
  storage = {}; idb = new IDBFactory();
  w = await openPage();
  await waitFor(() => !$(w, "#googleBox").hidden, "nút Đăng nhập bằng Google");
  let went = "";
  w.__paperNavigate = (u) => { went = u; };
  $(w, "#btnGoogle").click();
  const gu = new URL(went);
  assert.strictEqual(gu.pathname, "/auth/v1/authorize");
  assert.strictEqual(gu.searchParams.get("provider"), "google");
  assert.strictEqual(gu.searchParams.get("redirect_to"), PAGE.split("#")[0]);
  w.close();
  const g = await (await fetch(`${MOCK}/__oauth?email=b@test.com`)).json();
  storage = {}; idb = new IDBFactory();
  w = await openPage("test-anon-key", `#access_token=${g.access_token}&refresh_token=${g.refresh_token}&expires_in=3600&token_type=bearer&provider_token=gtok`);
  await waitFor(() => shown(w, "#lockView"), "vào bằng Google, hỏi mật khẩu nhóm");
  assert(!$(w, "#pwDialog").open, "đăng nhập Google không bắt đặt mật khẩu");
  assert(!w.location.hash.includes("access_token"), "xóa token khỏi địa chỉ");
  await lock(w, GROUP2, null, () => shown(w, "#mainView") && rows(w) === 1);
  w.close();
  storage = {}; idb = new IDBFactory();
  w = await openPage("test-anon-key", "?error=access_denied&error_description=User+cancelled");
  await waitFor(() => /hủy đăng nhập bằng Google/.test($(w, "#authError").textContent), "hủy đăng nhập Google");

  // 10. Người lạ đăng nhập được nhưng không thấy gì.
  await auth(w, "signup", "la@test.com", "matkhau789");
  await confirmEmail("la@test.com");
  await auth(w, "signin", "la@test.com", "matkhau789", () => shown(w, "#noAccessView"));
  assert(!shown(w, "#mainView") && !shown(w, "#lockView"));
  w.close();

  // 10b. c vào bằng link trong email mời: tự có tài khoản, được gợi ý đặt mật khẩu, nhập mật khẩu nhóm.
  const magic = await (await fetch(`${MOCK}/__magic?email=c@test.com`)).json();
  storage = {}; idb = new IDBFactory();
  w = await openPage("test-anon-key", `#access_token=${magic.access_token}&refresh_token=${magic.refresh_token}&expires_in=3600&type=magiclink`);
  await waitFor(() => $(w, "#pwDialog").open && shown(w, "#lockView"), "gợi ý đặt mật khẩu sau khi vào bằng link mời");
  assert.match($(w, "#pwTitle").textContent, /Đặt mật khẩu đăng nhập/);
  $(w, "#pwForm").elements.password.value = "matkhau-c-123";
  await submit(w, "#pwForm", () => !$(w, "#pwDialog").open, "c đặt mật khẩu");
  await lock(w, GROUP2, null, () => shown(w, "#mainView") && rows(w) === 1);
  assert(shown(w, "#btnMembers"), "c đã được nâng lên quản trị");
  assert.match($(w, "#sFees").textContent, /2\.000\.000/, "quản trị khác vẫn thấy phí sau khi thành viên sửa bài");
  assert.match($(w, "#sNet").textContent, /13\.000\.000/, "bài đã chấp nhận: nhận ròng đã đạt");
  w.document.querySelector("#rows tr").click();
  assert.strictEqual($(w, "#articleForm").elements.bonus_amount.value, "10000000*2", "công thức giữ nguyên");
  $(w, "#articleDialog").close();
  assert.strictEqual((await dump()).staffpay.length, 1, "chi trả từng người lưu riêng (chỉ admin)");

  // 10c. Quản trị c giao bài mới cho chính c (chọn email ở Người tham gia), thêm d làm boss.
  $(w, "#btnAdd").click();
  const f2 = $(w, "#articleForm");
  f2.elements.title.value = "Bài riêng của C";
  f2.elements.bonus_amount.value = "5000000";
  const pn = w.document.querySelector('#peopleRows [name="p_name"]');
  pn.value = "Bạn C";
  pn.dispatchEvent(new w.Event("change", { bubbles: true }));
  assert.strictEqual(w.document.querySelector('#peopleRows [name="p_email"]').value, "c@test.com", "tên thành viên tự điền email");
  w.document.querySelector('#peopleRows [name="p_pay"]').value = "1000000";
  const op2 = $(w, "#ownerPick");
  op2.value = "c@test.com";
  op2.dispatchEvent(new w.Event("change", { bubbles: true }));
  f2.elements.writer_pay.value = "2*1000000";
  await submit(w, "#articleForm", () => rows(w) === 2, "c thêm bài 2");
  assert.match($(w, "#staffRows").textContent, /Bạn C.*Phụ trách viết/s, "chi cho người viết vào bảng chi nhân sự");
  assert(!JSON.stringify((await dump()).finance).includes("2000000"), "chi người viết không nằm trong phần boss đọc được");
  let dd = await dump();
  const art2 = dd.articles.find((a) => a.assignees.includes("c@test.com") && !a.assignees.includes("b@test.com"));
  assert(art2, "bài 2 giao cho c: " + JSON.stringify(dd.articles.map((a) => a.assignees)));
  assert.deepStrictEqual(dd.articles.find((a) => a.id !== art2.id).assignees, ["b@test.com"], "bài 1 giao cho b (người phụ trách)");
  assert(!JSON.stringify(dd.staffpay).includes("1000000"), "chi trả cũng mã hóa");
  $(w, "#btnMembers").click();
  await waitFor(() => shown(w, "#adminView") && w.document.querySelectorAll("#memberList tr").length === 3, "tab Quản trị của c");
  const mf2 = $(w, "#memberForm");
  w.document.querySelector('input[name="invite"]').checked = true;
  mf2.elements.email.value = "d@test.com";
  mf2.elements.name.value = "Sếp D";
  mf2.elements.role.value = "boss";
  await submit(w, "#memberForm", () => w.document.querySelectorAll("#memberList tr").length === 4 && /đã gửi email mời/.test($(w, "#toast").textContent), "thêm boss d");
  assert(!(await dump()).emails.some((m) => m.to === "d@test.com"), "không có lời nhắn thì chỉ gửi email đăng nhập");

  // 10c2. Tab Ngày đẹp: c (quản trị) hỏi Gemini cho bài 2, lưu lời tư vấn vào ghi chú bài.
  $(w, "#btnBackToList").click();
  await waitFor(() => shown(w, "#mainView"), "về danh sách");
  $(w, "#btnLucky").click();
  await waitFor(() => shown(w, "#luckyView"), "tab Ngày đẹp");
  const lf = $(w, "#luckyForm");
  lf.elements.article.value = String(art2.id);
  lf.elements.article.dispatchEvent(new w.Event("change", { bubbles: true }));
  assert.strictEqual(lf.elements.author.value, "Bạn C", "tự điền tác giả đứng đầu");
  lf.elements.birth.value = "1996-05-10";
  lf.elements.hour.value = "Ngọ";
  lf.elements.gender.value = "nu";
  lf.elements.from.value = "2026-12-29";
  lf.elements.to.value = "2027-01-05";
  lf.elements.to.dispatchEvent(new w.Event("change", { bubbles: true }));
  assert.match($(w, "#luckyWho").textContent, /Bính Tý.*Giản Hạ Thủy/);
  assert.strictEqual(w.document.querySelectorAll("#luckyRows tr").length, 8);
  assert.match($(w, "#luckyRows").textContent, /Nhâm Ngọ.*xung tuổi/s);
  // Kiểm tra kết nối.
  $(w, "#btnGeminiPing").click();
  await waitFor(() => /Kết nối tốt: gemini-gia-lap/.test($(w, "#chatStatus").textContent), "kiểm tra kết nối Gemini");
  // Bắt đầu chat: câu trả lời chạy dần vào khung chat.
  await submit(w, "#luckyForm", () => w.document.querySelectorAll("#chatLog .chat-msg.model").length === 1 && !w.document.querySelector("#chatLog .typing"), "Gemini trả lời");
  const firstAns = w.document.querySelector("#chatLog .chat-msg.model").textContent;
  assert(!firstAns.includes("**"), "bỏ ký hiệu markdown");
  assert.match(firstAns, /2026-12-29/);
  assert.match($(w, "#chatStatus").textContent, /gemini-gia-lap trả lời sau/);
  let ask = (await dump()).gemini.at(-1);
  assert.strictEqual(ask.mode, "chat"); assert.strictEqual(ask.stream, true);
  assert.strictEqual(ask.birth_date, "1996-05-10");
  assert.strictEqual(ask.days.length, 8);
  assert.strictEqual(ask.messages.length, 1);
  assert(!JSON.stringify(ask).includes("Bạn C") && !JSON.stringify(ask).includes("Bài riêng"), "không gửi tên tác giả, tên bài");
  // Hỏi tiếp: gửi kèm cả lịch sử.
  $(w, "#chatInput").value = "Ngày 29/12 giờ nào đẹp?";
  $(w, "#chatForm").dispatchEvent(new w.Event("submit", { cancelable: true }));
  await waitFor(() => w.document.querySelectorAll("#chatLog .chat-msg.model").length === 2 && !w.document.querySelector("#chatLog .typing"), "Gemini trả lời lượt 2");
  assert.match(w.document.querySelectorAll("#chatLog .chat-msg.model")[1].textContent, /giờ Ngọ là đẹp/);
  ask = (await dump()).gemini.at(-1);
  assert.deepStrictEqual(ask.messages.map((m) => m.role), ["user", "model", "user"]);
  // Lỗi: hiện trong khung chat, câu hỏi trả lại ô nhập.
  $(w, "#chatInput").value = "lỗi thử";
  $(w, "#chatForm").dispatchEvent(new w.Event("submit", { cancelable: true }));
  await waitFor(() => w.document.querySelector("#chatLog .chat-msg.error"), "báo lỗi");
  assert.match(w.document.querySelector("#chatLog .chat-msg.error").textContent, /hết lượt dùng/);
  assert.strictEqual($(w, "#chatInput").value, "lỗi thử");
  assert.strictEqual(w.document.querySelectorAll("#chatLog .chat-msg.user").length, 2, "câu hỏi lỗi không nằm trong lịch sử");
  $(w, "#chatInput").value = "";
  $(w, "#btnLuckySave").click();
  await waitFor(() => /Đã lưu đoạn chat/.test($(w, "#toast").textContent), "lưu vào ghi chú");
  $(w, "#btnLuckyBack").click();
  // KPI nhân sự với dữ liệu nhóm: người phụ trách lấy tên từ danh sách thành viên.
  $(w, "#btnKpi").click();
  w.document.querySelector('[data-kpi-range="all"]').click();
  assert(!$(w, "#kpiView").hidden, "Quản trị mở được tab KPI");
  assert(w.document.querySelectorAll("#kpiRows .kpi-person").length >= 1, "có người trong KPI: " + $(w, "#kpiRows").textContent);
  $(w, "#btnKpiBack").click();
  await waitFor(() => shown(w, "#mainView"), "về danh sách từ KPI");
  await waitFor(() => shown(w, "#mainView"), "về danh sách");
  w.document.querySelector('[data-view="all"]').click();
  await sleep(200);
  [...w.document.querySelectorAll("#rows tr")].find((r) => r.textContent.includes("Bài riêng của C")).click();
  assert.match($(w, "#articleForm").elements.info.value, /\[Ngày đẹp nộp bài, chat với Gemini .*tác giả Bạn C\]\nHỏi: .*Gemini: .*giờ Ngọ/s);
  $(w, "#articleDialog").close();
  w.close();

  // 10d. b (thành viên) chỉ thấy bài được giao, không thêm bài được.
  storage = {}; idb = new IDBFactory();
  w = await openPage();
  await auth(w, "signin", "b@test.com", "matkhau456", () => shown(w, "#lockView"));
  await lock(w, GROUP2, null, () => shown(w, "#mainView") && rows(w) === 1);
  w.document.querySelector('[data-view="all"]').click();
  await sleep(200);
  assert.strictEqual(rows(w), 1, "b chỉ thấy 1 bài");
  assert(!/Bài riêng của C/.test($(w, "#rows").textContent), "b không thấy bài của c");
  assert(w.document.body.classList.contains("member-only"), "ẩn nút thêm bài với thành viên");
  assert($(w, "#btnLucky").classList.contains("manager-only"), "thành viên không có tab Ngày đẹp");
  assert($(w, "#btnKpi").classList.contains("manager-only"), "thành viên không có tab KPI nhân sự");
  assert.match($(w, "#storageNote").textContent, /chỉ hiện bài được giao/);

  // 10d2. b tải bản thảo lên bài được giao (mã hóa), gửi Quản trị duyệt.
  w.document.querySelector("#rows tr").click();
  await waitFor(() => !$(w, "#filesBody").hidden && /Chưa có file/.test($(w, "#fileList").textContent), "mục bản thảo của b");
  const SECRET_TEXT = "Noi dung ban thao bi mat 2027";
  const putFile = (name, text) => {
    const file = new w.File([text], name, { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    Object.defineProperty($(w, "#fileInput"), "files", { value: [file], configurable: true });
  };
  putFile("ban-thao-cua-B.docx", SECRET_TEXT);
  $(w, "#fileNote").value = "bản đầu tiên";
  $(w, "#btnUpload").click();
  await waitFor(() => /v1/.test($(w, "#fileList").textContent) && /ban-thao-cua-B\.docx/.test($(w, "#fileList").textContent), "b tải lên v1").catch((e) => { throw new Error(e.message + " / " + $(w, "#fileList").textContent + " / toast: " + $(w, "#toast").textContent); });
  assert.match($(w, "#fileList").textContent, /Bản nộp lần đầu|Vòng sửa 1/);
  assert(![...w.document.querySelectorAll("#fileList button")].some((x) => x.textContent === "Xóa"), "thành viên không có nút xóa file");
  let df = await dump();
  assert.strictEqual(df.files.length, 1);
  assert.strictEqual(df.files[0].uploaded_by, "b@test.com");
  assert(!JSON.stringify(df.files).includes("ban-thao-cua-B"), "tên file được mã hóa");
  const objs = Object.values(df.objects);
  assert.strictEqual(objs.length, 1);
  assert(!objs[0].includes(SECRET_TEXT), "nội dung file được mã hóa trên kho");
  // Tải bản 2, tick cả hai rồi gửi duyệt.
  putFile("ban-thao-cua-B-v2.docx", SECRET_TEXT + " v2");
  $(w, "#fileKind").value = "submission";
  $(w, "#btnUpload").click();
  await waitFor(() => /v2/.test($(w, "#fileList").textContent), "b tải lên v2");
  assert(!$(w, "#btnRequestReview").disabled, "file vừa tải được tick sẵn");
  $(w, "#reviewMsg").value = "Nhờ anh xem phần kết luận";
  $(w, "#btnRequestReview").click();
  await waitFor(() => /Chờ duyệt/.test($(w, "#reviewList").textContent), "b gửi duyệt");
  assert.match($(w, "#reviewList").textContent, /v2 ban-thao-cua-B-v2\.docx.*v1 ban-thao-cua-B\.docx|v1 ban-thao-cua-B\.docx.*v2/s);
  assert([...w.document.querySelectorAll("#reviewList button")].some((x) => x.textContent === "Rút lại"), "người gửi rút lại được");
  assert(!w.document.querySelector("#reviewList textarea"), "thành viên không duyệt được");
  df = await dump();
  assert.strictEqual(df.reviews.length, 1);
  assert.strictEqual(df.reviews[0].status, "pending");
  assert(!JSON.stringify(df.reviews).includes("kết luận"), "lời nhắn được mã hóa");
  assert($(w, "#reviewBox").hidden, "thành viên không có thẻ Bài chờ duyệt");
  // b không tải lên được bài không được giao (máy chủ chặn).
  const bTok = JSON.parse(w.localStorage.getItem("paper-tracker-session") || "{}").access_token;
  const other = df.articles.find((x) => !(x.assignees || []).includes("b@test.com"));
  const sneak = await fetch(`${MOCK}/storage/v1/object/paper-files/${other.id}/11111111-1111-1111-1111-111111111111`, { method: "POST", headers: { apikey: "test-anon-key", Authorization: "Bearer " + bTok }, body: "x" });
  assert.notStrictEqual(sneak.status, 200, "b không tải file vào bài của người khác");
  $(w, "#articleDialog").close();
  w.close();

  // 10e. d (boss) vào bằng link mời: thấy mọi bài, phí và thưởng, KHÔNG thấy chi nhân sự và nhận ròng.
  const magicD = await (await fetch(`${MOCK}/__magic?email=d@test.com`)).json();
  storage = {}; idb = new IDBFactory();
  w = await openPage("test-anon-key", `#access_token=${magicD.access_token}&refresh_token=${magicD.refresh_token}&expires_in=3600&type=magiclink`);
  await waitFor(() => $(w, "#pwDialog").open, "boss d vào bằng link mời");
  $(w, "#pwDialog").close();
  await lock(w, GROUP2, null, () => shown(w, "#mainView") && rows(w) >= 1);
  w.document.querySelector('[data-view="all"]').click();
  await waitFor(() => rows(w) === 2, "boss thấy cả 2 bài");
  assert(shown(w, "#btnMembers"), "boss có tab Quản trị");
  assert(!w.document.body.classList.contains("no-finance"), "boss thấy phí, thưởng");
  assert(w.document.body.classList.contains("no-staff"), "boss không thấy chi nhân sự, nhận ròng");
  assert.strictEqual(w.document.querySelectorAll("#staffRows tr").length, 0, "boss không có bảng chi nhân sự");
  assert.match($(w, "#sFees").textContent, /2\.000\.000/);
  const bossRows = $(w, "#rows").textContent;
  assert(![...w.document.querySelectorAll("#rows td.staff-fin")].some((td) => td.textContent || td.title), "không có chi trả / nhận ròng trên dòng: " + bossRows);
  assert(/\b2\b/.test([...w.document.querySelectorAll("#rows td.fin:not(.staff-fin)")].map((td) => td.textContent).join(" ")), "boss thấy phí theo triệu đồng");
  const r1 = [...w.document.querySelectorAll("#rows tr")].find((r) => r.textContent.includes("Bài chung bí mật"));
  r1.click();
  assert.strictEqual($(w, "#articleForm").elements.submission_fee.value, "2.000.000", "boss thấy phí");
  assert.strictEqual(w.document.querySelector('#peopleRows [name="p_pay"]').value, "", "boss không thấy chi trả");
  assert.strictEqual($(w, "#articleForm").elements.writer_pay.value, "", "boss không thấy chi cho người viết");
  assert(w.document.querySelector('#peopleRows [name="p_corr"]').checked, "ô tác giả liên hệ giữ qua mã hóa");
  $(w, "#articleForm").elements.info.value = "boss ghi chú";
  await submit(w, "#articleForm", () => !$(w, "#articleDialog").open, "boss sửa bài");
  dd = await dump();
  assert.strictEqual(dd.staffpay.length, 2, "boss sửa bài không xóa chi trả của admin");
  // Boss duyệt bài: thấy thẻ Bài chờ duyệt, tải file về đọc được, yêu cầu sửa kèm nhận xét.
  w.document.querySelector('[data-view="all"]').click();
  await waitFor(() => !$(w, "#reviewBox").hidden, "thẻ Bài chờ duyệt của boss");
  assert.match($(w, "#reviewPending").textContent, /Bài chung bí mật.*Bạn B gửi.*v2, v1|Bài chung bí mật.*v1, v2/s);
  let blobs = [];
  w.URL.createObjectURL = (b) => { blobs.push(b); return "blob:x"; };
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () { w.__downloads = (w.__downloads || []).concat(this.download); };
  [...w.document.querySelectorAll("#reviewPending button")].find((x) => x.textContent === "Mở bài để duyệt").click();
  await waitFor(() => w.document.querySelectorAll("#fileList .file-row").length === 2, "boss thấy 2 file");
  const v1row = [...w.document.querySelectorAll("#fileList .file-row")].find((r) => r.textContent.includes("v1"));
  [...v1row.querySelectorAll("button")].find((x) => x.textContent === "Tải xuống").click();
  await waitFor(() => blobs.length === 1, "boss tải file");
  const blobText = await new Promise((res) => { const r = new w.FileReader(); r.onload = () => res(r.result); r.readAsText(blobs[0]); });
  assert.deepStrictEqual(w.__downloads, ["ban-thao-cua-B.docx"], "tải về đúng tên file gốc");
  assert.strictEqual(blobText, "Noi dung ban thao bi mat 2027", "giải mã đúng nội dung file");
  assert(![...w.document.querySelectorAll("#fileList button")].some((x) => x.textContent === "Xóa"), "boss không xóa được file");
  const rvItem = w.document.querySelector("#reviewList .review-item");
  rvItem.querySelector("textarea").value = "Sửa lại hình 3 rồi gửi lại nhé";
  [...rvItem.querySelectorAll("button")].find((x) => x.textContent === "Cần sửa thêm").click();
  await waitFor(() => /Cần sửa thêm/.test($(w, "#reviewList .rv-pill").textContent), "boss yêu cầu sửa");
  assert.match($(w, "#reviewList").textContent, /Nhận xét: Sửa lại hình 3/);
  await waitFor(() => $(w, "#reviewBox").hidden, "hết bài chờ duyệt");
  dd = await dump();
  assert.strictEqual(dd.reviews[0].status, "changes");
  assert.strictEqual(dd.reviews[0].decided_by, "d@test.com");
  const toB = dd.reminders.filter((r) => r.to_email === "b@test.com");
  assert(toB.length >= 2, "b nhận lời nhắc về kết quả duyệt");
  $(w, "#articleDialog").close();
  // KPI: b có 1 lần gửi duyệt, 1 lần phải sửa lại.
  $(w, "#btnKpi").click();
  w.document.querySelector('[data-kpi-range="all"]').click();
  const kb = [...w.document.querySelectorAll("#kpiRows .kpi-person")].find((r) => r.textContent.includes("Bạn B"));
  const cells = [...kb.querySelectorAll("td")].map((t) => t.textContent);
  assert.deepStrictEqual(cells.slice(-2), ["1", "1"], "KPI gửi duyệt / phải sửa: " + cells.join("|"));
  $(w, "#btnKpiBack").click();
  await waitFor(() => shown(w, "#mainView"), "về danh sách từ KPI");
  // Boss không đụng được quyền quản trị.
  $(w, "#btnMembers").click();
  await waitFor(() => shown(w, "#adminView") && w.document.querySelectorAll("#memberList tr").length === 4, "tab Quản trị của boss");
  const rowC = [...w.document.querySelectorAll("#memberList tr")].find((r) => r.textContent.includes("c@test.com"));
  assert(rowC.querySelector("select").disabled, "boss không sửa quyền admin");
  assert($(w, "#memberForm").elements.role.querySelector('option[value="admin"]').disabled, "boss không thêm admin");
  assert(![...w.document.querySelectorAll("#memberList button")].some((b) => b.textContent === "Sửa tên"), "boss không có nút sửa tên");
  const bossRename = await fetch(`${MOCK}/rest/v1/members?email=eq.b%40test.com`, { method: "PATCH", headers: { apikey: "test-anon-key", Authorization: "Bearer " + JSON.parse(w.localStorage.getItem("paper-tracker-session") || "{}").access_token, "Content-Type": "application/json" }, body: JSON.stringify({ name: "Bị đổi" }) });
  assert.strictEqual(bossRename.status, 400, "máy chủ chặn boss sửa tên");
  w.close();

  // 10f. Dữ liệu bản trước để chi trả chung với phí: admin mở là tách ra; boss không bao giờ hiện chi trả.
  w = await openPage();
  const CS = w.PaperStore.CloudStore;
  const dek = await webcrypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const fakeDb = { articles: [], paper_finance: {}, paper_staffpay: {} };
  const mk = (role) => {
    const st = Object.create(CS.prototype);
    st.me = { role }; st.dek = dek; st.memberCache = [];
    st._rest = async (m, p, body) => {
      const t = p.split("?")[0];
      if (t === "paper_articles" && m === "GET") return fakeDb.articles;
      if (t === "paper_articles" && m === "POST") { const r = { id: 1, ...body, assignees: body.assignees || [] }; fakeDb.articles = [r]; return [r]; }
      if (t === "paper_articles" && m === "PATCH") { Object.assign(fakeDb.articles[0], body); return [fakeDb.articles[0]]; }
      if (m === "GET") return role === "boss" && t === "paper_staffpay" ? [] : Object.values(fakeDb[t]);
      if (m === "POST") { fakeDb[t][body.article_id] = body; return []; }
      throw new Error("chưa giả lập " + m + " " + p);
    };
    return st;
  };
  const adm = mk("admin"), boss = mk("boss");
  await adm.saveArticle({ title: "Cũ", status: "dang_viet", goal_month: "2026-12", submission_fee: "100", participants: [{ name: "A", pay: "5000" }] });
  await adm._writeFinance(1, { submission_fee: 100, bonus_amount: 0, tax_amount: 0, finance_expr: {}, pays: [{ name: "A", pay: 5000 }] });
  delete fakeDb.paper_staffpay[1];
  let seen = await boss.listArticles();
  assert.strictEqual(seen[0].participants[0].pay, undefined, "boss không hiện chi trả từ dữ liệu cũ");
  assert.strictEqual(seen[0].submission_fee, 100);
  await adm.listArticles();
  assert(fakeDb.paper_staffpay[1], "admin mở: chi trả chuyển sang bảng riêng");
  const finNow = await adm._finRows([1], "paper_finance", "pt1:finance:");
  assert(!("pays" in finNow[1]), "phần boss đọc được không còn chi trả");
  seen = await adm.listArticles();
  assert.strictEqual(seen[0].participants[0].pay, 5000, "admin vẫn thấy chi trả");
  w.close();

  // 11. Link đặt lại mật khẩu trong email -> hộp đặt mật khẩu mới, token bị xóa khỏi địa chỉ.
  const tok = await (await fetch(`${MOCK}/auth/v1/token?grant_type=password`, {
    method: "POST", headers: { apikey: "test-anon-key", "Content-Type": "application/json" },
    body: JSON.stringify({ email: "namu@test.com", password: "matkhau123" }) })).json();
  storage = {}; idb = new IDBFactory();
  w = await openPage("test-anon-key", `#access_token=${tok.access_token}&refresh_token=${tok.refresh_token}&expires_in=3600&type=recovery`);
  await waitFor(() => $(w, "#pwDialog").open, "hộp đặt mật khẩu");
  assert.strictEqual(w.location.hash, "");
  $(w, "#pwForm").elements.password.value = "matkhaumoi1";
  await submit(w, "#pwForm", () => !$(w, "#pwDialog").open, "đổi mật khẩu");
  w.close();

  // 12. Khóa bí mật trong config.js bị chặn.
  storage = {};
  const fakeJwt = ["e30", Buffer.from('{"role":"service_role"}').toString("base64url"), "sig"].join(".");
  w = await openPage(fakeJwt);
  assert.match($(w, "#authError").textContent, /khóa bí mật/);
  w.close();

  console.log("UI cloud smoke (mã hóa): OK");
})().catch((e) => { console.error(e); process.exit(1); });
