"""Supabase giả (chỉ phần app dùng) để kiểm tra bản dùng chung mà không cần tài khoản thật.

Mô phỏng: /auth/v1 (signup, token password/refresh, user, logout, recover) và /rest/v1
(members, articles, goals) với phân quyền giống supabase/setup.sql.
Cổng mở thêm /__confirm?email=... để giả lập bấm link xác nhận email.
Chạy:  python tests/mock_supabase.py 54321
"""
import itertools
import json
import re
import secrets
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

KEY = "test-anon-key"
users = {}        # email -> {password, confirmed}
tokens = {}       # access token -> (email, expires)
refresh = {}      # refresh token -> email
members = {"namu@test.com": {"email": "namu@test.com", "name": "Quản trị", "role": "admin"}}
articles = {}
goals = {}
vault = {}
finance = {}
staffpay = {}
reminders = {}
files = {}        # paper_files: id -> row
reviews = {}      # paper_reviews: id -> row
objects = {}      # kho paper-files: "<bài>/<file>" -> bytes (đã mã hóa)
review_ids = itertools.count(1)
emails_sent = []
gemini_asks = []
rem_ids = itertools.count(1)
otp_sent = set()
ids = itertools.count(1)
STATUSES = {"dang_viet", "da_nop", "phan_bien", "sua_bai", "chap_nhan", "da_dang", "tu_choi"}
EXPIRES = int(sys.argv[2]) if len(sys.argv) > 2 else 3600


