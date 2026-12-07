(() => {
  "use strict";

  const MS_PER_DAY = 86_400_000;
  const TARGET_ISO = "2027-04-30";
  const STORAGE_KEY = "apr30_2027_holidays_v2";

  const DEFAULT_HOLIDAYS = [
    { date: "2026-12-25", name: "Christmas" },
    { date: "2027-01-02", name: "Mannam Jayanthi" },
    { date: "2027-01-26", name: "Republic Day" },
    { date: "2027-03-06", name: "Maha Sivarathri" },
    { date: "2027-03-10", name: "Id-ul-Fitr (Ramzan)" },
    { date: "2027-03-25", name: "Maundy Thursday" },
    { date: "2027-03-26", name: "Good Friday" },
    { date: "2027-04-14", name: "Dr. B.R. Ambedkar Jayanthi" },
    { date: "2027-04-15", name: "Vishu" },
  ];

  // --- Date helpers (pure UTC calendar math to avoid DST off-by-one bugs) ---
  function parseIsoToUtcMs(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  }

  function utcMsToIso(utcMs) {
    const d = new Date(utcMs);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function getLocalTodayIso() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function formatDisplayDate(iso) {
    const utcMs = parseIsoToUtcMs(iso);
    return new Date(utcMs).toLocaleDateString("en-GB", {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      year: "numeric",
      weekday: "short",
    });
  }

  // --- Working days calculation ---
  // Counts calendar days in (startIso, endIso] — i.e. exclusive of startIso, inclusive of endIso.
  // Excludes:
  //   1. All Sundays (dayOfWeek === 0)
  //   2. 2nd & 4th Saturdays (dayOfWeek === 6 and nth occurrence in month is 2 or 4)
  //   3. Holidays on remaining weekdays/1st,3rd,5th Saturdays (no double-counting)
  function calculateRangeStats(startIso, endIso, holidayMap) {
    const startMs = parseIsoToUtcMs(startIso);
    const endMs = parseIsoToUtcMs(endIso);

    if (endMs <= startMs) {
      return {
        totalDays: 0,
        workingDays: 0,
        excludedSundays: 0,
        excludedSaturdays: 0,
        excludedHolidays: 0,
      };
    }

    const totalDays = Math.round((endMs - startMs) / MS_PER_DAY);
    let workingDays = 0;
    let excludedSundays = 0;
    let excludedSaturdays = 0;
    let excludedHolidays = 0;

    for (let cursor = startMs + MS_PER_DAY; cursor <= endMs; cursor += MS_PER_DAY) {
      const dateObj = new Date(cursor);
      const dayOfWeek = dateObj.getUTCDay();
      const dayOfMonth = dateObj.getUTCDate();
      const iso = utcMsToIso(cursor);

      if (dayOfWeek === 0) {
        excludedSundays += 1;
        continue;
      }

      if (dayOfWeek === 6) {
        const nthSaturday = Math.ceil(dayOfMonth / 7);
        if (nthSaturday === 2 || nthSaturday === 4) {
          excludedSaturdays += 1;
          continue;
        }
      }

      if (holidayMap.has(iso)) {
        excludedHolidays += 1;
        continue;
      }

      workingDays += 1;
    }

    return {
      totalDays,
      workingDays,
      excludedSundays,
      excludedSaturdays,
      excludedHolidays,
    };
  }

  // --- State & storage ---
  function loadHolidays() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (h) => h && typeof h.date === "string" && typeof h.name === "string"
          );
        }
      }
    } catch {
      // Fallback to defaults if storage is unavailable
    }
    return DEFAULT_HOLIDAYS.map((h) => ({ ...h }));
  }

  function saveHolidays(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {
      // Ignore storage errors
    }
  }

  let holidays = loadHolidays();
  let referenceIso = getLocalTodayIso();

  // --- DOM Elements ---
  const todayLabelEl = document.getElementById("today-label");
  const headerSubtitleEl = document.getElementById("header-subtitle");
  const statusPillEl = document.getElementById("status-pill");
  const part1DescEl = document.getElementById("part1-desc");
  const totalDaysValueEl = document.getElementById("total-days-value");
  const totalDaysUnitEl = document.getElementById("total-days-unit");
  const rangeStartLabelEl = document.getElementById("range-start-label");
  const rangeEndLabelEl = document.getElementById("range-end-label");
  const elapsedBannerEl = document.getElementById("elapsed-banner");
  const elapsedBannerTextEl = document.getElementById("elapsed-banner-text");

  const workingDaysValueEl = document.getElementById("working-days-value");
  const workingDaysUnitEl = document.getElementById("working-days-unit");
  const excludedSundaysEl = document.getElementById("excluded-sundays");
  const excludedSaturdaysEl = document.getElementById("excluded-saturdays");
  const excludedHolidaysEl = document.getElementById("excluded-holidays");

  const toggleHolidaysBtn = document.getElementById("toggle-holidays-btn");
  const holidayCountBadgeEl = document.getElementById("holiday-count-badge");
  const holidaysPanelEl = document.getElementById("holidays-panel");
  const addHolidayForm = document.getElementById("add-holiday-form");
  const holidayDateInput = document.getElementById("holiday-date-input");
  const holidayNameInput = document.getElementById("holiday-name-input");
  const holidayListEl = document.getElementById("holiday-list");
  const resetHolidaysBtn = document.getElementById("reset-holidays-btn");
  const referenceDateInput = document.getElementById("reference-date-input");
  const resetTodayBtn = document.getElementById("reset-today-btn");
  const celebrateBtn = document.getElementById("celebrate-btn");

  function buildHolidayMap() {
    const map = new Map();
    for (const h of holidays) {
      map.set(h.date, h.name);
    }
    return map;
  }

  function renderDashboard() {
    const holidayMap = buildHolidayMap();
    const refMs = parseIsoToUtcMs(referenceIso);
    const targetMs = parseIsoToUtcMs(TARGET_ISO);

    todayLabelEl.textContent = formatDisplayDate(referenceIso);
    referenceDateInput.value = referenceIso;
    holidayCountBadgeEl.textContent = String(holidays.length);

    if (refMs <= targetMs) {
      const stats = calculateRangeStats(referenceIso, TARGET_ISO, holidayMap);

      totalDaysValueEl.textContent = String(stats.totalDays);
      totalDaysUnitEl.textContent = stats.totalDays === 1 ? "day" : "days";
      workingDaysValueEl.textContent = String(stats.workingDays);
      workingDaysUnitEl.textContent =
        stats.workingDays === 1 ? "working day" : "working days";

      excludedSundaysEl.textContent = String(stats.excludedSundays);
      excludedSaturdaysEl.textContent = String(stats.excludedSaturdays);
      excludedHolidaysEl.textContent = String(stats.excludedHolidays);

      rangeStartLabelEl.textContent = formatDisplayDate(referenceIso);
      rangeEndLabelEl.textContent = formatDisplayDate(TARGET_ISO);

      elapsedBannerEl.hidden = true;
      part1DescEl.textContent = "Calendar days remaining until 30th April 2027";
      headerSubtitleEl.textContent =
        "Tracking calendar days and net working days between today and 30 April 2027.";

      if (refMs === targetMs) {
        statusPillEl.textContent = "Target Day!";
        statusPillEl.classList.add("completed");
      } else {
        statusPillEl.textContent = "Counting Down";
        statusPillEl.classList.remove("completed");
      }
    } else {
      // Target date (30 April 2027) is in the past relative to referenceIso
      const elapsedStats = calculateRangeStats(TARGET_ISO, referenceIso, holidayMap);

      totalDaysValueEl.textContent = "0";
      totalDaysUnitEl.textContent = "days";
      workingDaysValueEl.textContent = "0";
      workingDaysUnitEl.textContent = "working days";

      excludedSundaysEl.textContent = "0";
      excludedSaturdaysEl.textContent = "0";
      excludedHolidaysEl.textContent = "0";

      rangeStartLabelEl.textContent = formatDisplayDate(TARGET_ISO);
      rangeEndLabelEl.textContent = formatDisplayDate(referenceIso);

      statusPillEl.textContent = "Target Passed";
      statusPillEl.classList.add("completed");
      part1DescEl.textContent =
        "0 days remaining — 30th April 2027 has already arrived";
      headerSubtitleEl.textContent =
        "30 April 2027 has passed. Showing 0 remaining days along with elapsed totals since 30 April 2027.";

      elapsedBannerEl.hidden = false;
      elapsedBannerTextEl.textContent = `Elapsed from 30 Apr 2027 to today: ${elapsedStats.totalDays} calendar days (${elapsedStats.workingDays} working days; excluded ${elapsedStats.excludedSundays} Sundays, ${elapsedStats.excludedSaturdays} 2nd/4th Sat, ${elapsedStats.excludedHolidays} holidays).`;
    }

    renderHolidayList();
  }

  function renderHolidayList() {
    const sorted = [...holidays].sort((a, b) => a.date.localeCompare(b.date));
    const minIso = referenceIso <= TARGET_ISO ? referenceIso : TARGET_ISO;
    const maxIso = referenceIso <= TARGET_ISO ? TARGET_ISO : referenceIso;

    holidayListEl.innerHTML = "";

    if (sorted.length === 0) {
      const empty = document.createElement("li");
      empty.className = "holiday-chip";
      empty.textContent = "No holidays configured.";
      holidayListEl.appendChild(empty);
      return;
    }

    for (const item of sorted) {
      const li = document.createElement("li");
      const inRange = item.date > minIso && item.date <= maxIso;
      li.className = inRange ? "holiday-chip" : "holiday-chip out-of-range";

      const info = document.createElement("div");
      info.className = "holiday-chip-info";

      const nameSpan = document.createElement("span");
      nameSpan.className = "holiday-chip-name";
      nameSpan.textContent = item.name;
      nameSpan.title = item.name;

      const dateSpan = document.createElement("span");
      dateSpan.className = "holiday-chip-date";
      dateSpan.textContent = formatDisplayDate(item.date);

      info.append(nameSpan, dateSpan);

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "holiday-remove-btn";
      removeBtn.setAttribute("aria-label", `Remove ${item.name}`);
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", () => {
        holidays = holidays.filter((h) => h.date !== item.date);
        saveHolidays(holidays);
        renderDashboard();
      });

      li.append(info, removeBtn);
      holidayListEl.appendChild(li);
    }
  }

  // --- Event Listeners ---
  toggleHolidaysBtn.addEventListener("click", () => {
    const willOpen = holidaysPanelEl.hidden;
    holidaysPanelEl.hidden = !willOpen;
    toggleHolidaysBtn.setAttribute("aria-expanded", String(willOpen));
  });

  addHolidayForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const date = holidayDateInput.value;
    const name = holidayNameInput.value.trim();
    if (!date || !name) return;

    const existingIdx = holidays.findIndex((h) => h.date === date);
    if (existingIdx >= 0) {
      holidays[existingIdx] = { date, name };
    } else {
      holidays.push({ date, name });
    }

    saveHolidays(holidays);
    holidayNameInput.value = "";
    renderDashboard();
  });

  resetHolidaysBtn.addEventListener("click", () => {
    holidays = DEFAULT_HOLIDAYS.map((h) => ({ ...h }));
    saveHolidays(holidays);
    renderDashboard();
  });

  referenceDateInput.addEventListener("change", () => {
    if (referenceDateInput.value) {
      referenceIso = referenceDateInput.value;
      renderDashboard();
    }
  });

  resetTodayBtn.addEventListener("click", () => {
    referenceIso = getLocalTodayIso();
    renderDashboard();
  });

  // =========================================================
  // Fireworks Canvas Engine
  // =========================================================
  const canvas = document.getElementById("fireworks-canvas");
  const ctx = canvas.getContext("2d");

  let viewWidth = window.innerWidth;
  let viewHeight = window.innerHeight;
  let rockets = [];
  let particles = [];
  let animFrameId = null;

  const PALETTES = [
    ["#ff4d6d", "#ff758f", "#ffd166"],
    ["#38bdf8", "#818cf8", "#e0f2fe"],
    ["#34d399", "#a7f3d0", "#fde047"],
    ["#f472b6", "#c084fc", "#f9a8d4"],
    ["#fbbf24", "#fb923c", "#fef08a"],
  ];

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewWidth = window.innerWidth;
    viewHeight = window.innerHeight;
    canvas.width = Math.floor(viewWidth * dpr);
    canvas.height = Math.floor(viewHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  window.addEventListener("resize", resizeCanvas);
  resizeCanvas();

  function randomRange(min, max) {
    return min + Math.random() * (max - min);
  }

  function createBurst(x, y) {
    const palette = PALETTES[Math.floor(Math.random() * PALETTES.length)];
    const style = Math.random();
    const count = style < 0.3 ? 72 : 95;

    for (let i = 0; i < count; i += 1) {
      let angle;
      let speed;

      if (style < 0.25) {
        // Crisp ring burst
        angle = (Math.PI * 2 * i) / count + randomRange(-0.04, 0.04);
        speed = randomRange(4.2, 5.2);
      } else {
        // Full peony / chrysanthemum burst
        angle = Math.random() * Math.PI * 2;
        speed = randomRange(1.4, 7.2);
      }

      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        alpha: 1,
        decay: randomRange(0.011, 0.022),
        gravity: 0.075,
        drag: 0.975,
        size: randomRange(1.8, 3.4),
        color: palette[Math.floor(Math.random() * palette.length)],
        twinkle: Math.random() < 0.35,
      });
    }
  }

  function launchRocket(startX, targetY) {
    const x = startX ?? randomRange(viewWidth * 0.14, viewWidth * 0.86);
    const destY = targetY ?? randomRange(viewHeight * 0.14, viewHeight * 0.45);
    const startY = viewHeight + 10;
    const distance = startY - destY;
    const speed = Math.sqrt(2 * 0.14 * distance) * randomRange(0.98, 1.04);

    rockets.push({
      x,
      y: startY,
      vx: randomRange(-1.2, 1.2),
      vy: -speed,
      targetY: destY,
      color: PALETTES[Math.floor(Math.random() * PALETTES.length)][0],
      trail: [],
    });
  }

  function animateFireworks() {
    ctx.clearRect(0, 0, viewWidth, viewHeight);
    ctx.globalCompositeOperation = "lighter";

    // Update rockets
    for (let i = rockets.length - 1; i >= 0; i -= 1) {
      const r = rockets[i];
      r.trail.push({ x: r.x, y: r.y });
      if (r.trail.length > 7) r.trail.shift();

      r.x += r.vx;
      r.y += r.vy;
      r.vy += 0.14;

      // Draw rocket trail
      for (let t = 0; t < r.trail.length; t += 1) {
        const pt = r.trail[t];
        const ratio = (t + 1) / r.trail.length;
        ctx.globalAlpha = ratio * 0.75;
        ctx.fillStyle = r.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 2.2 * ratio, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw rocket head
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(r.x, r.y, 2.6, 0, Math.PI * 2);
      ctx.fill();

      if (r.vy >= 0 || r.y <= r.targetY) {
        createBurst(r.x, r.y);
        rockets.splice(i, 1);
      }
    }

    // Update burst particles
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.vx *= p.drag;
      p.vy *= p.drag;
      p.vy += p.gravity;
      p.x += p.vx;
      p.y += p.vy;
      p.alpha -= p.decay;

      if (p.alpha <= 0) {
        particles.splice(i, 1);
        continue;
      }

      const flicker = p.twinkle && Math.random() < 0.25 ? 0.35 : 1;
      ctx.globalAlpha = Math.max(0, p.alpha * flicker);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";

    if (rockets.length > 0 || particles.length > 0) {
      animFrameId = requestAnimationFrame(animateFireworks);
    } else {
      ctx.clearRect(0, 0, viewWidth, viewHeight);
      animFrameId = null;
    }
  }

  function ensureAnimationLoop() {
    if (animFrameId === null) {
      animFrameId = requestAnimationFrame(animateFireworks);
    }
  }

  function triggerCelebration() {
    // Immediate upper-screen bursts so celebration feels instant
    createBurst(randomRange(viewWidth * 0.25, viewWidth * 0.45), randomRange(viewHeight * 0.2, viewHeight * 0.35));
    createBurst(randomRange(viewWidth * 0.55, viewWidth * 0.78), randomRange(viewHeight * 0.18, viewHeight * 0.35));

    // Staggered rocket salvo across the screen
    const salvoCount = 7;
    for (let i = 0; i < salvoCount; i += 1) {
      window.setTimeout(() => {
        launchRocket();
        ensureAnimationLoop();
      }, i * 190);
    }

    ensureAnimationLoop();
  }

  celebrateBtn.addEventListener("click", triggerCelebration);

  // Initial render
  renderDashboard();
})();
