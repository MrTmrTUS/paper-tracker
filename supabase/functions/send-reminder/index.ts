// Supabase Edge Function "send-reminder": gửi email nhắc việc.
// Chỉ QUẢN TRỊ gọi được, chỉ gửi tới email THÀNH VIÊN trong nhóm. Gửi qua Brevo (miễn phí 300 email/ngày,
// chỉ cần xác minh email người gửi, không cần tên miền).
// Cài: Supabase → Edge Functions → Deploy a new function → Via Editor → tên "send-reminder" → dán cả tệp này → Deploy.
// Secrets cần đặt: BREVO_API_KEY, MAIL_FROM, MAIL_FROM_NAME (tùy chọn), ALLOWED_ORIGINS (vd https://mrtmrtus.github.io).
// Xem README, mục "Gửi email nhắc việc".
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_PER_CALL = 20;

export function corsHeaders(origin: string, allowed: string) {
  const ok = !allowed || allowed.split(",").map((s) => s.trim()).filter(Boolean).includes(origin);
  return {
    "Access-Control-Allow-Origin": ok && origin ? origin : "null",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

export async function handle(req: Request, env: Record<string, string>, fetchImpl: typeof fetch = fetch) {
  const origin = req.headers.get("origin") || "";
  const cors = corsHeaders(origin, env.ALLOWED_ORIGINS);
  const reply = (status: number, obj: unknown) => new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "Chỉ nhận POST." });
  if (env.ALLOWED_ORIGINS && cors["Access-Control-Allow-Origin"] === "null") return reply(403, { error: "Trang này không được phép gửi mail." });
  if (!env.BREVO_API_KEY || !env.MAIL_FROM) return reply(500, { error: "Hàm gửi mail chưa có BREVO_API_KEY hoặc MAIL_FROM (Edge Functions → Secrets)." });

  const auth = req.headers.get("authorization") || "";
  const apikey = req.headers.get("apikey") || env.SUPABASE_ANON_KEY || "";
  if (!auth.startsWith("Bearer ")) return reply(401, { error: "Cần đăng nhập." });
  const db = (path: string, init: RequestInit = {}) => fetchImpl(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init, headers: { apikey, Authorization: auth, "Content-Type": "application/json", ...((init.headers as Record<string, string>) || {}) },
  });

  // 1. Người gọi phải là quản trị (kiểm bằng chính phiên đăng nhập của họ, qua phân quyền trong cơ sở dữ liệu).
  const adm = await db("rpc/is_admin", { method: "POST", body: "{}" });
  if (!adm.ok || (await adm.json()) !== true) return reply(403, { error: "Chỉ quản trị gửi được email nhắc." });

  let body;
  try { body = await req.json(); } catch (e) { return reply(400, { error: "Dữ liệu không hợp lệ." }); }
  const list = Array.isArray(body && body.messages) ? body.messages : [];
  if (!list.length || list.length > MAX_PER_CALL) return reply(400, { error: `Mỗi lần gửi 1 đến ${MAX_PER_CALL} email.` });
  const clean = [];
  for (const m of list) {
    const to = String((m && m.to) || "").trim().toLowerCase();
    const subject = String((m && m.subject) || "").replace(/[\r\n]+/g, " ").trim().slice(0, 200);
    const text = String((m && m.text) || "").trim().slice(0, 4000);
    if (!EMAIL_RE.test(to) || !subject || !text) return reply(400, { error: "Thiếu người nhận, tiêu đề hoặc nội dung." });
    clean.push({ to, name: String((m && m.name) || "").slice(0, 200), subject, text });
  }

  // 2. Chỉ gửi tới email có trong danh sách thành viên (không dùng làm công cụ gửi thư rác).
  const emails = [...new Set(clean.map((m) => m.to))];
  const mem = await db(`members?select=email&email=in.(${emails.map((e) => `"${e.replace(/"/g, "")}"`).join(",")})`);
  const known = new Set(mem.ok ? (await mem.json()).map((r: { email: string }) => r.email) : []);
  const notMember = emails.filter((e) => !known.has(e));
  if (notMember.length) return reply(400, { error: `Không phải thành viên nhóm: ${notMember.join(", ")}. Thêm họ ở tab Quản trị trước.` });

  // 3. Email người gửi (quản trị) làm địa chỉ trả lời.
  const me = await fetchImpl(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey, Authorization: auth } });
  const replyTo = me.ok ? String((await me.json()).email || "") : "";

  const results = [];
  for (const m of clean) {
    const res = await fetchImpl("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": env.BREVO_API_KEY, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { email: env.MAIL_FROM, name: env.MAIL_FROM_NAME || "Quản lý bài báo" },
        to: [{ email: m.to, ...(m.name ? { name: m.name } : {}) }],
        ...(EMAIL_RE.test(replyTo) ? { replyTo: { email: replyTo } } : {}),
        subject: m.subject,
        textContent: m.text,
      }),
    });
    let detail = "";
    if (!res.ok) { try { detail = (await res.json()).message || ""; } catch (e) { detail = ""; } }
    results.push({ to: m.to, ok: res.ok, error: res.ok ? "" : `Brevo báo lỗi ${res.status}${detail ? ": " + detail : ""}` });
  }
  const failed = results.filter((r) => !r.ok);
  return reply(failed.length === results.length ? 502 : 200, { sent: results.length - failed.length, results });
}

declare const Deno: any;
if (typeof Deno !== "undefined" && Deno.serve) {
  Deno.serve((req: Request) =>
    handle(req, {
      SUPABASE_URL: Deno.env.get("SUPABASE_URL") ?? "",
      SUPABASE_ANON_KEY: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      BREVO_API_KEY: Deno.env.get("BREVO_API_KEY") ?? "",
      MAIL_FROM: Deno.env.get("MAIL_FROM") ?? "",
      MAIL_FROM_NAME: Deno.env.get("MAIL_FROM_NAME") ?? "",
      ALLOWED_ORIGINS: Deno.env.get("ALLOWED_ORIGINS") ?? "",
    })
  );
}
