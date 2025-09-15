import { UUID, Warehouse, WarehouseLocation } from "../types";
import { NotFoundError, ValidationError } from "../errors";
import { v4 as uuidv4 } from "uuid";

export class WarehouseManager {
  constructor(
    private warehouses = new Map<UUID, Warehouse>(),
    private locations = new Map<UUID, WarehouseLocation>()
  ) {}

  getWarehouseMap() {
    return this.warehouses;
  }
  getLocationMap() {
    return this.locations;
  }

  addWarehouse(w: Omit<Warehouse, "id"> & { id?: UUID }): Warehouse {
    const id = w.id ?? uuidv4();
    if (this.warehouses.has(id))
      throw new ValidationError(`Entrepôt déjà existant: ${id}`);
    const wh: Warehouse = { id, name: w.name };
    this.warehouses.set(id, wh);
    return wh;
  }

  addLocation(
    loc: Omit<WarehouseLocation, "id"> & { id?: UUID }
  ): WarehouseLocation {
    const id = loc.id ?? uuidv4();
    if (this.locations.has(id))
      throw new ValidationError(`Emplacement déjà existant: ${id}`);
    this.ensureWarehouse(loc.warehouseId);
    const wl: WarehouseLocation = {
      id,
      warehouseId: loc.warehouseId,
      code: loc.code,
    } as WarehouseLocation;
    if (loc.description) (wl as any).description = loc.description;
    this.locations.set(id, wl);
    return wl;
  }

  findLocationByCode(
    warehouseId: UUID,
    code: string
  ): WarehouseLocation | undefined {
    return [...this.locations.values()].find(
      (l) => l.warehouseId === warehouseId && l.code === code
    );
  }

  ensureWarehouse(warehouseId: UUID): void {
    if (!this.warehouses.has(warehouseId))
      throw new NotFoundError("Entrepôt", warehouseId);
  }
}
