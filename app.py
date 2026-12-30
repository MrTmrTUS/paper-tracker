"""Quản lý đăng bài báo - bản 2 (thêm tra cứu tạp chí).

Chạy:  python app.py      (mở trình duyệt tại http://127.0.0.1:8770)
Chỉ dùng thư viện chuẩn của Python 3.8+, dữ liệu lưu trong data/papers.db (SQLite).
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import mimetypes
import os
import re
import sqlite3
import sys
import threading
import webbrowser
from datetime import date, datetime
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

VERSION = "2.0.0"
BASE_DIR = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
STATIC_DIR = BASE_DIR / "docs"  # cùng thư mục GitHub Pages dùng
DEFAULT_DB = Path(os.environ.get("PAPER_DB", Path(__file__).resolve().parent / "data" / "papers.db"))

# Trạng thái theo thứ tự quy trình. "Ý tưởng" và "Đang viết" là chưa nộp; mọi trạng thái sau tính là đã nộp.
STATUSES = [
    ("y_tuong", "Ý tưởng"),
    ("dang_viet", "Đang viết"),
    ("da_nop", "Đã nộp, chờ xét"),
    ("phan_bien", "Đang phản biện"),
    ("sua_bai", "Cần sửa (revise)"),
    ("da_nop_sua", "Đã nộp bản sửa, chờ"),
    ("chap_nhan", "Được chấp nhận"),
    ("da_dang", "Đã đăng"),
    ("tu_choi", "Bị từ chối"),
]
STATUS_KEYS = {k for k, _ in STATUSES}
SUBMITTED = STATUS_KEYS - {"y_tuong", "dang_viet"}
PROGRESS_DATES = [
    ("idea_date", "Ngày có ý tưởng"), ("draft_due", "Dự kiến xong bản thảo"), ("draft_done", "Xong bản thảo"),
    ("submit_plan", "Dự kiến nộp"), ("accepted_date", "Ngày chấp nhận"), ("published_date", "Ngày đăng"),
]
REVISION_KINDS = {"minor", "major", "khac"}
ACCEPTED = {"chap_nhan", "da_dang"}

MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS articles (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    title         TEXT NOT NULL,
    product_type  TEXT NOT NULL DEFAULT '',
    journal_rank  TEXT NOT NULL DEFAULT '',
    writer_pay    INTEGER NOT NULL DEFAULT 0,
    journal_name  TEXT NOT NULL DEFAULT '',
    journal_url   TEXT NOT NULL DEFAULT '',
    status        TEXT NOT NULL DEFAULT 'dang_viet',
    goal_month    TEXT NOT NULL,
    start_date    TEXT,
    submit_date   TEXT,
    info          TEXT NOT NULL DEFAULT '',
    abstract      TEXT NOT NULL DEFAULT '',
    submission_fee INTEGER NOT NULL DEFAULT 0,
    bonus_amount  INTEGER NOT NULL DEFAULT 0,
    tax_amount    INTEGER NOT NULL DEFAULT 0,
    finance_expr  TEXT NOT NULL DEFAULT '',
    progress      TEXT NOT NULL DEFAULT '',
    journal_meta  TEXT NOT NULL DEFAULT '',
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_articles_month ON articles(goal_month);
CREATE TABLE IF NOT EXISTS participants (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    role       TEXT NOT NULL DEFAULT '',
    pay        INTEGER NOT NULL DEFAULT 0,
    pay_expr   TEXT NOT NULL DEFAULT '',
    email      TEXT NOT NULL DEFAULT '',
    is_first   INTEGER,
    is_corr    INTEGER,
    position   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_participants_article ON participants(article_id);
CREATE TABLE IF NOT EXISTS goals (
    month        TEXT PRIMARY KEY,
    target_count INTEGER NOT NULL DEFAULT 0,
    note         TEXT NOT NULL DEFAULT ''
);
"""
SCHEMA_VERSION = "9"
# Trình duyệt chỉ được gọi tới máy này và 2 nguồn tra cứu tạp chí (bản 2).
CSP = ("default-src 'self'; style-src 'self'; img-src 'self' data:; "
       "connect-src 'self' https://api.openalex.org https://api.crossref.org")


class ValidationError(Exception):
    pass


