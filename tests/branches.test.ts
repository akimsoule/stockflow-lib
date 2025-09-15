import { describe, it, expect } from 'vitest';
import { InventoryEngine } from '../src/inventory';
import { ValidationError, InsufficientStockError, NotFoundError } from '../src/errors';

describe('Branch coverage extras', () => {
  it('receive: negative unit cost rejected', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    expect(() => inv.receive(p.id, w.id, 1, -1)).toThrow(ValidationError);
  });

  it('ship: zero quantity rejected and default valuation used', () => {
    const inv = new InventoryEngine({ defaultValuation: 'FIFO' });
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    inv.receive(p.id, w.id, 2, 10, new Date('2025-01-01'));
    inv.receive(p.id, w.id, 2, 20, new Date('2025-02-01'));
    expect(() => inv.ship(p.id, w.id, 0)).toThrow(ValidationError);
    const res = inv.ship(p.id, w.id, 1); // default FIFO
    expect(res.cost).toBe(10);
  });

  it('reserve: insufficient stock error path', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    expect(() => inv.reserve(p.id, w.id, 1)).toThrow(InsufficientStockError);
  });

  it('adjust: zero delta does nothing and no new movement', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    inv.receive(p.id, w.id, 1, 1);
    const before = inv.getMovements().length;
    inv.adjust(p.id, w.id, 0);
    const after = inv.getMovements().length;
    expect(after).toBe(before);
  });

  it('needsReorder: default reorder point 0 branches', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    // no stock => available 0 => needs reorder
    expect(inv.needsReorder(p.id, w.id)).toBe(true);
    inv.receive(p.id, w.id, 1, 1);
    expect(inv.needsReorder(p.id, w.id)).toBe(false);
  });

  it('release without preference succeeds after reserve', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    inv.receive(p.id, w.id, 5, 1);
    inv.reserve(p.id, w.id, 2);
    inv.release(p.id, w.id, 2);
    const level = inv.getStockLevel(p.id, w.id);
    expect(level.reserved).toBe(0);
  });

  it('logMovement default date is set', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    inv.receive(p.id, w.id, 1, 1); // uses default at
    const last = inv.getMovements().at(-1)!;
    expect(last.at instanceof Date).toBe(true);
  });

  it('needsReorder: NotFoundError quand produit inconnu', () => {
    const inv = new InventoryEngine();
    expect(() => inv.needsReorder('UNKNOWN', undefined)).toThrow(NotFoundError);
  });

  it('moveLotBin: NotFoundError quand lot inconnu', () => {
    const inv = new InventoryEngine();
    expect(() => inv.moveLotBin('UNKNOWN', 'BIN')).toThrow(NotFoundError);
  });

  it('internalTransferBin: erreur de stock insuffisant', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    inv.addLocation({ warehouseId: w.id, code: 'Z1-01' });
    inv.addLocation({ warehouseId: w.id, code: 'Z1-02' });
    inv.receive(p.id, w.id, 1, 1, new Date(), { bin: 'Z1-01' });
    expect(() => inv.internalTransferBin(p.id, w.id, 2, 'Z1-01', 'Z1-02')).toThrow(InsufficientStockError);
  });

  it('internalTransferBin: branche WEIGHTED_AVERAGE couverte', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    inv.addLocation({ warehouseId: w.id, code: 'Z2-01' });
    inv.addLocation({ warehouseId: w.id, code: 'Z2-02' });
    // Deux lots dans le même bin avec des coûts différents
    inv.receive(p.id, w.id, 2, 10, new Date('2025-01-01'), { bin: 'Z2-01' });
    inv.receive(p.id, w.id, 2, 20, new Date('2025-02-01'), { bin: 'Z2-01' });
    const newLotId = inv.internalTransferBin(p.id, w.id, 3, 'Z2-01', 'Z2-02', 'WEIGHTED_AVERAGE');
    expect(typeof newLotId).toBe('string');
    // le coût unitaire du nouveau lot doit être la moyenne pondérée 15
    const newLot = inv['lots'].get(newLotId)!;
    expect(newLot.unitCost).toBe(15);
    expect(newLot.bin).toBe('Z2-02');
  });
});
