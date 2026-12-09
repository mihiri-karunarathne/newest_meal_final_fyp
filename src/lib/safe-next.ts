/**
 * Shared open-redirect guard (DEF-SEC-01) used by both src/app/(app)/layout.tsx
 * and src/app/login/page.tsx.
 *
 * Guarantees the returned destination is strictly an internal same-origin path:
 * - Rejects control characters (CR, LF, NUL, TAB, etc.)
 * - Rejects backslashes ("\" anywhere, including percent-encoded %5c)
 * - Rejects protocol-relative prefixes ("//" or "/\") and external schemes (https:, javascript:, data:, etc.)
 * - Rejects redirect loops back to /login
 */
const DUMMY_ORIGIN = 'https://dietdesk.local';

export function safeNext(raw: string | null | undefined, fallback = '/'): string {
  if (typeof raw !== 'string') return fallback;
  const candidate = raw.trim();
  if (!candidate) return fallback;

  // Reject any ASCII control character (0x00–0x1F, 0x7F)
  if (/[\u0000-\u001F\u007F]/.test(candidate)) return fallback;

  // Reject backslash anywhere (raw or percent-encoded) — browsers normalize "/\evil" -> "//evil"
  if (candidate.includes('\\') || /%5c/i.test(candidate)) return fallback;

  // Must start with a single "/" and never "//" or "/\"
  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.startsWith('/\\')) {
    return fallback;
  }

  try {
    const parsed = new URL(candidate, DUMMY_ORIGIN);
    if (parsed.origin !== DUMMY_ORIGIN) return fallback;
    if (!parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//')) return fallback;
    if (parsed.pathname.includes('\\')) return fallback;
    if (parsed.pathname === '/login' || parsed.pathname.startsWith('/login/')) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