# ---------------------------------------------------------------- database
class Store:
    def __init__(self, db_path: Path):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.lock = threading.Lock()
        self.conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA foreign_keys = ON")
        self.conn.executescript(SCHEMA)
        cols = {r["name"] for r in self.conn.execute("PRAGMA table_info(articles)")}
        if "abstract" not in cols:  # tóm tắt (abstract) của bài
            self.conn.execute("ALTER TABLE articles ADD COLUMN abstract TEXT NOT NULL DEFAULT ''")
        if "writer_pay" not in cols:  # chi cho người phụ trách viết
            self.conn.execute("ALTER TABLE articles ADD COLUMN writer_pay INTEGER NOT NULL DEFAULT 0")
        if "journal_rank" not in cols:  # hạng báo Q1–Q4
            self.conn.execute("ALTER TABLE articles ADD COLUMN journal_rank TEXT NOT NULL DEFAULT ''")
        if "journal_meta" not in cols:  # dữ liệu từ bản 1
            self.conn.execute("ALTER TABLE articles ADD COLUMN journal_meta TEXT NOT NULL DEFAULT ''")
        if "tax_amount" not in cols:  # thêm thuế, công thức tiền
            self.conn.execute("ALTER TABLE articles ADD COLUMN tax_amount INTEGER NOT NULL DEFAULT 0")
            self.conn.execute("ALTER TABLE articles ADD COLUMN finance_expr TEXT NOT NULL DEFAULT ''")
        if "progress" not in cols:  # các mốc tiến độ và vòng sửa
            self.conn.execute("ALTER TABLE articles ADD COLUMN progress TEXT NOT NULL DEFAULT ''")
        pcols = {r["name"] for r in self.conn.execute("PRAGMA table_info(participants)")}
        if "pay" not in pcols:  # chi trả cho từng người tham gia
            self.conn.execute("ALTER TABLE participants ADD COLUMN pay INTEGER NOT NULL DEFAULT 0")
            self.conn.execute("ALTER TABLE participants ADD COLUMN pay_expr TEXT NOT NULL DEFAULT ''")
        if "email" not in pcols:  # email thành viên được giao bài
            self.conn.execute("ALTER TABLE participants ADD COLUMN email TEXT NOT NULL DEFAULT ''")
        if "is_first" not in pcols:  # tác giả chính / tác giả liên hệ (NULL: theo vai trò đã ghi)
            self.conn.execute("ALTER TABLE participants ADD COLUMN is_first INTEGER")
            self.conn.execute("ALTER TABLE participants ADD COLUMN is_corr INTEGER")
        self.conn.execute("UPDATE meta SET value = ? WHERE key = 'schema_version'", (SCHEMA_VERSION,))
        self.conn.execute(
            "INSERT OR IGNORE INTO meta(key, value) VALUES ('schema_version', ?)", (SCHEMA_VERSION,)
        )
        self.conn.commit()

    # ---- articles
    def list_articles(self, month: str | None = None, year: str | None = None) -> list[dict]:
        sql = "SELECT * FROM articles"
        args: list = []
        if month:
            sql += " WHERE goal_month = ?"
            args.append(month)
        elif year:
            sql += " WHERE goal_month LIKE ?"
            args.append(year + "-%")
        sql += " ORDER BY goal_month DESC, COALESCE(submit_date, start_date, created_at) DESC, id DESC"
        with self.lock:
            rows = [dict(r) for r in self.conn.execute(sql, args)]
            people = self._participants_for([r["id"] for r in rows])
        for r in rows:
            r["participants"] = people.get(r["id"], [])
            r["journal"] = _load_journal(r.pop("journal_meta", ""))
            r["finance_expr"] = _load_expr(r.get("finance_expr", ""))
            r["progress"] = _load_expr(r.get("progress", ""))
        return rows

    def get_article(self, article_id: int) -> dict | None:
        with self.lock:
            row = self.conn.execute("SELECT * FROM articles WHERE id = ?", (article_id,)).fetchone()
            if not row:
                return None
            out = dict(row)
            out["participants"] = self._participants_for([article_id]).get(article_id, [])
        out["journal"] = _load_journal(out.pop("journal_meta", ""))
        out["finance_expr"] = _load_expr(out.get("finance_expr", ""))
        out["progress"] = _load_expr(out.get("progress", ""))
        return out

    def _participants_for(self, ids: list[int]) -> dict[int, list[dict]]:
        if not ids:
            return {}
        marks = ",".join("?" * len(ids))
        out: dict[int, list[dict]] = {}
        for p in self.conn.execute(
            f"SELECT article_id, name, role, pay, pay_expr, email, is_first, is_corr FROM participants WHERE article_id IN ({marks})"
            " ORDER BY article_id, position, id",
            ids,
        ):
            item = {"name": p["name"], "role": p["role"], "pay": p["pay"]}
            if p["pay_expr"]:
                item["pay_expr"] = p["pay_expr"]
            if p["email"]:
                item["email"] = p["email"]
            if p["is_first"] is not None:
                item["first"] = bool(p["is_first"])
            if p["is_corr"] is not None:
                item["corr"] = bool(p["is_corr"])
            out.setdefault(p["article_id"], []).append(item)
        return out

    def create_article(self, data: dict) -> dict:
        clean = clean_article(data)
        now = datetime.now().isoformat(timespec="seconds")
        with self.lock:
            cur = self.conn.execute(
                """INSERT INTO articles (title, product_type, journal_rank, journal_name, journal_url, status,
                   goal_month, start_date, submit_date, info, abstract, submission_fee, bonus_amount,
                   tax_amount, writer_pay, finance_expr, progress, journal_meta, created_at, updated_at)
                   VALUES (:title, :product_type, :journal_rank, :journal_name, :journal_url, :status, :goal_month,
                   :start_date, :submit_date, :info, :abstract, :submission_fee, :bonus_amount, :tax_amount, :writer_pay, :finance_expr_json,
                   :progress_json, :journal_meta, :now, :now)""",
                {**clean, "journal_meta": _dump_journal(clean["journal"]), "finance_expr_json": _dump_expr(clean["finance_expr"]),
                 "progress_json": _dump_expr(clean["progress"]), "now": now},
            )
            new_id = cur.lastrowid
            self._save_participants(new_id, clean["participants"])
            self.conn.commit()
        return self.get_article(new_id)

    def update_article(self, article_id: int, data: dict) -> dict | None:
        clean = clean_article(data)
        now = datetime.now().isoformat(timespec="seconds")
        with self.lock:
            cur = self.conn.execute(
                """UPDATE articles SET title=:title, product_type=:product_type, journal_rank=:journal_rank,
                   journal_name=:journal_name, journal_url=:journal_url, status=:status,
                   goal_month=:goal_month, start_date=:start_date, submit_date=:submit_date,
                   info=:info, abstract=:abstract, submission_fee=:submission_fee, bonus_amount=:bonus_amount,
                   tax_amount=:tax_amount, writer_pay=:writer_pay, finance_expr=:finance_expr_json, progress=:progress_json,
                   journal_meta=:journal_meta, updated_at=:now WHERE id=:id""",
                {**clean, "journal_meta": _dump_journal(clean["journal"]), "finance_expr_json": _dump_expr(clean["finance_expr"]),
                 "progress_json": _dump_expr(clean["progress"]), "now": now, "id": article_id},
            )
            if cur.rowcount == 0:
                return None
            self.conn.execute("DELETE FROM participants WHERE article_id = ?", (article_id,))
            self._save_participants(article_id, clean["participants"])
            self.conn.commit()
        return self.get_article(article_id)

    def delete_article(self, article_id: int) -> bool:
        with self.lock:
            cur = self.conn.execute("DELETE FROM articles WHERE id = ?", (article_id,))
            self.conn.commit()
        return cur.rowcount > 0

    def _save_participants(self, article_id: int, people: list[dict]) -> None:
        self.conn.executemany(
            "INSERT INTO participants (article_id, name, role, pay, pay_expr, email, is_first, is_corr, position)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [(article_id, p["name"], p["role"], p.get("pay", 0), p.get("pay_expr", ""), p.get("email", ""),
              None if "first" not in p else int(p["first"]), None if "corr" not in p else int(p["corr"]), i)
             for i, p in enumerate(people)],
        )

    # ---- goals
    def get_goal(self, month: str) -> dict:
        with self.lock:
            row = self.conn.execute("SELECT * FROM goals WHERE month = ?", (month,)).fetchone()
        return dict(row) if row else {"month": month, "target_count": 0, "note": ""}

    def set_goal(self, month: str, data: dict) -> dict:
        if not MONTH_RE.match(month or ""):
            raise ValidationError("Tháng không hợp lệ (dạng YYYY-MM).")
        target = to_int(data.get("target_count", 0), "Số bài mục tiêu")
        note = str(data.get("note", "") or "").strip()[:500]
        with self.lock:
            self.conn.execute(
                "INSERT INTO goals(month, target_count, note) VALUES (?, ?, ?)"
                " ON CONFLICT(month) DO UPDATE SET target_count=excluded.target_count, note=excluded.note",
                (month, target, note),
            )
            self.conn.commit()
        return self.get_goal(month)

    def list_goals(self) -> list[dict]:
        with self.lock:
            return [dict(r) for r in self.conn.execute("SELECT * FROM goals ORDER BY month")]

    def replace_all(self, data: dict) -> dict:
        """Thay toàn bộ dữ liệu bằng bản sao lưu (dạng tệp Xuất dữ liệu của app)."""
        if not isinstance(data, dict) or not isinstance(data.get("articles"), list):
            raise ValidationError("Tệp sao lưu không đúng định dạng.")
        cleaned = [clean_article(a) for a in data["articles"]]
        goals = data.get("goals") or []
        if not isinstance(goals, list):
            raise ValidationError("Tệp sao lưu không đúng định dạng.")
        goal_rows = []
        for g in goals:
            month = str((g or {}).get("month", ""))
            if not MONTH_RE.match(month):
                raise ValidationError("Tệp sao lưu có tháng mục tiêu sai.")
            goal_rows.append((month, to_int(g.get("target_count"), "Số bài mục tiêu"),
                              str(g.get("note", "") or "")[:500]))
        now = datetime.now().isoformat(timespec="seconds")
        with self.lock:
            try:
                self.conn.execute("DELETE FROM participants")
                self.conn.execute("DELETE FROM articles")
                self.conn.execute("DELETE FROM goals")
                for raw, c in zip(data["articles"], cleaned):
                    cur = self.conn.execute(
                        """INSERT INTO articles (title, product_type, journal_rank, journal_name, journal_url, status,
                           goal_month, start_date, submit_date, info, abstract, submission_fee, bonus_amount,
                           tax_amount, writer_pay, finance_expr, progress, journal_meta, created_at, updated_at)
                           VALUES (:title, :product_type, :journal_rank, :journal_name, :journal_url, :status, :goal_month,
                           :start_date, :submit_date, :info, :abstract, :submission_fee, :bonus_amount, :tax_amount, :writer_pay,
                           :finance_expr_json, :progress_json, :journal_meta, :created, :updated)""",
                        {**c, "journal_meta": _dump_journal(c["journal"]), "finance_expr_json": _dump_expr(c["finance_expr"]),
                         "progress_json": _dump_expr(c["progress"]), "created": str(raw.get("created_at") or now)[:25],
                         "updated": str(raw.get("updated_at") or now)[:25]},
                    )
                    self._save_participants(cur.lastrowid, c["participants"])
                self.conn.executemany(
                    "INSERT OR REPLACE INTO goals(month, target_count, note) VALUES (?, ?, ?)", goal_rows)
                self.conn.commit()
            except Exception:
                self.conn.rollback()
                raise
        return {"articles": len(cleaned), "goals": len(goal_rows)}

    # ---- summaries
    def summary(self, month: str) -> dict:
        arts = self.list_articles(month=month)
        goal = self.get_goal(month)
        return {"month": month, "goal": goal, **totals(arts, goal["target_count"])}

    def year_summary(self, year: str) -> dict:
        arts = self.list_articles(year=year)
        with self.lock:
            goals = {
                r["month"]: r["target_count"]
                for r in self.conn.execute("SELECT * FROM goals WHERE month LIKE ?", (year + "-%",))
            }
        months = []
        for m in range(1, 13):
            key = f"{year}-{m:02d}"
            in_month = [a for a in arts if a["goal_month"] == key]
            months.append({"month": key, **totals(in_month, goals.get(key, 0))})
        return {"year": year, "months": months, **totals(arts, sum(goals.values()))}


