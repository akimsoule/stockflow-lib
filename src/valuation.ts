import type { BatchLot, ValuationMethod } from './types';
import { D } from './utils/decimal';

export function sortLots(lots: BatchLot[], method: ValuationMethod): BatchLot[] {
  const cloned = [...lots];
  if (method === 'FIFO') {
    cloned.sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
  } else if (method === 'LIFO') {
    cloned.sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime());
  } else if (method === 'FEFO') {
    // First Expired, First Out: trier par date d'expiration la plus proche, puis par réception
    cloned.sort((a, b) => {
      const ax = a.expiresAt?.getTime() ?? Number.POSITIVE_INFINITY;
      const bx = b.expiresAt?.getTime() ?? Number.POSITIVE_INFINITY;
      if (ax !== bx) return ax - bx;
      return a.receivedAt.getTime() - b.receivedAt.getTime();
    });
  } else {
    // Weighted average doesn't need sorting for consumption, but use FIFO as neutral order
    cloned.sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
  }
  return cloned;
}

export function computeWeightedAverage(lots: BatchLot[]): number {
  const total = lots.reduce(
    (acc, l) => ({ qty: acc.qty.plus(l.quantity), val: acc.val.plus(D(l.quantity).times(l.unitCost)) }),
    { qty: D(0), val: D(0) }
  );
  return total.qty.isZero() ? 0 : total.val.div(total.qty).toNumber();
}

export function convertToBase(quantity: number, uom: string, productBaseUom: string, conversions?: Record<string, number>): number {
  if (uom === productBaseUom) return quantity;
  const factor = conversions?.[uom];
  if (!factor) throw new Error(`Conversion UoM manquante: ${uom} -> ${productBaseUom}`);
  return quantity * factor;
}
