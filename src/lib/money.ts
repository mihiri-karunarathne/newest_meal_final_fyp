import Decimal from 'decimal.js';

export function formatRs(amount: number | string | Decimal): string {
  const num = Number(new Decimal(amount).toFixed(2));
  return `Rs. ${num.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
