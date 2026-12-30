"""Kiểm tra máy chủ: chạy  python -m unittest discover -s tests"""
import json
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app  # noqa: E402


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.httpd = app.make_server(Path(cls.tmp.name) / "t.db", 0)
        cls.base = f"http://127.0.0.1:{cls.httpd.server_address[1]}"
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.httpd.store.conn.close()
        cls.tmp.cleanup()

    def call(self, method, path, body=None, headers=None):
        data = json.dumps(body).encode() if body is not None else None
        h = {"Content-Type": "application/json"} if body is not None else {}
        h.update(headers or {})
        req = urllib.request.Request(self.base + path, data=data, method=method, headers=h)
        try:
            with urllib.request.urlopen(req) as r:
                raw = r.read()
                return r.status, (json.loads(raw) if "json" in r.headers.get("Content-Type", "") else raw)
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}")

    def test_01_crud_and_summary(self):
        s, a = self.call("POST", "/api/articles", {
            "title": "Bài A", "product_type": "Scopus Q2", "journal_name": "J. Test",
            "journal_url": "example.org/j", "status": "da_nop", "start_date": "2026-11-20",
            "submit_date": "2026-12-05", "submission_fee": "1.500.000", "bonus_amount": 5000000,
            "participants": [{"name": "Namu", "role": "Tác giả chính"}, {"name": " ", "role": "x"},
                             {"name": "B", "role": ""}],
        })
        self.assertEqual(s, 201, a)
        self.assertEqual(a["goal_month"], "2026-12")  # theo ngày nộp
        self.assertEqual(a["submission_fee"], 1500000)
        self.assertEqual(a["journal_url"], "https://example.org/j")
        self.assertEqual([p["name"] for p in a["participants"]], ["Namu", "B"])

        s, b = self.call("POST", "/api/articles", {"title": "Bài B", "goal_month": "2026-12", "bonus_amount": 2000000})
        self.assertEqual(s, 201)
        self.assertEqual(b["status"], "dang_viet")

        s, g = self.call("PUT", "/api/goals/2026-12", {"target_count": 2, "note": "2 bài"})
        self.assertEqual((s, g["target_count"]), (200, 2))
        s, goals = self.call("GET", "/api/goals")
        self.assertEqual([x["month"] for x in goals], ["2026-12"])

        s, sm = self.call("GET", "/api/summary?month=2026-12")
        self.assertEqual((sm["total"], sm["submitted"], sm["accepted"], sm["percent"]), (2, 1, 0, 50))
        self.assertEqual((sm["fees"], sm["bonus"], sm["bonus_earned"]), (1500000, 7000000, 0))

        upd = dict(a, status="chap_nhan", participants=[{"name": "C", "role": "Đồng tác giả"}])
        s, a2 = self.call("PUT", f"/api/articles/{a['id']}", upd)
        self.assertEqual((s, a2["status"], len(a2["participants"])), (200, "chap_nhan", 1))
        s, sm = self.call("GET", "/api/summary?month=2026-12")
        self.assertEqual(sm["bonus_earned"], 5000000)

        s, y = self.call("GET", "/api/year?year=2026")
        self.assertEqual(y["months"][11]["submitted"], 1)
        self.assertEqual(len(y["months"]), 12)

        s, lst = self.call("GET", "/api/articles?month=2026-12")
        self.assertEqual(len(lst), 2)
        s, csv_body = self.call("GET", "/api/export.csv")
        self.assertEqual(s, 200)
        self.assertIn("Bài A".encode(), csv_body)

        s, _ = self.call("DELETE", f"/api/articles/{b['id']}")
        self.assertEqual(s, 200)
        s, _ = self.call("GET", f"/api/articles/{b['id']}")
        self.assertEqual(s, 404)

    def test_02_validation(self):
        bad = [
            {"title": ""},
            {"title": "x", "status": "abc"},
            {"title": "x", "start_date": "2026-02-30"},
            {"title": "x", "start_date": "2026-12-10", "submit_date": "2026-12-01"},
            {"title": "x", "submission_fee": "-5"},
            {"title": "x", "submission_fee": "abc"},
            {"title": "x", "goal_month": "2026-13"},
        ]
        for body in bad:
            s, r = self.call("POST", "/api/articles", body)
            self.assertEqual(s, 400, body)
            self.assertIn("error", r)
        s, _ = self.call("PUT", "/api/goals/2026-1", {"target_count": 1})
        self.assertEqual(s, 400)

    def test_03_security(self):
        # Gửi không phải JSON (form của trang khác) bị từ chối.
        req = urllib.request.Request(self.base + "/api/articles", data=b"title=x", method="POST",
                                     headers={"Content-Type": "application/x-www-form-urlencoded"})
        with self.assertRaises(urllib.error.HTTPError) as cm:
            urllib.request.urlopen(req)
        self.assertEqual(cm.exception.code, 400)
        # Host lạ (DNS rebinding) bị chặn.
        s, _ = self.call("GET", "/api/articles", headers={"Host": "evil.example"})
        self.assertEqual(s, 403)
        # Không đọc được tệp ngoài thư mục web.
        s, _ = self.call("GET", "/../app.py")
        self.assertEqual(s, 404)
        s, page = self.call("GET", "/")
        self.assertEqual(s, 200)
        self.assertIn(b"<title>", page)

    def test_04_import_replace(self):
        backup = {"articles": [
            {"title": "Từ sao lưu", "status": "da_dang", "goal_month": "2025-05", "bonus_amount": 100,
             "participants": [{"name": "D", "role": ""}], "created_at": "2025-05-01T10:00:00"},
        ], "goals": [{"month": "2025-05", "target_count": 1, "note": ""}]}
        s, r = self.call("POST", "/api/import", backup)
        self.assertEqual((s, r), (200, {"articles": 1, "goals": 1}))
        s, lst = self.call("GET", "/api/articles")
        self.assertEqual([a["title"] for a in lst], ["Từ sao lưu"])
        # Tệp hỏng: không xóa dữ liệu đang có.
        s, _ = self.call("POST", "/api/import", {"articles": [{"title": ""}]})
        self.assertEqual(s, 400)
        s, lst = self.call("GET", "/api/articles")
        self.assertEqual(len(lst), 1)

    def test_06_finance(self):
        s, a = self.call("POST", "/api/articles", {
            "title": "Bài tài chính", "goal_month": "2027-02", "status": "chap_nhan",
            "submission_fee": 78000000, "bonus_amount": 100000000, "tax_amount": 5000000,
            "finance_expr": {"submission_fee": "2600*30000", "bad": "x"},
            "participants": [{"name": "A", "role": "", "pay": 5000000, "pay_expr": "5*1000000"}, {"name": "B", "pay": 2000000}],
        })
        self.assertEqual(s, 201, a)
        self.assertEqual(a["tax_amount"], 5000000)
        self.assertEqual(a["finance_expr"], {"submission_fee": "2600*30000"})
        self.assertEqual([(p["name"], p["pay"], p.get("pay_expr")) for p in a["participants"]],
                         [("A", 5000000, "5*1000000"), ("B", 2000000, None)])
        s, sm = self.call("GET", "/api/summary?month=2027-02")
        self.assertEqual((sm["personnel"], sm["tax"], sm["net"]), (7000000, 5000000, 10000000))
        s, r = self.call("POST", "/api/articles", {"title": "x", "participants": [{"name": "C", "pay": -1}]})
        self.assertEqual(s, 400)

    def test_11_writer_pay(self):
        s, a = self.call("POST", "/api/articles", {
            "title": "Bài người viết", "goal_month": "2027-03", "status": "chap_nhan", "bonus_amount": 10000000,
            "writer_pay": 3000000, "finance_expr": {"writer_pay": "3*1000000"},
            "participants": [{"name": "A", "pay": 1000000}], "progress": {"owner_name": "Bạn B"}})
        self.assertEqual(s, 201, a)
        self.assertEqual((a["writer_pay"], a["finance_expr"].get("writer_pay")), (3000000, "3*1000000"))
        s, sm = self.call("GET", "/api/summary?month=2027-03")
        self.assertEqual((sm["personnel"], sm["net"]), (4000000, 6000000))

    def test_12_abstract(self):
        s, a = self.call("POST", "/api/articles", {"title": "Bài có tóm tắt", "abstract": "  Nghiên cứu mạng cộng tác.  "})
        self.assertEqual(s, 201, a)
        self.assertEqual(a["abstract"], "Nghiên cứu mạng cộng tác.")
        s, a2 = self.call("PUT", f"/api/articles/{a['id']}", {**a, "abstract": "x" * 20000})
        self.assertEqual((s, len(a2["abstract"])), (200, 10000))

    def test_13_author_flags(self):
        s, a = self.call("POST", "/api/articles", {"title": "Bài tác giả", "participants": [
            {"name": "A", "role": "Tác giả chính", "first": True, "corr": True}, {"name": "B", "first": False}, {"name": "C"}]})
        self.assertEqual(s, 201, a)
        got = [(p["name"], p.get("first"), p.get("corr")) for p in a["participants"]]
        self.assertEqual(got, [("A", True, True), ("B", False, None), ("C", None, None)])

    def test_10_journal_rank(self):
        s, a = self.call("POST", "/api/articles", {"title": "Bài hạng", "journal_rank": "Q1"})
        self.assertEqual(s, 201, a)
        self.assertEqual(a["journal_rank"], "q1")
        s, a2 = self.call("PUT", f"/api/articles/{a['id']}", {**a, "journal_rank": "none"})
        self.assertEqual((s, a2["journal_rank"]), (200, "none"))
        s, r = self.call("POST", "/api/articles", {"title": "x", "journal_rank": "Q5"})
        self.assertEqual(s, 400)

    def test_09_participant_email(self):
        s, a = self.call("POST", "/api/articles", {
            "title": "Bài giao", "participants": [{"name": "Bạn B", "email": " B@Test.com "}, {"name": "C"}]})
        self.assertEqual(s, 201, a)
        self.assertEqual([p.get("email") for p in a["participants"]], ["b@test.com", None])
        s, r = self.call("POST", "/api/articles", {"title": "x", "participants": [{"name": "D", "email": "khong-phai"}]})
        self.assertEqual(s, 400)
        self.assertIn("Email của D", r["error"])

    def test_08_progress(self):
        body = {"title": "Bài tiến độ", "status": "da_nop_sua", "goal_month": "2027-03",
                "progress": {"idea_date": "2027-01-01", "draft_due": "2027-02-01", "bogus": "x",
                             "revisions": [{"received": "2027-03-01", "kind": "major", "due": "2027-03-20",
                                            "submitted": "2027-03-18", "note": "OK"}, {"kind": "minor"}]}}
        s, a = self.call("POST", "/api/articles", body)
        self.assertEqual(s, 201, a)
        self.assertEqual(a["status"], "da_nop_sua")
        self.assertEqual(a["progress"]["idea_date"], "2027-01-01")
        self.assertNotIn("bogus", a["progress"])
        self.assertEqual(len(a["progress"]["revisions"]), 1)
        self.assertEqual(a["progress"]["revisions"][0]["kind"], "major")
        s, a2 = self.call("PUT", f"/api/articles/{a['id']}", dict(body, progress={
            "owner_name": "Bạn B", "owner_email": "B@Test.com", "reminded": {"submit|2027-02-01": "2027-01-30", "x": "y"}}))
        self.assertEqual(s, 200, a2)
        self.assertEqual((a2["progress"]["owner_email"], a2["progress"]["reminded"]), ("b@test.com", {"submit|2027-02-01": "2027-01-30"}))
        s, r = self.call("PUT", f"/api/articles/{a['id']}", dict(body, progress={"owner_email": "khong-hop-le"}))
        self.assertEqual(s, 400)
        bad = dict(body, progress={"revisions": [{"received": "2027-03-10", "submitted": "2027-03-01"}]})
        s, r = self.call("POST", "/api/articles", bad)
        self.assertEqual(s, 400)
        self.assertIn("Vòng sửa 1", r["error"])

    def test_07_upgrade_old_db(self):
        import sqlite3
        with tempfile.TemporaryDirectory() as d:
            db = Path(d) / "old.db"
            c = sqlite3.connect(db)
            c.executescript("""CREATE TABLE articles (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL,
              product_type TEXT NOT NULL DEFAULT '', journal_name TEXT NOT NULL DEFAULT '', journal_url TEXT NOT NULL DEFAULT '',
              status TEXT NOT NULL DEFAULT 'dang_viet', goal_month TEXT NOT NULL, start_date TEXT, submit_date TEXT,
              info TEXT NOT NULL DEFAULT '', submission_fee INTEGER NOT NULL DEFAULT 0, bonus_amount INTEGER NOT NULL DEFAULT 0,
              created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
              CREATE TABLE participants (id INTEGER PRIMARY KEY AUTOINCREMENT, article_id INTEGER NOT NULL, name TEXT NOT NULL,
              role TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL DEFAULT 0);
              INSERT INTO articles (title, goal_month, bonus_amount, created_at, updated_at) VALUES ('Cũ', '2026-01', 9, 'x', 'x');
              INSERT INTO participants (article_id, name) VALUES (1, 'P');""")
            c.commit(); c.close()
            st = app.Store(db)
            arts = st.list_articles()
            self.assertEqual((arts[0]["title"], arts[0]["tax_amount"], arts[0]["participants"][0]["pay"]), ("Cũ", 0, 0))
            st.conn.close()


