import { describe, it, expect } from 'vitest';
import { CatalogManager } from '../src/managers/catalog';
import { WarehouseManager } from '../src/managers/warehouse';
import { EventBus } from '../src/managers/eventBus';
import { StockManager } from '../src/managers/stock';
import { ValidationError, NotFoundError } from '../src/errors';

describe('Managers coverage', () => {
  it('CatalogManager: add, setReorderPoint, ensureProduct, getMap', () => {
    const cm = new CatalogManager();
    expect(cm.getMap() instanceof Map).toBe(true);
    const p = cm.addProduct({ sku: 'S', name: 'N', uom: 'pcs', reorderPoint: 1, id: 'P1' });
    expect(p.id).toBe('P1');
    cm.setReorderPoint(p.id, 5);
    expect(() => cm.setReorderPoint('UNKNOWN', 1)).toThrow(NotFoundError);
    expect(() => cm.addProduct({ sku: 'S', name: 'N', uom: 'pcs', id: 'P1' })).toThrow(ValidationError);
    cm.ensureProduct(p.id);
    expect(() => cm.ensureProduct('X')).toThrow(NotFoundError);
  });

  it('WarehouseManager: add warehouse/location, getters, findLocation, ensureWarehouse', () => {
    const wm = new WarehouseManager();
    expect(wm.getWarehouseMap() instanceof Map).toBe(true);
    expect(wm.getLocationMap() instanceof Map).toBe(true);
    const w = wm.addWarehouse({ name: 'WH', id: 'W1' });
    const loc = wm.addLocation({ warehouseId: w.id, code: 'A1-01', id: 'L1', description: 'Bin' });
    expect(loc.code).toBe('A1-01');
    const found = wm.findLocationByCode(w.id, 'A1-01');
    expect(found?.id).toBe('L1');
    wm.ensureWarehouse(w.id);
    expect(() => wm.addWarehouse({ name: 'WH2', id: 'W1' })).toThrow(ValidationError);
    expect(() => wm.addLocation({ warehouseId: 'UNKNOWN', code: 'X-1' })).toThrow(NotFoundError);
    expect(() => wm.ensureWarehouse('UNKNOWN')).toThrow(NotFoundError);
  });

  it('StockManager: getters getLotsMap/getMovements', () => {
    const cm = new CatalogManager();
    const wm = new WarehouseManager();
    const bus = new EventBus();
    const lots = new Map();
    const moves: any[] = [];
    const sm = new StockManager(lots as any, moves as any, cm, wm, bus, { defaultValuation: 'FIFO', forbidExpiredShipment: true });
    expect(sm.getLotsMap()).toBe(lots);
    expect(sm.getMovements()).toEqual([]);
  });
});
