import { describe, it, expect } from 'vitest';
import { InventoryEngine } from '../src/inventory';
import { InsufficientStockError, NotFoundError, ValidationError } from '../src/errors';

describe('InventoryEngine', () => {
  const setup = () => {
    const inv = new InventoryEngine({ defaultValuation: 'FIFO' });
    const p = inv.addProduct({ sku: 'S1', name: 'Prod', uom: 'pcs', reorderPoint: 5 });
    const w1 = inv.addWarehouse({ name: 'WH1' });
    const w2 = inv.addWarehouse({ name: 'WH2' });
    return { inv, p, w1, w2 } as const;
  };

  it('receives and ships FIFO with cost', () => {
    const { inv, p, w1 } = setup();
    const l1 = inv.receive(p.id, w1.id, 5, 2, new Date('2025-01-01'));
    const l2 = inv.receive(p.id, w1.id, 5, 4, new Date('2025-02-01'));
    const res = inv.ship(p.id, w1.id, 6, 'FIFO');
    expect(res.cost).toBe(5 * 2 + 1 * 4);
    const level = inv.getStockLevel(p.id, w1.id);
    expect(level.onHand).toBe(4);
    expect(level.available).toBe(4);
    expect(level.reserved).toBe(0);
    expect(inv.getMovements().length).toBeGreaterThan(0);
  });

  it('ships LIFO', () => {
    const { inv, p, w1 } = setup();
    inv.receive(p.id, w1.id, 5, 2, new Date('2025-01-01'));
    inv.receive(p.id, w1.id, 5, 4, new Date('2025-02-01'));
    const res = inv.ship(p.id, w1.id, 3, 'LIFO');
    expect(res.cost).toBe(3 * 4);
  });

  it('ships Weighted Average', () => {
    const { inv, p, w1 } = setup();
    inv.receive(p.id, w1.id, 5, 2, new Date('2025-01-01'));
    inv.receive(p.id, w1.id, 5, 4, new Date('2025-02-01'));
    const res = inv.ship(p.id, w1.id, 4, 'WEIGHTED_AVERAGE');
    expect(res.cost).toBeCloseTo(4 * 3, 6);
  });

  it('reserves and releases correctly', () => {
    const { inv, p, w1 } = setup();
    inv.receive(p.id, w1.id, 5, 2);
    const lotIds = inv.reserve(p.id, w1.id, 3);
    let level = inv.getStockLevel(p.id, w1.id);
    expect(level.onHand).toBe(5);
    expect(level.reserved).toBe(3);
    expect(level.available).toBe(2);
    inv.release(p.id, w1.id, 2, lotIds);
    level = inv.getStockLevel(p.id, w1.id);
    expect(level.reserved).toBe(1);
    const shipment = inv.ship(p.id, w1.id, 2, 'FIFO');
    expect(shipment.cost).toBe(4);
  });

  it('transfer between warehouses keeps cost average', () => {
    const { inv, p, w1, w2 } = setup();
    inv.receive(p.id, w1.id, 5, 2);
    inv.receive(p.id, w1.id, 5, 4);
    inv.transfer(p.id, w1.id, w2.id, 4, 'FIFO');
    const snap2 = inv.snapshot(p.id, w2.id);
    expect(snap2.onHand).toBe(4);
    expect(snap2.avgCost).toBe(3);
  });

  it('adjust up and down', () => {
    const { inv, p, w1 } = setup();
    inv.adjust(p.id, w1.id, 5, 1.5);
    let level = inv.getStockLevel(p.id, w1.id);
    expect(level.onHand).toBe(5);
    inv.adjust(p.id, w1.id, -2);
    level = inv.getStockLevel(p.id, w1.id);
    expect(level.onHand).toBe(3);
  });

  it('reorder logic', () => {
    const { inv, p, w1 } = setup();
    expect(inv.needsReorder(p.id, w1.id)).toBe(true);
    inv.receive(p.id, w1.id, 10, 2);
    expect(inv.needsReorder(p.id)).toBe(false);
    inv.setReorderPoint(p.id, 12);
    expect(inv.needsReorder(p.id)).toBe(true);
  });

  it('errors and validations', () => {
    const { inv, p, w1 } = setup();
    expect(() => inv.receive(p.id, w1.id, 0, 1)).toThrow(ValidationError);
    expect(() => inv.receive('x', w1.id, 1, 1)).toThrow(NotFoundError);
    expect(() => inv.ship(p.id, w1.id, 1_000)).toThrow(InsufficientStockError);
    expect(() => inv.reserve(p.id, w1.id, -1)).toThrow(ValidationError);
    expect(() => inv.release(p.id, w1.id, 1)).toThrow(ValidationError);
  });
});
