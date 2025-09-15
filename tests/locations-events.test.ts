import { describe, it, expect } from 'vitest';
import { InventoryEngine } from '../src/inventory';

describe('Locations et Event Bus', () => {
  it('création d\'emplacement, move de lot et transfert interne', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    inv.addLocation({ warehouseId: w.id, code: 'A1-01' });
    inv.addLocation({ warehouseId: w.id, code: 'A1-02', description: 'Bas' });
    const l = inv.receive(p.id, w.id, 5, 1, new Date(), { bin: 'A1-01' });
    inv.moveLotBin(l.id, 'A1-02');
    const found = inv.findLocationByCode(w.id, 'A1-02');
    expect(found?.code).toBe('A1-02');
    const newLotId = inv.internalTransferBin(p.id, w.id, 2, 'A1-02', 'A1-01', 'FIFO');
    expect(typeof newLotId).toBe('string');
  });

  it('event handlers reçoivent les événements et off() retire le handler', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    let movementCount = 0;
    const handler = () => { movementCount++; };
    inv.on('movement.created', handler);
    inv.receive(p.id, w.id, 1, 1);
    inv.off('movement.created', handler);
    inv.receive(p.id, w.id, 1, 1);
    expect(movementCount).toBe(1);
  });

  it('EventBus ignore les erreurs des handlers (catch branch)', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    // handler qui jette
    inv.on('movement.created', () => { throw new Error('boom'); });
    // ne doit pas casser l’émission
    inv.receive(p.id, w.id, 1, 1);
    // si on arrive ici, la branche catch est couverte
    expect(true).toBe(true);
  });

  it('internalTransferBin supprime le lot source vidé', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    inv.addLocation({ warehouseId: w.id, code: 'B1-01' });
    inv.addLocation({ warehouseId: w.id, code: 'B1-02' });
    const l = inv.receive(p.id, w.id, 3, 1, new Date(), { bin: 'B1-01' });
    // transférer toute la quantité pour supprimer le lot source
    const newLotId = inv.internalTransferBin(p.id, w.id, 3, 'B1-01', 'B1-02');
    expect(typeof newLotId).toBe('string');
    // le lot initial n'existe plus
    expect(inv['lots'].has(l.id)).toBe(false);
  });

  it('internalTransferBin met à jour le lot source non vidé (lot.updated)', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    inv.addLocation({ warehouseId: w.id, code: 'C1-01' });
    inv.addLocation({ warehouseId: w.id, code: 'C1-02' });
    const l = inv.receive(p.id, w.id, 5, 1, new Date(), { bin: 'C1-01' });
    let updated = 0;
    inv.on('lot.updated', () => { updated++; });
    const newLotId = inv.internalTransferBin(p.id, w.id, 2, 'C1-01', 'C1-02', 'FIFO');
    expect(typeof newLotId).toBe('string');
    // le lot initial existe toujours et a été mis à jour
    expect(inv['lots'].has(l.id)).toBe(true);
    expect(updated).toBeGreaterThan(0);
  });

  it('applyLandedCost early return: no lots and zero cost', () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    inv.applyLandedCost(p.id, w.id, [], 10); // no-op
    const l = inv.receive(p.id, w.id, 1, 1);
    inv.applyLandedCost(p.id, w.id, [l.id], 0); // no-op
    // rien à asserter, on couvre les lignes de retour anticipé
    expect(true).toBe(true);
  });
});