def personnel_cost(a: dict) -> int:
    return sum(p.get("pay", 0) for p in a.get("participants", [])) + a.get("writer_pay", 0)


def net_amount(a: dict) -> int:
    return a["bonus_amount"] - a["submission_fee"] - personnel_cost(a) - a.get("tax_amount", 0)


def _load_expr(raw) -> dict:
    if isinstance(raw, dict):
        return raw
    try:
        val = json.loads(raw) if raw else {}
    except ValueError:
        return {}
    return val if isinstance(val, dict) else {}


def _dump_expr(expr: dict) -> str:
    return json.dumps(expr, ensure_ascii=False) if expr else ""


def totals(arts: list[dict], target: int) -> dict:
    submitted = sum(1 for a in arts if a["status"] in SUBMITTED)
    accepted = sum(1 for a in arts if a["status"] in ACCEPTED)
    return {
        "target": target,
        "total": len(arts),
        "submitted": submitted,
        "accepted": accepted,
        "fees": sum(a["submission_fee"] for a in arts),
        "bonus": sum(a["bonus_amount"] for a in arts),
        "bonus_earned": sum(a["bonus_amount"] for a in arts if a["status"] in ACCEPTED),
        "personnel": sum(personnel_cost(a) for a in arts),
        "tax": sum(a.get("tax_amount", 0) for a in arts),
        "net": sum(net_amount(a) for a in arts),
        "percent": round(min(submitted / target, 1) * 100) if target else None,
    }


