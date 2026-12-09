export function compareWardCodes(a: { code: string }, b: { code: string }): number {
  const numA = parseInt(a.code.replace(/\D+/g, ''), 10);
  const numB = parseInt(b.code.replace(/\D+/g, ''), 10);
  if (!Number.isNaN(numA) && !Number.isNaN(numB) && numA !== numB) {
    return numA - numB;
  }
  return a.code.localeCompare(b.code, undefined, { numeric: true });
}

export function sortWardsNaturally<T extends { code: string }>(wards: T[]): T[] {
  return [...wards].sort(compareWardCodes);
}
