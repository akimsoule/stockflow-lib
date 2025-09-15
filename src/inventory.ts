import { v4 as uuidv4 } from "uuid";
import {
  BatchLot,
  EventHandler,
  EventType,
  InventorySnapshot,
  Movement,
  Product,
  StockLevel,
  UUID,
  ValuationMethod,
  Warehouse,
  WarehouseLocation,
} from "./types";
import { NotFoundError } from "./errors";
import { CatalogManager } from "./managers/catalog";
import { WarehouseManager } from "./managers/warehouse";
import { EventBus } from "./managers/eventBus";
import { StockManager } from "./managers/stock";
import { NotificationManager } from "./managers/notification";
import type { NotificationChannel } from "./types";

export interface InventoryOptions {
  defaultValuation?: ValuationMethod;
  forbidExpiredShipment?: boolean; // bloque expédition de lots expirés
}

export class InventoryEngine {
  private products = new Map<UUID, Product>();
  private warehouses = new Map<UUID, Warehouse>();
  private locations = new Map<UUID, WarehouseLocation>();
  private lots = new Map<UUID, BatchLot>();
  private movements: Movement[] = [];
  private options: Required<InventoryOptions>;
  private catalog: CatalogManager;
  private warehouseMgr: WarehouseManager;
  private bus: EventBus;
  private stock: StockManager;
  private notifications: NotificationManager;

  constructor(options?: InventoryOptions) {
    this.options = {
      defaultValuation: "FIFO",
      forbidExpiredShipment: true,
      ...(options ?? {}),
    } as Required<InventoryOptions>;
    this.catalog = new CatalogManager(this.products);
    this.warehouseMgr = new WarehouseManager(this.warehouses, this.locations);
    this.bus = new EventBus();
    this.stock = new StockManager(
      this.lots,
      this.movements,
      this.catalog,
      this.warehouseMgr,
      this.bus,
      {
        defaultValuation: this.options.defaultValuation,
        forbidExpiredShipment: this.options.forbidExpiredShipment,
      }
    );
  this.notifications = new NotificationManager(this.bus);
  }

  // region Products & Warehouses
  addProduct(p: Omit<Product, "id"> & { id?: UUID }): Product {
    return this.catalog.addProduct(p);
  }

  setReorderPoint(productId: UUID, point: number): void {
    this.catalog.setReorderPoint(productId, point);
  }

  needsReorder(productId: UUID, warehouseId?: UUID): boolean {
    const p = this.products.get(productId);
    if (!p) throw new NotFoundError("Produit", productId);
    const level = this.getStockLevel(productId, warehouseId);
    const rp = p.reorderPoint ?? 0;
    return level.available <= rp;
  }

  addWarehouse(w: Omit<Warehouse, "id"> & { id?: UUID }): Warehouse {
    return this.warehouseMgr.addWarehouse(w);
  }

  addLocation(
    loc: Omit<WarehouseLocation, "id"> & { id?: UUID }
  ): WarehouseLocation {
    return this.warehouseMgr.addLocation(loc);
  }

  findLocationByCode(
    warehouseId: UUID,
    code: string
  ): WarehouseLocation | undefined {
    return this.warehouseMgr.findLocationByCode(warehouseId, code);
  }
  // endregion

  // region Receiving / Shipping / Adjust / Transfer / Reserve
  receive(
    productId: UUID,
    warehouseId: UUID,
    quantity: number,
    unitCost: number,
    receivedAt = new Date(),
    opts?: {
      expiresAt?: Date;
      status?: BatchLot["status"];
      bin?: string;
      uom?: string;
    }
  ): BatchLot {
    return this.stock.receive(
      productId,
      warehouseId,
      quantity,
      unitCost,
      receivedAt,
      opts
    );
  }

  reserve(
    productId: UUID,
    warehouseId: UUID,
    quantity: number,
    method?: ValuationMethod
  ): UUID[] {
    return this.stock.reserve(productId, warehouseId, quantity, method);
  }

  release(
    productId: UUID,
    warehouseId: UUID,
    quantity: number,
    lotPreference?: UUID[]
  ): void {
    return this.stock.release(productId, warehouseId, quantity, lotPreference);
  }

  ship(
    productId: UUID,
    warehouseId: UUID,
    quantity: number,
    method?: ValuationMethod,
    at = new Date(),
    opts?: { uom?: string }
  ): {
    cost: number;
    lotBreakdown: { lotId: UUID; qty: number; unitCost: number }[];
  } {
    return this.stock.ship(productId, warehouseId, quantity, method, at, opts);
  }