def to_int(value, label: str) -> int:
    if value in (None, ""):
        return 0
    if isinstance(value, bool):
        raise ValidationError(f"{label} phải là số.")
    if isinstance(value, (int, float)):
        n = int(value)
    else:
        digits = re.sub(r"[\s.,_đĐ₫]|VND|vnd", "", str(value))
        if not re.fullmatch(r"-?\d+", digits):
            raise ValidationError(f"{label} phải là số.")
        n = int(digits)
    if n < 0:
        raise ValidationError(f"{label} không được âm.")
    if n > 10**13:
        raise ValidationError(f"{label} quá lớn.")
    return n


def clean_date(value, label: str) -> str | None:
    if not value:
        return None
    value = str(value).strip()
    if not DATE_RE.match(value):
        raise ValidationError(f"{label} không hợp lệ.")
    try:
        date.fromisoformat(value)
    except ValueError:
        raise ValidationError(f"{label} không hợp lệ.") from None
    return value


ISSN_RE = re.compile(r"^(\d{4})-?(\d{3}[\dXx])$")


def norm_issn(value) -> str:
    m = ISSN_RE.match(str(value or "").strip())
    return f"{m.group(1)}-{m.group(2).upper()}" if m else ""


def clean_journal(j) -> dict | None:
    """Thông tin tạp chí tra được (bản 2). Giữ đúng các quy tắc như cleanJournal trong docs/store.js."""
    if not isinstance(j, dict):
        return None

    def s(key: str, limit: int) -> str:
        v = j.get(key)
        return v.strip()[:limit] if isinstance(v, str) else ""

    def whole(key: str, limit: int):
        v = j.get(key)
        if isinstance(v, bool) or not isinstance(v, (int, float)):
            return None
        if isinstance(v, float) and not v.is_integer():
            return None
        return int(v) if 0 <= v < limit else None

    homepage = s("homepage", 1000)
    if homepage and not re.match(r"^https?://[^\s/]+\.[^\s]*$", homepage, re.I):
        homepage = ""
    issn: list[str] = []
    for v in j.get("issn") if isinstance(j.get("issn"), list) else []:
        n = norm_issn(v)
        if n and n not in issn:
            issn.append(n)
    source_id = str(j.get("source_id") or "")
    country = str(j.get("country") or "")
    checked = str(j.get("checked_at") or "")
    topics = [t.strip()[:120] for t in (j.get("topics") if isinstance(j.get("topics"), list) else [])
              if isinstance(t, str) and t.strip()][:5]
    out = {
        "source": j.get("source") if j.get("source") in ("openalex", "crossref") else "",
        "source_id": source_id if re.fullmatch(r"S\d{1,15}", source_id) else "",
        "issn_l": norm_issn(j.get("issn_l")),
        "issn": issn[:4],
        "publisher": s("publisher", 200),
        "homepage": homepage,
        "type": s("type", 30),
        "country": country if re.fullmatch(r"[A-Z]{2}", country) else "",
        "is_oa": j.get("is_oa") is True,
        "in_doaj": j.get("in_doaj") is True,
        "core": j.get("core") is True,
        "hijacked": j.get("hijacked") is True,
        "apc_usd": whole("apc_usd", 10**6),
        "h_index": whole("h_index", 10**5),
        "topics": topics,
        "checked_at": checked if DATE_RE.match(checked) else "",
        # Số liệu thời gian xử lý bài (ngày) và tỉ lệ chấp nhận (%): người dùng nhập, hoặc ước tính từ Crossref.
        "days_first_decision": whole("days_first_decision", 3650),
        "days_first_review": whole("days_first_review", 3650),
        "days_to_accept": whole("days_to_accept", 3650),
        "days_accept_to_pub": whole("days_accept_to_pub", 3650),
        "acceptance_rate": whole("acceptance_rate", 101),
        "est_n": whole("est_n", 10**4) or 0,
        "est_pub_n": whole("est_pub_n", 10**4) or 0,
        "est_at": str(j.get("est_at") or "") if DATE_RE.match(str(j.get("est_at") or "")) else "",
    }
    if not (out["source"] or out["issn_l"] or out["issn"] or out["publisher"] or out["homepage"]):
        return None
    return out


