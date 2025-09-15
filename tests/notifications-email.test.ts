import { describe, it, expect, vi } from 'vitest';
import { InventoryEngine } from '../src/inventory';
import { EmailChannel, type EmailTransport } from '../src/channels/email';
import type { Notification } from '../src/types';

describe('EmailChannel', () => {
  it('envoie un email via transport avec format par défaut', async () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });

  const sendMail = vi.fn((opts: { to: string; subject: string; text?: string; html?: string; headers?: Record<string,string> }) => {});
  const transport: EmailTransport = { sendMail: sendMail as unknown as EmailTransport['sendMail'] };
    const channel = new EmailChannel(transport, { to: 'ops@example.com' });
    inv.addNotificationChannel(channel);
    inv.configureNotifications({ enableMovementNotifications: true });

    inv.receive(p.id, w.id, 1, 1);

    expect(sendMail).toHaveBeenCalledTimes(1);
  const args = sendMail.mock.calls[0][0] as { to: string; subject: string; text?: string };
    expect(args.to).toBe('ops@example.com');
    expect(args.subject).toMatch(/STOCKFLOW/i);
    expect(args.text).toMatch(/Type: movement/i);
  });

  it('supporte subject/format/headers dynamiques', async () => {
    const inv = new InventoryEngine();
    const p = inv.addProduct({ sku: 'S', name: 'N', uom: 'pcs' });
    const w = inv.addWarehouse({ name: 'WH' });

  const sendMail = vi.fn((opts: { to: string; subject: string; text?: string; html?: string; headers?: Record<string,string> }) => {});
  const transport: EmailTransport = { sendMail: sendMail as unknown as EmailTransport['sendMail'] };
    const channel = new EmailChannel(transport, {
      to: (n: Notification) => `team+${n.type}@example.com`,
      subject: (n) => `Alerte: ${n.type}`,
      format: (n) => ({ html: `<p>${n.message}</p>` }),
      headers: () => ({ 'X-App': 'StockFlow' }),
    });
    inv.addNotificationChannel(channel);
    inv.configureNotifications({ enableMovementNotifications: true });

    inv.receive(p.id, w.id, 2, 1);

    expect(sendMail).toHaveBeenCalledTimes(1);
  const args = sendMail.mock.calls[0][0] as { to: string; subject: string; html?: string; headers?: Record<string,string> };
    expect(args.to).toBe(`team+movement@example.com`);
    expect(args.subject).toBe('Alerte: movement');
    expect(args.html).toMatch(/<p>/);
    expect(args.headers?.['X-App']).toBe('StockFlow');
  });
});
