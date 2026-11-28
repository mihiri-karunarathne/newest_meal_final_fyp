# 15 Security and Privacy Specification

## Applicable requirements
- Sri Lanka Personal Data Protection Act No. 9 of 2022 (patient personal data: collect minimum, purpose-limited, secure, retained only as needed).
- MOH Circular 01-21/2015 controls: MO authorisation (para 7.5, 7.7), authorised approval before release (para 9.4), separation of ordering and receiving (para 11.1), daily authentication of records (para 9.1).
- Thesis NFR1–NFR3.
- Hospital/Ministry ICT policy [NEEDS INPUT: name of applicable policy, if any].

## Data classification
| Class | Examples | Handling |
|---|---|---|
| Personal (patient) | Name, age, sex, BHT, foods to avoid | Ward-scoped access; never in logs or email subjects; minimal fields only — no diagnosis stored |
| Operational | Orders, prices, limits, receipts | Role-based |
| Credentials | Passwords, SMTP password | Hashed / encrypted |

Diet type can imply a condition (e.g. kidney diet). Treat diet data as personal data. Supplier emails contain **no patient data** — item totals only.

## Authentication
- Username + password; usernames assigned by Admin.
- Password: min 10 characters, block the 10,000 most common passwords, no forced periodic change; must change on first login and after admin reset.
- Hash: argon2id (memory ≥ 19 MiB, iterations ≥ 2).
- Lockout: 5 failures / 15 min per username → 15-min lock; audit both.
- Optional TOTP second factor for ADMIN and APPROVER (P2).

## Authorisation
- RBAC per 04_USER_ROLES_AND_PERMISSIONS, enforced server-side in `rbac.ts` on every request.
- Ward scope for MO and NO on every patient query (filter in repository, not in UI).
- Separation of duties checked in services: approver ≠ submitter; receiver ∉ {submitter, approver}; scale verification step 2 ≠ step 1.
- Admin has no clinical write rights.

## Sessions
- Server-side session (database), cookie `HttpOnly; Secure; SameSite=Lax`.
- Absolute expiry 8 h; idle lock 15 min (re-enter password or 4–6 digit PIN set by user, P2) — shared ward devices.
- Logout invalidates session server-side. Session rotated at login and privilege change.

## Encryption
- TLS 1.2+ everywhere (Caddy, automatic certificates or hospital-issued certificate on intranet).
- At rest: database disk encryption on host (LUKS/BitLocker) [NEEDS INPUT: hospital server OS]; SMTP password encrypted with app key (AES-256-GCM); backups encrypted (age or GPG) before leaving the server.
- Secrets only in environment variables / Docker secrets; never in the repository.

## Secure API handling
- Zod validation on every input; reject unknown fields.
- Prisma parameterised queries only; no raw SQL with string concatenation.
- Output encoding by React; no `dangerouslySetInnerHTML`.
- Security headers: CSP (self only), HSTS, X-Content-Type-Options, Referrer-Policy, frame-ancestors none.
- CSRF protection for state-changing requests.
- File downloads generated server-side; no user-uploaded files in P1 (Excel import P2: size limit 5 MB, type check, parse in worker).

## Audit logging
Append-only `AuditLog` (DB trigger prevents change): login/logout/failures, every create/update/delete, diet changes (before/after), ward confirmations, freezes (incl. recovered), order submit/approve/return/cancel, dispatch attempts, receipts, shortages, exports and emails (who, what report, recipients), settings changes, scale verification, user/role changes. Viewable by Admin, Approving Officer, Management; exportable.

## Data retention and deletion
Per 12_DATABASE_DESIGN §5. No hard deletes of operational records; deactivate users; anonymise patient names after retention period by scheduled job (requires Admin confirmation of the run).

## Backup security
Nightly encrypted `pg_dump`, 30 daily + 12 monthly copies, one copy off the server (hospital-approved location). Restore test monthly (19_OPERATIONS). Backup keys held by two named officers [NEEDS INPUT].

## Reminder and vendor emails (v1.1)
- Diet reminder emails go only to the MO's registered address; content: ward, closing time, bed and BHT numbers, link. No names, no diet details. Subject contains ward and time only.
- Ready-made meal vendor emails contain counts per ward and packet type only; no patient identifiers.

## Privacy by design
- Collect only fields in PAT-01. No NIC, address or phone for patients.
- Reports with patient names (Health 31, 32) only for roles that already see those wards.
- Email of patient-level reports: internal addresses only (domain allow-list setting); supplier emails never contain patient data.

## Security testing
See 16_TEST_STRATEGY §Security: role matrix tests, separation tests, OWASP ZAP baseline scan, dependency audit, secret scan (gitleaks).
