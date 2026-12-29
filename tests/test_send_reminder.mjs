// Kiểm tra hàm gửi mail (supabase/functions/send-reminder/index.ts) bằng Node, không gọi mạng thật.
// Chạy: node --experimental-strip-types tests/test_send_reminder.mjs
import assert from "node:assert";
import { handle } from "../supabase/functions/send-reminder/index.ts";

const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon", BREVO_API_KEY: "k", MAIL_FROM: "namu@huce.edu.vn",
  MAIL_FROM_NAME: "Namu", ALLOWED_ORIGINS: "https://mrtmrtus.github.io" };
function fakeFetch({ admin = true, members = ["b@test.com"], brevoStatus = 201 } = {}) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url, init });
    const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
    if (url.endsWith("/rest/v1/rpc/is_admin")) return json(admin);
    if (url.includes("/rest/v1/members")) return json(members.filter((e) => decodeURIComponent(url).includes(`"${e}"`)).map((email) => ({ email })));
    if (url.endsWith("/auth/v1/user")) return json({ email: "namu@huce.edu.vn" });
    if (url === "https://api.brevo.com/v3/smtp/email") return json({ messageId: "1" }, brevoStatus);
    return json({}, 404);
  };
  f.calls = calls;
  return f;
}
const req = (body, headers = {}) => new Request("https://x.supabase.co/functions/v1/send-reminder", {
  method: "POST", body: JSON.stringify(body),
  headers: { origin: "https://mrtmrtus.github.io", authorization: "Bearer tok", apikey: "pub", "content-type": "application/json", ...headers },
});
const msg = { to: "B@Test.com", name: "Bạn B", subject: "Nhắc việc: Nộp bài\nBcc: x@y.z", text: "Chào B, bài ... đến hạn." };

// Gửi được
let f = fakeFetch();
let r = await handle(req({ messages: [msg] }), env, f);
assert.strictEqual(r.status, 200, await r.clone().text());
assert.strictEqual((await r.json()).sent, 1);
const brevo = f.calls.find((c) => c.url.includes("brevo"));
const sent = JSON.parse(brevo.init.body);
assert.strictEqual(sent.to[0].email, "b@test.com");
assert.strictEqual(sent.subject.includes("\n"), false, "không chèn được dòng tiêu đề lạ");
assert.strictEqual(sent.replyTo.email, "namu@huce.edu.vn");
assert.strictEqual(brevo.init.headers["api-key"], "k");
assert.strictEqual(r.headers.get("access-control-allow-origin"), "https://mrtmrtus.github.io");
assert(f.calls[0].init.headers.Authorization === "Bearer tok", "kiểm quyền bằng phiên của người gọi");

// Không phải quản trị
r = await handle(req({ messages: [msg] }), env, fakeFetch({ admin: false }));
assert.strictEqual(r.status, 403);
// Người nhận ngoài nhóm
r = await handle(req({ messages: [{ ...msg, to: "spam@evil.com" }] }), env, fakeFetch());
assert.strictEqual(r.status, 400);
assert.match((await r.json()).error, /Không phải thành viên/);
// Trang lạ
r = await handle(req({ messages: [msg] }, { origin: "https://evil.com" }), env, fakeFetch());
assert.strictEqual(r.status, 403);
// Chưa đăng nhập
r = await handle(req({ messages: [msg] }, { authorization: "" }), env, fakeFetch());
assert.strictEqual(r.status, 401);
// Quá nhiều
r = await handle(req({ messages: Array(21).fill(msg) }), env, fakeFetch());
assert.strictEqual(r.status, 400);
// Thiếu cấu hình
r = await handle(req({ messages: [msg] }), { ...env, BREVO_API_KEY: "" }, fakeFetch());
assert.strictEqual(r.status, 500);
// Brevo lỗi
r = await handle(req({ messages: [msg] }), env, fakeFetch({ brevoStatus: 401 }));
assert.strictEqual(r.status, 502);
assert.match((await r.json()).results[0].error, /Brevo báo lỗi 401/);
// Preflight
r = await handle(new Request("https://x/", { method: "OPTIONS", headers: { origin: "https://mrtmrtus.github.io" } }), env, fakeFetch());
assert.strictEqual(r.status, 200);
console.log("send-reminder: OK");