JOURNAL_STAT_KEYS = ("days_first_decision", "days_first_review", "days_to_accept", "days_accept_to_pub",
                     "acceptance_rate")


def _dump_journal(j: dict | None) -> str:
    return json.dumps(j, ensure_ascii=False) if j else ""


def _load_journal(raw: str):
    if not raw:
        return None
    try:
        return clean_journal(json.loads(raw))
    except ValueError:
        return None


def clean_progress(p) -> dict:
    src = p if isinstance(p, dict) else {}
    out = {}
    for k, label in PROGRESS_DATES:
        v = clean_date(src.get(k), label)
        if v:
            out[k] = v
    revs = []
    for i, r in enumerate((src.get("revisions") or [])[:20] if isinstance(src.get("revisions"), list) else []):
        r = r if isinstance(r, dict) else {}
        n = i + 1
        row = {
            "received": clean_date(r.get("received"), f"Vòng sửa {n}: ngày nhận yêu cầu"),
            "kind": r.get("kind") if r.get("kind") in REVISION_KINDS else "khac",
            "due": clean_date(r.get("due"), f"Vòng sửa {n}: hạn nộp lại"),
            "submitted": clean_date(r.get("submitted"), f"Vòng sửa {n}: ngày nộp lại"),
            "note": str(r.get("note") or "").strip()[:500],
        }
        if row["received"] and row["submitted"] and row["submitted"] < row["received"]:
            raise ValidationError(f"Vòng sửa {n}: ngày nộp lại đang trước ngày nhận yêu cầu.")
        if row["received"] or row["due"] or row["submitted"] or row["note"]:
            revs.append(row)
    if revs:
        out["revisions"] = revs
    owner_name = str(src.get("owner_name") or "").strip()[:200]
    owner_email = str(src.get("owner_email") or "").strip().lower()[:200]
    if owner_email and not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", owner_email):
        raise ValidationError("Email người phụ trách không hợp lệ.")
    if owner_name:
        out["owner_name"] = owner_name
    if owner_email:
        out["owner_email"] = owner_email
    rem_in = src.get("reminded") if isinstance(src.get("reminded"), dict) else {}
    rem = {k: str(v) for k, v in list(rem_in.items())[-50:]
           if re.fullmatch(r"(draft|submit|revision\d{1,2})\|\d{4}-\d{2}-\d{2}", str(k)) and DATE_RE.match(str(v))}
    if rem:
        out["reminded"] = rem
    return out


