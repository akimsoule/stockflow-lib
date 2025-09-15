import { describe, it, expect } from 'vitest';
import { InventoryEngine } from '../src/inventory';
import type { Notification } from '../src/types';

function memoryChannel(arr: Notification[]) {
  return {
    id: 'memory',
    send: (n: Notification) => { arr.push(n); }
  };
}

describe('Notifications', () => {
  it('émet une notification mouvement quand activé', () => {
    const inv = new InventoryEngine();
    const received: Notification[] = [];
  inv.addNotificationChannel(memoryChannel(received));
  // ajouter un canal qui jette pour couvrir le catch
  inv.addNotificationChannel({ id: 'throws', send: () => { throw new Error('boom'); } });
    inv.configureNotifications({ enableMovementNotifications: true });
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    inv.receive(p.id, w.id, 1, 1);
    expect(received.length).toBe(1);
    expect(received[0].type).toBe('movement');
  });

  it('émet une notification expiry_soon pour lot proche d\'expiration', () => {
    const inv = new InventoryEngine();
    const received: Notification[] = [];
    inv.addNotificationChannel(memoryChannel(received));
    inv.configureNotifications({ expiryDaysThreshold: 30 });
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });
    const soon = new Date(Date.now() + 10 * 24 * 3600 * 1000); // 10 jours
    inv.receive(p.id, w.id, 1, 1, new Date(), { expiresAt: soon });
    expect(received.some(n => n.type === 'expiry_soon')).toBe(true);
  });
});
