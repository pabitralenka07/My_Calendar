(() => {
  "use strict";

  const STORAGE_KEYS = {
    EVENTS: "my_calendar_events_v1",
    THEME: "my_calendar_theme_v1",
    INIT: "my_calendar_initialized_v1",
    HOLIDAY_COUNTRY: "my_calendar_holiday_country_v1",
  };

  const MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];

  // Application State
  const state = {
    viewDate: new Date(),
    events: [],
    holidays: [],
    holidayCache: new Map(),
    holidayCountry: localStorage.getItem("my_calendar_holiday_country_v1") || "IN",
    activeCategory: "all",
    searchQuery: "",
    draggedEventId: null,
    draggedOccurrenceDate: null,
    editingOccurrenceDate: null,
    snoozedReminders: new Map(),
  };

  // DOM Elements
  const el = {
    calendarGrid: document.getElementById("calendarGrid"),
    currentMonthLabel: document.getElementById("currentMonthLabel"),
    prevMonthBtn: document.getElementById("prevMonthBtn"),
    nextMonthBtn: document.getElementById("nextMonthBtn"),
    todayBtn: document.getElementById("todayBtn"),
    newEventBtn: document.getElementById("newEventBtn"),
    themeToggleBtn: document.getElementById("themeToggleBtn"),
    themeIcon: document.getElementById("themeIcon"),
    notifyPermBtn: document.getElementById("notifyPermBtn"),
    notifyPermText: document.getElementById("notifyPermText"),
    exportIcsBtn: document.getElementById("exportIcsBtn"),
    upcomingList: document.getElementById("upcomingList"),
    eventCountBadge: document.getElementById("eventCountBadge"),
    categoryFilters: document.getElementById("categoryFilters"),
    searchInput: document.getElementById("searchInput"),
    clearSearchBtn: document.getElementById("clearSearchBtn"),
    holidayCountrySelect: document.getElementById("holidayCountrySelect"),
    upcomingHolidaysList: document.getElementById("upcomingHolidaysList"),
    toastContainer: document.getElementById("toastContainer"),
    // Modal
    eventModal: document.getElementById("eventModal"),
    modalTitle: document.getElementById("modalTitle"),
    closeModalBtn: document.getElementById("closeModalBtn"),
    cancelModalBtn: document.getElementById("cancelModalBtn"),
    eventForm: document.getElementById("eventForm"),
    eventId: document.getElementById("eventId"),
    eventTitle: document.getElementById("eventTitle"),
    eventDate: document.getElementById("eventDate"),
    eventTime: document.getElementById("eventTime"),
    eventCategory: document.getElementById("eventCategory"),
    eventReminder: document.getElementById("eventReminder"),
    eventRepeat: document.getElementById("eventRepeat"),
    eventRepeatEnd: document.getElementById("eventRepeatEnd"),
    repeatEndGroup: document.getElementById("repeatEndGroup"),
    eventNotes: document.getElementById("eventNotes"),
    moveDateGroup: document.getElementById("moveDateGroup"),
    moveToDateInput: document.getElementById("moveToDateInput"),
    moveToDateBtn: document.getElementById("moveToDateBtn"),
    deleteEventBtn: document.getElementById("deleteEventBtn"),
    // Day Events Overflow Modal
    dayEventsModal: document.getElementById("dayEventsModal"),
    dayEventsTitle: document.getElementById("dayEventsTitle"),
    dayEventsList: document.getElementById("dayEventsList"),
    closeDayEventsBtn: document.getElementById("closeDayEventsBtn"),
    dayEventsAddBtn: document.getElementById("dayEventsAddBtn"),
    // Recurring Choice Modal
    recurringChoiceModal: document.getElementById("recurringChoiceModal"),
    recurringChoiceTitle: document.getElementById("recurringChoiceTitle"),
    recurringChoiceMsg: document.getElementById("recurringChoiceMsg"),
    closeRecurringChoiceBtn: document.getElementById("closeRecurringChoiceBtn"),
    choiceThisBtn: document.getElementById("choiceThisBtn"),
    choiceAllBtn: document.getElementById("choiceAllBtn"),
  };

  // ---------- Date Utilities ----------
  function toISODate(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function formatDisplayDate(isoDate) {
    const [y, m, d] = isoDate.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  function formatDisplayTime(timeStr) {
    if (!timeStr) return "";
    const [h, m] = timeStr.split(":").map(Number);
    const period = h >= 12 ? "PM" : "AM";
    const hour12 = h % 12 || 12;
    return `${hour12}:${String(m).padStart(2, "0")} ${period}`;
  }

  function generateId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return `evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  // ---------- Storage & Python API ----------
  const isLocalHost =
    window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
  const API_BASE =
    isLocalHost && window.location.port !== "8000"
      ? `${window.location.protocol}//${window.location.hostname}:8000`
      : "";
  let useBackend = false;

  async function detectBackend() {
    if (!isLocalHost && window.location.protocol !== "http:" && window.location.protocol !== "https:") {
      useBackend = false;
      return;
    }
    // Skip backend probe on static hosts like github.io
    if (!isLocalHost) {
      useBackend = false;
      return;
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      const res = await fetch(`${API_BASE}/api/health`, { signal: controller.signal });
      clearTimeout(timer);
      useBackend = res.ok;
    } catch {
      useBackend = false;
    }
  }

  async function apiRequest(path, options = {}) {
    const res = await fetch(`${API_BASE}${path}`, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Request failed (${res.status})`);
    }
    return res.json();
  }

  async function loadEvents() {
    if (useBackend) {
      try {
        state.events = await apiRequest("/api/events");
        return;
      } catch (err) {
        console.error("Failed to load events from Python API:", err);
        useBackend = false;
      }
    }

    try {
      const raw = localStorage.getItem(STORAGE_KEYS.EVENTS);
      if (raw) {
        state.events = JSON.parse(raw);
        return;
      }
      if (!localStorage.getItem(STORAGE_KEYS.INIT)) {
        const today = new Date();
        const tomorrow = new Date(today);
        tomorrow.setDate(today.getDate() + 1);

        state.events = [
          {
            id: generateId(),
            title: "Morning Planning",
            date: toISODate(today),
            time: "09:30",
            category: "work",
            reminder: "15",
            repeatRule: "none",
            repeatEnd: "",
            excludedDates: [],
            notes: "Review daily priorities and tasks.",
            reminderFired: false,
          },
          {
            id: generateId(),
            title: "Evening Run",
            date: toISODate(tomorrow),
            time: "18:00",
            category: "health",
            reminder: "30",
            repeatRule: "none",
            repeatEnd: "",
            excludedDates: [],
            notes: "5km neighborhood loop.",
            reminderFired: false,
          },
        ];
        localStorage.setItem(STORAGE_KEYS.INIT, "1");
        saveEventsLocal();
      }
    } catch (err) {
      console.error("Failed to load events from localStorage:", err);
      state.events = [];
    }
  }

  function saveEventsLocal() {
    if (useBackend) return;
    try {
      localStorage.setItem(STORAGE_KEYS.EVENTS, JSON.stringify(state.events));
    } catch (err) {
      console.error("Failed to save events to localStorage:", err);
      showToast("Storage Error", "Could not save events locally.");
    }
  }

  // ---------- Theme ----------
  function initTheme() {
    const saved = localStorage.getItem(STORAGE_KEYS.THEME);
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const theme = saved || (prefersDark ? "dark" : "light");
    applyTheme(theme);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    el.themeIcon.textContent = theme === "dark" ? "☀️" : "🌙";
    localStorage.setItem(STORAGE_KEYS.THEME, theme);
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    applyTheme(current === "dark" ? "light" : "dark");
  }

  // ---------- Holidays ----------
  function computeHolidaysLocal(year, country) {
    const code = (country || "IN").toUpperCase();
    if (code === "OFF") return [];

    const nthWeekday = (m, wd, n) => {
      if (n === -1) {
        const last = new Date(year, m, 0);
        const offset = (last.getDay() - wd + 7) % 7;
        return toISODate(new Date(year, m - 1, last.getDate() - offset));
      }
      const first = new Date(year, m - 1, 1);
      const offset = (wd - first.getDay() + 7) % 7;
      return toISODate(new Date(year, m - 1, 1 + offset + (n - 1) * 7));
    };

    // Gregorian Easter Sunday
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const eMonth = Math.floor((h + l - 7 * m + 114) / 31);
    const eDay = ((h + l - 7 * m + 114) % 31) + 1;
    const goodFriday = toISODate(new Date(year, eMonth - 1, eDay - 2));
    const easterMonday = toISODate(new Date(year, eMonth - 1, eDay + 1));

    const indiaVars = {
      2025: [
        ["2025-02-26", "Maha Shivaratri"], ["2025-03-14", "Holi"],
        ["2025-03-31", "Eid-ul-Fitr"], ["2025-08-16", "Janmashtami"],
        ["2025-10-02", "Dussehra"], ["2025-10-20", "Diwali"],
        ["2025-11-05", "Guru Nanak Jayanti"],
      ],
      2026: [
        ["2026-02-15", "Maha Shivaratri"], ["2026-03-04", "Holi"],
        ["2026-03-21", "Eid-ul-Fitr"], ["2026-05-27", "Eid al-Adha"],
        ["2026-09-04", "Janmashtami"], ["2026-10-20", "Dussehra"],
        ["2026-11-08", "Diwali"], ["2026-11-24", "Guru Nanak Jayanti"],
      ],
      2027: [
        ["2027-03-06", "Maha Shivaratri"], ["2027-03-22", "Holi"],
        ["2027-03-10", "Eid-ul-Fitr"], ["2027-08-25", "Janmashtami"],
        ["2027-10-09", "Dussehra"], ["2027-10-29", "Diwali"],
        ["2027-11-14", "Guru Nanak Jayanti"],
      ],
    };

    let items = [];
    if (code === "IN") {
      items = [
        [`${year}-01-01`, "New Year's Day"],
        [`${year}-01-14`, "Makar Sankranti / Pongal"],
        [`${year}-01-26`, "Republic Day"],
        [goodFriday, "Good Friday"],
        [`${year}-04-14`, "Ambedkar Jayanti"],
        [`${year}-05-01`, "Labour Day"],
        [`${year}-08-15`, "Independence Day"],
        [`${year}-10-02`, "Gandhi Jayanti"],
        [`${year}-11-14`, "Children's Day"],
        [`${year}-12-25`, "Christmas Day"],
        ...(indiaVars[year] || []),
      ];
    } else if (code === "US") {
      items = [
        [`${year}-01-01`, "New Year's Day"],
        [nthWeekday(1, 1, 3), "Martin Luther King Jr. Day"],
        [nthWeekday(2, 1, 3), "Presidents' Day"],
        [nthWeekday(5, 1, -1), "Memorial Day"],
        [`${year}-06-19`, "Juneteenth"],
        [`${year}-07-04`, "Independence Day"],
        [nthWeekday(9, 1, 1), "Labor Day"],
        [`${year}-11-11`, "Veterans Day"],
        [nthWeekday(11, 4, 4), "Thanksgiving Day"],
        [`${year}-12-25`, "Christmas Day"],
      ];
    } else if (code === "GB") {
      items = [
        [`${year}-01-01`, "New Year's Day"],
        [goodFriday, "Good Friday"],
        [easterMonday, "Easter Monday"],
        [nthWeekday(5, 1, 1), "Early May Bank Holiday"],
        [nthWeekday(5, 1, -1), "Spring Bank Holiday"],
        [nthWeekday(8, 1, -1), "Summer Bank Holiday"],
        [`${year}-12-25`, "Christmas Day"],
        [`${year}-12-26`, "Boxing Day"],
      ];
    }

    items.sort((x, y) => x[0].localeCompare(y[0]));
    return items.map(([dt, name]) => ({ date: dt, name, country: code }));
  }

  async function loadHolidaysForYear(year) {
    const country = state.holidayCountry;
    if (country === "OFF") {
      state.holidays = [];
      return;
    }

    const cacheKey = `${year}:${country}`;
    if (state.holidayCache.has(cacheKey)) {
      state.holidays = state.holidayCache.get(cacheKey);
      return;
    }

    if (!useBackend) {
      const data = computeHolidaysLocal(year, country);
      state.holidayCache.set(cacheKey, data);
      state.holidays = data;
      return;
    }

    try {
      const data = await apiRequest(`/api/holidays?year=${year}&country=${encodeURIComponent(country)}`);
      state.holidayCache.set(cacheKey, data);
      state.holidays = data;
    } catch (err) {
      console.error("Failed to load holidays:", err);
      state.holidays = computeHolidaysLocal(year, country);
    }
  }

  function renderUpcomingHolidays() {
    if (!el.upcomingHolidaysList) return;
    el.upcomingHolidaysList.innerHTML = "";

    if (state.holidayCountry === "OFF") {
      el.upcomingHolidaysList.innerHTML = '<div class="empty-state">Holidays hidden.</div>';
      return;
    }

    const todayISO = toISODate(new Date());
    const upcoming = state.holidays.filter((h) => h.date >= todayISO).slice(0, 5);

    if (upcoming.length === 0) {
      el.upcomingHolidaysList.innerHTML = '<div class="empty-state">No upcoming holidays this year.</div>';
      return;
    }

    for (const h of upcoming) {
      const item = document.createElement("div");
      item.className = "holiday-upcoming-item";
      item.innerHTML = `<span class="holiday-upcoming-name" title="${h.name}">🎉 ${h.name}</span><span class="holiday-upcoming-date">${formatDisplayDate(h.date)}</span>`;
      el.upcomingHolidaysList.appendChild(item);
    }
  }

  // ---------- Calendar Rendering ----------
  function render() {
    renderCalendarGrid();
    renderUpcomingSidebar();
    renderUpcomingHolidays();
  }

  function getFilteredEvents() {
    const q = state.searchQuery.trim().toLowerCase();
    return state.events.filter((e) => {
      const catMatch = state.activeCategory === "all" || e.category === state.activeCategory;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        (e.title && e.title.toLowerCase().includes(q)) ||
        (e.notes && e.notes.toLowerCase().includes(q))
      );
    });
  }

  function expandEventsInRange(events, startISO, endISO) {
    const expanded = [];
    for (const evt of events) {
      const rule = evt.repeatRule || "none";
      const excluded = new Set(evt.excludedDates || []);
      if (rule === "none") {
        if (evt.date >= startISO && evt.date <= endISO && !excluded.has(evt.date)) {
          expanded.push({ ...evt, occurrenceDate: evt.date, isRecurring: false });
        }
        continue;
      }

      const [sy, sm, sd] = evt.date.split("-").map(Number);
      const limitISO = evt.repeatEnd && evt.repeatEnd < endISO ? evt.repeatEnd : endISO;
      if (evt.date > limitISO) continue;

      let step = 0;
      const maxIterations = 750;
      while (step < maxIterations) {
        let cur;
        if (rule === "daily") {
          cur = new Date(sy, sm - 1, sd + step);
        } else if (rule === "weekly") {
          cur = new Date(sy, sm - 1, sd + step * 7);
        } else {
          // monthly: clamp to last day of target month if original day > month length
          const targetMonth = sm - 1 + step;
          const lastDay = new Date(sy, targetMonth + 1, 0).getDate();
          cur = new Date(sy, targetMonth, Math.min(sd, lastDay));
        }

        const curISO = toISODate(cur);
        if (curISO > limitISO) break;
        if (curISO >= startISO && !excluded.has(curISO)) {
          expanded.push({
            ...evt,
            date: curISO,
            occurrenceDate: curISO,
            masterDate: evt.date,
            isRecurring: true,
          });
        }
        step += 1;
      }
    }
    return expanded;
  }

  function renderCalendarGrid() {
    const year = state.viewDate.getFullYear();
    const month = state.viewDate.getMonth();
    el.currentMonthLabel.textContent = `${MONTH_NAMES[month]} ${year}`;

    const firstDayOfMonth = new Date(year, month, 1);
    const startWeekday = firstDayOfMonth.getDay(); // 0 = Sun
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((startWeekday + daysInMonth) / 7) * 7;

    const gridStartISO = toISODate(new Date(year, month, 1 - startWeekday));
    const gridEndISO = toISODate(new Date(year, month, 1 - startWeekday + totalCells - 1));

    const todayISO = toISODate(new Date());
    const filteredEvents = expandEventsInRange(getFilteredEvents(), gridStartISO, gridEndISO);

    // Group events by date for O(1) cell lookup
    const eventsByDate = new Map();
    for (const evt of filteredEvents) {
      if (!eventsByDate.has(evt.date)) eventsByDate.set(evt.date, []);
      eventsByDate.get(evt.date).push(evt);
    }
    for (const list of eventsByDate.values()) {
      list.sort((a, b) => (a.time || "").localeCompare(b.time || ""));
    }

    // Group holidays by date
    const holidaysByDate = new Map();
    for (const h of state.holidays) {
      if (!holidaysByDate.has(h.date)) holidaysByDate.set(h.date, []);
      holidaysByDate.get(h.date).push(h);
    }

    el.calendarGrid.innerHTML = "";
    const fragment = document.createDocumentFragment();

    for (let i = 0; i < totalCells; i++) {
      const cellDate = new Date(year, month, 1 - startWeekday + i);
      const cellISO = toISODate(cellDate);
      const isOutside = cellDate.getMonth() !== month;
      const isToday = cellISO === todayISO;

      const cell = document.createElement("div");
      cell.className = "day-cell";
      if (isOutside) cell.classList.add("outside-month");
      if (isToday) cell.classList.add("today");
      cell.dataset.date = cellISO;
      cell.setAttribute("role", "gridcell");
      cell.setAttribute("aria-label", cellDate.toDateString());

      // Click empty area of day cell to create event
      cell.addEventListener("click", (e) => {
        if (e.target.closest(".event-pill") || e.target.closest(".more-events-btn")) return;
        openCreateModal(cellISO);
      });

      // Drag-and-drop target handlers
      cell.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        cell.classList.add("drag-over");
      });

      cell.addEventListener("dragleave", () => {
        cell.classList.remove("drag-over");
      });

      cell.addEventListener("drop", (e) => {
        e.preventDefault();
        cell.classList.remove("drag-over");
        const eventId = e.dataTransfer.getData("text/plain") || state.draggedEventId;
        const occDate = state.draggedOccurrenceDate;
        if (eventId) moveEventToDate(eventId, cellISO, occDate);
      });

      const header = document.createElement("div");
      header.className = "day-header";

      const numSpan = document.createElement("span");
      numSpan.className = "day-number";
      numSpan.textContent = cellDate.getDate();

      const addHint = document.createElement("span");
      addHint.className = "day-add-hint";
      addHint.textContent = "+";

      header.appendChild(numSpan);
      header.appendChild(addHint);
      cell.appendChild(header);

      const eventsWrap = document.createElement("div");
      eventsWrap.className = "day-events";

      const dayHolidays = holidaysByDate.get(cellISO) || [];
      for (const h of dayHolidays) {
        const hPill = document.createElement("div");
        hPill.className = "holiday-pill";
        hPill.title = `${h.name} (${h.country} Holiday)`;
        hPill.textContent = `🎉 ${h.name}`;
        eventsWrap.appendChild(hPill);
      }

      const dayEvents = eventsByDate.get(cellISO) || [];
      const maxVisibleEvents = Math.max(1, 3 - dayHolidays.length);
      const visibleEvents = dayEvents.slice(0, maxVisibleEvents);
      for (const evt of visibleEvents) {
        eventsWrap.appendChild(createEventPill(evt));
      }

      if (dayEvents.length > maxVisibleEvents) {
        const remaining = dayEvents.length - maxVisibleEvents;
        const moreBtn = document.createElement("button");
        moreBtn.type = "button";
        moreBtn.className = "more-events-btn";
        moreBtn.textContent = `+${remaining} more`;
        moreBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          openDayEventsModal(cellISO, dayEvents, dayHolidays);
        });
        eventsWrap.appendChild(moreBtn);
      }

      cell.appendChild(eventsWrap);
      fragment.appendChild(cell);
    }

    el.calendarGrid.appendChild(fragment);
  }

  function createEventPill(evt) {
    const pill = document.createElement("div");
    pill.className = `event-pill cat-${evt.category || "work"}`;
    pill.draggable = true;
    pill.dataset.id = evt.id;
    pill.title = `${evt.title}${evt.time ? " • " + formatDisplayTime(evt.time) : ""}`;

    if (evt.time) {
      const timeSpan = document.createElement("span");
      timeSpan.className = "event-pill-time";
      timeSpan.textContent = evt.time;
      pill.appendChild(timeSpan);
    }

    const titleSpan = document.createElement("span");
    titleSpan.className = "event-pill-title";
    titleSpan.textContent = evt.title;
    pill.appendChild(titleSpan);

    if (evt.repeatRule && evt.repeatRule !== "none") {
      const rep = document.createElement("span");
      rep.className = "event-pill-repeat";
      rep.textContent = "🔁";
      rep.title = `Repeats ${evt.repeatRule}`;
      pill.appendChild(rep);
    }

    if (evt.reminder && evt.reminder !== "none") {
      const bell = document.createElement("span");
      bell.className = "event-pill-bell";
      bell.textContent = "🔔";
      bell.title = "Reminder set";
      pill.appendChild(bell);
    }

    pill.addEventListener("click", (e) => {
      e.stopPropagation();
      openEditModal(evt.id, evt.occurrenceDate || evt.date);
    });

    pill.addEventListener("dragstart", (e) => {
      state.draggedEventId = evt.id;
      state.draggedOccurrenceDate = evt.occurrenceDate || evt.date;
      pill.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", evt.id);
    });

    pill.addEventListener("dragend", () => {
      state.draggedEventId = null;
      state.draggedOccurrenceDate = null;
      pill.classList.remove("dragging");
      document.querySelectorAll(".day-cell.drag-over").forEach((c) => c.classList.remove("drag-over"));
    });

    return pill;
  }

  function renderUpcomingSidebar() {
    const today = new Date();
    const todayISO = toISODate(today);
    const horizon = new Date(today);
    horizon.setDate(today.getDate() + 90);
    const horizonISO = toISODate(horizon);

    const upcoming = expandEventsInRange(getFilteredEvents(), todayISO, horizonISO)
      .sort((a, b) => {
        const cmp = a.date.localeCompare(b.date);
        return cmp !== 0 ? cmp : (a.time || "").localeCompare(b.time || "");
      })
      .slice(0, 10);

    el.eventCountBadge.textContent = String(upcoming.length);
    el.upcomingList.innerHTML = "";

    if (upcoming.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "No upcoming events.";
      el.upcomingList.appendChild(empty);
      return;
    }

    for (const evt of upcoming) {
      const item = document.createElement("div");
      item.className = `upcoming-item cat-${evt.category || "work"}`;
      item.addEventListener("click", () => openEditModal(evt.id, evt.occurrenceDate || evt.date));

      const title = document.createElement("div");
      title.className = "upcoming-title";
      title.textContent = evt.title;

      const meta = document.createElement("div");
      meta.className = "upcoming-meta";
      const timeLabel = evt.time ? ` • ${formatDisplayTime(evt.time)}` : "";
      meta.innerHTML = `<span>${formatDisplayDate(evt.date)}${timeLabel}</span><span>${evt.reminder !== "none" ? "🔔" : ""}</span>`;

      item.appendChild(title);
      item.appendChild(meta);
      el.upcomingList.appendChild(item);
    }
  }

  // ---------- Day Overflow Modal ----------
  function openDayEventsModal(dateISO, dayEvents, dayHolidays = []) {
    el.dayEventsTitle.textContent = formatDisplayDate(dateISO);
    el.dayEventsList.innerHTML = "";

    for (const h of dayHolidays) {
      const hPill = document.createElement("div");
      hPill.className = "holiday-pill";
      hPill.textContent = `🎉 ${h.name}`;
      el.dayEventsList.appendChild(hPill);
    }

    for (const evt of dayEvents) {
      const item = document.createElement("div");
      item.className = `upcoming-item cat-${evt.category || "work"}`;
      item.addEventListener("click", () => {
        closeDayEventsModal();
        openEditModal(evt.id, evt.occurrenceDate || evt.date);
      });

      const title = document.createElement("div");
      title.className = "upcoming-title";
      title.textContent = evt.title;

      const meta = document.createElement("div");
      meta.className = "upcoming-meta";
      const timeLabel = evt.time ? formatDisplayTime(evt.time) : "All day";
      const icons = `${evt.repeatRule && evt.repeatRule !== "none" ? "🔁 " : ""}${evt.reminder !== "none" ? "🔔" : ""}`;
      meta.innerHTML = `<span>${timeLabel}</span><span>${icons}</span>`;

      item.appendChild(title);
      item.appendChild(meta);
      el.dayEventsList.appendChild(item);
    }

    el.dayEventsAddBtn.onclick = () => {
      closeDayEventsModal();
      openCreateModal(dateISO);
    };

    el.dayEventsModal.classList.remove("hidden");
  }

  function closeDayEventsModal() {
    el.dayEventsModal.classList.add("hidden");
  }

  // ---------- Recurring Choice Modal ----------
  function askRecurringScope(actionLabel = "Edit") {
    return new Promise((resolve) => {
      el.recurringChoiceTitle.textContent = `${actionLabel} Recurring Event`;
      el.recurringChoiceMsg.textContent = `Apply this ${actionLabel.toLowerCase()} to only this event or all events in the series?`;
      el.recurringChoiceModal.classList.remove("hidden");

      const cleanup = (result) => {
        el.recurringChoiceModal.classList.add("hidden");
        el.choiceThisBtn.removeEventListener("click", onThis);
        el.choiceAllBtn.removeEventListener("click", onAll);
        el.closeRecurringChoiceBtn.removeEventListener("click", onCancel);
        el.recurringChoiceModal.removeEventListener("click", onBackdrop);
        resolve(result);
      };

      const onThis = () => cleanup("this");
      const onAll = () => cleanup("all");
      const onCancel = () => cleanup(null);
      const onBackdrop = (e) => {
        if (e.target === el.recurringChoiceModal) cleanup(null);
      };

      el.choiceThisBtn.addEventListener("click", onThis);
      el.choiceAllBtn.addEventListener("click", onAll);
      el.closeRecurringChoiceBtn.addEventListener("click", onCancel);
      el.recurringChoiceModal.addEventListener("click", onBackdrop);
    });
  }

  async function saveEventUpdate(id, payload) {
    const idx = state.events.findIndex((evt) => evt.id === id);
    if (idx === -1) return null;
    if (useBackend) {
      const saved = await apiRequest(`/api/events/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      state.events[idx] = saved;
      return saved;
    }
    state.events[idx] = { ...state.events[idx], ...payload };
    saveEventsLocal();
    return state.events[idx];
  }

  async function createNewEvent(payload) {
    if (useBackend) {
      const created = await apiRequest("/api/events", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      state.events.push(created);
      return created;
    }
    const created = { id: generateId(), ...payload };
    state.events.push(created);
    saveEventsLocal();
    return created;
  }

  // ---------- Event CRUD & Drag-Drop ----------
  async function moveEventToDate(eventId, newDateISO, occurrenceDate = null) {
    const evt = state.events.find((e) => e.id === eventId);
    const sourceDate = occurrenceDate || (evt ? evt.date : null);
    if (!evt || sourceDate === newDateISO) return;

    const isRecurring = evt.repeatRule && evt.repeatRule !== "none";
    if (isRecurring) {
      const scope = await askRecurringScope("Move");
      if (!scope) return;
      if (scope === "this") {
        const excluded = Array.from(new Set([...(evt.excludedDates || []), sourceDate]));
        await saveEventUpdate(evt.id, { excludedDates: excluded });
        await createNewEvent({
          title: evt.title,
          date: newDateISO,
          time: evt.time || "",
          category: evt.category || "work",
          reminder: evt.reminder || "none",
          notes: evt.notes || "",
          reminderFired: false,
          repeatRule: "none",
          repeatEnd: "",
          excludedDates: [],
        });
        render();
        showToast("Event Moved", `"${evt.title}" moved to ${formatDisplayDate(newDateISO)}.`);
        return;
      }
    }

    const prevDate = evt.date;
    const prevFired = evt.reminderFired;
    evt.date = newDateISO;
    evt.reminderFired = false;
    render();

    try {
      await saveEventUpdate(eventId, { date: newDateISO, reminderFired: false });
      showToast("Event Moved", `"${evt.title}" moved to ${formatDisplayDate(newDateISO)}.`);
    } catch (err) {
      evt.date = prevDate;
      evt.reminderFired = prevFired;
      render();
      showToast("Update Failed", err.message);
    }
  }

  function syncRepeatEndVisibility() {
    if (!el.repeatEndGroup || !el.eventRepeat) return;
    const isNone = el.eventRepeat.value === "none";
    el.eventRepeatEnd.disabled = isNone;
    if (isNone) el.eventRepeatEnd.value = "";
  }

  function openCreateModal(defaultDateISO = toISODate(new Date())) {
    state.editingOccurrenceDate = null;
    el.modalTitle.textContent = "New Event";
    el.eventId.value = "";
    el.eventTitle.value = "";
    el.eventDate.value = defaultDateISO;
    el.eventTime.value = "09:00";
    el.eventCategory.value = "work";
    el.eventReminder.value = "15";
    el.eventRepeat.value = "none";
    el.eventRepeatEnd.value = "";
    syncRepeatEndVisibility();
    el.eventNotes.value = "";
    if (el.moveDateGroup) el.moveDateGroup.classList.add("hidden");
    el.deleteEventBtn.classList.add("hidden");

    el.eventModal.classList.remove("hidden");
    setTimeout(() => el.eventTitle.focus(), 30);
  }

  function openEditModal(eventId, occurrenceDate = null) {
    const evt = state.events.find((e) => e.id === eventId);
    if (!evt) return;

    state.editingOccurrenceDate = occurrenceDate || evt.date;
    el.modalTitle.textContent = "Edit Event";
    el.eventId.value = evt.id;
    el.eventTitle.value = evt.title;
    el.eventDate.value = state.editingOccurrenceDate;
    el.eventTime.value = evt.time || "";
    el.eventCategory.value = evt.category || "work";
    el.eventReminder.value = evt.reminder || "none";
    el.eventRepeat.value = evt.repeatRule || "none";
    el.eventRepeatEnd.value = evt.repeatEnd || "";
    syncRepeatEndVisibility();
    el.eventNotes.value = evt.notes || "";
    if (el.moveDateGroup && el.moveToDateInput) {
      el.moveDateGroup.classList.remove("hidden");
      el.moveToDateInput.value = state.editingOccurrenceDate;
    }
    el.deleteEventBtn.classList.remove("hidden");

    el.eventModal.classList.remove("hidden");
    setTimeout(() => el.eventTitle.focus(), 30);
  }

  function closeModal() {
    el.eventModal.classList.add("hidden");
  }

  async function handleFormSubmit(e) {
    e.preventDefault();
    const title = el.eventTitle.value.trim();
    const date = el.eventDate.value;
    if (!title || !date) return;

    const id = el.eventId.value;
    const payload = {
      title,
      date,
      time: el.eventTime.value || "",
      category: el.eventCategory.value,
      reminder: el.eventReminder.value,
      repeatRule: el.eventRepeat.value,
      repeatEnd: el.eventRepeat.value === "none" ? "" : el.eventRepeatEnd.value,
      notes: el.eventNotes.value.trim(),
      reminderFired: false,
    };

    try {
      if (id) {
        const existing = state.events.find((evt) => evt.id === id);
        if (existing) {
          const wasRecurring = existing.repeatRule && existing.repeatRule !== "none";
          if (wasRecurring) {
            const scope = await askRecurringScope("Edit");
            if (!scope) return;
            if (scope === "this") {
              const occDate = state.editingOccurrenceDate || existing.date;
              const excluded = Array.from(new Set([...(existing.excludedDates || []), occDate]));
              await saveEventUpdate(id, { excludedDates: excluded });
              await createNewEvent({
                ...payload,
                repeatRule: "none",
                repeatEnd: "",
                excludedDates: [],
              });
              showToast("Event Updated", `"${title}" updated for ${formatDisplayDate(date)}.`);
            } else {
              // Keep master start date if user didn't change occurrence date
              const masterDate =
                date === state.editingOccurrenceDate ? existing.date : date;
              await saveEventUpdate(id, { ...payload, date: masterDate });
              showToast("Series Updated", `"${title}" updated for all events.`);
            }
          } else {
            await saveEventUpdate(id, payload);
            showToast("Event Updated", `"${title}" has been saved.`);
          }
        }
      } else {
        await createNewEvent({ ...payload, excludedDates: [] });
        showToast("Event Created", `"${title}" added to ${formatDisplayDate(date)}.`);
      }

      closeModal();
      render();
      checkReminders();
    } catch (err) {
      showToast("Save Failed", err.message);
    }
  }

  async function handleDeleteEvent() {
    const id = el.eventId.value;
    if (!id) return;

    const evt = state.events.find((e) => e.id === id);
    if (!evt) return;

    try {
      const isRecurring = evt.repeatRule && evt.repeatRule !== "none";
      if (isRecurring) {
        const scope = await askRecurringScope("Delete");
        if (!scope) return;
        if (scope === "this") {
          const occDate = state.editingOccurrenceDate || evt.date;
          const excluded = Array.from(new Set([...(evt.excludedDates || []), occDate]));
          await saveEventUpdate(id, { excludedDates: excluded });
          closeModal();
          render();
          showToast("Occurrence Deleted", `Removed "${evt.title}" on ${formatDisplayDate(occDate)}.`);
          return;
        }
      }

      if (useBackend) {
        await apiRequest(`/api/events/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
      }
      state.events = state.events.filter((e) => e.id !== id);
      saveEventsLocal();
      closeModal();
      render();
      showToast("Event Deleted", `"${evt.title}" was removed.`);
    } catch (err) {
      showToast("Delete Failed", err.message);
    }
  }

  // ---------- Reminders & Notifications ----------
  function updateNotifyButton() {
    if (!("Notification" in window)) {
      el.notifyPermBtn.classList.add("hidden");
      return;
    }
    if (Notification.permission === "granted") {
      el.notifyPermText.textContent = "Alerts On";
      el.notifyPermBtn.disabled = true;
    } else if (Notification.permission === "denied") {
      el.notifyPermText.textContent = "Alerts Blocked";
    } else {
      el.notifyPermText.textContent = "Enable Alerts";
    }
  }

  async function requestNotificationPermission() {
    if (!("Notification" in window)) return;
    const result = await Notification.requestPermission();
    updateNotifyButton();
    if (result === "granted") {
      showToast("Notifications Enabled", "You will receive desktop alerts for reminders.");
    }
  }

  function playReminderChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.45);
    } catch {
      // Ignore audio autoplay restrictions
    }
  }

  function triggerReminderAlert(evt, timeStr) {
    const when = formatDisplayTime(timeStr);
    showToast(
      "Reminder: " + evt.title,
      `Scheduled for ${formatDisplayDate(evt.date)} at ${when}`,
      true,
      () => {
        state.snoozedReminders.set(evt.id, Date.now() + 10 * 60 * 1000);
        showToast("Snoozed", `"${evt.title}" will remind you again in 10 minutes.`);
      }
    );
    playReminderChime();

    if ("Notification" in window && Notification.permission === "granted") {
      new Notification(`Reminder: ${evt.title}`, {
        body: `${formatDisplayDate(evt.date)} at ${when}`,
      });
    }
  }

  function checkReminders() {
    const now = Date.now();
    let updated = false;

    for (const evt of state.events) {
      const timeStr = evt.time || "09:00";

      // Check snoozed reminder first
      const snoozeUntil = state.snoozedReminders.get(evt.id);
      if (snoozeUntil && now >= snoozeUntil) {
        state.snoozedReminders.delete(evt.id);
        triggerReminderAlert(evt, timeStr);
        continue;
      }

      if (!evt.reminder || evt.reminder === "none" || evt.reminderFired) continue;

      const [y, m, d] = evt.date.split("-").map(Number);
      const [hh, mm] = timeStr.split(":").map(Number);
      const eventMs = new Date(y, m - 1, d, hh, mm, 0).getTime();
      const offsetMs = Number(evt.reminder) * 60 * 1000;
      const triggerMs = eventMs - offsetMs;

      // Fire if we are past triggerMs and within 24 hours of event start
      if (now >= triggerMs && now <= eventMs + 24 * 60 * 60 * 1000) {
        evt.reminderFired = true;
        updated = true;
        triggerReminderAlert(evt, timeStr);
      }
    }

    if (updated) {
      saveEventsLocal();
      if (useBackend) {
        for (const evt of state.events) {
          if (evt.reminderFired) {
            apiRequest(`/api/events/${encodeURIComponent(evt.id)}`, {
              method: "PUT",
              body: JSON.stringify({ reminderFired: true }),
            }).catch(() => {});
          }
        }
      }
    }
  }

  // ---------- Toast UI ----------
  function showToast(title, message, isReminder = false, onSnooze = null) {
    const toast = document.createElement("div");
    toast.className = `toast${isReminder ? " toast-reminder" : ""}`;

    const body = document.createElement("div");
    body.className = "toast-body";

    const titleEl = document.createElement("div");
    titleEl.className = "toast-title";
    titleEl.textContent = title;

    const msgEl = document.createElement("div");
    msgEl.textContent = message;

    body.appendChild(titleEl);
    body.appendChild(msgEl);

    if (typeof onSnooze === "function") {
      const actions = document.createElement("div");
      actions.className = "toast-actions";
      const snoozeBtn = document.createElement("button");
      snoozeBtn.type = "button";
      snoozeBtn.className = "toast-snooze-btn";
      snoozeBtn.textContent = "Snooze 10 min";
      snoozeBtn.addEventListener("click", () => {
        toast.remove();
        onSnooze();
      });
      actions.appendChild(snoozeBtn);
      body.appendChild(actions);
    }

    const closeBtn = document.createElement("button");
    closeBtn.className = "toast-close";
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Dismiss");
    closeBtn.innerHTML = "&times;";
    closeBtn.addEventListener("click", () => toast.remove());

    toast.appendChild(body);
    toast.appendChild(closeBtn);
    el.toastContainer.appendChild(toast);

    setTimeout(() => {
      if (toast.parentNode) toast.remove();
    }, isReminder ? 9000 : 4000);
  }

  // ---------- Event Listeners & Init ----------
  function bindEvents() {
    el.prevMonthBtn.addEventListener("click", async () => {
      state.viewDate = new Date(state.viewDate.getFullYear(), state.viewDate.getMonth() - 1, 1);
      await loadHolidaysForYear(state.viewDate.getFullYear());
      render();
    });

    el.nextMonthBtn.addEventListener("click", async () => {
      state.viewDate = new Date(state.viewDate.getFullYear(), state.viewDate.getMonth() + 1, 1);
      await loadHolidaysForYear(state.viewDate.getFullYear());
      render();
    });

    el.todayBtn.addEventListener("click", async () => {
      state.viewDate = new Date();
      await loadHolidaysForYear(state.viewDate.getFullYear());
      render();
    });

    if (el.holidayCountrySelect) {
      el.holidayCountrySelect.value = state.holidayCountry;
      el.holidayCountrySelect.addEventListener("change", async (e) => {
        state.holidayCountry = e.target.value;
        localStorage.setItem(STORAGE_KEYS.HOLIDAY_COUNTRY, state.holidayCountry);
        await loadHolidaysForYear(state.viewDate.getFullYear());
        render();
      });
    }

    el.newEventBtn.addEventListener("click", () => openCreateModal());
    el.themeToggleBtn.addEventListener("click", toggleTheme);
    el.notifyPermBtn.addEventListener("click", requestNotificationPermission);
  function escapeIcsText(str) {
    return String(str || "")
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\r?\n/g, "\\n");
  }

  function exportIcsLocal() {
    const nowStamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//My Calendar//Static Calendar App//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
    ];
    for (const evt of state.events) {
      const d = evt.date.replace(/-/g, "");
      const t = (evt.time || "").trim();
      lines.push("BEGIN:VEVENT");
      lines.push(`UID:${evt.id}@my-calendar.local`);
      lines.push(`DTSTAMP:${nowStamp}`);
      if (t && t.includes(":")) {
        const [hh, mm] = t.split(":");
        const endH = String((Number(hh) + 1) % 24).padStart(2, "0");
        lines.push(`DTSTART:${d}T${hh.padStart(2, "0")}${mm.padStart(2, "0")}00`);
        lines.push(`DTEND:${d}T${endH}${mm.padStart(2, "0")}00`);
      } else {
        lines.push(`DTSTART;VALUE=DATE:${d}`);
      }
      lines.push(`SUMMARY:${escapeIcsText(evt.title)}`);
      if (evt.notes) lines.push(`DESCRIPTION:${escapeIcsText(evt.notes)}`);
      const rep = (evt.repeatRule || "none").toUpperCase();
      if (rep === "DAILY" || rep === "WEEKLY" || rep === "MONTHLY") {
        let rrule = `RRULE:FREQ=${rep}`;
        if (evt.repeatEnd) rrule += `;UNTIL=${evt.repeatEnd.replace(/-/g, "")}T235959Z`;
        lines.push(rrule);
      }
      lines.push("END:VEVENT");
    }
    lines.push("END:VCALENDAR");
    const blob = new Blob([lines.join("\r\n") + "\r\n"], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "my-calendar.ics";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

    if (el.exportIcsBtn) {
      el.exportIcsBtn.addEventListener("click", () => {
        if (useBackend) {
          const link = document.createElement("a");
          link.href = `${API_BASE}/api/export.ics`;
          link.download = "my-calendar.ics";
          document.body.appendChild(link);
          link.click();
          link.remove();
        } else {
          exportIcsLocal();
        }
        showToast("Exporting Calendar", "Downloading my-calendar.ics...");
      });
    }

    el.closeModalBtn.addEventListener("click", closeModal);
    el.cancelModalBtn.addEventListener("click", closeModal);
    el.eventModal.addEventListener("click", (e) => {
      if (e.target === el.eventModal) closeModal();
    });

    el.eventForm.addEventListener("submit", handleFormSubmit);
    el.deleteEventBtn.addEventListener("click", handleDeleteEvent);
    if (el.moveToDateBtn) {
      el.moveToDateBtn.addEventListener("click", async () => {
        const id = el.eventId.value;
        const targetDate = el.moveToDateInput.value;
        if (!id || !targetDate) return;
        closeModal();
        await moveEventToDate(id, targetDate, state.editingOccurrenceDate);
      });
    }
    if (el.eventRepeat) {
      el.eventRepeat.addEventListener("change", syncRepeatEndVisibility);
    }

    if (el.searchInput) {
      el.searchInput.addEventListener("input", (e) => {
        state.searchQuery = e.target.value;
        el.clearSearchBtn.classList.toggle("hidden", !state.searchQuery);
        render();
      });
    }

    if (el.clearSearchBtn) {
      el.clearSearchBtn.addEventListener("click", () => {
        state.searchQuery = "";
        el.searchInput.value = "";
        el.clearSearchBtn.classList.add("hidden");
        render();
        el.searchInput.focus();
      });
    }

    el.categoryFilters.addEventListener("click", (e) => {
      const chip = e.target.closest(".filter-chip");
      if (!chip) return;
      state.activeCategory = chip.dataset.category;
      el.categoryFilters.querySelectorAll(".filter-chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      render();
    });

    if (el.closeDayEventsBtn) {
      el.closeDayEventsBtn.addEventListener("click", closeDayEventsModal);
      el.dayEventsModal.addEventListener("click", (e) => {
        if (e.target === el.dayEventsModal) closeDayEventsModal();
      });
    }

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!el.eventModal.classList.contains("hidden")) closeModal();
        if (el.dayEventsModal && !el.dayEventsModal.classList.contains("hidden")) closeDayEventsModal();
      }
    });
  }

  async function init() {
    initTheme();
    await detectBackend();
    await loadEvents();
    await loadHolidaysForYear(state.viewDate.getFullYear());
    bindEvents();
    updateNotifyButton();
    render();
    checkReminders();
    setInterval(checkReminders, 10000);
  }

  init();
})();
