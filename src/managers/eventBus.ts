import { EventHandler, EventType, EventPayloads } from "../types";

export class EventBus {
  private handlers = new Map<EventType, Set<EventHandler>>();

  on<E extends EventType>(
    event: E,
    handler: (payload: EventPayloads[E]) => void
  ): void {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(handler as EventHandler);
  }

  off<E extends EventType>(
    event: E,
    handler: (payload: EventPayloads[E]) => void
  ): void {
    this.handlers.get(event)?.delete(handler as EventHandler);
  }

  emit<E extends EventType>(event: E, payload: EventPayloads[E]): void {
    const set = this.handlers.get(event);
    if (!set) return;
    for (const h of set) {
      try {
        h(payload);
      } catch {
        /* ignore listener errors */
      }
    }
  }
}
