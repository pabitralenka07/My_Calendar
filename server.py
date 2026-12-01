#!/usr/bin/env python3
"""My Calendar - Python HTTP server with SQLite persistence."""

import json
import sqlite3
import uuid
from datetime import date, datetime, timedelta, timezone
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "calendar.db"


def get_connection(db_path: Path = DB_PATH) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    return conn


def init_db(db_path: Path = DB_PATH) -> None:
    """Initialize SQLite schema and seed starter events on first run."""
    with get_connection(db_path) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS events (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                date TEXT NOT NULL,
                time TEXT NOT NULL DEFAULT '',
                category TEXT NOT NULL DEFAULT 'work',
                reminder TEXT NOT NULL DEFAULT 'none',
                notes TEXT NOT NULL DEFAULT '',
                reminder_fired INTEGER NOT NULL DEFAULT 0,
                repeat_rule TEXT NOT NULL DEFAULT 'none',
                repeat_end TEXT NOT NULL DEFAULT '',
                excluded_dates TEXT NOT NULL DEFAULT '[]'
            )
            """
        )
        # Safely migrate any existing database missing recurring columns
        existing_cols = {
            row["name"]
            for row in conn.execute("PRAGMA table_info(events)").fetchall()
        }
        migrations = [
            ("repeat_rule", "TEXT NOT NULL DEFAULT 'none'"),
            ("repeat_end", "TEXT NOT NULL DEFAULT ''"),
            ("excluded_dates", "TEXT NOT NULL DEFAULT '[]'"),
        ]
        for col_name, col_def in migrations:
            if col_name not in existing_cols:
                conn.execute(f"ALTER TABLE events ADD COLUMN {col_name} {col_def}")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
            """
        )
        seeded = conn.execute(
            "SELECT value FROM meta WHERE key = 'seeded'"
        ).fetchone()
        if not seeded:
            today = date.today()
            tomorrow = today + timedelta(days=1)
            starter = [
                (
                    str(uuid.uuid4()),
                    "Morning Planning",
                    today.isoformat(),
                    "09:30",
                    "work",
                    "15",
                    "Review daily priorities and tasks.",
                    0,
                ),
                (
                    str(uuid.uuid4()),
                    "Evening Run",
                    tomorrow.isoformat(),
                    "18:00",
                    "health",
                    "30",
                    "5km neighborhood loop.",
                    0,
                ),
            ]
            conn.executemany(
                """
                INSERT INTO events (id, title, date, time, category, reminder, notes, reminder_fired)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                starter,
            )
            conn.execute(
                "INSERT INTO meta (key, value) VALUES ('seeded', '1')"
            )
        conn.commit()


def nth_weekday_of_month(year: int, month: int, weekday: int, n: int) -> date:
    """Return the nth (1-based) or last (-1) weekday (0=Mon..6=Sun) in a month."""
    if n == -1:
        next_month = date(year + 1, 1, 1) if month == 12 else date(year, month + 1, 1)
        last_day = next_month - timedelta(days=1)
        offset = (last_day.weekday() - weekday) % 7
        return last_day - timedelta(days=offset)
    first_day = date(year, month, 1)
    offset = (weekday - first_day.weekday()) % 7
    return first_day + timedelta(days=offset + (n - 1) * 7)


def easter_sunday(year: int) -> date:
    """Anonymous Gregorian algorithm for Easter Sunday."""
    a = year % 19
    b = year // 100
    c = year % 100
    d = b // 4
    e = b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i = c // 4
    k = c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month = (h + l - 7 * m + 114) // 31
    day = ((h + l - 7 * m + 114) % 31) + 1
    return date(year, month, day)


# Major lunar/festival holidays for India (2025-2027)
INDIA_VARIABLE_HOLIDAYS = {
    2025: [
        ("2025-02-26", "Maha Shivaratri"),
        ("2025-03-14", "Holi"),
        ("2025-03-31", "Eid-ul-Fitr"),
        ("2025-08-16", "Janmashtami"),
        ("2025-10-02", "Dussehra"),
        ("2025-10-20", "Diwali"),
        ("2025-11-05", "Guru Nanak Jayanti"),
    ],
    2026: [
        ("2026-02-15", "Maha Shivaratri"),
        ("2026-03-04", "Holi"),
        ("2026-03-21", "Eid-ul-Fitr"),
        ("2026-05-27", "Eid al-Adha"),
        ("2026-09-04", "Janmashtami"),
        ("2026-10-20", "Dussehra"),
        ("2026-11-08", "Diwali"),
        ("2026-11-24", "Guru Nanak Jayanti"),
    ],
    2027: [
        ("2027-03-06", "Maha Shivaratri"),
        ("2027-03-22", "Holi"),
        ("2027-03-10", "Eid-ul-Fitr"),
        ("2027-08-25", "Janmashtami"),
        ("2027-10-09", "Dussehra"),
        ("2027-10-29", "Diwali"),
        ("2027-11-14", "Guru Nanak Jayanti"),
    ],
}


def get_holidays(year: int, country: str = "IN") -> list[dict]:
    """Return public holidays for the given year and country code (IN, US, GB)."""
    code = country.upper()
    if code == "OFF":
        return []

    easter = easter_sunday(year)
    good_friday = easter - timedelta(days=2)
    easter_monday = easter + timedelta(days=1)

    items: list[tuple[str, str]] = []
    if code == "IN":
        items = [
            (f"{year}-01-01", "New Year's Day"),
            (f"{year}-01-14", "Makar Sankranti / Pongal"),
            (f"{year}-01-26", "Republic Day"),
            (good_friday.isoformat(), "Good Friday"),
            (f"{year}-04-14", "Ambedkar Jayanti"),
            (f"{year}-05-01", "Labour Day"),
            (f"{year}-08-15", "Independence Day"),
            (f"{year}-10-02", "Gandhi Jayanti"),
            (f"{year}-11-14", "Children's Day"),
            (f"{year}-12-25", "Christmas Day"),
            *INDIA_VARIABLE_HOLIDAYS.get(year, []),
        ]
    elif code == "US":
        items = [
            (f"{year}-01-01", "New Year's Day"),
            (nth_weekday_of_month(year, 1, 0, 3).isoformat(), "Martin Luther King Jr. Day"),
            (nth_weekday_of_month(year, 2, 0, 3).isoformat(), "Presidents' Day"),
            (nth_weekday_of_month(year, 5, 0, -1).isoformat(), "Memorial Day"),
            (f"{year}-06-19", "Juneteenth"),
            (f"{year}-07-04", "Independence Day"),
            (nth_weekday_of_month(year, 9, 0, 1).isoformat(), "Labor Day"),
            (f"{year}-11-11", "Veterans Day"),
            (nth_weekday_of_month(year, 11, 3, 4).isoformat(), "Thanksgiving Day"),
            (f"{year}-12-25", "Christmas Day"),
        ]
    elif code == "GB":
        items = [
            (f"{year}-01-01", "New Year's Day"),
            (good_friday.isoformat(), "Good Friday"),
            (easter_monday.isoformat(), "Easter Monday"),
            (nth_weekday_of_month(year, 5, 0, 1).isoformat(), "Early May Bank Holiday"),
            (nth_weekday_of_month(year, 5, 0, -1).isoformat(), "Spring Bank Holiday"),
            (nth_weekday_of_month(year, 8, 0, -1).isoformat(), "Summer Bank Holiday"),
            (f"{year}-12-25", "Christmas Day"),
            (f"{year}-12-26", "Boxing Day"),
        ]

    items.sort(key=lambda pair: pair[0])
    return [{"date": d, "name": name, "country": code} for d, name in items]


def escape_ics_text(text: str) -> str:
    """Escape special characters per RFC 5545."""
    return (
        text.replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\r\n", "\\n")
        .replace("\n", "\\n")
    )


def events_to_ics(events: list[dict]) -> str:
    """Serialize calendar events into a valid RFC 5545 .ics string."""
    now_stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//My Calendar//Python Calendar App//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
    ]

    for evt in events:
        date_compact = evt["date"].replace("-", "")
        time_str = (evt.get("time") or "").strip()
        lines.append("BEGIN:VEVENT")
        lines.append(f"UID:{evt['id']}@my-calendar.local")
        lines.append(f"DTSTAMP:{now_stamp}")

        if time_str and ":" in time_str:
            hh, mm = time_str.split(":")[:2]
            start_dt = datetime.strptime(f"{evt['date']} {hh}:{mm}", "%Y-%m-%d %H:%M")
            end_dt = start_dt + timedelta(hours=1)
            lines.append(f"DTSTART:{start_dt.strftime('%Y%m%dT%H%M00')}")
            lines.append(f"DTEND:{end_dt.strftime('%Y%m%dT%H%M00')}")
        else:
            lines.append(f"DTSTART;VALUE=DATE:{date_compact}")

        lines.append(f"SUMMARY:{escape_ics_text(evt['title'])}")
        if evt.get("notes"):
            lines.append(f"DESCRIPTION:{escape_ics_text(evt['notes'])}")
        if evt.get("category"):
            lines.append(f"CATEGORIES:{escape_ics_text(evt['category'].upper())}")

        repeat_rule = (evt.get("repeatRule") or "none").upper()
        if repeat_rule in ("DAILY", "WEEKLY", "MONTHLY"):
            rrule = f"RRULE:FREQ={repeat_rule}"
            if evt.get("repeatEnd"):
                until_compact = evt["repeatEnd"].replace("-", "")
                rrule += f";UNTIL={until_compact}T235959Z"
            lines.append(rrule)

        for ex_date in evt.get("excludedDates") or []:
            ex_compact = str(ex_date).replace("-", "")
            if time_str and ":" in time_str:
                hh, mm = time_str.split(":")[:2]
                lines.append(f"EXDATE:{ex_compact}T{hh.zfill(2)}{mm.zfill(2)}00")
            else:
                lines.append(f"EXDATE;VALUE=DATE:{ex_compact}")

        reminder = evt.get("reminder", "none")
        if reminder and reminder != "none":
            try:
                mins = int(reminder)
                lines.extend(
                    [
                        "BEGIN:VALARM",
                        "ACTION:DISPLAY",
                        f"DESCRIPTION:Reminder: {escape_ics_text(evt['title'])}",
                        f"TRIGGER:-PT{mins}M",
                        "END:VALARM",
                    ]
                )
            except ValueError:
                pass

        lines.append("END:VEVENT")

    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"


def row_to_event(row: sqlite3.Row) -> dict:
    try:
        excluded = json.loads(row["excluded_dates"] or "[]")
        if not isinstance(excluded, list):
            excluded = []
    except (json.JSONDecodeError, TypeError):
        excluded = []
    return {
        "id": row["id"],
        "title": row["title"],
        "date": row["date"],
        "time": row["time"],
        "category": row["category"],
        "reminder": row["reminder"],
        "notes": row["notes"],
        "reminderFired": bool(row["reminder_fired"]),
        "repeatRule": row["repeat_rule"] or "none",
        "repeatEnd": row["repeat_end"] or "",
        "excludedDates": excluded,
    }


class CalendarRequestHandler(SimpleHTTPRequestHandler):
    """Serves static frontend files and /api/events REST endpoints."""

    db_path: Path = DB_PATH

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def send_cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def do_OPTIONS(self) -> None:
        self.send_response(HTTPStatus.NO_CONTENT)
        self.send_cors_headers()
        self.end_headers()

    def send_json(self, status: int, payload: object) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_cors_headers()
        self.end_headers()
        self.wfile.write(body)

    def read_json_body(self) -> dict | None:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return None
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
            return data if isinstance(data, dict) else None
        except json.JSONDecodeError:
            return None

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/events":
            qs = parse_qs(parsed.query)
            q = qs.get("q", [""])[0].strip().lower()
            category = qs.get("category", ["all"])[0].strip().lower()
            with get_connection(self.db_path) as conn:
                rows = conn.execute(
                    "SELECT * FROM events ORDER BY date ASC, time ASC"
                ).fetchall()
            events = [row_to_event(r) for r in rows]
            if category and category != "all":
                events = [e for e in events if e["category"].lower() == category]
            if q:
                events = [
                    e
                    for e in events
                    if q in e["title"].lower() or q in e["notes"].lower()
                ]
            self.send_json(HTTPStatus.OK, events)
            return

        if parsed.path == "/api/holidays":
            qs = parse_qs(parsed.query)
            try:
                year = int(qs.get("year", [str(date.today().year)])[0])
            except ValueError:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid year"})
                return
            country = qs.get("country", ["IN"])[0]
            self.send_json(HTTPStatus.OK, get_holidays(year, country))
            return

        if parsed.path == "/api/export.ics":
            with get_connection(self.db_path) as conn:
                rows = conn.execute(
                    "SELECT * FROM events ORDER BY date ASC, time ASC"
                ).fetchall()
            ics_body = events_to_ics([row_to_event(r) for r in rows]).encode("utf-8")
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/calendar; charset=utf-8")
            self.send_header("Content-Disposition", 'attachment; filename="my-calendar.ics"')
            self.send_header("Content-Length", str(len(ics_body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(ics_body)
            return

        if parsed.path == "/api/health":
            self.send_json(HTTPStatus.OK, {"status": "ok"})
            return

        super().do_GET()

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path != "/api/events":
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})
            return

        data = self.read_json_body()
        if not data or not str(data.get("title", "")).strip() or not str(data.get("date", "")).strip():
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": "title and date are required"})
            return

        repeat_rule = str(data.get("repeatRule", "none")).lower()
        if repeat_rule not in ("none", "daily", "weekly", "monthly"):
            repeat_rule = "none"
        excluded_dates = data.get("excludedDates", [])
        if not isinstance(excluded_dates, list):
            excluded_dates = []

        event = {
            "id": str(uuid.uuid4()),
            "title": str(data["title"]).strip()[:80],
            "date": str(data["date"]).strip(),
            "time": str(data.get("time", "")),
            "category": str(data.get("category", "work")),
            "reminder": str(data.get("reminder", "none")),
            "notes": str(data.get("notes", "")).strip(),
            "reminderFired": bool(data.get("reminderFired", False)),
            "repeatRule": repeat_rule,
            "repeatEnd": str(data.get("repeatEnd", "")).strip(),
            "excludedDates": [str(d) for d in excluded_dates],
        }

        with get_connection(self.db_path) as conn:
            conn.execute(
                """
                INSERT INTO events (
                    id, title, date, time, category, reminder, notes,
                    reminder_fired, repeat_rule, repeat_end, excluded_dates
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    event["id"],
                    event["title"],
                    event["date"],
                    event["time"],
                    event["category"],
                    event["reminder"],
                    event["notes"],
                    int(event["reminderFired"]),
                    event["repeatRule"],
                    event["repeatEnd"],
                    json.dumps(event["excludedDates"]),
                ),
            )
            conn.commit()

        self.send_json(HTTPStatus.CREATED, event)

    def do_PUT(self) -> None:
        parsed = urlparse(self.path)
        if not parsed.path.startswith("/api/events/"):
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})
            return

        event_id = parsed.path.removeprefix("/api/events/").strip("/")
        data = self.read_json_body()
        if not event_id or not data:
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid event id or payload"})
            return

        with get_connection(self.db_path) as conn:
            existing = conn.execute(
                "SELECT * FROM events WHERE id = ?", (event_id,)
            ).fetchone()
            if not existing:
                self.send_json(HTTPStatus.NOT_FOUND, {"error": "Event not found"})
                return

            repeat_rule = str(data.get("repeatRule", existing["repeat_rule"])).lower()
            if repeat_rule not in ("none", "daily", "weekly", "monthly"):
                repeat_rule = existing["repeat_rule"]
            if "excludedDates" in data and isinstance(data["excludedDates"], list):
                excluded_dates = [str(d) for d in data["excludedDates"]]
            else:
                try:
                    excluded_dates = json.loads(existing["excluded_dates"] or "[]")
                except (json.JSONDecodeError, TypeError):
                    excluded_dates = []

            updated = {
                "id": event_id,
                "title": str(data.get("title", existing["title"])).strip()[:80],
                "date": str(data.get("date", existing["date"])).strip(),
                "time": str(data.get("time", existing["time"])),
                "category": str(data.get("category", existing["category"])),
                "reminder": str(data.get("reminder", existing["reminder"])),
                "notes": str(data.get("notes", existing["notes"])).strip(),
                "reminderFired": bool(
                    data["reminderFired"]
                    if "reminderFired" in data
                    else existing["reminder_fired"]
                ),
                "repeatRule": repeat_rule,
                "repeatEnd": str(data.get("repeatEnd", existing["repeat_end"])).strip(),
                "excludedDates": excluded_dates,
            }

            conn.execute(
                """
                UPDATE events
                SET title = ?, date = ?, time = ?, category = ?, reminder = ?, notes = ?,
                    reminder_fired = ?, repeat_rule = ?, repeat_end = ?, excluded_dates = ?
                WHERE id = ?
                """,
                (
                    updated["title"],
                    updated["date"],
                    updated["time"],
                    updated["category"],
                    updated["reminder"],
                    updated["notes"],
                    int(updated["reminderFired"]),
                    updated["repeatRule"],
                    updated["repeatEnd"],
                    json.dumps(updated["excludedDates"]),
                    event_id,
                ),
            )
            conn.commit()

        self.send_json(HTTPStatus.OK, updated)

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        if not parsed.path.startswith("/api/events/"):
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})
            return

        event_id = parsed.path.removeprefix("/api/events/").strip("/")
        if not event_id:
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid event id"})
            return

        with get_connection(self.db_path) as conn:
            cursor = conn.execute("DELETE FROM events WHERE id = ?", (event_id,))
            conn.commit()
            if cursor.rowcount == 0:
                self.send_json(HTTPStatus.NOT_FOUND, {"error": "Event not found"})
                return

        self.send_json(HTTPStatus.OK, {"deleted": event_id})

    def log_message(self, format: str, *args) -> None:
        # Keep server output concise
        print(f"[calendar] {self.address_string()} - {format % args}")


def run_server(host: str = "127.0.0.1", port: int = 8000) -> None:
    init_db(DB_PATH)
    server = ThreadingHTTPServer((host, port), CalendarRequestHandler)
    print(f"My Calendar running at http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server...")
    finally:
        server.server_close()


if __name__ == "__main__":
    run_server()