RANK_LABELS = {"q1": "Q1", "q2": "Q2", "q3": "Q3", "q4": "Q4", "none": "Chưa xếp hạng"}


def rank_of(data: dict) -> str:
    """Hạng báo: q1–q4, none (chưa xếp hạng) hoặc rỗng (chưa nhập)."""
    v = str(data.get("journal_rank", "") or "").strip().lower()
    if v not in RANK_LABELS and v:
        raise ValidationError("Hạng báo không hợp lệ (Q1, Q2, Q3, Q4 hoặc chưa xếp hạng).")
    return v


def clean_article(data: dict) -> dict:
    if not isinstance(data, dict):
        raise ValidationError("Dữ liệu không hợp lệ.")

    def text(key: str, limit: int = 300) -> str:
        return str(data.get(key, "") or "").strip()[:limit]

    title = text("title", 500)
    if not title:
        raise ValidationError("Cần nhập tên bài / sản phẩm.")
    status = text("status") or "dang_viet"
    if status not in STATUS_KEYS:
        raise ValidationError("Trạng thái không hợp lệ.")
    start_date = clean_date(data.get("start_date"), "Ngày bắt đầu")
    submit_date = clean_date(data.get("submit_date"), "Ngày nộp")
    if start_date and submit_date and submit_date < start_date:
        raise ValidationError("Ngày nộp đang trước ngày bắt đầu.")
    goal_month = text("goal_month")
    if not goal_month:
        goal_month = (submit_date or start_date or date.today().isoformat())[:7]
    if not MONTH_RE.match(goal_month):
        raise ValidationError("Tháng mục tiêu không hợp lệ.")
    url = text("journal_url", 1000)
    if url and not re.match(r"^https?://", url, re.I):
        url = "https://" + url
    people = []
    for p in data.get("participants") or []:
        if not isinstance(p, dict):
            continue
        name = str(p.get("name", "") or "").strip()[:200]
        if name:
            item = {"name": name, "role": str(p.get("role", "") or "").strip()[:100],
                    "pay": to_int(p.get("pay"), f"Chi trả cho {name}")}
            pay_expr = str(p.get("pay_expr", "") or "").strip()[:300]
            if pay_expr:
                item["pay_expr"] = pay_expr
            email = str(p.get("email", "") or "").strip().lower()[:200]
            if email and not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
                raise ValidationError(f"Email của {name} không hợp lệ.")
            if email:
                item["email"] = email
            for k in ("first", "corr"):  # tác giả chính / tác giả liên hệ
                if isinstance(p.get(k), bool):
                    item[k] = p[k]
            people.append(item)
    expr_in = data.get("finance_expr") if isinstance(data.get("finance_expr"), dict) else {}
    finance_expr = {k: str(expr_in[k]).strip()[:300] for k in ("submission_fee", "bonus_amount", "tax_amount", "writer_pay")
                    if isinstance(expr_in.get(k), str) and expr_in[k].strip()}
    return {
        "title": title,
        "product_type": text("product_type", 200),
        "journal_rank": rank_of(data),
        "journal_name": text("journal_name", 300),
        "journal_url": url,
        "status": status,
        "goal_month": goal_month,
        "start_date": start_date,
        "submit_date": submit_date,
        "info": text("info", 5000),
        "abstract": text("abstract", 10000),
        "submission_fee": to_int(data.get("submission_fee"), "Phí nộp"),
        "bonus_amount": to_int(data.get("bonus_amount"), "Tiền thưởng"),
        "tax_amount": to_int(data.get("tax_amount"), "Thuế"),
        "writer_pay": to_int(data.get("writer_pay"), "Chi cho người viết"),
        "finance_expr": finance_expr,
        "progress": clean_progress(data.get("progress")),
        "participants": people[:50],
        "journal": clean_journal(data.get("journal")),
    }


