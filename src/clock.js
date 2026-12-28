import { formatClockDate, formatClockTime } from './formatDate';

function tickClock(dateEl, timeEl) {
    const now = new Date();
    dateEl.textContent = formatClockDate(now);
    timeEl.textContent = formatClockTime(now);
}

export function initClock() {
    const dateEl = document.getElementById('clock-date');
    const timeEl = document.getElementById('clock-time');
    if (!dateEl || !timeEl) return;

    tickClock(dateEl, timeEl);               // paint immediately, don't wait 1s
    setInterval(() => tickClock(dateEl, timeEl), 1000);
}
