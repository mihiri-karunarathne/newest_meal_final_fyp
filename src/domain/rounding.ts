import Decimal from 'decimal.js';

/**
 * Converts a quantity in baseUnit to orderUnit (e.g. g -> kg, ml -> l).
 * Does NOT round yet (BR-5.1: calculate in base units, round only once at order unit).
 */
export function convertToOrderUnit(qtyInBase: Decimal, baseUnit: string, orderUnit: string): Decimal {
  if (baseUnit === orderUnit) return qtyInBase;
  if (baseUnit === 'g' && orderUnit === 'kg') return qtyInBase.div(1000);
  if (baseUnit === 'ml' && orderUnit === 'l') return qtyInBase.div(1000);
  return qtyInBase;
}

/**
 * Rounds UP once to the nearest multiple of `step` (BR-5.1, A-07, TC-CAL-08).
 * Uses a small epsilon in Decimal arithmetic so exact multiples (e.g. 3.00 / 0.1) never bump up.
 */
export function roundUpToStep(qty: Decimal, step: Decimal): Decimal {
  if (qty.lte(0)) return new Decimal(0);
  if (step.lte(0)) return qty;
  const quotient = qty.div(step);
  const ceiled = quotient.toDecimalPlaces(9).ceil();
  return ceiled.mul(step).toDecimalPlaces(3);
}

/**
 * Formats an order quantity for display (kg/l with 2 decimals, counts as integers/clean decimals).
 */
export function formatOrderQty(qty: Decimal, orderUnit: string): string {
  if (orderUnit === 'kg' || orderUnit === 'l') {
    return `${qty.toFixed(2)} ${orderUnit}`;
  }
  return `${qty.toDecimalPlaces(2).toString()} ${orderUnit}`;
}