def articles_csv(arts: list[dict]) -> str:
    labels = dict(STATUSES)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow([
        "ID", "Tên bài / sản phẩm", "Hạng báo", "Loại sản phẩm", "Tạp chí", "Link tạp chí", "ISSN", "Nhà xuất bản", "Trạng thái",
        "Tháng mục tiêu", "Ngày bắt đầu", "Ngày nộp", "Người tham gia", "Phí nộp (VND)",
        "Thưởng mục tiêu (VND)", "Chi người viết (VND)", "Chi nhân sự (VND)", "Thuế (VND)", "Nhận ròng (VND)", "Thông tin", "Abstract", "Ngày tới quyết định đầu tiên", "Ngày tới phản biện đầu tiên",
        "Ngày từ nộp tới chấp nhận", "Ngày từ chấp nhận tới đăng", "Tỉ lệ chấp nhận (%)",
    ])
    for a in arts:
        people = "; ".join(p["name"] + (f" ({p['role']})" if p["role"] else "")
                           + (f": {p['pay']}" if p.get("pay") else "") for p in a["participants"])
        w.writerow([
            a["id"], a["title"], RANK_LABELS.get(a.get("journal_rank", ""), ""), a["product_type"], a["journal_name"], a["journal_url"],
            ", ".join((a.get("journal") or {}).get("issn") or []), (a.get("journal") or {}).get("publisher", ""),
            labels.get(a["status"], a["status"]), a["goal_month"], a["start_date"] or "",
            a["submit_date"] or "", people, a["submission_fee"], a["bonus_amount"], a.get("writer_pay", 0), personnel_cost(a),
            a.get("tax_amount", 0), net_amount(a), a["info"], a.get("abstract", ""),
            *[("" if (a.get("journal") or {}).get(k) is None else a["journal"][k]) for k in JOURNAL_STAT_KEYS],
        ])
    return "\ufeff" + buf.getvalue()  # BOM để Excel đọc đúng tiếng Việt


