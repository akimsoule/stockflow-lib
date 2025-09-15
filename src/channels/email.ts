import type { Notification, NotificationChannel } from '../types';

export interface EmailTransport {
  sendMail: (opts: { to: string; subject: string; text?: string; html?: string; headers?: Record<string,string> }) => void | Promise<void>;
}

export interface EmailChannelOptions {
  to: string | ((n: Notification) => string);
  subject?: string | ((n: Notification) => string);
  format?: (n: Notification) => { text?: string; html?: string };
  headers?: Record<string, string> | ((n: Notification) => Record<string,string>);
}

export class EmailChannel implements NotificationChannel {
  id = 'email';
  constructor(private transport: EmailTransport, private opts: EmailChannelOptions) {}

  async send(n: Notification): Promise<void> {
    const to = typeof this.opts.to === 'function' ? this.opts.to(n) : this.opts.to;
    const subjectBase = this.opts.subject
      ? (typeof this.opts.subject === 'function' ? this.opts.subject(n) : this.opts.subject)
      : `[StockFlow] ${n.type.toUpperCase()} (${n.severity})`;
    const body = this.opts.format ? this.opts.format(n) : { text: this.defaultText(n) };
    const headers = typeof this.opts.headers === 'function' ? this.opts.headers(n) : (this.opts.headers ?? {});
    await this.transport.sendMail({ to, subject: subjectBase, ...body, headers });
  }

  private defaultText(n: Notification): string {
    const parts = [
      `Type: ${n.type}`,
      `Severity: ${n.severity}`,
      `Message: ${n.message}`,
      n.productId ? `Product: ${n.productId}` : undefined,
      n.warehouseId ? `Warehouse: ${n.warehouseId}` : undefined,
      n.lotId ? `Lot: ${n.lotId}` : undefined,
      `At: ${n.at.toISOString()}`,
    ].filter(Boolean);
    return parts.join('\n');
  }
}
