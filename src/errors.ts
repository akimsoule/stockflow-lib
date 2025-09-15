export class StockflowError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StockflowError";
  }
}

export class NotFoundError extends StockflowError {
  constructor(entity: string, id: string) {
    super(`${entity} non trouvé: ${id}`);
    this.name = "NotFoundError";
  }
}

export class ValidationError extends StockflowError {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export class InsufficientStockError extends StockflowError {
  constructor(details: string) {
    super(`Stock insuffisant: ${details}`);
    this.name = "InsufficientStockError";
  }
}