if __name__ == "__main__":
    unittest.main()


class JournalTest(unittest.TestCase):
    """Bản 2: thông tin tạp chí lưu kèm bài, và nâng cấp tệp dữ liệu của bản 1."""

    def test_clean_journal(self):
        j = app.clean_journal({
            "source": "openalex", "source_id": "S2898434319", "issn_l": "23524847", "issn": ["2352-4847", "bad"],
            "publisher": "Elsevier BV", "homepage": "javascript:alert(1)", "apc_usd": 3700.0, "h_index": True,
            "is_oa": "yes", "hijacked": True, "country": "nl", "topics": ["A", 3, " "], "checked_at": "2026-12-29",
        })
        self.assertEqual(j["issn_l"], "2352-4847")
        self.assertEqual(j["issn"], ["2352-4847"])
        self.assertEqual(j["homepage"], "")
        self.assertEqual(j["apc_usd"], 3700)
        self.assertIsNone(j["h_index"])
        self.assertFalse(j["is_oa"])
        self.assertTrue(j["hijacked"])
        self.assertEqual(j["country"], "")
        self.assertEqual(j["topics"], ["A"])
        st = app.clean_journal({"source": "openalex", "days_first_decision": 21, "acceptance_rate": 140,
                                "days_to_accept": "90", "est_n": 3, "est_at": "2026-12-29"})
        self.assertEqual(st["days_first_decision"], 21)
        self.assertIsNone(st["acceptance_rate"])
        self.assertIsNone(st["days_to_accept"])
        self.assertEqual((st["est_n"], st["est_at"]), (3, "2026-12-29"))
        self.assertIsNone(app.clean_journal({"foo": 1}))
        self.assertIsNone(app.clean_journal("x"))

    def test_upgrade_v1_db_and_roundtrip(self):
        import sqlite3
        with tempfile.TemporaryDirectory() as d:
            db = Path(d) / "old.db"
            con = sqlite3.connect(db)  # bảng articles của bản 1 (chưa có cột journal_meta)
            con.executescript(app.SCHEMA.replace("    journal_meta  TEXT NOT NULL DEFAULT '',\n", ""))
            con.execute("INSERT INTO articles (title, goal_month, created_at, updated_at) VALUES ('Cũ', '2026-12', 'x', 'x')")
            con.commit()
            con.close()
            s = app.Store(db)
            try:
                old = s.list_articles()[0]
                self.assertIsNone(old["journal"])
                new = s.update_article(old["id"], {**old, "journal": {"source": "openalex", "issn": ["2352-4847"], "publisher": "E"}})
                self.assertEqual(new["journal"]["issn"], ["2352-4847"])
                self.assertIn("2352-4847", app.articles_csv(s.list_articles()))
            finally:
                s.conn.close()
