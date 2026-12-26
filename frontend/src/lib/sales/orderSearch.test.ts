import { describe, expect, it } from 'vitest';
import type { SalesOrder } from '@/types/sales';
import { datePresets, matchesOrderFilters, summarizeItems } from './orderSearch';

const item = (name: string, sku: string, quantity: number) => ({
  _id: sku, product: sku, sku, name, quantity, unitPrice: 1, discount: 0, total: quantity,
});
const items = [item('Caltex Oil', 'PROD-1', 1), item('SLV Brake Shoe', 'PROD-2', 2)];
const order: SalesOrder = {
  _id: 'o1',
  orderNumber: 'Pending sync',
  branch: 'b1',
  customer: { name: 'Juan Cruz', phone: '09171234567' },
  items,
  subtotal: 3,
  tax: { rate: 0, amount: 0 },
  discount: 0,
  total: 3,
  payment: { method: 'cash', amountPaid: 0, change: 0, status: 'pending' },
  status: 'pending',
  processedBy: 'u1',
  // 07:00 on 21 December in Manila.
  createdAt: '2026-12-20T23:00:00Z',
  updatedAt: '2026-12-20T23:00:00Z',
};

describe('datePresets', () => {
  it('counts days at the shop, not in UTC', () => {
    // 01:00 on 1 January in Manila is still 31 December in UTC.
    expect(datePresets(new Date('2026-12-31T17:00:00Z'))).toEqual([
      { label: 'Today', startDate: '2027-01-01', endDate: '2027-01-01' },
      { label: 'Yesterday', startDate: '2026-12-31', endDate: '2026-12-31' },
      { label: 'Last 7 days', startDate: '2026-12-26', endDate: '2027-01-01' },
      { label: 'This month', startDate: '2027-01-01', endDate: '2027-01-01' },
    ]);
  });
});

describe('matchesOrderFilters', () => {
  it('applies every filter the list has', () => {
    expect(matchesOrderFilters(order, {})).toBe(true);
    expect(matchesOrderFilters(order, { search: 'juan brake', branch: 'b1', status: 'pending' })).toBe(true);
    expect(matchesOrderFilters(order, { search: 'clutch' })).toBe(false);
    expect(matchesOrderFilters(order, { branch: 'b2' })).toBe(false);
    expect(matchesOrderFilters(order, { status: 'completed' })).toBe(false);
    expect(matchesOrderFilters(order, { paymentStatus: 'paid' })).toBe(false);
    expect(matchesOrderFilters(order, { refundRequest: 'pending' })).toBe(false);
    expect(matchesOrderFilters(order, { startDate: '2026-12-21', endDate: '2026-12-21' })).toBe(true);
    expect(matchesOrderFilters(order, { endDate: '2026-12-20' })).toBe(false);
  });
});

describe('summarizeItems', () => {
  it('leads with the item that matched the search', () => {
    expect(summarizeItems(items)).toBe('Caltex Oil x1 +1 more');
    expect(summarizeItems(items, 'juan brake')).toBe('SLV Brake Shoe x2 +1 more');
    expect(summarizeItems([items[0]], 'juan')).toBe('Caltex Oil x1');
  });
});