  adjust(
    productId: UUID,
    warehouseId: UUID,
    quantityDelta: number,
    unitCost?: number,
    at = new Date()
  ): void {
    return this.stock.adjust(
      productId,
      warehouseId,
      quantityDelta,
      unitCost,
      at
    );
  }

  transfer(
    productId: UUID,
    fromWarehouseId: UUID,
    toWarehouseId: UUID,
    quantity: number,
    method?: ValuationMethod,
    at = new Date()
  ): void {
    return this.stock.transfer(
      productId,
      fromWarehouseId,
      toWarehouseId,
      quantity,
      method,
      at
    );
  }

  // Déplacer la totalité d'un lot vers un autre bin dans le même entrepôt
  moveLotBin(lotId: UUID, toBin: string, at = new Date()): void {
    const lot = this.lots.get(lotId);
    if (!lot) throw new NotFoundError("Lot", lotId);
    const fromBin = lot.bin;
    (lot as any).bin = toBin;
    this.emit("lot.updated", { lot });
    this.logMovement({
      type: "TRANSFER_INTERNAL",
      productId: lot.productId,
      warehouseId: lot.warehouseId,
      quantity: 0,
      lotIds: [lot.id],
      at,
      meta: { fromBin, toBin },
    });
  }

  // Transfert interne par quantité: crée un nouveau lot sur le bin destination
  internalTransferBin(
    productId: UUID,
    warehouseId: UUID,
    quantity: number,
    fromBin: string,
    toBin: string,
    method?: ValuationMethod,
    at = new Date()
  ): UUID {
    return this.stock.internalTransferBin(
      productId,
      warehouseId,
      quantity,
      fromBin,
      toBin,
      method,
      at
    );
  }

  // Appliquer des coûts additionnels (landed costs) sur des lots impactés, proportionnellement à la valeur
  applyLandedCost(
    productId: UUID,
    warehouseId: UUID,
    lotIds: UUID[],
    totalCost: number,
    at = new Date()
  ): void {
    return this.stock.applyLandedCost(
      productId,
      warehouseId,
      lotIds,
      totalCost,
      at
    );
  }

  // Revalorisation: fixe le coût unitaire de tous les lots (moving/standard simple)
  revalue(
    productId: UUID,
    warehouseId: UUID,
    newUnitCost: number,
    at = new Date()
  ): void {
    return this.stock.revalue(productId, warehouseId, newUnitCost, at);
  }

  // RMA: réception en QUARANTINE, non expédiable
  rmaReceive(
    productId: UUID,
    warehouseId: UUID,
    quantity: number,
    unitCost: number,
    at = new Date(),
    opts?: { expiresAt?: Date; bin?: string; uom?: string; reasonCode?: string }
  ): BatchLot {
    return this.stock.rmaReceive(
      productId,
      warehouseId,
      quantity,
      unitCost,
      at,
      opts
    );
  }
  // endregion

  // region Queries
  getStockLevel(productId: UUID, warehouseId?: UUID): StockLevel {
    return this.stock.getStockLevel(productId, warehouseId);
  }

  snapshot(
    productId: UUID,
    warehouseId: UUID,
    method?: ValuationMethod
  ): InventorySnapshot {
    return this.stock.snapshot(productId, warehouseId);
  }

  valuation(
    productId: UUID,
    warehouseId: UUID,
    method?: ValuationMethod
  ): number {
    return this.stock.valuation(productId, warehouseId, method);
  }

  getMovements(): Movement[] {
    return this.stock.getMovements();
  }

  // region Notifications
  addNotificationChannel(channel: NotificationChannel): void {
    this.notifications.addChannel(channel);
  }

  configureNotifications(cfg: Parameters<NotificationManager['configure']>[0]): void {
    this.notifications.configure(cfg);
  }
  // endregion
  // endregion

  // region Internals
  /* c8 ignore start */
  // conserver logMovement pour moveLotBin uniquement
  private logMovement(m: Omit<Movement, "id" | "at"> & { at?: Date }): void {
    const movement: Movement = { id: uuidv4(), at: m.at ?? new Date(), ...m };
    this.movements.push(movement);
    this.emit("movement.created", movement);
  }

  // Event bus minimaliste
  on<E extends EventType>(event: E, handler: (payload: any) => void): void {
    this.bus.on(event as E, handler as any);
  }

  off<E extends EventType>(event: E, handler: (payload: any) => void): void {
    this.bus.off(event as E, handler as any);
  }

  private emit(event: EventType, payload: any): void {
    this.bus.emit(event, payload);
  }
  /* c8 ignore stop */
  // endregion
}
