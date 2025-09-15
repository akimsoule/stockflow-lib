import { Product, UUID } from "../types";
import { NotFoundError, ValidationError } from "../errors";
import { v4 as uuidv4 } from "uuid";

export class CatalogManager {
  constructor(private products = new Map<UUID, Product>()) {}

  getMap() {
    return this.products;
  }

  addProduct(p: Omit<Product, "id"> & { id?: UUID }): Product {
    const id = p.id ?? uuidv4();
    if (this.products.has(id))
      throw new ValidationError(`Produit déjà existant: ${id}`);
    const base = { id, sku: p.sku, name: p.name, uom: p.uom } as Product;
    if ((p as any).uomConversions)
      (base as any).uomConversions = (p as any).uomConversions;
    if (p.reorderPoint !== undefined)
      (base as any).reorderPoint = p.reorderPoint;
    this.products.set(id, base);
    return base;
  }

  setReorderPoint(productId: UUID, point: number): void {
    const p = this.products.get(productId);
    if (!p) throw new NotFoundError("Produit", productId);
    if (point < 0) throw new ValidationError("Reorder point négatif");
    p.reorderPoint = point;
  }

  ensureProduct(productId: UUID): void {
    if (!this.products.has(productId))
      throw new NotFoundError("Produit", productId);
  }
}
