import { Role } from '@prisma/client';
import { AppError } from '@/lib/errors';
import { SessionUser } from './auth/session';

export type Action =
  | 'patient:view'
  | 'patient:write'
  | 'diet:view'
  | 'diet:write'
  | 'diet-needed:raise'
  | 'ward:confirm'
  | 'day:view'
  | 'day:freeze-manual'
  | 'order:view'
  | 'order:manage'
  | 'order:approve'
  | 'receiving:write'
  | 'donation:record'
  | 'donation:confirm'
  | 'donation:view'
  | 'meal-check:view'
  | 'meal-check:write'
  | 'situation:view'
  | 'situation:manage'
  | 'standby:view'
  | 'standby:manage'
  | 'distribution:view'
  | 'kitchen-status:view'
  | 'limit:view'
  | 'limit:manage'
  | 'employee:view'
  | 'employee:mark'
  | 'report:view'
  | 'report:schedule'
  | 'email-log:manage'
  | 'admin:manage'
  | 'scale:view'
  | 'scale:verify'
  | 'audit:view'
  | 'vendor:view'
  | 'vendor:manage'
  | 'vendor-bill:view'
  | 'vendor-bill:manage'
  | 'vendor-review:write'
  | 'vendor-review:view-all'
  | 'vendor-review:resolve'
  | 'ward:view'
  | 'director:view'
  | 'account:self';

const ACTION_ROLES: Record<Action, Role[]> = {
  'patient:view': [Role.MO, Role.NUTRITION_MO, Role.NO, Role.CLERK, Role.APPROVER, Role.MGMT],
  'patient:write': [Role.NO],
  'diet:view': [Role.MO, Role.NUTRITION_MO, Role.NO, Role.CLERK, Role.APPROVER, Role.RECEIVING, Role.MGMT],
  'diet:write': [Role.MO, Role.NUTRITION_MO], // Circular para 7.5: Medical Officer / Nutrition Clinical Officer only
  'diet-needed:raise': [Role.NO],
  'ward:confirm': [Role.CLERK],
  'day:view': [Role.CLERK, Role.MGMT, Role.APPROVER, Role.ADMIN],
  'day:freeze-manual': [Role.ADMIN, Role.CLERK],
  'order:view': [Role.CLERK, Role.APPROVER, Role.RECEIVING, Role.MGMT],
  'order:manage': [Role.CLERK],
  'order:approve': [Role.APPROVER],
  'receiving:write': [Role.RECEIVING],
  'donation:record': [Role.CLERK],
  'donation:confirm': [Role.RECEIVING],
  'donation:view': [Role.CLERK, Role.RECEIVING, Role.MGMT, Role.APPROVER],
  'meal-check:view': [Role.MO, Role.NUTRITION_MO, Role.NO, Role.CLERK, Role.APPROVER, Role.RECEIVING, Role.MGMT],
  'meal-check:write': [Role.NO],
  'situation:view': [Role.MO, Role.NUTRITION_MO, Role.NO, Role.CLERK, Role.APPROVER, Role.RECEIVING, Role.OVERSEER, Role.ADMIN, Role.MGMT],
  'situation:manage': [Role.CLERK],
  'standby:view': [Role.CLERK, Role.APPROVER, Role.RECEIVING, Role.ADMIN, Role.MGMT],
  'standby:manage': [Role.ADMIN],
  'distribution:view': [Role.MO, Role.NUTRITION_MO, Role.NO, Role.CLERK, Role.APPROVER, Role.RECEIVING, Role.MGMT],
  'kitchen-status:view': [Role.CLERK, Role.RECEIVING, Role.APPROVER, Role.MGMT, Role.ADMIN],
  'limit:view': [Role.CLERK, Role.ADMIN, Role.APPROVER, Role.MGMT, Role.MO, Role.NUTRITION_MO],
  'limit:manage': [Role.CLERK, Role.ADMIN],
  'employee:view': [Role.CLERK, Role.APPROVER, Role.RECEIVING, Role.OVERSEER, Role.ADMIN, Role.MGMT],
  'employee:mark': [Role.OVERSEER],
  'report:view': [Role.MO, Role.NUTRITION_MO, Role.NO, Role.CLERK, Role.APPROVER, Role.RECEIVING, Role.OVERSEER, Role.ADMIN, Role.MGMT],
  'report:schedule': [Role.CLERK, Role.ADMIN],
  'email-log:manage': [Role.CLERK, Role.ADMIN],
  'admin:manage': [Role.ADMIN],
  'scale:view': [Role.MO, Role.NUTRITION_MO, Role.NO, Role.CLERK, Role.APPROVER, Role.RECEIVING, Role.OVERSEER, Role.ADMIN, Role.MGMT],
  'scale:verify': [Role.ADMIN, Role.MGMT, Role.APPROVER],
  'audit:view': [Role.APPROVER, Role.ADMIN, Role.MGMT],
  'vendor:view': [Role.ADMIN, Role.MGMT, Role.APPROVER],
  'vendor:manage': [Role.ADMIN],
  'vendor-bill:view': [Role.ADMIN, Role.MGMT, Role.APPROVER],
  'vendor-bill:manage': [Role.ADMIN],
  'vendor-review:write': [Role.CLERK, Role.RECEIVING, Role.APPROVER],
  'vendor-review:view-all': [Role.ADMIN, Role.MGMT],
  'vendor-review:resolve': [Role.ADMIN],
  'ward:view': [Role.MO, Role.NUTRITION_MO, Role.NO, Role.CLERK, Role.APPROVER, Role.RECEIVING, Role.OVERSEER, Role.ADMIN, Role.MGMT],
  'director:view': [Role.MGMT, Role.APPROVER, Role.ADMIN],
  'account:self': [Role.MO, Role.NUTRITION_MO, Role.NO, Role.CLERK, Role.APPROVER, Role.RECEIVING, Role.OVERSEER, Role.ADMIN, Role.MGMT],
};

