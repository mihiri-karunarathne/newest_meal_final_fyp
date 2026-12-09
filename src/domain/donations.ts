/**
 * Shared donation unit rules (DEF-DR-05):
 * For Schedule 1 items, the unit must match the item's base unit family so
 * deductions are always accurate (e.g. "each" items cannot be entered in "kg").
 */
export const ALL_DONATION_UNITS = ['kg', 'g', 'each', 'packets', 'litres', 'ml'] as const;

export function getAllowedDonationUnits(baseUnit?: string | null): string[] {
  if (!baseUnit) return ['kg', 'each', 'packets', 'litres'];
  const normalized = baseUnit.trim().toLowerCase();
  if (normalized === 'g') return ['kg', 'g'];
  if (normalized === 'kg') return ['kg'];
  if (normalized === 'ml') return ['litres', 'ml'];
  if (normalized === 'litres' || normalized === 'l') return ['litres'];
  return [baseUnit.trim()];
}

export function getDefaultDonationUnit(baseUnit?: string | null): string {
  const allowed = getAllowedDonationUnits(baseUnit);
  return allowed[0] ?? 'kg';
}