# ---------------------------------------------------------------- http
class Handler(BaseHTTPRequestHandler):
    server_version = "PaperTracker/" + VERSION
    store: Store = None  # type: ignore[assignment]
    allowed_hosts: set[str] = set()

    def log_message(self, fmt, *args):  # yên lặng, chỉ in lỗi
        if args and str(args[1] if len(args) > 1 else "").startswith(("4", "5")):
            sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    # -- helpers
    def _host_ok(self) -> bool:
        return (self.headers.get("Host") or "") in self.allowed_hosts

    def _send(self, status: int, body: bytes, ctype: str, extra: dict | None = None) -> None:
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, status: int, obj) -> None:
        self._send(status, json.dumps(obj, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

    def _error(self, status: int, msg: str) -> None:
        self._json(status, {"error": msg})

    def _body(self):
        if "application/json" not in (self.headers.get("Content-Type") or ""):
            raise ValidationError("Cần gửi JSON.")
        length = int(self.headers.get("Content-Length") or 0)
        if length > 1_000_000:
            raise ValidationError("Dữ liệu quá lớn.")
        raw = self.rfile.read(length) if length else b"{}"
        try:
            return json.loads(raw.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            raise ValidationError("JSON không hợp lệ.") from None

    def _route(self, method: str) -> None:
        if not self._host_ok():
            return self._error(HTTPStatus.FORBIDDEN, "Host không được phép.")
        url = urlparse(self.path)
        path = url.path
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        try:
            if path.startswith("/api/"):
                return self._api(method, path[5:].strip("/").split("/"), q)
            if method in ("GET", "HEAD"):
                return self._static(path)
            return self._error(HTTPStatus.METHOD_NOT_ALLOWED, "Không hỗ trợ.")
        except ValidationError as e:
            return self._error(HTTPStatus.BAD_REQUEST, str(e))
        except Exception as e:  # pragma: no cover - lỗi bất ngờ
            sys.stderr.write(f"Lỗi: {e!r}\n")
            return self._error(HTTPStatus.INTERNAL_SERVER_ERROR, "Lỗi máy chủ.")

    def _api(self, method: str, parts: list[str], q: dict) -> None:
        s = self.store
        head = parts[0] if parts else ""
        if head == "meta" and method == "GET":
            return self._json(200, {"version": VERSION, "statuses": STATUSES, "storage": "sqlite", "db": str(s.db_path.resolve())})
        if head == "articles":
            if len(parts) == 1:
                if method == "GET":
                    month = q.get("month")
                    if month and not MONTH_RE.match(month):
                        raise ValidationError("Tháng không hợp lệ.")
                    return self._json(200, s.list_articles(month=month))
                if method == "POST":
                    return self._json(201, s.create_article(self._body()))
            elif len(parts) == 2 and parts[1].isdigit():
                aid = int(parts[1])
                if method == "GET":
                    a = s.get_article(aid)
                elif method == "PUT":
                    a = s.update_article(aid, self._body())
                elif method == "DELETE":
                    a = {"deleted": aid} if s.delete_article(aid) else None
                else:
                    return self._error(405, "Không hỗ trợ.")
                return self._json(200, a) if a else self._error(404, "Không tìm thấy bài.")
        if head == "goals" and len(parts) == 1 and method == "GET":
            return self._json(200, s.list_goals())
        if head == "import" and method == "POST":
            return self._json(200, s.replace_all(self._body()))
        if head == "goals" and len(parts) == 2:
            if method == "GET":
                return self._json(200, s.get_goal(parts[1]))
            if method == "PUT":
                return self._json(200, s.set_goal(parts[1], self._body()))
        if head == "summary" and method == "GET":
            month = q.get("month") or date.today().isoformat()[:7]
            if not MONTH_RE.match(month):
                raise ValidationError("Tháng không hợp lệ.")
            return self._json(200, s.summary(month))
        if head == "year" and method == "GET":
            year = q.get("year") or str(date.today().year)
            if not re.fullmatch(r"\d{4}", year):
                raise ValidationError("Năm không hợp lệ.")
            return self._json(200, s.year_summary(year))
        if head == "export.csv" and method == "GET":
            month = q.get("month")
            if month and not MONTH_RE.match(month):
                raise ValidationError("Tháng không hợp lệ.")
            name = f"bai-bao-{month or 'tat-ca'}.csv"
            body = articles_csv(s.list_articles(month=month)).encode("utf-8")
            return self._send(200, body, "text/csv; charset=utf-8",
                              {"Content-Disposition": f'attachment; filename="{name}"'})
        return self._error(HTTPStatus.NOT_FOUND, "Không có API này.")

    def _static(self, path: str) -> None:
        rel = "index.html" if path in ("", "/") else path.lstrip("/")
        target = (STATIC_DIR / rel).resolve()
        if STATIC_DIR.resolve() not in target.parents or not target.is_file():
            return self._error(HTTPStatus.NOT_FOUND, "Không tìm thấy.")
        ctype = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript",):
            ctype += "; charset=utf-8"
        self._send(200, target.read_bytes(), ctype,
                   {"Content-Security-Policy": CSP})

    def do_GET(self):
        self._route("GET")

    def do_HEAD(self):
        self._route("HEAD")

    def do_POST(self):
        self._route("POST")

    def do_PUT(self):
        self._route("PUT")

    def do_DELETE(self):
        self._route("DELETE")


def make_server(db_path: Path, port: int) -> ThreadingHTTPServer:
    mimetypes.add_type("application/javascript", ".js")
    mimetypes.add_type("text/css", ".css")
    store = Store(db_path)
    handler = type("BoundHandler", (Handler,), {"store": store})
    httpd = ThreadingHTTPServer(("127.0.0.1", port), handler)
    real_port = httpd.server_address[1]
    handler.allowed_hosts = {f"127.0.0.1:{real_port}", f"localhost:{real_port}"}
    httpd.store = store  # type: ignore[attr-defined]
    return httpd


def main(argv=None) -> None:
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8")
        except Exception:
            pass
    ap = argparse.ArgumentParser(description="Quản lý đăng bài báo (chạy trên máy)")
    ap.add_argument("--port", type=int, default=8770)
    ap.add_argument("--db", type=Path, default=DEFAULT_DB, help="Đường dẫn tệp dữ liệu SQLite")
    ap.add_argument("--no-browser", action="store_true", help="Không tự mở trình duyệt")
    args = ap.parse_args(argv)
    try:
        httpd = make_server(args.db, args.port)
    except OSError as e:
        print(f"Không mở được cổng {args.port}: {e}. Thử: python app.py --port 8771")
        sys.exit(1)
    url = f"http://127.0.0.1:{httpd.server_address[1]}/"
    print(f"Quản lý đăng bài báo v{VERSION}")
    print(f"Đang chạy tại {url}")
    print(f"Dữ liệu: {args.db.resolve()}")
    print("Đóng cửa sổ này (hoặc bấm Ctrl+C) để tắt app.")
    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nĐã tắt.")


if __name__ == "__main__":
    main()
