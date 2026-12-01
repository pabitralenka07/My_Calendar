# 📅 My Calendar

A fast, zero-dependency daily calendar web application built with **Python**, **SQLite**, and **vanilla HTML/CSS/JS**. Organize your schedule with recurring events, smart reminders, public holidays, drag-and-drop rescheduling, and `.ics` calendar export.

---

## ✨ Features

- 📝 **Create, Edit & Delete Events** — Add titles, dates, times, categories (`Work`, `Personal`, `Health`, `Important`), and notes.
- 🔁 **Recurring Events** — Repeat events **daily**, **weekly**, or **monthly** with an optional end date. Edit, move, or delete either **this event** or **all events** in the series.
- 🖱️ **Drag & Drop + Mobile Move** — Drag events directly between dates on desktop, or use **Move to date** in the edit dialog on phones and tablets.
- 🔔 **Reminders & Snooze** — Set reminders (at event time, 5/15/30 min, 1 hour, or 1 day before) with in-app toast alerts, subtle chime, desktop notifications, and a **Snooze 10 min** button.
- 🔍 **Instant Search & Category Filters** — Filter events case-insensitively by title or notes alongside category chips across both the calendar grid and upcoming list.
- 🎉 **Public Holidays** — View regional holidays for **India (`IN`)**, **United States (`US`)**, and **United Kingdom (`GB`)**, or hide them anytime.
- 📚 **`+N more` Day Overflow** — Busy days stay clean with a `+N more` button that opens a full list of that day's events.
- 🌗 **Light & Dark Theme** — Switch themes from the header; automatically respects your system preference and persists locally.
- 📤 **`.ics` Export** — Download all events as a valid RFC 5545 `.ics` file for **Google Calendar** or **Outlook**.
- 💾 **Persistent SQLite Storage** — All events are stored in `calendar.db` so nothing is lost when the server restarts.

---

## 🛠️ Tech Stack

- **Backend:** Python 3 (`http.server.ThreadingHTTPServer`, `sqlite3`) — zero external dependencies
- **Frontend:** Vanilla HTML5, CSS3 (CSS custom properties), ES6+ JavaScript
- **Database:** SQLite (`calendar.db`)

---

## 🚀 Quick Start

1. **Clone the repository:**
   ```bash
   git clone https://github.com/pabitralenka07/My_Calendar.git
   cd My_Calendar
   ```

2. **Start the Python server:**
   ```bash
   python3 server.py
   ```

3. **Open in your browser:**
   ```
   http://127.0.0.1:8000
   ```

> 💡 **Tip:** Press `Ctrl + C` in the terminal to stop the server. Your events remain safely saved in `calendar.db`.

---

## 🔌 API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/events` | List all events (supports `?q=` and `?category=`) |
| `POST` | `/api/events` | Create a new event |
| `PUT` | `/api/events/<id>` | Update an event or its excluded recurring dates |
| `DELETE` | `/api/events/<id>` | Delete an event |
| `GET` | `/api/holidays` | Get public holidays (`?year=2026&country=IN`) |
| `GET` | `/api/export.ics` | Download all events as an `.ics` file |
| `GET` | `/api/health` | Health check |

---

## 🧪 Running Tests

Run the automated Python test suite:

```bash
python3 -m unittest test_server.py -v
```

---

## 📁 Project Structure

```text
.
├── server.py       # Python HTTP server, REST API, SQLite & ICS export
├── index.html      # App layout and modals
├── styles.css      # Light/dark themes and responsive styling
├── app.js          # Calendar grid, recurrence, drag-drop, reminders & search
├── test_server.py  # Automated backend & persistence tests
├── .gitignore      # Ignores calendar.db and Python cache files
└── README.md       # Project documentation
```
