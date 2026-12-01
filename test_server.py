#!/usr/bin/env python3
"""Tests for My Calendar Python backend and SQLite persistence."""

import json
import tempfile
import threading
import unittest
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import server


class CalendarServerTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmpdir.name) / "test_calendar.db"
        server.init_db(self.db_path)

        class TestHandler(server.CalendarRequestHandler):
            db_path = self.db_path

            def log_message(self, format, *args):
                pass

        self.handler_cls = TestHandler
        self._start_server()

    def _start_server(self) -> None:
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), self.handler_cls)
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def _stop_server(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join(timeout=2)

    def tearDown(self) -> None:
        self._stop_server()
        self.tmpdir.cleanup()

    def _request(self, method: str, path: str, body: dict | None = None):
        url = f"http://127.0.0.1:{self.port}{path}"
        data = json.dumps(body).encode("utf-8") if body is not None else None
        headers = {"Content-Type": "application/json"} if body is not None else {}
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        with urllib.request.urlopen(req) as resp:
            raw = resp.read().decode("utf-8")
            content_type = resp.headers.get("Content-Type", "")
            parsed = json.loads(raw) if "application/json" in content_type else raw
            return resp.status, parsed

    def test_crud_and_persistence_across_restart(self) -> None:
        # 1. Serves index.html
        status, html = self._request("GET", "/")
        self.assertEqual(status, 200)
        self.assertIn("My Calendar", html)

        # 2. Initial seeded events exist
        status, events = self._request("GET", "/api/events")
        self.assertEqual(status, 200)
        self.assertEqual(len(events), 2)

        # 3. Create event
        status, created = self._request(
            "POST",
            "/api/events",
            {
                "title": "Python Demo",
                "date": "2026-12-15",
                "time": "14:00",
                "category": "work",
                "reminder": "15",
                "notes": "Test persistence",
            },
        )
        self.assertEqual(status, 201)
        event_id = created["id"]

        # 4. Update / drag-move event
        status, updated = self._request(
            "PUT",
            f"/api/events/{event_id}",
            {"title": "Python Demo Updated", "date": "2026-12-16"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(updated["title"], "Python Demo Updated")
        self.assertEqual(updated["date"], "2026-12-16")

        # 5. Restart server and verify SQLite persistence
        self._stop_server()
        self._start_server()
        status, events_after_restart = self._request("GET", "/api/events")
        self.assertEqual(status, 200)
        titles = [e["title"] for e in events_after_restart]
        self.assertIn("Python Demo Updated", titles)

        # 6. Delete event
        status, deleted = self._request("DELETE", f"/api/events/{event_id}")
        self.assertEqual(status, 200)
        self.assertEqual(deleted["deleted"], event_id)

        status, remaining = self._request("GET", "/api/events")
        self.assertEqual(len(remaining), 2)

    def test_holidays_endpoint(self) -> None:
        status, in_holidays = self._request("GET", "/api/holidays?year=2026&country=IN")
        self.assertEqual(status, 200)
        in_names = {h["date"]: h["name"] for h in in_holidays}
        self.assertEqual(in_names.get("2026-01-26"), "Republic Day")
        self.assertEqual(in_names.get("2026-12-25"), "Christmas Day")

        status, us_holidays = self._request("GET", "/api/holidays?year=2026&country=US")
        self.assertEqual(status, 200)
        us_names = {h["date"]: h["name"] for h in us_holidays}
        self.assertEqual(us_names.get("2026-11-26"), "Thanksgiving Day")

        status, off_holidays = self._request("GET", "/api/holidays?year=2026&country=OFF")
        self.assertEqual(status, 200)
        self.assertEqual(off_holidays, [])

    def test_search_and_category_filter(self) -> None:
        self._request(
            "POST",
            "/api/events",
            {
                "title": "Dentist Checkup",
                "date": "2026-12-20",
                "category": "health",
                "notes": "Annual cleaning",
            },
        )
        # Case-insensitive title match
        status, res = self._request("GET", "/api/events?q=DENTIST")
        self.assertEqual(status, 200)
        self.assertEqual(len(res), 1)
        self.assertEqual(res[0]["title"], "Dentist Checkup")

        # Case-insensitive notes match combined with category
        status, res = self._request("GET", "/api/events?q=cleaning&category=health")
        self.assertEqual(status, 200)
        self.assertEqual(len(res), 1)

        # Category mismatch excludes result
        status, res = self._request("GET", "/api/events?q=cleaning&category=work")
        self.assertEqual(status, 200)
        self.assertEqual(len(res), 0)

    def test_recurring_events_and_db_migration(self) -> None:
        # 1. Create recurring event
        status, created = self._request(
            "POST",
            "/api/events",
            {
                "title": "Weekly Sync",
                "date": "2026-12-01",
                "time": "10:00",
                "repeatRule": "weekly",
                "repeatEnd": "2026-12-29",
            },
        )
        self.assertEqual(status, 201)
        self.assertEqual(created["repeatRule"], "weekly")
        self.assertEqual(created["repeatEnd"], "2026-12-29")
        self.assertEqual(created["excludedDates"], [])

        # 2. Exclude a single occurrence ("This event" delete/edit)
        status, updated = self._request(
            "PUT",
            f"/api/events/{created['id']}",
            {"excludedDates": ["2026-12-08"]},
        )
        self.assertEqual(status, 200)
        self.assertEqual(updated["excludedDates"], ["2026-12-08"])

        # 3. Verify safe migration of legacy DB without recurring columns
        import sqlite3
        legacy_db = Path(self.tmpdir.name) / "legacy.db"
        with sqlite3.connect(legacy_db) as conn:
            conn.execute(
                """
                CREATE TABLE events (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    date TEXT NOT NULL,
                    time TEXT NOT NULL DEFAULT '',
                    category TEXT NOT NULL DEFAULT 'work',
                    reminder TEXT NOT NULL DEFAULT 'none',
                    notes TEXT NOT NULL DEFAULT '',
                    reminder_fired INTEGER NOT NULL DEFAULT 0
                )
                """
            )
            conn.execute(
                "INSERT INTO events (id, title, date) VALUES ('old-1', 'Legacy Event', '2026-12-05')"
            )
            conn.commit()

        server.init_db(legacy_db)
        with server.get_connection(legacy_db) as conn:
            row = conn.execute("SELECT * FROM events WHERE id = 'old-1'").fetchone()
            ev = server.row_to_event(row)
            self.assertEqual(ev["title"], "Legacy Event")
            self.assertEqual(ev["repeatRule"], "none")
            self.assertEqual(ev["excludedDates"], [])

    def test_ics_export(self) -> None:
        self._request(
            "POST",
            "/api/events",
            {
                "title": "Project Review, Q4",
                "date": "2026-12-18",
                "time": "15:30",
                "category": "work",
                "reminder": "15",
                "notes": "Bring slides; check metrics",
                "repeatRule": "weekly",
                "repeatEnd": "2027-01-15",
            },
        )
        url = f"http://127.0.0.1:{self.port}/api/export.ics"
        with urllib.request.urlopen(url) as resp:
            self.assertEqual(resp.status, 200)
            self.assertIn("text/calendar", resp.headers.get("Content-Type", ""))
            self.assertIn("my-calendar.ics", resp.headers.get("Content-Disposition", ""))
            ics = resp.read().decode("utf-8")

        self.assertIn("BEGIN:VCALENDAR", ics)
        self.assertIn("END:VCALENDAR", ics)
        self.assertIn("SUMMARY:Project Review\\, Q4", ics)
        self.assertIn("DESCRIPTION:Bring slides\\; check metrics", ics)
        self.assertIn("DTSTART:20261218T153000", ics)
        self.assertIn("RRULE:FREQ=WEEKLY;UNTIL=20270115T235959Z", ics)
        self.assertIn("TRIGGER:-PT15M", ics)


if __name__ == "__main__":
    unittest.main()
