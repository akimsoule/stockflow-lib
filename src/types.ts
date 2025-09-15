export type UUID = string;

export interface Product {
  id: UUID;
  sku: string;
  name: string;
  uom: string; // unité de mesure de base (ex: pcs)
  uomConversions?: Record<string, number>; // facteur de conversion: 1 <uom> = factor * base uom
  reorderPoint?: number; // seuil de réapprovisionnement
}

export interface Warehouse {
  id: UUID;
  name: string;
}

export interface WarehouseLocation {
  id: UUID;
  warehouseId: UUID;
  code: string; // ex: A1-02-03
  description?: string;
}

export interface BatchLot {
  id: UUID;
  productId: UUID;
  warehouseId: UUID;
  quantity: number; // quantité totale en stock (incluant la part réservée)
  reserved: number; // quantité réservée
  unitCost: number; // coût unitaire à la réception
  receivedAt: Date;
  expiresAt?: Date;
  status?: "ACTIVE" | "ON_HOLD" | "QUARANTINE" | "REJECTED";
  bin?: string; // emplacement (bin)
}

export interface Movement {
  id: UUID;
  type:
    | "RECEIVE"
    | "SHIP"
    | "ADJUST"
    | "TRANSFER"
    | "TRANSFER_INTERNAL"
    | "RESERVE"
    | "RELEASE"
    | "LANDED_COST"
    | "REVALUE"
    | "RMA_RECEIVE";
  productId: UUID;
  warehouseId: UUID;
  quantity: number; // positif pour entrée, négatif pour sortie (sauf réserve)
  unitCost?: number; // pour RECEIVE/ADJUST
  lotIds?: UUID[]; // lots impactés
  meta?: Record<string, unknown>;
  at: Date;
  reasonCode?: string;
}

export type ValuationMethod = "FIFO" | "LIFO" | "WEIGHTED_AVERAGE" | "FEFO";

export interface InventorySnapshot {
  productId: UUID;
  warehouseId: UUID;
  onHand: number; // disponible + réservé
  available: number; // non réservé
  reserved: number;
  avgCost: number; // coût moyen pondéré courant (calculé)
  value: number; // valorisation disponible au coût moyen
}

export interface StockLevel {
  onHand: number;
  available: number;
  reserved: number;
}

export type EventType =
  | "movement.created"
  | "lot.created"
  | "lot.updated"
  | "lot.deleted"
  | "notification.created";

export interface EventPayloads {
  "movement.created": Movement;
  "lot.created": { lot: BatchLot };
  "lot.updated": { lot: BatchLot };
  "lot.deleted": { lotId: UUID };
  "notification.created": Notification;
}

export type EventHandler = (payload: any) => void;

export type NotificationSeverity = "info" | "warning" | "critical";

export interface Notification {
  id: UUID;
  type:
    | "low_stock"
    | "stockout"
    | "expiry_soon"
    | "movement";
  message: string;
  productId?: UUID;
  warehouseId?: UUID;
  lotId?: UUID;
  meta?: Record<string, unknown>;
  severity: NotificationSeverity;
  at: Date;
}

export interface NotificationChannel {
  id: string; // ex: "console", "memory", "webhook"
  send: (n: Notification) => void | Promise<void>;
}
