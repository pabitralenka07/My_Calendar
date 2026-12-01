<div align="center">

# 📅 My Calendar

**A sleek, zero-dependency personal calendar web app powered by Python, SQLite, and vanilla HTML/CSS/JS.**

[![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
[![SQLite](https://img.shields.io/badge/SQLite-Persistent-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](https://www.sqlite.org/)
[![Dependencies](https://img.shields.io/badge/Dependencies-Zero-10B981?style=for-the-badge)](#%EF%B8%8F-tech-stack)
[![Tests](https://img.shields.io/badge/Tests-5%20Passing-4F46E5?style=for-the-badge)](#-running-tests)

[Quick Start](#-quick-start) • [Features](#-features) • [Usage Guide](#-usage-guide) • [API Reference](#-api-reference) • [Project Structure](#-project-structure)

</div>

---

## ✨ Features

| Feature | Description |
| :--- | :--- |
| 📝 **Full Event CRUD** | Create, edit, and delete events with title, date, time, category (`Work`, `Personal`, `Health`, `Important`), and notes. |
| 🔁 **Recurring Events** | Repeat events **Daily**, **Weekly**, or **Monthly** with an optional end date. Edit, move, or delete **only this event** or **all events** in the series. |
| 🖱️ **Drag & Drop + Mobile Move** | Drag events between dates on desktop, or use **Move to date** inside the edit dialog on phones and tablets. |
| 🔔 **Smart Reminders & Snooze** | Trigger alerts at event time or 5 min / 15 min / 30 min / 1 hr / 1 day before — with toast notifications, subtle audio chime, browser notifications, and **Snooze 10 min**. |
| 🔍 **Instant Search & Filters** | Case-insensitive search across titles and notes, combined with category filter chips for both the monthly grid and upcoming sidebar. |
| 🎉 **Public Holidays** | Built-in regional holidays for **India (`IN`)**, **United States (`US`)**, and **United Kingdom (`GB`)**, with an option to hide them. |
| 📚 **`+N more` Day Overflow** | Keeps busy days uncluttered with a `+N more` button that opens a full day-view modal. |
| 🌗 **Light & Dark Themes** | One-click theme toggle in the header; respects system preference and persists in `localStorage`. |
| 📤 **`.ics` Calendar Export** | Export all events (including `RRULE`, `EXDATE`, and `VALARM`) as a valid RFC 5545 `.ics` file for **Google Calendar** or **Outlook**. |
| 💾 **Persistent Storage** | Stored in a local SQLite database (`calendar.db`) with automatic schema migration — events survive server restarts. |

---

## 🛠️ Tech Stack

- **Backend:** Python 3 standard library (`http.server.ThreadingHTTPServer`, `sqlite3`, `json`, `urllib`) — **no `pip install` required**
- **Frontend:** Semantic HTML5, modern CSS3 (CSS custom properties), Vanilla ES6+ JavaScript
- **Database:** SQLite (`calendar.db`)

---

## 🚀 Quick Start

### 1. Clone the repository
```bash
git clone https://github.com/pabitralenka07/My_Calendar.git
cd My_Calendar
```

### 2. Start the Python server
```bash
python3 server.py
```

### 3. Open in your browser
```text
http://127.0.0.1:8000
```

> 💡 **Note:** Press `Ctrl + C` in the terminal to stop the server. Your events remain safely stored in `calendar.db`.

---

## 📖 Usage Guide

- **Add an Event:** Click **+ New Event** in the top bar or click any empty day cell on the calendar.
- **Edit or Delete:** Click any event pill on the calendar (or in the **Upcoming** sidebar). For recurring events, choose **This event** or **All events**.
- **Reschedule:** Drag and drop an event pill onto another date, or open the event and use **Move to date**.
- **Snooze Reminders:** Click **Snooze 10 min** on any reminder toast to be alerted again in 10 minutes.
- **Export to Google Calendar / Outlook:** Click **⬇ Export .ics** in the top bar to download `my-calendar.ics`, then import it into your calendar app.
- **Keyboard Shortcut:** Press `Esc` to close any open modal.

---

## 🔌 API Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/events` | List all events (supports `?q=<search>&category=<cat>`) |
| `POST` | `/api/events` | Create a new event |
| `PUT` | `/api/events/<id>` | Update an event, its recurrence rule, or `excludedDates` |
| `DELETE` | `/api/events/<id>` | Delete an event |
| `GET` | `/api/holidays` | Get public holidays (`?year=2026&country=IN\|US\|GB\|OFF`) |
| `GET` | `/api/export.ics` | Download all events as an RFC 5545 `.ics` file |
| `GET` | `/api/health` | Health check (`{"status": "ok"}`) |

<details>
<summary>📦 Example <code>POST /api/events</code> payload</summary>

```json
{
  "title": "Weekly Team Sync",
  "date": "2026-12-07",
  "time": "10:00",
  "category": "work",
  "reminder": "15",
  "repeatRule": "weekly",
  "repeatEnd": "2027-01-31",
  "notes": "Discuss sprint goals"
}
```

</details>

---

## 🧪 Running Tests

Run the automated test suite covering CRUD, persistence across server restarts, search & category filtering, recurring events & DB migration, holidays, and `.ics` export:

```bash
python3 -m unittest test_server.py -v
```

---

## 📁 Project Structure

```text
My_Calendar/
├── server.py       # Python HTTP server, REST API, SQLite migrations & .ics generator
├── index.html      # Semantic UI layout and modals
├── styles.css      # Light/dark themes, responsive grid & animations
├── app.js          # Calendar rendering, recurrence expansion, drag-drop, search & reminders
├── test_server.py  # Automated unit & integration tests
├── .gitignore      # Ignores calendar.db, __pycache__, and OS files
└── README.md       # Documentation
```

---

## 📄 License

This project is open source and available for personal and educational use.
