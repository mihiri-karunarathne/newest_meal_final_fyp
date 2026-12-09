export const ROLE_DISPLAY_NAMES: Record<string, string> = {
  MO: 'Medical Officer',
  NUTRITION_MO: 'Nutrition Clinical Officer',
  NO: 'Nursing Officer',
  CLERK: 'Diet Clerk',
  APPROVER: 'Approving Officer',
  RECEIVING: 'Receiving Officer / Kitchen',
  OVERSEER: 'Overseer',
  ADMIN: 'Hospital Administrator',
  MGMT: 'Management',
};

export function formatRoleLabel(role: string): string {
  return ROLE_DISPLAY_NAMES[role] ?? role;
}

export function formatDesignation(designation: string | null | undefined, roles?: string[]): string {
  const d = (designation ?? '').trim();
  if (/^(system\s+)?administrator$/i.test(d) || /^it\s+admin$/i.test(d)) {
    return 'Hospital Administrator';
  }
  if (!d && roles?.includes('ADMIN')) {
    return 'Hospital Administrator';
  }
  return d || 'Staff';
}
