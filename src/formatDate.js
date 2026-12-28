// Every date and time shown in the app is written here, in the device's local time zone.
// The app is in English and Indonesia writes the day first, so dates read "28 Dec 2026, 14:05".

// Fixed three-letter months, because en-GB writes September as "Sept".
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const FORMATTER = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

// Accepts a Firestore Timestamp, a Date, or a millisecond number.
function toDate(value) {
    if (value == null || value === '') {return null;}
    const date = typeof value.toDate === 'function' ? value.toDate() : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

// Builds the text from separate parts, so every browser uses the same separators.
function formatWith(value, fallback, build) {
    const date = toDate(value);
    if (!date) {return fallback;}
    const parts = { month: MONTHS[date.getMonth()] };
    for (const part of FORMATTER.formatToParts(date)) {parts[part.type] = part.value;}
    return build(parts);
}

const dateText = (p) => `${p.day} ${p.month} ${p.year}`;
const timeText = (p) => `${p.hour}:${p.minute}`;

export function formatDate(value, fallback = '—') {return formatWith(value, fallback, dateText);}
export function formatTime(value, fallback = '—') {return formatWith(value, fallback, timeText);}
export function formatDateTime(value, fallback = '—') {return formatWith(value, fallback, (p) => `${dateText(p)}, ${timeText(p)}`);}

// Variants for the header clock and the Sales Insights chart.
export function formatClockDate(value, fallback = '—') {return formatWith(value, fallback, (p) => `${p.weekday}, ${dateText(p)}`);}
export function formatClockTime(value, fallback = '—') {return formatWith(value, fallback, (p) => `${timeText(p)}:${p.second}`);}
export function formatShortDate(value, fallback = '—') {return formatWith(value, fallback, (p) => `${p.day} ${p.month}`);}
export function formatWeekdayDate(value, fallback = '—') {return formatWith(value, fallback, (p) => `${p.weekday.slice(0, 3)}, ${dateText(p)}`);}
