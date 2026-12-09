import { AppError } from '@/lib/errors';

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ATTEMPTS_PER_IP = 20;

const ipAttempts = new Map<string, number[]>();

function prune(now: number, list: number[]): number[] {
  const cutoff = now - WINDOW_MS;
  return list.filter((ts) => ts > cutoff);
}

/**
 * Per-IP login rate limit (C-17.9): 20 attempts per 15 minutes -> HTTP 429.
 * Works alongside per-username 5-failure DB account lockout.
 */
export function recordAndCheckLoginIpRateLimit(ip: string | null | undefined): void {
  const key = (ip || 'unknown').trim() || 'unknown';
  const now = Date.now();
  const recent = prune(now, ipAttempts.get(key) ?? []);
  if (recent.length >= MAX_ATTEMPTS_PER_IP) {
    ipAttempts.set(key, recent);
    throw new AppError(
      'RATE_LIMIT',
      'Too many sign-in attempts. Try again in 15 minutes.',
      429,
    );
  }
  recent.push(now);
  ipAttempts.set(key, recent);

  // Periodic map cap to prevent unbounded memory growth
  if (ipAttempts.size > 2000) {
    for (const [k, v] of ipAttempts.entries()) {
      const kept = prune(now, v);
      if (kept.length === 0) ipAttempts.delete(k);
      else ipAttempts.set(k, kept);
    }
  }
}

export function clearLoginIpRateLimit(ip?: string): void {
  if (ip) ipAttempts.delete(ip);
  else ipAttempts.clear();
}
