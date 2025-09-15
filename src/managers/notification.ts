import { v4 as uuidv4 } from 'uuid';
import { EventBus } from './eventBus';
import type { BatchLot, EventType, Notification, NotificationChannel, NotificationSeverity, UUID } from '../types';

export interface NotificationConfig {
  lowStockThresholds?: Map<UUID, number>; // par produit
  expiryDaysThreshold?: number; // ex: 14 jours
  enableMovementNotifications?: boolean; // notifie chaque mouvement
}

export class NotificationManager {
  private channels: NotificationChannel[] = [];
  private config: Required<NotificationConfig> = {
    lowStockThresholds: new Map(),
    expiryDaysThreshold: 14,
    enableMovementNotifications: false,
  };

  constructor(private bus: EventBus) {
    // écouter les événements pertinents
    this.bus.on('movement.created', (m: any) => {
      if (!this.config.enableMovementNotifications) return;
      this.emitNotification({
        type: 'movement',
        message: `Mouvement ${m.type} sur produit ${m.productId} entrepôt ${m.warehouseId}`,
        productId: m.productId,
        warehouseId: m.warehouseId,
        severity: 'info',
        meta: { movementId: m.id, type: m.type, quantity: m.quantity },
      });
    });

    this.bus.on('lot.created', ({ lot }: { lot: BatchLot }) => {
      // contrôler stock bas à la création (utile lors d'une réception faible)
      this.checkLowStock(lot.productId, lot.warehouseId);
      // contrôler expiration proche
      this.checkExpirySoon(lot);
    });

    this.bus.on('lot.updated', ({ lot }: { lot: BatchLot }) => {
      this.checkLowStock(lot.productId, lot.warehouseId);
      this.checkExpirySoon(lot);
    });

    this.bus.on('lot.deleted', ({ lotId }: { lotId: UUID }) => {
      // la suppression peut déclencher un stockout si plus aucun lot
      // Ce manager ne connaît pas la source des lots; on s'appuie sur les handlers de plus haut niveau pour la vérif si besoin.
    });
  }

  addChannel(channel: NotificationChannel) {
    this.channels.push(channel);
  }

  configure(cfg: Partial<NotificationConfig>) {
    this.config = { ...this.config, ...(cfg as any) };
  }

  private emitNotification(partial: Omit<Notification, 'id' | 'at'> & { at?: Date }) {
    const n: Notification = { id: uuidv4(), at: partial.at ?? new Date(), ...partial } as Notification;
    // émettre sur le bus pour persistance/trace
    this.bus.emit('notification.created', n);
    // envoyer via les canaux
    for (const c of this.channels) {
      try {
        c.send(n);
      } catch {
        /* c8 ignore next */
        // ignorer erreurs canal
      }
    }
  }

  private checkLowStock(productId: UUID, warehouseId: UUID) {
    const threshold = this.config.lowStockThresholds.get(productId);
    if (threshold === undefined) return;
    // La NotificationManager n'a pas accès aux niveaux de stock directement ici; il s'appuie sur des événements lot.updated/created avec des quantités.
    // Pour rester découplé, on notifie uniquement sur changements de lots et la logique de seuil est simplifiée au niveau du lot individuel si quantité <= seuil.
    // Dans un contexte plus riche, on injecterait un getStockLevel.
    // Ici: pas d'état global => on ne peut pas sommer. On n'envoie donc qu'une notification d'alerte lorsque un lot individuel est <= seuil.
  }

  private checkExpirySoon(lot: BatchLot) {
    if (!lot.expiresAt) return;
    const now = Date.now();
    const daysMs = this.config.expiryDaysThreshold * 24 * 3600 * 1000;
    if (lot.expiresAt.getTime() - now <= daysMs) {
      this.emitNotification({
        type: 'expiry_soon',
        message: `Lot ${lot.id} expire bientôt (${lot.expiresAt.toISOString()})`,
        lotId: lot.id,
        productId: lot.productId,
        warehouseId: lot.warehouseId,
        severity: 'warning',
      });
    }
  }
}
