import Decimal from "decimal.js-light";

export { Decimal };

export const D = (n: number | string | Decimal) => new Decimal(n);
