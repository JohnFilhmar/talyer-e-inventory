import { describe, expect, it } from 'vitest';
import { describePayment } from './ActivityList';

describe('describePayment', () => {
  it('says which way the money went', () => {
    expect(describePayment({ amount: 150, method: 'cash' })).toBe('₱150.00 received in cash');
    expect(describePayment({ amount: -50, method: 'gcash' })).toBe('₱50.00 taken back out in GCash');
  });

  it('says when a payment only changed method', () => {
    expect(describePayment({ amount: 0, method: 'gcash', methodBefore: 'cash' })).toBe('Moved from cash to GCash');
    expect(describePayment({ amount: 20, method: 'card', methodBefore: 'cash' })).toBe('Moved from cash to card. ₱20.00 received in card');
  });
});
