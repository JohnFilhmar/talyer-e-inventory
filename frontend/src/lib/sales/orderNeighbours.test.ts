import { describe, expect, it } from 'vitest';
import { orderNeighbours } from './orderNeighbours';

describe('orderNeighbours', () => {
  it('gives the orders on either side', () => {
    expect(orderNeighbours(['a', 'b', 'c'], 'b')).toEqual({ previous: 'a', next: 'c' });
  });

  it('stops at the ends of the list', () => {
    expect(orderNeighbours(['a', 'b'], 'a')).toEqual({ previous: undefined, next: 'b' });
    expect(orderNeighbours(['a', 'b'], 'b')).toEqual({ previous: 'a', next: undefined });
  });

  it('gives none for an order opened from elsewhere', () => {
    expect(orderNeighbours(['a', 'b'], 'z')).toEqual({});
  });
});
