import { v4 as uuidv4 } from "uuid";
import {
  BatchLot,
  InventorySnapshot,
  Movement,
  StockLevel,
  UUID,
  ValuationMethod,
} from "../types";
import { InsufficientStockError, ValidationError } from "../errors";
import { computeWeightedAverage, convertToBase, sortLots } from "../valuation";
import { CatalogManager } from "./catalog";
import { WarehouseManager } from "./warehouse";
import { EventBus } from "./eventBus";

export interface StockOptions {
  defaultValuation: ValuationMethod;
  forbidExpiredShipment: boolean;
}

export class StockManager {
  constructor(
    private lots: Map<UUID, BatchLot>,
    private movements: Movement[],
    private catalog: CatalogManager,
    private warehouses: WarehouseManager,
    private bus: EventBus,
    private options: StockOptions
  ) {}

  getLotsMap() {
    return this.lots;
  }
  getMovements(): Movement[] {
    return [...this.movements];
  }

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
    if (quantity <= 0)
      throw new ValidationError("Quantité de réception doit être > 0");
    if (unitCost < 0) throw new ValidationError("Coût unitaire négatif");
    this.ensureProductAndWarehouse(productId, warehouseId);
    const product = this.catalog.getMap().get(productId)!;
    const qBase = opts?.uom
      ? convertToBase(quantity, opts.uom, product.uom, product.uomConversions)
      : quantity;
    const lot: BatchLot = {
      id: uuidv4(),
      productId,
      warehouseId,
      quantity: qBase,
      reserved: 0,
      unitCost,
      receivedAt,
      status: opts?.status ?? "ACTIVE",
    } as BatchLot;
    if (opts?.expiresAt) (lot as any).expiresAt = opts.expiresAt;
    if (opts?.bin) (lot as any).bin = opts.bin;
    this.lots.set(lot.id, lot);
    this.logMovement({
      type: "RECEIVE",
      productId,
      warehouseId,
      quantity: qBase,
      unitCost,
      lotIds: [lot.id],
    });
    this.bus.emit("lot.created", { lot });
    return lot;
  }

  reserve(
    productId: UUID,
    warehouseId: UUID,
    quantity: number,
    method?: ValuationMethod
  ): UUID[] {
    if (quantity <= 0)
      throw new ValidationError("Quantité de réservation doit être > 0");
    const lots = this.getLots(productId, warehouseId);
    const sorted = sortLots(lots, method ?? this.options.defaultValuation);
    let remaining = quantity;
    const used: UUID[] = [];
    for (const lot of sorted) {
      const avail = lot.quantity - lot.reserved;
      if (avail <= 0) continue;
      const take = Math.min(avail, remaining);
      lot.reserved += take;
      used.push(lot.id);
      remaining -= take;
      if (remaining === 0) break;
    }
    if (remaining > 0)
      throw new InsufficientStockError(
        `Demande: ${quantity}, disponible: ${quantity - remaining}`
      );
    this.logMovement({
      type: "RESERVE",
      productId,
      warehouseId,
      quantity,
      lotIds: used,
    });
    return used;
  }

  release(
    productId: UUID,
    warehouseId: UUID,
    quantity: number,
    lotPreference?: UUID[]
  ): void {
    if (quantity <= 0)
      throw new ValidationError("Quantité de libération doit être > 0");
    const lots = this.getLots(productId, warehouseId);
    const ordered = lotPreference?.length
      ? lotPreference.map((id) => this.lots.get(id)!).filter(Boolean)
      : lots;
    let remaining = quantity;
    const used: UUID[] = [];
    for (const lot of ordered) {
      const releasable = Math.min(lot.reserved, remaining);
      if (releasable > 0) {
        lot.reserved -= releasable;
        used.push(lot.id);
        remaining -= releasable;
      }
      if (remaining === 0) break;
    }
    if (remaining > 0)
      throw new ValidationError("Réservation insuffisante à libérer");
    this.logMovement({
      type: "RELEASE",
      productId,
      warehouseId,
      quantity,
      lotIds: used,
    });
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
    if (quantity <= 0)
      throw new ValidationError("Quantité d'expédition doit être > 0");
    let lots = this.getLots(productId, warehouseId);
    if (this.options.forbidExpiredShipment) {
      const now = at;
      lots = lots.filter(
        (l) => !l.expiresAt || l.expiresAt.getTime() > now.getTime()
      );
    }
    lots = lots.filter((l) => (l.status ?? "ACTIVE") === "ACTIVE");
    const product = this.catalog.getMap().get(productId)!;
    const qtyBase = opts?.uom
      ? convertToBase(quantity, opts.uom, product.uom, product.uomConversions)
      : quantity;
    const valuation = method ?? this.options.defaultValuation;
    const selected = sortLots(lots, valuation);
    let remaining = qtyBase;
    let totalCost = 0;
    const lotBreakdown: { lotId: UUID; qty: number; unitCost: number }[] = [];
    if (valuation === "WEIGHTED_AVERAGE") {
      const avg = computeWeightedAverage(lots);
      for (const lot of selected) {
        const avail = lot.quantity;
        if (avail <= 0) continue;
        const take = Math.min(avail, remaining);
        const fromReserved = Math.min(lot.reserved, take);
        lot.reserved -= fromReserved;
        lot.quantity -= take;
        totalCost += take * avg;
        lotBreakdown.push({ lotId: lot.id, qty: take, unitCost: avg });
        remaining -= take;
        if (remaining === 0) break;
      }
    } else {
      for (const lot of selected) {
        const avail = lot.quantity;
        if (avail <= 0) continue;
        const take = Math.min(avail, remaining);
        const fromReserved = Math.min(lot.reserved, take);
        lot.reserved -= fromReserved;
        lot.quantity -= take;
        totalCost += take * lot.unitCost;
        lotBreakdown.push({ lotId: lot.id, qty: take, unitCost: lot.unitCost });
        remaining -= take;
        if (remaining === 0) break;
      }
    }
    if (remaining > 0)
      throw new InsufficientStockError(
        `Demande: ${qtyBase}, disponible: ${qtyBase - remaining}`
      );
    this.logMovement({
      type: "SHIP",
      productId,
      warehouseId,
      quantity: -Math.abs(qtyBase),
      lotIds: lotBreakdown.map((b) => b.lotId),
      at,
    });
    for (const b of lotBreakdown) {
      const lot = this.lots.get(b.lotId)!;
      if (lot.quantity === 0 && lot.reserved === 0) {
        this.lots.delete(lot.id);
        this.bus.emit("lot.deleted", { lotId: lot.id });
      }
    }
    return { cost: totalCost, lotBreakdown };
  }

  adjust(
    productId: UUID,
    warehouseId: UUID,
    quantityDelta: number,
    unitCost?: number,
    at = new Date()
  ): void {
    this.ensureProductAndWarehouse(productId, warehouseId);
    if (quantityDelta === 0) return;
    if (quantityDelta > 0) {
      this.receive(productId, warehouseId, quantityDelta, unitCost ?? 0, at);
    } else {
      this.ship(productId, warehouseId, Math.abs(quantityDelta), "FIFO", at);
    }
    const payload: any = {
      type: "ADJUST",
      productId,
      warehouseId,
      quantity: quantityDelta,
      at,
    };
    if (unitCost !== undefined) payload.unitCost = unitCost;
    this.logMovement(payload);
  }

  transfer(
    productId: UUID,
    fromWarehouseId: UUID,
    toWarehouseId: UUID,
    quantity: number,
    method?: ValuationMethod,
    at = new Date()
  ): void {
    if (fromWarehouseId === toWarehouseId)
      throw new ValidationError("Transfert vers le même entrepôt");
    const sourceLots = this.getLots(productId, fromWarehouseId);
    const avg = computeWeightedAverage(sourceLots);
    const shipment = this.ship(
      productId,
      fromWarehouseId,
      quantity,
      method,
      at
    );
    const unitCost = avg;
    this.receive(productId, toWarehouseId, quantity, unitCost, at);
    this.logMovement({
      type: "TRANSFER",
      productId,
      warehouseId: fromWarehouseId,
      quantity: -Math.abs(quantity),
      lotIds: shipment.lotBreakdown.map((b) => b.lotId),
      at,
    });
  }

  internalTransferBin(
    productId: UUID,
    warehouseId: UUID,
    quantity: number,
    fromBin: string,
    toBin: string,
    method?: ValuationMethod,
    at = new Date()
  ): UUID {
    if (quantity <= 0)
      throw new ValidationError("Quantité de transfert interne doit être > 0");
    let lots = this.getLots(productId, warehouseId).filter(
      (l) => l.bin === fromBin
    );
    const valuation = method ?? this.options.defaultValuation;
    const selected = sortLots(lots, valuation);
    const avgForWA =
      valuation === "WEIGHTED_AVERAGE" ? computeWeightedAverage(lots) : 0;
    let remaining = quantity;
    let totalCost = 0;
    const consumed: { lot: BatchLot; qty: number }[] = [];
    for (const lot of selected) {
      const avail = lot.quantity;
      if (avail <= 0) continue;
      const take = Math.min(avail, remaining);
      const fromReserved = Math.min(lot.reserved, take);
      lot.reserved -= fromReserved;
      lot.quantity -= take;
      totalCost +=
        take * (valuation === "WEIGHTED_AVERAGE" ? avgForWA : lot.unitCost);
      consumed.push({ lot, qty: take });
      remaining -= take;
      if (remaining === 0) break;
    }
    if (remaining > 0)
      throw new InsufficientStockError(
        `Demande: ${quantity}, disponible: ${quantity - remaining}`
      );
    const newLot = this.receive(
      productId,
      warehouseId,
      quantity,
      totalCost / quantity,
      at,
      { bin: toBin, status: "ACTIVE" }
    );
    /* c8 ignore start */
    this.logMovement({
      type: "TRANSFER_INTERNAL",
      productId,
      warehouseId,
      quantity,
      lotIds: [newLot.id],
      at,
      meta: { fromBin, toBin },
    });
    /* c8 ignore stop */
    for (const { lot } of consumed) {
      if (lot.quantity === 0 && lot.reserved === 0) {
        this.lots.delete(lot.id);
        this.bus.emit("lot.deleted", { lotId: lot.id });
      } else {
        this.bus.emit("lot.updated", { lot });
      }
    }
    return newLot.id;
  }

  applyLandedCost(
    productId: UUID,
    warehouseId: UUID,
    lotIds: UUID[],
    totalCost: number,
    at = new Date()
  ): void {
    if (totalCost === 0) return;
    const lots = lotIds
      .map((id) => this.lots.get(id))
      .filter(Boolean) as BatchLot[];
    if (!lots.length) return;
    const totalValue = lots.reduce((s, l) => s + l.quantity * l.unitCost, 0);
    for (const lot of lots) {
      const share =
        totalValue === 0 ? 0 : (lot.quantity * lot.unitCost) / totalValue;
      const addPerUnit = (totalCost * share) / (lot.quantity || 1);
      lot.unitCost += addPerUnit;
    }
    this.logMovement({
      type: "LANDED_COST",
      productId,
      warehouseId,
      quantity: 0,
      lotIds,
      at,
      meta: { totalCost },
    });
  }

  revalue(
    productId: UUID,
    warehouseId: UUID,
    newUnitCost: number,
    at = new Date()
  ): void {
    if (newUnitCost < 0)
      throw new ValidationError("Nouveau coût unitaire négatif");
    const lots = this.getLots(productId, warehouseId);
    for (const lot of lots) lot.unitCost = newUnitCost;
    this.logMovement({
      type: "REVALUE",
      productId,
      warehouseId,
      quantity: 0,
      unitCost: newUnitCost,
      at,
    });
  }

  rmaReceive(
    productId: UUID,
    warehouseId: UUID,
    quantity: number,
    unitCost: number,
    at = new Date(),
    opts?: { expiresAt?: Date; bin?: string; uom?: string; reasonCode?: string }
  ): BatchLot {
    const receiveOpts: any = { status: "QUARANTINE" };
    if (opts?.expiresAt) receiveOpts.expiresAt = opts.expiresAt;
    if (opts?.bin) receiveOpts.bin = opts.bin;
    if (opts?.uom) receiveOpts.uom = opts.uom;
    const lot = this.receive(
      productId,
      warehouseId,
      quantity,
      unitCost,
      at,
      receiveOpts
    );
    const move: any = {
      type: "RMA_RECEIVE",
      productId,
      warehouseId,
      quantity,
      unitCost,
      lotIds: [lot.id],
      at,
    };
    if (opts?.reasonCode) move.reasonCode = opts.reasonCode;
    this.logMovement(move);
    return lot;
  }

  getStockLevel(productId: UUID, warehouseId?: UUID): StockLevel {
    const lots = this.getLots(productId, warehouseId);
    let onHand = 0;
    let reserved = 0;
    for (const lot of lots) {
      onHand += lot.quantity;
      reserved += lot.reserved;
    }
    const available = onHand - reserved;
    return { onHand, available, reserved };
  }

  snapshot(productId: UUID, warehouseId: UUID): InventorySnapshot {
    const lots = this.getLots(productId, warehouseId);
    const avg = computeWeightedAverage(lots);
    const level = this.getStockLevel(productId, warehouseId);
    return {
      productId,
      warehouseId,
      onHand: level.onHand,
      available: level.available,
      reserved: level.reserved,
      avgCost: avg,
      value: level.available * avg,
    };
  }

  valuation(
    productId: UUID,
    warehouseId: UUID,
    method?: ValuationMethod
  ): number {
    const lots = this.getLots(productId, warehouseId);
    if ((method ?? this.options.defaultValuation) === "WEIGHTED_AVERAGE") {
      const avg = computeWeightedAverage(lots);
      return lots.reduce((s, l) => s + l.quantity * avg, 0);
    }
    return lots.reduce((s, l) => s + l.quantity * l.unitCost, 0);
  }

  // internals
  private getLots(productId: UUID, warehouseId?: UUID): BatchLot[] {
    this.catalog.ensureProduct(productId);
    const arr = [...this.lots.values()].filter(
      (l) =>
        l.productId === productId &&
        (!warehouseId || l.warehouseId === warehouseId)
    );
    if (warehouseId) this.warehouses.ensureWarehouse(warehouseId);
    return arr;
  }

  private ensureProductAndWarehouse(productId: UUID, warehouseId: UUID): void {
    this.catalog.ensureProduct(productId);
    this.warehouses.ensureWarehouse(warehouseId);
  }

  private logMovement(m: Omit<Movement, "id" | "at"> & { at?: Date }): void {
    const movement: Movement = { id: uuidv4(), at: m.at ?? new Date(), ...m };
    this.movements.push(movement);
    this.bus.emit("movement.created", movement);
  }
}
