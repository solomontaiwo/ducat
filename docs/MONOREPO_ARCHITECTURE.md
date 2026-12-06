# Ducat TypeScript Monorepo Architecture

Ducat uses an npm workspaces TypeScript monorepo modeled after a single-core, multi-shell architecture:

```text
ducat/
├── packages/
│   └── core/          # @ducat/core — shared TypeScript domain, E2E vault crypto, Supabase sync, CSV/receipts
├── apps/
│   ├── desktop/       # @ducat/desktop — Electron + TypeScript desktop shell (macOS ARM64, Windows x64/ARM64)
│   └── mobile/        # @ducat/mobile — React Native + Expo + Expo Router (iOS & Android)
└── src/               # Web app (Vite + React + TypeScript-enabled, deployed to Cloudflare)
```

## Shared Core (`packages/core`)

`@ducat/core` contains all platform-independent business logic and cryptographic contracts:
- **Domain & planning:** `Movement`, `RecurringRule`, `Ledger`, payday month cycles, recurring catch-up, end-of-month forecast, accent-insensitive search & filtering.
- **Money:** Minor-unit integer arithmetic, currency formatting, parsing, and recursive-descent expression evaluation.
- **Crypto (`crypto.ts`):** Byte-for-byte compatible AES-256-GCM, PBKDF2-SHA256 (600,000 iterations), HKDF-SHA256, P-256 ECDH device pairing, recovery key wrapping, passkey PRF unwrapping, and portable encrypted local backups (`ducat-local-encrypted-backup`). Uses an injectable `CryptoBackend` (WebCrypto by default; native adapter pluggable on mobile).
- **Cloud & Sync:** `DucatSupabaseClient` and `CloudVault` with offline pending queue and optimistic revision conflict retries.
- **Data transfer:** Formula-safe CSV export/import with FNV-1a deduplication, schema v2 backup codec, and multi-language OCR receipt parser.

## Commands

- `npm run typecheck` — Typechecks Web, `@ducat/core`, `@ducat/desktop`, and `@ducat/mobile`.
- `npm run lint` — ESLint across the repository.
- `npm test` — Runs unit & component tests (including `@ducat/core` ↔ Web crypto interop tests).
- `npm run test:db` — Runs Supabase schema & RLS tests.
- `npm run build` — Builds the production Web bundle (`dist/`).
- `npm run electron:build` — Builds the desktop web bundle and compiles Electron TypeScript (`apps/desktop/dist`).
- `npm run electron:dev` — Runs Electron locally against the Vite dev server or built `dist/`.
- `npm run mobile:start` — Starts Expo Metro bundler for iOS & Android (`apps/mobile`).
