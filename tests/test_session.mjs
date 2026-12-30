// Kiểm tra giữ phiên đăng nhập ở bản dùng chung (docs/store.js): làm mới phiên một lần, nhiều tab,
// mạng chập chờn. Không cần mạng thật. Chạy: node tests/test_session.mjs
import assert from "node:assert";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

const mem = new Map();
globalThis.window = globalThis;
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.location = { origin: "https://mrtmrtus.github.io", pathname: "/paper-tracker/", hash: "", search: "" };
require("../docs/store.js");
const S = globalThis.PaperStore;
const KEY = "paper-tracker-session";
const now = () => Math.floor(Date.now() / 1000);
const sess = (rt, exp, email = "a@test.com") => ({ access_token: "at-" + rt, refresh_token: rt, expires_at: exp, email });

let calls = [];
let refreshMode = "ok"; // ok | bad | net
let restFails = 0;
globalThis.fetch = async (url, init = {}) => {
  calls.push(url);
  if (url.includes("/auth/v1/token?grant_type=refresh_token")) {
    await new Promise((r) => setTimeout(r, 20));
    if (refreshMode === "net") throw new TypeError("Failed to fetch");
    if (refreshMode === "bad") return new Response(JSON.stringify({ error_description: "Invalid Refresh Token: Already Used" }), { status: 400 });
    const used = JSON.parse(init.body).refresh_token;
    return new Response(JSON.stringify({ access_token: "at-new-" + used, refresh_token: "rt-new-" + used, expires_in: 3600, user: { email: "a@test.com" } }), { status: 200 });
  }
  if (url.includes("/rest/v1/")) {
    if (restFails > 0) { restFails--; throw new TypeError("Failed to fetch"); }
    return new Response("[]", { status: 200 });
  }
  return new Response("{}", { status: 404 });
};
const store = () => new S.CloudStore({ supabaseUrl: "https://x.supabase.co", supabaseAnonKey: "sb_publishable_x" });
const refreshes = () => calls.filter((u) => u.includes("refresh_token")).length;

// 1. Nhiều yêu cầu cùng lúc khi phiên sắp hết: chỉ làm mới một lần.
mem.set(KEY, JSON.stringify(sess("rt1", now() - 5)));
let st = store(); calls = []; refreshMode = "ok";
await Promise.all(Array.from({ length: 6 }, () => st._rest("GET", "paper_goals?select=*")));
assert.strictEqual(refreshes(), 1, "chỉ một lần làm mới phiên");
assert.strictEqual(st.session.refresh_token, "rt-new-rt1");
assert.strictEqual(JSON.parse(mem.get(KEY)).refresh_token, "rt-new-rt1", "lưu phiên mới");

// 2. Tab khác đã làm mới: dùng phiên đó, không gửi lại refresh token cũ.
mem.set(KEY, JSON.stringify(sess("rt2", now() - 5)));
st = store();
mem.set(KEY, JSON.stringify(sess("rt2-other-tab", now() + 3600)));
calls = [];
await st._rest("GET", "paper_goals?select=*");
assert.strictEqual(refreshes(), 0, "không dùng lại refresh token cũ");
assert.strictEqual(st.session.refresh_token, "rt2-other-tab");

// 3. Làm mới bị từ chối nhưng tab khác vừa đăng nhập lại: không xóa phiên của tab đó.
mem.set(KEY, JSON.stringify(sess("rt3", now() - 5)));
st = store();
refreshMode = "bad";
const origFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (url.includes("refresh_token")) mem.set(KEY, JSON.stringify(sess("rt3-relogin", now() + 3600))); // tab khác đăng nhập trong lúc chờ
  return origFetch(url, init);
};
await st._rest("GET", "paper_goals?select=*");
globalThis.fetch = origFetch;
assert.strictEqual(st.session.refresh_token, "rt3-relogin", "dùng phiên tab khác");
assert.strictEqual(JSON.parse(mem.get(KEY)).refresh_token, "rt3-relogin", "phiên tab khác còn nguyên");

// 4. Làm mới bị từ chối, không có phiên nào khác: về màn đăng nhập, chỉ xóa đúng phiên hỏng.
mem.set(KEY, JSON.stringify(sess("rt4", now() - 5)));
st = store();
await assert.rejects(st._rest("GET", "paper_goals?select=*"), /hết hạn/);
assert.strictEqual(st.session, null);
assert.strictEqual(mem.get(KEY), undefined, "xóa phiên hỏng");
// Phiên hỏng của tab cũ không xóa phiên mới hơn đã lưu.
mem.set(KEY, JSON.stringify(sess("rt5", now() - 5)));
st = store();
mem.set(KEY, JSON.stringify(sess("rt5-new-login", now() - 1, "b@test.com"))); // người khác đăng nhập trên máy
await assert.rejects(st._rest("GET", "paper_goals?select=*"), /hết hạn/);
assert.strictEqual(JSON.parse(mem.get(KEY)).refresh_token, "rt5-new-login", "không xóa phiên của người khác");

// 5. Mạng chập chờn khi làm mới: giữ phiên, báo lỗi mạng.
mem.set(KEY, JSON.stringify(sess("rt6", now() - 5)));
st = store();
refreshMode = "net";
await assert.rejects(st._rest("GET", "paper_goals?select=*"), (e) => e.network === true && /Không kết nối được/.test(e.message));
assert.strictEqual(st.session.refresh_token, "rt6", "không tự đăng xuất khi mất mạng");
assert(mem.get(KEY), "phiên vẫn lưu");

// 6. Đọc dữ liệu: mất mạng thoáng qua thì tự thử lại.
refreshMode = "ok";
mem.set(KEY, JSON.stringify(sess("rt7", now() + 3600)));
st = store();
restFails = 2;
assert.deepStrictEqual(await st._rest("GET", "paper_goals?select=*"), []);
restFails = 3;
await assert.rejects(st._rest("GET", "paper_goals?select=*"), (e) => e.network === true);
restFails = 1;
await assert.rejects(st._rest("PATCH", "paper_goals?month=eq.2027-01", {}), (e) => e.network === true, "ghi dữ liệu không tự gửi lại");
console.log("giữ phiên đăng nhập: OK");
