import { describe, it, expect } from 'vitest';
import { sortLots } from '../src/valuation';
import type { BatchLot } from '../src/types';

describe('valuation helpers coverage', () => {
  const base = (id: string, rc: string) => ({ id, productId: 'p', warehouseId: 'w', quantity: 1, reserved: 0, unitCost: 1, receivedAt: new Date(rc) }) as BatchLot;

  it('sortLots default path for WEIGHTED_AVERAGE', () => {
    const lots = [base('b', '2025-02-01'), base('a', '2025-01-01')];
    const res = sortLots(lots, 'WEIGHTED_AVERAGE');
    expect(res.map(l => l.id)).toEqual(['a', 'b']);
  });

  it('sortLots FEFO with missing expiresAt falls back to receivedAt tie-breaker', () => {
    const lots: BatchLot[] = [
      { ...base('a', '2025-01-01'), expiresAt: undefined },
      { ...base('b', '2025-01-02'), expiresAt: undefined },
    ];
    const res = sortLots(lots, 'FEFO');
    expect(res.map(l => l.id)).toEqual(['a', 'b']);
  });
});
