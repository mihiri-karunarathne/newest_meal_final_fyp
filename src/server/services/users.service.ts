import { EmailKind, EmailStatus } from '@prisma/client';
import { prisma } from '@/server/db';
import { sendDietDeskEmail } from '@/server/email/mailer';

export type StaffAccountStatus = 'ACTIVE' | 'WAITING_FIRST_LOGIN' | 'LOCKED' | 'DEACTIVATED';

export const STAFF_STATUS_LABELS: Record<StaffAccountStatus, string> = {
  ACTIVE: 'Active',
  WAITING_FIRST_LOGIN: 'Waiting for first sign-in',
  LOCKED: 'Locked',
  DEACTIVATED: 'Deactivated',
};

export function computeStaffStatus(u: {
  active: boolean;
  lockedUntil: Date | null;
  mustChangePassword: boolean;
  lastLoginAt: Date | null;
}): StaffAccountStatus {
  if (!u.active) return 'DEACTIVATED';
  if (u.lockedUntil && u.lockedUntil > new Date()) return 'LOCKED';
  if (u.mustChangePassword && !u.lastLoginAt) return 'WAITING_FIRST_LOGIN';
  return 'ACTIVE';
}

export function formatColomboDdMmYyyyHhMm(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Colombo',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
}

/**
 * Sends E-14 (new account / resend) or E-15 (admin password reset).
 * - Never includes patient data.
 * - Never puts the temporary password in the subject or EmailLog metadata.
 */
export async function sendAccountTempPasswordEmail(params: {
  emailCode: 'E-14' | 'E-15';
  userId: string;
  toEmail: string;
  fullName: string;
  username: string;
  tempPassword: string;
  expiresAt: Date;
  resetAt?: Date;
}): Promise<{ emailLogId: string; refNo: string; status: EmailStatus; error?: string }> {
  const hospital = await prisma.hospital.findFirst({ select: { name: true } });
  const hospitalName = hospital?.name || 'Base Hospital';
  const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const loginHref = `${appUrl}/login`;
  const expiresLabel = formatColomboDdMmYyyyHhMm(params.expiresAt);
  const resetLabel = params.resetAt ? formatColomboDdMmYyyyHhMm(params.resetAt) : formatColomboDdMmYyyyHhMm(new Date());

  const isReset = params.emailCode === 'E-15';
  const subject = isReset
    ? `DietDesk password reset — ${hospitalName}`
    : `Your DietDesk account details — ${hospitalName}`;

  const titleLine = isReset
    ? 'Your DietDesk password was reset'
    : 'Your DietDesk account is ready';

  const introText = isReset
    ? `Your password was reset by the Hospital Administrator on ${resetLabel}. If you did not ask for this, contact them immediately. You must set a new password the first time you sign in.`
    : `A DietDesk account has been created for you at ${hospitalName}. You must set a new password the first time you sign in.`;

  return sendDietDeskEmail({
    emailCode: params.emailCode,
    kind: EmailKind.ALERT,
    to: [params.toEmail],
    subject,
    titleLine,
    greeting: `Dear ${params.fullName},`,
    introText,
    facts: [
      { label: 'Hospital', value: hospitalName },
      { label: 'Username (cannot be changed)', value: params.username },
      { label: 'Temporary password', value: params.tempPassword },
      { label: 'Temporary password expires', value: `This temporary password expires on ${expiresLabel}` },
    ],
    actionButton: {
      label: 'Sign in to DietDesk',
      href: loginHref,
    },
    closingText:
      'Your username cannot be changed. Never share your password. The Hospital Administrator cannot see it.',
    containsPatientNames: false,
    relatedId: params.userId,
  });
}
