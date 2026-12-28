import { describe, it, expect } from 'vitest';
import { formatDate, formatTime, formatDateTime, formatClockDate, formatClockTime, formatShortDate, formatWeekdayDate } from './formatDate';

const sample = new Date(2026, 11, 28, 14, 5, 9);
const allFormatters = [formatDate, formatTime, formatDateTime, formatClockDate, formatClockTime, formatShortDate, formatWeekdayDate];

describe('formatDate', () => {
    it('writes the standard date, time and date-time', () => {
        expect(formatDate(sample)).toBe('28 Dec 2026');
        expect(formatTime(sample)).toBe('14:05');
        expect(formatDateTime(sample)).toBe('28 Dec 2026, 14:05');
    });

    it('writes the clock and chart variants', () => {
        expect(formatClockDate(sample)).toBe('Monday, 28 Dec 2026');
        expect(formatClockTime(sample)).toBe('14:05:09');
        expect(formatShortDate(sample)).toBe('28 Dec');
        expect(formatWeekdayDate(sample)).toBe('Mon, 28 Dec 2026');
    });

    it('writes September as Sep and does not pad the day', () => {
        const september = new Date(2026, 8, 1);
        expect(formatDate(september)).toBe('1 Sep 2026');
        expect(formatShortDate(september)).toBe('1 Sep');
        expect(formatWeekdayDate(september)).toBe('Tue, 1 Sep 2026');
        expect(formatClockDate(september)).toBe('Tuesday, 1 Sep 2026');
    });

    it('uses a 24-hour clock with padded hours and minutes', () => {
        expect(formatTime(new Date(2026, 0, 1, 0, 0))).toBe('00:00');
        expect(formatTime(new Date(2026, 0, 1, 9, 7))).toBe('09:07');
        expect(formatTime(new Date(2026, 0, 1, 23, 59))).toBe('23:59');
        expect(formatClockTime(new Date(2026, 0, 1, 0, 0, 0))).toBe('00:00:00');
    });

    it('accepts Firestore timestamps and millisecond numbers', () => {
        expect(formatDateTime({ toDate: () => sample })).toBe('28 Dec 2026, 14:05');
        expect(formatDateTime(sample.getTime())).toBe('28 Dec 2026, 14:05');
    });

    it('returns the fallback for missing or invalid values', () => {
        for (const format of allFormatters) {
            for (const value of [null, undefined, '', 'not a date', new Date(NaN)]) {expect(format(value)).toBe('—');}
            expect(format(null, '')).toBe('');
        }
    });
});
