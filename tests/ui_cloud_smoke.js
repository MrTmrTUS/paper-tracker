/* Kiểm tra bản dùng chung (Supabase) với máy chủ giả tests/mock_supabase.py.
 * Cách chạy:  python tests/mock_supabase.py 54321 &   rồi   node tests/ui_cloud_smoke.js http://127.0.0.1:54321
 */
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");
const assert = require("assert");

const DOCS = path.join(__dirname, "..", "docs");
const MOCK = process.argv[2] || "http://127.0.0.1:54321";
const PAGE = "https://namu.github.io/paper-tracker/";
const html = fs.readFileSync(path.join(DOCS, "index.html"), "utf8").replace(/<script src="[^"]+"><\/script>/g, "");
let storage = {}; // giữ localStorage giữa các lần "mở trang"

async function openPage(key = "test-anon-key", hash = "") {
  const dom = new JSDOM(html, { url: PAGE + hash, runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  w.confirm = () => true;
  w.fetch = (u, o) => {
    const url = new URL(u, w.location.href).href;
    if (!url.startsWith(MOCK)) return Promise.reject(new Error("offline: " + url));
    return fetch(url, o);
  };
  w.PAPER_CONFIG = { supabaseUrl: MOCK + "/", supabaseAnonKey: key };
  w.eval(fs.readFileSync(path.join(DOCS, "store.js"), "utf8"));
  w.eval(fs.readFileSync(path.join(DOCS, "app.js"), "utf8"));
  await tick(w, 300);
  return w;
}
function save(w) {
  storage = {};
  for (let i = 0; i < w.localStorage.length; i++) storage[w.localStorage.key(i)] = w.localStorage.getItem(w.localStorage.key(i));
}
const tick = (w, ms = 150) => new Promise((r) => w.setTimeout(r, ms));
const $ = (w, s) => w.document.querySelector(s);
const visible = (w, s) => !$(w, s).hidden;
async function submit(w, sel) { $(w, sel).dispatchEvent(new w.Event("submit", { cancelable: true })); await tick(w, 250); }
async function auth(w, mode, email, password) {
  if (mode !== "signin") w.document.querySelector(`[data-auth-mode="${mode}"]`).click();
  const f = $(w, "#authForm");
  f.elements.email.value = email;
  f.elements.password.value = password || "";
  await submit(w, "#authForm");
}
const confirmEmail = (email) => fetch(`${MOCK}/__confirm?email=${encodeURIComponent(email)}`);

(async () => {
  // 1. Chưa đăng nhập: chỉ thấy khung đăng nhập.
  let w = await openPage();
  assert(visible(w, "#authView") && !visible(w, "#mainView"));
  assert(w.document.body.classList.contains("locked"));

  // 2. Tạo tài khoản quản trị (email đã có trong members), đăng nhập trước khi xác nhận bị báo lỗi.
  await auth(w, "signup", "namu@test.com", "short");
  assert.match($(w, "#authError").textContent, /8 ký tự/);
  await auth(w, "signup", "namu@test.com", "matkhau123");
  assert.match($(w, "#authOk").textContent, /xác nhận/);
  await auth(w, "signin", "namu@test.com", "matkhau123");
  assert.match($(w, "#authError").textContent, /chưa xác nhận/);
  await confirmEmail("namu@test.com");
  await auth(w, "signin", "namu@test.com", "sai-mat-khau");
  assert.match($(w, "#authError").textContent, /Sai email hoặc mật khẩu/);
  await auth(w, "signin", "namu@test.com", "matkhau123");
  assert(visible(w, "#mainView"), $(w, "#authError").textContent);
  assert(visible(w, "#btnMembers"), "quản trị thấy nút Thành viên");
  assert.match($(w, "#storageNote").textContent, /dùng chung/);

  // 3. Thêm bài + mục tiêu.
  $(w, "#btnAdd").click();
  const f = $(w, "#articleForm");
  f.elements.title.value = "Bài chung 1";
  f.elements.submit_date.value = w.PaperStore.todayISO();
  f.elements.submit_date.dispatchEvent(new w.Event("change"));
  f.elements.submission_fee.value = "2.000.000";
  w.document.querySelector('#peopleRows [name="p_name"]').value = "Namu";
  await submit(w, "#articleForm");
  assert(!$(w, "#articleDialog").open, $(w, "#formError").textContent);
  assert.strictEqual(w.document.querySelectorAll("#rows tr").length, 1);
  assert.match(w.document.querySelector("#rows tr").textContent, /sửa bởi namu/);
  $(w, "#btnGoal").click();
  $(w, "#goalForm").elements.target_count.value = "3";
  await submit(w, "#goalForm");
  assert.strictEqual($(w, "#goalTarget").textContent.trim(), "/ 3");

  // 4. Thêm thành viên b; không tự gỡ được mình.
  $(w, "#btnMembers").click();
  await tick(w);
  assert.strictEqual(w.document.querySelectorAll("#memberList li").length, 1);
  assert.match($(w, "#memberList").textContent, /\(bạn\)/);
  const mf = $(w, "#memberForm");
  mf.elements.email.value = "khong-phai-email";
  await submit(w, "#memberForm");
  assert.match($(w, "#memberError").textContent, /Email không hợp lệ/);
  mf.elements.email.value = "B@Test.com";
  mf.elements.name.value = "Bạn B";
  await submit(w, "#memberForm");
  assert.strictEqual(w.document.querySelectorAll("#memberList li").length, 2);
  $(w, "#membersDialog").close();

  // 5. Mở lại trang: vẫn đăng nhập (phiên lưu lại).
  save(w);
  w.close();
  w = await openPage();
  assert(visible(w, "#mainView"), "phiên còn sau khi tải lại trang");
  assert.strictEqual(w.document.querySelectorAll("#rows tr").length, 1);
  w.document.querySelector("#btnLogout").click();
  await tick(w);
  assert(visible(w, "#authView"));
  assert.strictEqual(w.localStorage.getItem("paper-tracker-session"), null);

  // 6. Thành viên b thấy và sửa được bài chung, nhưng không thấy nút Thành viên.
  await auth(w, "signup", "b@test.com", "matkhau456");
  await confirmEmail("b@test.com");
  await auth(w, "signin", "b@test.com", "matkhau456");
  assert(visible(w, "#mainView"), $(w, "#authError").textContent);
  assert(!visible(w, "#btnMembers"));
  assert.strictEqual(w.document.querySelectorAll("#rows tr").length, 1);
  assert.strictEqual($(w, "#goalTarget").textContent.trim(), "/ 3");
  w.document.querySelector("#rows tr").click();
  $(w, "#articleForm").elements.status.value = "chap_nhan";
  await submit(w, "#articleForm");
  assert.strictEqual($(w, "#sAccepted").textContent, "1");
  assert.match(w.document.querySelector("#rows tr").textContent, /sửa bởi b/);
  w.document.querySelector("#btnLogout").click();
  await tick(w);

  // 7. Người lạ đăng nhập được nhưng không thấy dữ liệu.
  await auth(w, "signup", "la@test.com", "matkhau789");
  await confirmEmail("la@test.com");
  await auth(w, "signin", "la@test.com", "matkhau789");
  assert(visible(w, "#noAccessView") && !visible(w, "#mainView"));
  assert.strictEqual($(w, "#noAccessEmail").textContent, "la@test.com");
  save(w);
  w.close();

  // 8. Link đặt lại mật khẩu trong email -> mở hộp đặt mật khẩu mới.
  const tok = await (await fetch(`${MOCK}/auth/v1/token?grant_type=password`, {
    method: "POST", headers: { apikey: "test-anon-key", "Content-Type": "application/json" },
    body: JSON.stringify({ email: "namu@test.com", password: "matkhau123" }) })).json();
  storage = {};
  w = await openPage("test-anon-key", `#access_token=${tok.access_token}&refresh_token=${tok.refresh_token}&expires_in=3600&type=recovery`);
  assert(visible(w, "#mainView"));
  assert($(w, "#pwDialog").open);
  assert.strictEqual(w.location.hash, "", "xóa token khỏi thanh địa chỉ");
  $(w, "#pwForm").elements.password.value = "matkhaumoi1";
  await submit(w, "#pwForm");
  assert(!$(w, "#pwDialog").open, $(w, "#pwError").textContent);
  w.close();

  // 9. Khóa bí mật trong config.js bị chặn.
  storage = {};
  const fakeJwt = ["e30", Buffer.from('{"role":"service_role"}').toString("base64url"), "sig"].join(".");
  w = await openPage(fakeJwt);
  assert.match($(w, "#authError").textContent, /khóa bí mật/);
  assert($(w, "#authSubmit").disabled);
  w.close();

  console.log("UI cloud smoke: OK");
})().catch((e) => { console.error(e); process.exit(1); });
