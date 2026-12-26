import { describe, expect, it } from 'vitest';
import { describeRange, isDate, periodRange, previousRange, shopToday, stepPeriod } from './period';

describe('report periods', () => {
  it('runs weeks Monday to Sunday and months by the calendar', () => {
    expect(periodRange('week', '2026-12-27')).toEqual({ start: '2026-12-21', end: '2026-12-27' });
    expect(periodRange('week', '2026-12-28')).toEqual({ start: '2026-12-28', end: '2027-01-03' });
    expect(periodRange('month', '2028-02-10')).toEqual({ start: '2028-02-01', end: '2028-02-29' });
  });

  it('steps between periods, from the 31st included', () => {
    expect(stepPeriod('month', '2026-03-31', -1)).toBe('2026-02-01');
    expect(stepPeriod('month', '2026-12-31', 1)).toBe('2027-01-01');
    expect(stepPeriod('week', '2026-12-26', -1)).toBe('2026-12-19');
  });

  it('compares a finished period with the whole one before', () => {
    expect(previousRange('week', { start: '2026-12-14', end: '2026-12-20' }, '2026-12-26')).toEqual({ start: '2026-12-07', end: '2026-12-13' });
    expect(previousRange('month', { start: '2026-11-01', end: '2026-11-30' }, '2026-12-26')).toEqual({ start: '2026-10-01', end: '2026-10-31' });
    expect(previousRange('custom', { start: '2026-12-10', end: '2026-12-12' }, '2026-12-26')).toEqual({ start: '2026-12-07', end: '2026-12-09' });
  });

  it('compares a running period with the same number of days', () => {
    expect(previousRange('week', { start: '2026-12-21', end: '2026-12-27' }, '2026-12-22')).toEqual({ start: '2026-12-14', end: '2026-12-15' });
    expect(previousRange('month', { start: '2026-12-01', end: '2026-12-31' }, '2026-12-26')).toEqual({ start: '2026-11-01', end: '2026-11-26' });
    expect(previousRange('month', { start: '2026-03-01', end: '2026-03-31' }, '2026-03-30')).toEqual({ start: '2026-02-01', end: '2026-02-28' });
  });

  it('uses the date in Manila, and refuses dates that do not exist', () => {
    expect(shopToday(new Date('2026-12-25T16:30:00Z'))).toBe('2026-12-26');
    expect(['2026-12-26', '2026-02-31', 'abc', ''].map(isDate)).toEqual([true, false, false, false]);
  });

  it('spells out the dates', () => {
    expect(describeRange({ start: '2026-12-21', end: '2026-12-27' })).toBe('Mon 21 Dec to Sun 27 Dec 2026');
    expect(describeRange({ start: '2026-12-28', end: '2027-01-03' })).toBe('Mon 28 Dec 2026 to Sun 3 Jan 2027');
    expect(describeRange({ start: '2026-12-25', end: '2026-12-25' })).toBe('Fri 25 Dec 2026');
  });
});
