import { cookies } from 'next/headers';
import { Role } from '@prisma/client';
import { hash, verify } from '@node-rs/argon2';
import { prisma } from '../db';
import { generateSessionToken, sha256 } from '../crypto';
import { writeAudit } from '../audit';
import { AppError } from '@/lib/errors';
import { formatDesignation } from '@/lib/role-labels';

export const SESSION_COOKIE = 'dietdesk_session';
const SESSION_HOURS = 8;
const IDLE_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes (C-17.8)
const LOCKOUT_MINUTES = 15;
const MAX_FAILED_ATTEMPTS = 5;

const COMMON_PASSWORDS = new Set([
  'password123', '1234567890', 'qwerty1234', 'hospital123', 'admin12345',
  'dietdesk12', 'welcome123', 'letmein123', 'password1234', 'abcdefghij',
]);

export interface SessionUser {
  id: string;
  username: string;
  fullName: string;
  designation: string;
  email: string | null;
  roles: Role[];
  wardIds: string[];
  mustChangePassword: boolean;
}

export function validatePasswordStrength(password: string): void {
  if (password.length < 10) {
    throw new AppError('VALIDATION', 'Password must be at least 10 characters long.', 400, 'password');
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    throw new AppError('VALIDATION', 'This password is too common. Choose a stronger password.', 400, 'password');
  }
}

export async function hashPassword(password: string): Promise<string> {
  return hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
}

export async function loginWithCredentials(
  username: string,
  password: string,
  ip?: string | null,
  userAgent?: string | null,
): Promise<{ user: SessionUser; token: string; expiresAt: Date }> {
  const user = await prisma.user.findUnique({
    where: { username: username.trim().toLowerCase() },
    include: { roles: true, wards: true },
  });

  if (!user || !user.active) {
    await writeAudit({
      action: 'LOGIN_FAILED',
      entity: 'User',
      entityId: user?.id ?? username,
      after: { reason: 'invalid_credentials' },
      ip,
    });
    throw new AppError('UNAUTHENTICATED', 'Username or password is incorrect.', 401);
  }

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) {
    const minsLeft = Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60000);
    throw new AppError(
      'RATE_LIMIT',
      `Account locked after repeated failed attempts. Try again in ${minsLeft} minute${minsLeft === 1 ? '' : 's'}.`,
      429,
    );
  }

  const valid = await verify(user.passwordHash, password).catch(() => false);
  if (!valid) {
    const nextFailed = user.failedLoginCount + 1;
    const lockedUntil =
      nextFailed >= MAX_FAILED_ATTEMPTS ? new Date(now.getTime() + LOCKOUT_MINUTES * 60 * 1000) : null;
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: nextFailed, lockedUntil },
    });
    await writeAudit({
      userId: user.id,
      action: lockedUntil ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED',
      entity: 'User',
      entityId: user.id,
      after: { failedLoginCount: nextFailed, lockedUntil },
      ip,
    });
    if (lockedUntil) {
      throw new AppError('RATE_LIMIT', 'Too many failed sign-in attempts. Account locked for 15 minutes.', 429);
    }
    throw new AppError('UNAUTHENTICATED', 'Username or password is incorrect.', 401);
  }

  // Enforce temporary password expiry (C-14.1)
  if (user.mustChangePassword && user.tempPasswordExpiresAt && user.tempPasswordExpiresAt < now) {
    await writeAudit({
      userId: user.id,
      action: 'LOGIN_FAILED',
      entity: 'User',
      entityId: user.id,
      after: { reason: 'temp_password_expired' },
      ip,
    });
    throw new AppError(
      'UNAUTHENTICATED',
      'Your temporary password has expired. Contact the Hospital Administrator.',
      401,
    );
  }

  const token = generateSessionToken();
  const expiresAt = new Date(now.getTime() + SESSION_HOURS * 60 * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: now },
    });
    await tx.userSession.create({
      data: {
        tokenHash: sha256(token),
        userId: user.id,
        expiresAt,
        lastActiveAt: now,
        ipAddress: ip ?? null,
        userAgent: userAgent ?? null,
      },
    });
    await writeAudit({
      userId: user.id,
      action: 'LOGIN_SUCCESS',
      entity: 'User',
      entityId: user.id,
      ip,
      tx,
    });
  });

  return {
    token,
    expiresAt,
    user: {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      designation: formatDesignation(
        user.designation,
        user.roles.map((r) => r.role),
      ),
      email: user.email,
      roles: user.roles.map((r) => r.role),
      wardIds: user.wards.map((w) => w.wardId),
      mustChangePassword: user.mustChangePassword,
    },
  };
}

const LAST_ACTIVE_THROTTLE_MS = 2 * 60 * 1000;

export async function getCurrentSessionTokenHash(): Promise<string | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  return token ? sha256(token) : null;
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const session = await prisma.userSession.findUnique({
    where: { tokenHash: sha256(token) },
    select: {
      id: true,
      expiresAt: true,
      lastActiveAt: true,
      user: {
        select: {
          id: true,
          username: true,
          fullName: true,
          designation: true,
          email: true,
          active: true,
          mustChangePassword: true,
          roles: { select: { role: true } },
          wards: { select: { wardId: true } },
        },
      },
    },
  });

  const now = new Date();
  const isIdleExpired = session
    ? now.getTime() - session.lastActiveAt.getTime() > IDLE_TIMEOUT_MS
    : false;
  if (!session || !session.user.active || session.expiresAt < now || isIdleExpired) {
    if (session) {
      await prisma.userSession.delete({ where: { id: session.id } }).catch(() => undefined);
    }
    return null;
  }

  // Throttle lastActiveAt writes (at most once per 2 minutes) to avoid an extra DB write on every request
  if (now.getTime() - session.lastActiveAt.getTime() > LAST_ACTIVE_THROTTLE_MS) {
    prisma.userSession
      .update({ where: { id: session.id }, data: { lastActiveAt: now } })
      .catch(() => undefined);
  }

  return {
    id: session.user.id,
    username: session.user.username,
    fullName: session.user.fullName,
    designation: formatDesignation(
      session.user.designation,
      session.user.roles.map((r) => r.role),
    ),
    email: session.user.email,
    roles: session.user.roles.map((r) => r.role),
    wardIds: session.user.wards.map((w) => w.wardId),
    mustChangePassword: session.user.mustChangePassword,
  };
}

export async function requireSessionUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    throw new AppError('UNAUTHENTICATED', 'Please sign in to continue.', 401);
  }
  return user;
}

export async function logoutCurrentSession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return;
  const session = await prisma.userSession.findUnique({ where: { tokenHash: sha256(token) } });
  if (session) {
    await prisma.userSession.delete({ where: { id: session.id } }).catch(() => undefined);
    await writeAudit({
      userId: session.userId,
      action: 'LOGOUT',
      entity: 'User',
      entityId: session.userId,
    });
  }
}

export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure:
      process.env.NODE_ENV === 'production' &&
      (process.env.VERCEL === '1' || (process.env.APP_URL?.startsWith('https://') ?? false)),
    path: '/',
    expires: expiresAt,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}
