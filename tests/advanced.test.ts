import { describe, it, expect } from 'vitest';
import { InventoryEngine } from '../src/inventory';
import { ValidationError, InsufficientStockError } from '../src/errors';

describe('Fonctionnalités avancées', () => {
  it('FEFO: expédie d\'abord le lot expirant plus tôt', () => {
    const inv = new InventoryEngine({ defaultValuation: 'FEFO', forbidExpiredShipment: false });
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
  inv.receive(p.id, w.id, 5, 2, new Date('2025-01-01'), { expiresAt: new Date('2025-03-01') });
  const l2 = inv.receive(p.id, w.id, 5, 4, new Date('2025-02-01'), { expiresAt: new Date('2025-02-15') });
    const res = inv.ship(p.id, w.id, 4, 'FEFO');
    // tout vient d'abord de l2 (expire plus tôt)
    expect(res.lotBreakdown[0].unitCost).toBe(4);
  });

  it('Blocage des lots expirés si forbidExpiredShipment=true', () => {
    const inv = new InventoryEngine({ forbidExpiredShipment: true });
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    inv.receive(p.id, w.id, 2, 1, new Date('2025-01-01'), { expiresAt: new Date('2025-01-02') });
    // expédition après expiration
    expect(() => inv.ship(p.id, w.id, 1, 'FIFO', new Date('2025-02-01'))).toThrow(InsufficientStockError);
  });

  it('UoM conversion: réception et expédition avec unité alternative', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs', uomConversions: { box: 10 } });
    const w = inv.addWarehouse({ name: 'WH' });
    inv.receive(p.id, w.id, 2, 50, new Date('2025-01-01'), { uom: 'box' }); // 20 pcs @50
    const res = inv.ship(p.id, w.id, 1, 'FIFO', new Date('2025-01-02'), { uom: 'box' }); // ship 10 pcs
    expect(res.lotBreakdown.reduce((s, b) => s + b.qty, 0)).toBe(10);
    const level = inv.getStockLevel(p.id, w.id);
    expect(level.onHand).toBe(10);
  });

  it('Landed costs: allocation et mouvement', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    const l1 = inv.receive(p.id, w.id, 5, 2);
    const l2 = inv.receive(p.id, w.id, 5, 4);
    inv.applyLandedCost(p.id, w.id, [l1.id, l2.id], 10);
    const lots = inv['getMovements'] ? inv.getMovements() : [];
    expect(lots.at(-1)?.type).toBe('LANDED_COST');
    // coût moyen augmente ~1 par unité réparti
    const valuation = inv.valuation(p.id, w.id, 'WEIGHTED_AVERAGE');
    expect(valuation).toBeGreaterThan(30);
  });

  it('convertToBase: erreur conversion manquante', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    inv.receive(p.id, w.id, 1, 1);
    expect(() => inv.ship(p.id, w.id, 1, 'WEIGHTED_AVERAGE', new Date(), { uom: 'box' })).toThrow();
  });

  it('convertToBase: même UoM retourne la même quantité', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    inv.receive(p.id, w.id, 2, 1, new Date(), { uom: 'pcs' });
    const res = inv.ship(p.id, w.id, 1, 'FIFO', new Date(), { uom: 'pcs' });
    expect(res.lotBreakdown.reduce((s, b) => s + b.qty, 0)).toBe(1);
  });

  it('RMA: reasonCode est propagé (couverture)', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    const lot = inv.rmaReceive(p.id, w.id, 1, 2, new Date(), { reasonCode: 'DEFECT' });
    expect(lot.status).toBe('QUARANTINE');
    const last = inv.getMovements().at(-1)!;
    expect(last.type).toBe('RMA_RECEIVE');
    expect(last.reasonCode).toBe('DEFECT');
  });

  it('Revalorisation: applique un coût uniforme', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    inv.receive(p.id, w.id, 2, 2);
    inv.receive(p.id, w.id, 2, 4);
    inv.revalue(p.id, w.id, 3);
    const val = inv.valuation(p.id, w.id, 'FIFO');
    expect(val).toBe(4 * 3);
  });

  it('RMA: réception en QUARANTINE, non expédiable jusqu\'à activation', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    const lot = inv.rmaReceive(p.id, w.id, 3, 2);
    // non expédiable
    expect(() => inv.ship(p.id, w.id, 1)).toThrow(InsufficientStockError);
    // activer puis expédier
    (lot as any).status = 'ACTIVE';
    const res = inv.ship(p.id, w.id, 1);
    expect(res.cost).toBe(2);
  });
});
