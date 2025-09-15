import { describe, it, expect } from 'vitest';
import * as lib from '../src';

describe('Public API and utilities', () => {
  it('exports InventoryEngine and errors', () => {
    expect(typeof lib.InventoryEngine).toBe('function');
    expect(typeof lib.ValidationError).toBe('function');
  });

  it('sortLots and weighted average work for empty and non-empty lots', () => {
    expect(lib.computeWeightedAverage([])).toBe(0);
    const baseDate = new Date('2025-01-01');
    const lots: lib.BatchLot[] = [
      { id: 'l1', productId: 'p', warehouseId: 'w', quantity: 5, reserved: 0, unitCost: 2, receivedAt: new Date(baseDate.getTime() + 1000) },
      { id: 'l2', productId: 'p', warehouseId: 'w', quantity: 5, reserved: 0, unitCost: 4, receivedAt: baseDate },
    ];
    const avg = lib.computeWeightedAverage(lots);
    expect(avg).toBe(3);
    const fifo = lib.sortLots(lots, 'FIFO').map(l => l.id);
    const lifo = lib.sortLots(lots, 'LIFO').map(l => l.id);
    const wav = lib.sortLots(lots, 'WEIGHTED_AVERAGE').map(l => l.id);
    expect(fifo).toEqual(['l2', 'l1']);
    expect(lifo).toEqual(['l1', 'l2']);
    expect(wav).toEqual(['l2', 'l1']);
  });

  it('covers error branches: duplicate product/warehouse, invalid setReorderPoint, missing warehouse, invalid transfer', () => {
    const inv = new lib.InventoryEngine();
    const p = inv.addProduct({ id: 'P1', sku: 'S', name: 'N', uom: 'pcs' });
    inv.addWarehouse({ id: 'W1', name: 'WH' });
    expect(() => inv.addProduct({ id: 'P1', sku: 'S2', name: 'N2', uom: 'pcs' })).toThrow(lib.ValidationError);
    expect(() => inv.addWarehouse({ id: 'W1', name: 'WH2' })).toThrow(lib.ValidationError);
    expect(() => inv.setReorderPoint(p.id, -1)).toThrow(lib.ValidationError);
    expect(() => inv.getStockLevel(p.id, 'W-UNKNOWN')).toThrow(lib.NotFoundError);
    expect(() => inv.transfer(p.id, 'W1', 'W1', 1)).toThrow(lib.ValidationError);
  });

  it('valuation method differences', () => {
    const inv = new lib.InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    inv.receive(p.id, w.id, 5, 2);
    inv.receive(p.id, w.id, 5, 4);
    expect(inv.valuation(p.id, w.id, 'FIFO')).toBe(5 * 2 + 5 * 4);
    expect(inv.valuation(p.id, w.id, 'WEIGHTED_AVERAGE')).toBe(10 * 3);
  });
});
