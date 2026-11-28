# Decision Log

| Date | Decision | Options Considered | Reason | Impact |
|---|---|---|---|---|
| 2026-11-28 | Use `@node-rs/argon2` for password hashing | `argon2` (node-gyp), `bcryptjs`, `@node-rs/argon2` | Prebuilt N-API binaries for Windows & Linux with genuine argon2id (`memoryCost: 19456`, `timeCost: 2`) matching `15_SECURITY` | Zero C++ build tool failures; full spec compliance |
| 2026-11-28 | Self-host Atkinson Hyperlegible via `@fontsource/atkinson-hyperlegible` | Google Fonts CDN, local `.woff2`, Fontsource | Eliminates all external network calls from the app (`15_SECURITY` §10) while keeping exact typography (`10_DESIGN_SYSTEM`) | Works completely offline on hospital intranet |
| 2026-11-28 | Server-side DB sessions (`UserSession` + HttpOnly `SameSite=Lax` cookie) | JWT stateless, DB session | Enables immediate server-side logout invalidation and 8h expiry / 15m idle tracking (`15_SECURITY`) | Full control over shared ward device sessions |
| 2026-11-28 | PostgreSQL triggers in `prisma/triggers.sql` for immutability & partial unique indexes | App-only checks vs DB triggers | Enforces `12_DATABASE_DESIGN` §4 (immutable `Snapshot`, `SnapshotLine`, `AuditLog`; 1 active patient per bed; `OTHER` >= 3 chars CHECK constraints) at the database layer | Verified in PostgreSQL integration tests |
| 2026-11-28 | Dev Compose PostgreSQL mapped to host port `5439` | Default `5432` vs `5439` | Avoids collision with any local Postgres instance already bound to `5432` on developer machines | Smooth one-command `docker compose -f docker/compose.dev.yml up -d` |