def issue(email):
    at, rt = secrets.token_hex(8), secrets.token_hex(8)
    tokens[at] = (email, time.time() + EXPIRES)
    refresh[rt] = email
    return {"access_token": at, "refresh_token": rt, "expires_in": EXPIRES, "token_type": "bearer",
            "user": {"email": email}}


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, obj=None):
        body = b"" if obj is None else json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"null")

    def who(self):
        auth = self.headers.get("Authorization", "")
        t = tokens.get(auth[7:]) if auth.startswith("Bearer ") else None
        if not t or t[1] < time.time():
            return None
        return t[0]

    def handle_any(self, method):
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if u.path == "/__dump":
            return self.send(200, {"articles": list(articles.values()), "goals": list(goals.values()), "vault": vault.get(1),
                                   "members": list(members.values()), "finance": list(finance.values()), "staffpay": list(staffpay.values()), "reminders": list(reminders.values()), "emails": emails_sent, "gemini": gemini_asks,
                                   "files": list(files.values()), "reviews": list(reviews.values()),
                                   "objects": {k: v.decode("latin-1") for k, v in objects.items()}})
        if u.path == "/__magic":  # giả lập bấm link trong email mời
            if q["email"] not in otp_sent:
                return self.send(404, {})
            users.setdefault(q["email"], {"password": None})["confirmed"] = True
            return self.send(200, issue(q["email"]))
        if u.path == "/__oauth":  # giả lập Google trả về sau khi người dùng chọn tài khoản
            users.setdefault(q["email"], {"password": None})["confirmed"] = True
            return self.send(200, issue(q["email"]))
        if u.path == "/__confirm":
            users[q["email"]]["confirmed"] = True
            return self.send(200, {})
        if self.headers.get("apikey") != KEY:
            return self.send(401, {"message": "No API key found in request"})
        if u.path.startswith("/auth/v1/"):
            return self.auth(method, u.path[9:], q)
        if u.path == "/functions/v1/send-reminder":  # giả lập hàm gửi mail (logic thật: supabase/functions/send-reminder)
            me = self.who()
            if not me or members.get(me, {}).get("role") not in ("admin", "boss"):
                return self.send(403, {"error": "Chỉ quản trị gửi được email nhắc."})
            msgs = self.body()["messages"]
            bad = [m["to"].lower() for m in msgs if m["to"].lower() not in members]
            if bad:
                return self.send(400, {"error": "Không phải thành viên nhóm: " + ", ".join(bad)})
            for m in msgs:
                emails_sent.append(dict(m, to=m["to"].lower(), reply_to=me))
            return self.send(200, {"sent": len(msgs), "results": [{"to": m["to"], "ok": True, "error": ""} for m in msgs]})
        if u.path == "/functions/v1/ask-gemini":  # giả lập hàm hỏi Gemini (logic thật: supabase/functions/ask-gemini)
            me = self.who()
            if not me or members.get(me, {}).get("role") not in ("admin", "boss"):
                return self.send(403, {"error": "Chỉ quản trị và Boss dùng được tính năng này."})
            b = self.body()
            gemini_asks.append(b)
            if b.get("mode") == "ping":
                return self.send(200, {"ok": True, "model": "gemini-gia-lap", "ms": 420, "text": "OK"})
            msgs = b.get("messages") or []
            if b.get("mode") == "chat" and (not msgs or msgs[-1].get("role") != "user"):
                return self.send(400, {"error": "Lượt cuối phải là câu hỏi."})
            if b.get("mode") == "chat" and "lỗi thử" in msgs[-1].get("text", ""):
                return self.send(502, {"error": "Gemini báo hết lượt dùng hoặc gọi quá nhanh."})
            best = [d for d in b.get("days", []) if d.get("hoangdao") and not d.get("xung")][:3]
            if len(msgs) > 1:
                text = f"**Trả lời lượt {len(msgs) // 2 + 1}:** {msgs[-1]['text']} → giờ Ngọ là đẹp."
            else:
                text = "**1. Ngày nên chọn:**\n" + "\n".join(f"- {d['date']} ({d['canchi']})" for d in best) + f"\nTuổi {b.get('tuoi')}. Chỉ để tham khảo."
            if b.get("mode") == "chat" and b.get("stream"):  # trả lời chạy dần như Supabase thật (SSE)
                chunks = [text[i:i + 12] for i in range(0, len(text), 12)]
                body = "".join("data: " + json.dumps({"t": c}, ensure_ascii=False) + "\n\n" for c in chunks)
                body += "data: " + json.dumps({"done": True, "model": "gemini-gia-lap"}) + "\n\n"
                raw = body.encode()
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)
                return None
            return self.send(200, {"text": text, "model": "gemini-gia-lap"})
        if u.path.startswith("/rest/v1/"):
            return self.rest(method, u.path[9:], q)
        if u.path.startswith("/storage/v1/object/"):
            return self.storage(method, u.path[19:])
        return self.send(404, {"message": "not found"})

    def auth(self, method, path, q):
        if path == "settings":
            return self.send(200, {"external": {"google": True, "email": True}, "disable_signup": False})
        if path == "signup":
            b = self.body()
            if b["email"] in users:
                return self.send(422, {"code": 422, "error_code": "user_already_exists", "msg": "User already registered"})
            if len(b["password"]) < 6:
                return self.send(422, {"msg": "Password should be at least 6 characters."})
            users[b["email"]] = {"password": b["password"], "confirmed": False}
            return self.send(200, {"id": "u", "email": b["email"]})
        if path == "token":
            b = self.body()
            if q.get("grant_type") == "password":
                usr = users.get(b["email"])
                if not usr or usr["password"] != b["password"]:
                    return self.send(400, {"error": "invalid_grant", "error_description": "Invalid login credentials"})
                if not usr["confirmed"]:
                    return self.send(400, {"error_code": "email_not_confirmed", "msg": "Email not confirmed"})
                return self.send(200, issue(b["email"]))
            if q.get("grant_type") == "refresh_token":
                email = refresh.pop(b["refresh_token"], None)
                if not email:
                    return self.send(400, {"error_description": "Invalid Refresh Token"})
                return self.send(200, issue(email))
        if path == "otp":
            b = self.body()
            otp_sent.add(b["email"])
            users.setdefault(b["email"], {"password": None, "confirmed": False})
            return self.send(200, {})
        if path == "recover":
            return self.send(200, {})
        me = self.who()
        if not me:
            return self.send(401, {"msg": "invalid JWT"})
        if path == "user" and method == "GET":
            return self.send(200, {"email": me})
        if path == "user" and method == "PUT":
            users[me]["password"] = self.body()["password"]
            return self.send(200, {"email": me})
        if path == "logout":
            return self.send(204)
        return self.send(404, {"msg": "no"})

    def can_see(self, me, aid):
        m = members.get(me)
        if not m:
            return False
        if m["role"] in ("admin", "boss"):
            return aid in articles
        return aid in articles and me in (articles[aid].get("assignees") or [])

    def storage(self, method, path):
        """Giống Storage của Supabase với chính sách trong setup.sql (kho paper-files)."""
        me = self.who()
        if not me:
            return self.send(400, {"statusCode": "403", "error": "Unauthorized", "message": "invalid JWT"})
        if path.startswith("authenticated/"):
            path = path[len("authenticated/"):]
        m = re.fullmatch(r"paper-files/([0-9]{1,18})/([0-9a-f-]{36})", path)
        if not m:
            return self.send(400, {"statusCode": "404", "error": "Bucket not found", "message": "Bucket not found"})
        aid, key = int(m.group(1)), f"{m.group(1)}/{m.group(2)}"
        if method == "POST":
            n = int(self.headers.get("Content-Length") or 0)
            data = self.rfile.read(n)
            if n > 52428800:
                return self.send(413, {"statusCode": "413", "error": "Payload too large", "message": "The object exceeded the maximum allowed size"})
            if not self.can_see(me, aid):
                return self.send(400, {"statusCode": "403", "error": "Unauthorized", "message": "new row violates row-level security policy"})
            if key in objects:
                return self.send(400, {"statusCode": "409", "error": "Duplicate", "message": "The resource already exists"})
            objects[key] = data
            return self.send(200, {"Key": "paper-files/" + key})
        if method == "GET":
            if key not in objects or not self.can_see(me, aid):
                return self.send(400, {"statusCode": "404", "error": "not_found", "message": "Object not found"})
            body = objects[key]
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return None
        if method == "DELETE":
            if members.get(me, {}).get("role") != "admin":
                return self.send(400, {"statusCode": "404", "error": "not_found", "message": "Object not found"})
            objects.pop(key, None)
            return self.send(200, [])
        return self.send(405, {"message": "method"})

    def files_rest(self, method, table, q, me):
        filters = {k: unquote(v[3:]) for k, v in q.items() if v.startswith("eq.")}
        full = members.get(me, {}).get("role") == "admin"
        admin = members.get(me, {}).get("role") in ("admin", "boss")
        store = files if table == "paper_files" else reviews
        rows = [r for r in store.values() if all(str(r.get(k)) == v for k, v in filters.items()) and self.can_see(me, r["article_id"])]
        rlse = {"code": "42501", "message": f'new row violates row-level security policy for table "{table}"'}
        if method == "GET":
            rows.sort(key=lambda r: r.get("version", 0) if table == "paper_files" else r["id"], reverse=True)
            return self.send(200, rows)
        if method == "DELETE":
            if full:
                for r in rows:
                    del store[r["id"]]
            return self.send(204)
        b = self.body()
        if method == "POST":
            if not self.can_see(me, int(b["article_id"])):
                return self.send(403, rlse)
            now = time.strftime("%Y-%m-%dT%H:%M:%S")
            if table == "paper_files":
                if not str(b.get("payload", "")).startswith("v1."):
                    return self.send(400, {"code": "23514", "message": "new row violates check constraint"})
                ver = max([r["version"] for r in files.values() if r["article_id"] == b["article_id"]] or [0]) + 1
                row = dict(b, version=ver, uploaded_by=me, created_at=now)
            else:
                rid = next(review_ids)
                row = dict(b, id=rid, status="pending", requested_by=me, requested_at=now, decision_payload=None, decided_by=None, decided_at=None)
            store[row["id"]] = row
            return self.send(201, [row])
        if method == "PATCH" and table == "paper_reviews":
            out = []
            for r in rows:
                if set(b) - {"status", "decision_payload"}:
                    return self.send(400, {"code": "P0001", "message": "Không sửa được nội dung yêu cầu duyệt đã gửi."})
                if not admin and not (r["requested_by"] == me and r["status"] == "pending" and b.get("status") == "cancelled" and "decision_payload" not in b):
                    return self.send(400, {"code": "P0001", "message": "Chỉ Quản trị hoặc Boss duyệt được bài."})
                r.update(b, decided_by=me, decided_at=time.strftime("%Y-%m-%dT%H:%M:%S"))
                out.append(r)
            return self.send(200, out)
        return self.send(403, {"code": "42501", "message": "permission denied"})

    def rest(self, method, table, q):
        me = self.who()
        if not me:
            return self.send(401, {"code": "PGRST301", "message": "JWT expired"})
        member = me in members
        full = member and members[me]["role"] == "admin"
        admin = member and members[me]["role"] in ("admin", "boss")  # is_admin(): admin hoặc boss
        if table in ("paper_files", "paper_reviews"):
            if not member:
                return self.send(200, []) if method == "GET" else self.send(403, {"code": "42501", "message": "row-level security"})
            return self.files_rest(method, table, q, me)
        if table == "rpc/member_status":
            if not admin:
                return self.send(200, [])
            return self.send(200, [{"email": e, "joined": bool(users.get(e, {}).get("confirmed")), "last_sign_in_at": None} for e in members])
        store = {"members": members, "paper_articles": articles, "paper_goals": goals, "paper_vault": vault, "paper_finance": finance, "paper_staffpay": staffpay, "paper_reminders": reminders}.get(table)
        if store is None:
            return self.send(404, {"message": "no table"})
        filters = {k: unquote(v[3:]) for k, v in q.items() if v.startswith("eq.")}
        nulls = [k for k, v in q.items() if v == "is.null"]
        keyname = {"members": "email", "paper_articles": "id", "paper_goals": "month", "paper_vault": "id", "paper_finance": "article_id", "paper_staffpay": "article_id", "paper_reminders": "id"}[table]

        def match(row):
            return all(str(row.get(k)) == v for k, v in filters.items()) and all(row.get(k) is None for k in nulls)

        if table == "paper_reminders":  # RLS: quản trị thấy hết, thành viên chỉ thấy lời nhắc gửi mình
            if method == "GET":
                rows = [r for r in reminders.values() if match(r) and (admin or (member and r["to_email"] == me))]
                return self.send(200, rows)
            if method == "POST":
                if not admin:
                    return self.send(403, {"code": "42501", "message": 'new row violates row-level security policy for table "paper_reminders"'})
                b = self.body()
                rid = next(rem_ids)
                reminders[rid] = dict(b, id=rid, created_by=me, created_at=time.strftime("%Y-%m-%dT%H:%M:%S"), seen_at=None)
                return self.send(201)
            if method == "PATCH":
                b = self.body()
                if set(b) - {"seen_at"}:
                    return self.send(403, {"code": "42501", "message": "permission denied for table paper_reminders"})
                for r in reminders.values():
                    if match(r) and (admin or r["to_email"] == me):
                        r["seen_at"] = b["seen_at"]
                return self.send(204)
        visible = {"paper_finance": admin, "paper_staffpay": full}.get(table, member)  # RLS như setup.sql
        writable = {"members": admin, "paper_vault": admin, "paper_finance": admin, "paper_staffpay": full, "paper_goals": admin}.get(table, member)
        mine = lambda r: table != "paper_articles" or admin or me in (r.get("assignees") or [])  # thành viên: chỉ bài được giao
        prefer = self.headers.get("Prefer", "")
        if method == "GET":
            rows = [r for r in store.values() if match(r) and mine(r)] if visible else []
            return self.send(200, rows)
        if method == "DELETE":
            if table == "paper_articles" and not admin:
                return self.send(204)
            if table == "members" and not full and any(r.get("role") == "admin" for r in store.values() if match(r)):
                return self.send(204)
            if writable:
                for k in [k for k, r in store.items() if match(r)]:
                    if table == "members" and k == me:
                        return self.send(400, {"message": "Không thể tự xóa hoặc tự hạ quyền quản trị của chính mình."})
                    del store[k]
                    if table == "paper_articles":
                        finance.pop(k, None)
                        staffpay.pop(k, None)
            return self.send(204)
        body = self.body()
        rows_in = body if isinstance(body, list) else [body]
        if table == "paper_articles" and method == "POST" and not admin:
            writable = False
        if table == "members" and not full and (any(r.get("role") == "admin" for r in rows_in)
                                                or any(members.get(r.get("email", ""), {}).get("role") == "admin" for r in rows_in)
                                                or (method == "PATCH" and any(r.get("role") == "admin" for r in store.values() if match(r)))):
            writable = False
        if not writable:
            return self.send(403, {"code": "42501", "message": f'new row violates row-level security policy for table "{table}"'})
        out = []
        for row in rows_in:
            if table == "paper_articles":
                if not admin:  # trigger guard_assignees: thành viên không đổi được người được giao
                    row = {k: v for k, v in row.items() if k != "assignees"}
                elif "assignees" in row:
                    row = dict(row, assignees=sorted({str(e).strip().lower() for e in row["assignees"] if "@" in str(e)}))
            if table in ("paper_articles", "paper_goals", "paper_finance", "paper_staffpay") and not str(row.get("payload", "")).startswith("v1."):
                return self.send(400, {"code": "23514", "message": "new row violates check constraint"})
            if table == "paper_vault" and method == "POST" and 1 in vault:
                return self.send(409, {"code": "23505", "message": "duplicate key value violates unique constraint"})
            if method == "POST":
                if table == "paper_articles":
                    row = dict({"assignees": []}, **row, id=next(ids), created_by=me, updated_by=me, created_at=time.strftime("%Y-%m-%dT%H:%M:%S"))
                else:
                    row = dict(store.get(row[keyname], {}), **row)
                    if table in ("paper_goals", "paper_vault", "paper_finance", "paper_staffpay"):
                        row["updated_by"] = me
                store[row[keyname]] = row
                out.append(row)
            elif method == "PATCH":
                if table == "members" and "name" in row and not full and any(r.get("name") != row["name"] for r in store.values() if match(r)):
                    return self.send(400, {"code": "P0001", "message": "Chỉ Quản trị sửa được tên thành viên."})
                for k, r in store.items():
                    if match(r) and mine(r):
                        r.update(row, updated_by=me)
                        out.append(r)
        if "return=representation" in prefer:
            return self.send(201 if method == "POST" else 200, out)
        return self.send(201 if method == "POST" else 204)

    def do_GET(self):
        self.handle_any("GET")

    def do_POST(self):
        self.handle_any("POST")

    def do_PATCH(self):
        self.handle_any("PATCH")

    def do_PUT(self):
        self.handle_any("PUT")

    def do_DELETE(self):
        self.handle_any("DELETE")


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 54321
    ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()
