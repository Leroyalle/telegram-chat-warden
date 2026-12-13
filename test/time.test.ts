import { describe, expect, it } from 'vitest';
import { isValidTimeZone, isWithinClockRange, startOfZonedDay, zonedMinuteOfDay } from '../src/shared/time.js';

describe('time helpers', () => {
  it('computes local midnight for a zone', () => {
    const instant = Date.UTC(2026, 5, 10, 22, 30); // 01:30 on June 11 in Moscow
    expect(new Date(startOfZonedDay(instant, 'Europe/Moscow')).toISOString()).toBe('2026-06-10T21:00:00.000Z');
    expect(new Date(startOfZonedDay(instant, 'UTC')).toISOString()).toBe('2026-06-10T00:00:00.000Z');
  });

  it('computes minute of day in a zone', () => {
    expect(zonedMinuteOfDay(Date.UTC(2026, 0, 1, 20, 15), 'Europe/Moscow')).toBe(23 * 60 + 15);
  });

  it('handles clock ranges, including wrap-around and empty ranges', () => {
    expect(isWithinClockRange(60, '23:00', '07:00')).toBe(true);
    expect(isWithinClockRange(12 * 60, '23:00', '07:00')).toBe(false);
    expect(isWithinClockRange(9 * 60, '09:00', '18:00')).toBe(true);
    expect(isWithinClockRange(18 * 60, '09:00', '18:00')).toBe(false);
    expect(isWithinClockRange(0, '10:00', '10:00')).toBe(false);
  });

  it('validates time zones', () => {
    expect(isValidTimeZone('Europe/Moscow')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
  });
});