export function hasAnyRole(user: SessionUser, roles: Role[]): boolean {
  return user.roles.some((r) => roles.includes(r));
}

export function assertCan(
  user: SessionUser,
  action: Action,
  resource?: { wardId?: string },
): void {
  const allowed = ACTION_ROLES[action];
  if (!hasAnyRole(user, allowed)) {
    throw new AppError(
      'FORBIDDEN',
      'Your role does not permit this action.',
      403,
    );
  }

  // Ward scope enforcement for MO and NO (when they do NOT also hold a hospital-wide role)
  if (resource?.wardId) {
    const hasHospitalWideRole = hasAnyRole(user, [
      Role.CLERK,
      Role.APPROVER,
      Role.RECEIVING,
      Role.ADMIN,
      Role.MGMT,
    ]);
    const isWardScopedRole = hasAnyRole(user, [Role.MO, Role.NO, Role.NUTRITION_MO]);
    if (isWardScopedRole && !hasHospitalWideRole) {
      if (!user.wardIds.includes(resource.wardId)) {
        throw new AppError(
          'FORBIDDEN',
          'You only have access to your assigned wards.',
          403,
        );
      }
    }
  }
}

export function isNutritionMoOnly(user: SessionUser): boolean {
  return (
    hasAnyRole(user, [Role.NUTRITION_MO]) &&
    !hasAnyRole(user, [
      Role.MO,
      Role.NO,
      Role.CLERK,
      Role.APPROVER,
      Role.RECEIVING,
      Role.ADMIN,
      Role.MGMT,
    ])
  );
}

export function getAllowedWardFilter(user: SessionUser): string[] | null {
  const hasHospitalWideRole = hasAnyRole(user, [
    Role.CLERK,
    Role.APPROVER,
    Role.RECEIVING,
    Role.ADMIN,
    Role.MGMT,
  ]);
  if (hasHospitalWideRole) return null; // unrestricted
  return user.wardIds;
}
