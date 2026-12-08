# CNC Costify AI — Project Memory

> **For Claude Code:** This file is your reference for working on CNC Costify AI.
> Read it at the start of every session before making changes.

---

## 1. Project Overview

**CNC Costify AI** is a SaaS platform that helps Thai CNC machine shops quote
parts in seconds instead of hours, by combining:

- **Desktop application (Electron)** — runs locally on Windows, contains AI
  vision pipeline, STEP file analysis, pricing engine, and Excel export.
- **Web backend (Node.js Express + Python Flask + SQLite)** — hosted on
  Hostinger VPS at `api.cnccostify.cloud`. Handles auth, quota, licensing,
  orders, AI key proxy (currently disabled), and admin operations.
- **Marketing website (Next.js 16 + Tailwind 4 + next-intl)** — deployed on
  Vercel at `www.cnccostify.cloud`. Bilingual (TH/EN). Source under `website/`.
- **Admin panel** — same Next.js app under `/[locale]/admin/*`. Email-gated
  via `ADMIN_EMAILS` env var.

**Company:** บริษัท เจ แนค (ประเทศไทย) จำกัด — J Nac (Thailand) Co., Ltd.

**Current source version:** V6.02 (release build/deployment must be verified separately)

**Runtime baseline:** Electron 42.11.11, PDF.js 6.4.299 (local legacy ESM), better-sqlite3 13.0.3. Backend/build Node.js must be >=22 and satisfy pinned dependencies' engines; rebuild native SQLite for the target Node/Electron ABI. End users use the bundled runtime.

---

## 2. Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│  Desktop (Electron 42 + Python OCC)            VPS Backend       │
│  ┌────────────────────────────────┐            ┌──────────────┐  │
│  │ electron/main.js               │            │ server.js    │  │
│  │  ├ webAuth.js  (sign-in flow)  │  HTTPS     │  - Express   │  │
│  │  ├ licenseManager.js  (Ed25519)│ ◀────────▶ │  - SQLite    │  │
│  │  ├ webSession.js  (DPAPI store)│            │  - PM2       │  │
│  │  └ preload.js  (IPC bridge)    │            └──────────────┘  │
│  └────────────────────────────────┘                              │
│  ┌────────────────────────────────┐            ┌──────────────┐  │
│  │ CNC_Costify_AI_V6.html         │            │ Vercel       │  │
│  │  - Main UI + Settings + Chat   │            │ www.cnc...   │  │
│  │  - License tab                 │            │ Next.js 16   │  │
│  │  - iframe → /aey               │            └──────────────┘  │
│  └────────────────────────────────┘                              │
│  ┌────────────────────────────────┐                              │
│  │ PDF_JPG_Costify.html (iframe)  │                              │
│  │  - AI batch analysis           │                              │
│  │  - Cache + resize + parallel   │                              │
│  └────────────────────────────────┘                              │
│  ┌────────────────────────────────┐                              │
│  │ Python Flask (port 5001/5002)  │                              │
│  │  - OpenCASCADE STEP volume     │                              │
│  └────────────────────────────────┘                              │
└──────────────────────────────────────────────────────────────────┘
```

---

## 3. Key Files & Their Purpose (DO NOT BREAK)

### Backend (Node.js)
| File | Purpose |
|---|---|
| `server.js` | Main Express backend — auth, quota, licenses, orders, AI routes |
| `lib/feedbackDb.js` | SQLite schema + migrations |
| `lib/desktopLink.js` | Auth-link flow + device tokens + quota |
| `lib/orderManager.js` | Plan/order logic, license issuance, validity periods |
| `lib/licenseSigner.js` | Ed25519 license.dat builder |
| `lib/authDb.js` | User CRUD + admin queries |
| `lib/email.js` | SMTP via Hostinger |

### Backend (Python)
| File | Purpose |
|---|---|
| `server.py` | Flask routes, local request security, and bounded STEP job admission |
| `step_geometry.py` / `step_worker.py` | Shared OpenCASCADE geometry and killable isolated STEP worker processes |
| `rthook_occ.py` | PyInstaller runtime hook for OCC |
| `CNC-Costify-AI.spec` / `.onefile.spec` | PyInstaller build specs |

### Desktop UI (HTML)
| File | Purpose |
|---|---|
| `CNC_Costify_AI_V6.html` | Main desktop UI (tabs: Home / PDF-JPG / Settings / License / Chat) |
| `PDF_JPG_Costify.html` | Loaded via `<iframe src="/aey">`. React + Tailwind. Batch AI analysis |
| `Assembly_File.html` | Multi-Assembly: STEP-authoritative geometry/quantity and matched PDF/BOM enrichment |
| `vendor/cnc-pricing-engine.js` | Shared existing pricing policy; do not change formulas during reliability work |
| `vendor/cnc-quote-snapshot.js` | Canonical numeric adapters for Home/PDF/Assembly Copy and Excel outputs |
| `vendor/cnc-preview-queue.js` / `vendor/cnc-pdfjs-loader.js` | Bounded cancellable previews and local modern PDF.js ESM loader |
| `vendor/cnc-step-thumbnail.js` / `vendor/cnc-image-hover.js` | Per-product STEP PNG cache for display and compact Multi-Assembly Excel images, plus temporary 5x hover previews; no quote-price or quantity mutation |
| `admin/index.html` | Standalone admin panel (legacy, separate app) |

### Desktop (Electron)
| File | Purpose |
|---|---|
| `electron/main.js` | Electron main process, IPC handlers, web sign-in flow, `cnc-costify://` deep links |
| `electron/preload.js` | `window.api`, `window.webAuth` IPC bridge |
| `electron/licenseManager.js` | Validates `.dat` files using `admin-key-2026` (Ed25519) + legacy keys |
| `electron/webAuth.js` | API client: sign-in, me, quota, license-report, AI proxy |
| `electron/webSession.js` | Encrypted token storage via Electron `safeStorage` (DPAPI) |
| `electron/activation.html` | Startup activation window — web sign-in OR license.dat import |

### Website (Next.js)
| Path | Purpose |
|---|---|
| `website/src/app/[locale]/page.tsx` | Home (Hero + Pain + Features + Pricing) |
| `website/src/app/[locale]/pricing/page.tsx` | 4-tier pricing cards |
| `website/src/app/[locale]/about/page.tsx` | About Us |
| `website/src/app/[locale]/features/page.tsx` | All features detail |
| `website/src/app/[locale]/docs/page.tsx` | User guide with TOC |
| `website/src/app/[locale]/download/page.tsx` | Installer download |
| `website/src/app/[locale]/contact/page.tsx` | Contact |
| `website/src/app/[locale]/privacy/page.tsx` | Privacy policy (PDPA) |
| `website/src/app/[locale]/account/page.tsx` | User account dashboard |
| `website/src/app/[locale]/upgrade/page.tsx` | Plan purchase + slip upload |
| `website/src/app/[locale]/admin/*` | Admin panel (Orders / Generate License / Users) |
| `website/src/app/api/*` | API proxy routes Next.js ↔ VPS |
| `website/src/components/Navbar.tsx` | Auth-aware navbar with plan badge |
| `website/messages/{th,en}.json` | i18n strings |

### Build / Deploy
| File | Purpose |
|---|---|
| `package.json` | npm scripts + electron-builder config (V6.01) |
| `build/installer.nsh` | NSIS installer customization |
| `deploy/` | VPS systemd/PM2/Nginx templates |

---

## 4. Version History

| Version | Key Changes |
|---|---|
| V5.0 | Initial release |
| V5.1 | Web account login + Free quota + Hardware ID binding |
| V5.2 | Added `admin-key-2026` Ed25519 verification (Phase A licenses) |
| V5.3 | Free plan can calculate via web session (was blocked at calc button) |
| V5.4 | Backup includes processPrices + Coating Add/Edit/Delete CRUD |
| V5.5 | Custom prompt modal (Electron 35 disables `window.prompt()`) |
| V5.6 | Surface (Grinding/Sandblast) round-up + per-row Precision Base in PDF/JPG |
| V5.7 | PDF/JPG layout full-width + readable fonts + remove global PB selector |
| V5.8 | PDF/JPG dropdowns auto-sync via storage event when Material/Coating settings change |
| V5.9 | (Skipped — initially had AI proxy for Monthly+, reverted) |
| V5.10 | GPT/OpenAI support + expanded OpenRouter model list (bring-your-own-key for all plans) |
| V5.11 | Parallel batch processing (concurrency=3) + per-file elapsed timer + faster default models |
| V5.12 | Quick Wins: file hash cache (LRU 100) + image resize (max 2048px) + connection pre-warm + ETA timer |
| V5.13 | Fix: PDF/JPG blank screen — pin Babel JSX to classic runtime (`data-presets="react-classic"`) so the unpinned `@babel/standalone` CDN flipping to the automatic runtime no longer emits an illegal `import` that blanks `/aey` |
| V5.65 | Free Plan uses a shared pool of 15 STEP files per Bangkok calendar month, may consume all 15 in one day, resets next month; Monthly stays 30 files/day and paid-plan file access is unchanged |
| V5.66 | Free/Monthly use website authentication without unlock codes or license.dat; successful Google/web sign-in opens the app automatically and website-backed access is continuously revalidated |
| V5.67 | Multi-Assembly Balanced Accuracy batches Drawing analysis, verifies whole-PDF BOM results page by page, falls back on low-confidence rows, reuses exact XCAF geometry, and rejects truncated AI responses |
| V5.68 | AI-rebuilt BOM rows inherit the active STEP/PDF source identity so Excel export is no longer falsely blocked; blocking export messages are shown in red |
| V5.80 | Settings workspace redesign, embedded Part Library/License, consistent CNC modes, automatic time reset, configurable Main discount, automatic PDF/JPG high-value discount, and PDF/JPG Excel thumbnails |
| V5.81 | Saved-value tables for Process Pricing, Materials, and Coating, clickable row editing, responsive TH/EN summaries, persistent hour/minute units, and a compact current-view 3D thumbnail in Main Excel export |
| V5.82 | Formula-safe Main Excel image-column migration, validated transactional workbook writes, protected good backups, and serialized desktop saves |
| V5.83 | Main Excel groups consecutive STEP saves into one worksheet per quote round; only Start New begins the next worksheet |
| V5.84 | Material prices show six decimals in Settings and ten regular Settings categories include bilingual setup guides |
| V5.85 | Main Excel uses the fixed 11-column customer layout, keeps Material separate, and reconciles all remaining Make costs into CNC+Process/Ea. |
| V5.90 | Multi-Assembly uses STEP-first hybrid geometry with PDF/BOM enrichment; PDF/JPG adds preview and quote copy; Excel images are 30% larger; installer seeds safe calculation defaults without API keys. |
| V5.92 | Audited repair: trusted iframe clipboard, local API/IPC/PDF safety, STEP stock containment and disk detection, MISUMI net-total reconciliation, bounded native jobs, workflow/restore/session data preservation, canonical Copy/Excel quote state. Existing layout and pricing policy remain unchanged. |
| V5.91 | PDF/JPG places drawing thumbnails inside each result row instead of a large top preview; Multi-Assembly Step 4 turns gray after at least one AI request completes even when no new value is applied, while total API failure remains incomplete. |
| V5.93 | Modern runtime/PDF.js, explicit AI provider/model, killable STEP jobs, cancellable preview queue, shared numeric quote snapshots, per-write Excel validation reuse; existing formulas and workspace layout retained. |
| V5.94 | Gemini drawing analysis timeout recovery, manual PDF/JPG error retry, revision-aware STEP/PDF pairing and single-page drawing enrichment. STEP geometry/quantity and existing pricing/layout remain authoritative and unchanged; generic material names do not authorize an invented alloy grade. |
| V5.95 | Paired Drawing enrichment handles a matched single-part PDF without a BOM table; explicit material aliases such as Aluminium5083 resolve to the configured A5083 grade. Unresolved material asks for manual selection; Step 4 is gray after at least one real AI request succeeds without implying a valid price. Local matching alone or no eligible target is not AI completion. Existing STEP authority, pricing and workspace layout remain unchanged. |
| V5.96 | PDF/JPG and Home Excel thumbnails are 1.5x the V5.95 size. PDF/JPG Copy provides drawing image plus quote text clipboard formats; destination apps determine which formats they accept. Interactive 3D starts centered; Home Excel exports a cropped transparent part image without viewer background. Existing formulas, STEP authority and other workflows remain unchanged. Build/install/publication are verified separately. |
| V5.97 | PDF/JPG Copy keeps a drawing-only PNG separate from editable quote text (plain text and HTML), like Home; quote text is not rasterized into the image. Destination apps choose supported clipboard formats. Existing formulas, Excel thumbnail sizing, STEP authority and other workflows remain unchanged. Build/install/publication are verified separately. |
| V5.98 | Multi-Assembly distinguishes AI request/read failure from a drawing without a material grade. Unspecified grades require the user's manual choice; no alloy is invented. STEP geometry and quantity, existing pricing, Copy, Excel and workspace layout remain unchanged. Build/install/publication are verified separately. |
| V5.99 | New Home Excel thumbnail width/height and fresh image row/column footprint are 70% of V5.98 (30% smaller). Existing rows/images are not resized; an existing wider column is retained when older large images need it. PDF/JPG and Multi-Assembly sizes and behavior, pricing, Copy and STEP authority remain unchanged. Build/install/publication are verified separately. |
| V5.100 | Multi-Assembly shows actual per-part STEP thumbnails below Type. Multi-Assembly and PDF/JPG thumbnails show 5x hover previews, viewport-clamped when needed and hidden on mouse leave. Home/PDF Excel image sizing, Copy image/text separation, formulas, STEP geometry/quantity authority and other workflows remain unchanged. Build/install/publication are verified separately. |
| V5.101 | Multi-Assembly Excel embeds actual per-part STEP images at the same compact size as Home (81.9 px maximum / 68.25 pt image row / 13.65 image-column width). Existing prices, STEP-authoritative quantities, Copy, Home sizing and PDF/JPG Excel sizing remain unchanged. Build/install/publication are verified separately. |
| V6.00 | Release naming promoted to V6.00 (semver 6.0.0) by owner request. Includes compact per-part STEP images in Multi-Assembly Excel and preserves Home/PDF image sizing, STEP-authoritative quantity, pricing, Copy and all existing workflows. Build/install/publication are verified separately. |

| V6.01 | Newly created Home, PDF/JPG and Multi-Assembly Excel export worksheets are placed first and opened as the active tab. Existing session appends, sheet identities, data, images and pricing remain unchanged. |
| V6.02 | **Current source** — Stability, performance and security hardening across Desktop, Backend and Website: clean Python backend shutdown and restart-deadlock fix, cached Hardware ID with Windows 11 MachineGuid fallback (preserving existing WMIC IDs), on-demand 3D WebGL rendering with race-safe STEP preview loading, faster BYOK PDF/JPG analysis without per-file webAuth round-trips, safe Excel file opening, rotating Python logs and static allowlist, SQLite busy_timeout, production JWT fail-closed, website proxy timeout, localized EN/TH metadata and Terms page. Pricing formulas, STEP authority, Copy and Excel layouts remain unchanged. |

---

## 5. Database Schema (SQLite — `/root/.cnc-costify/data/cnc.db` on VPS)

### Tables (with migrations applied)
- **`feedback`** — feature suggestions, bug reports
- **`users`** — `id, email, password_hash, name, company, plan, plan_expires_at, verified, is_admin, created_at, last_login_at`
- **`licenses`** — `id, user_id, license_key, plan, hardware_id, valid_from, valid_until, status, revoked, revoked_reason, license_dat_json, created_at`
- **`orders`** — `id, user_id, plan, amount, currency, slip_path, payment_ref, payment_method, status, notes, hardware_id, confirmed_at, confirmed_by, created_at`
- **`sessions`** — JWT refresh sessions
- **`device_tokens`** — `id, user_id, hardware_id, device_name, os, app_version, last_used_at, last_ip, revoked, revoked_reason, local_license_status, local_license_expires_at, local_license_days_left, local_license_reported_at`
- **`auth_link_codes`** — short-lived codes for desktop ↔ web pairing
- **`usage_log`** — `id, user_id, day_key, file_type, file_name, file_size, device_token_id, created_at, via_proxy, engine, model` *(V5.9: via_proxy/engine/model added)*

### Plans
| Plan | Quota window | Validity | Online? |
|---|---|---|---|
| `free` | 15 STEP files/Bangkok calendar month | Lifetime | Required |
| `monthly` | 30 files/day | 30 days | Required |
| `yearly` | unlimited | 455 days | Offline OK (license.dat) |
| `lifetime` | unlimited | 36500 days | Offline OK (license.dat) |

---

## 6. Key API Endpoints

### Auth (cookie-based)
- `POST /api/auth/register` — Sign up
- `POST /api/auth/login` — Sign in (sets `cnc_session` HttpOnly cookie)
- `POST /api/auth/logout`
- `GET /api/auth/me` — Returns `{ user: { id, email, plan, is_admin } }`
- `GET /api/auth/google` + `/callback` — Google OAuth

### Desktop (Bearer device_token + X-Hardware-ID)
- `POST /api/desktop/auth-link/start` — desktop kicks off pairing
- `POST /api/desktop/auth-link/confirm` — web confirms (requires login cookie)
- `GET /api/desktop/auth-link/exchange?code=...` — desktop polls for token
- `GET /api/desktop/me` — returns `{ user, quota }`
- `POST /api/desktop/report-license` — desktop reports its `.dat` status
- `POST /api/quota/check` — pre-flight quota check
- `POST /api/quota/log` — log 1 file processed

### AI
- `POST /api/aey-analyze` — image/PDF analysis using the saved provider and model from `api_config.json`; no automatic cross-provider/model fallback
- `POST /api/chat` — material consultation chat
- `GET /api/config/ai` / `POST /api/config/ai` — local AI key config
- `POST /api/ai/proxy/analyze` — *(reserved, not active)* shared company key proxy
- `POST /api/ai/proxy/chat` — *(reserved, not active)*

### Account (cookie auth)
- `GET /api/account/quota` — current quota + license.dat override
- `GET /api/account/devices` — list devices
- `POST /api/account/devices/:id/revoke`
- `GET /api/account/license-info`
- `GET /api/account/license-dat` — download `.dat` file

### Orders / Admin
- `POST /api/order/create` — multipart with slip upload
- `GET /api/order/my`
- `GET /api/admin/orders` (admin only)
- `POST /api/admin/orders/:id/confirm` — issues license + sends email
- `POST /api/admin/orders/:id/reject`
- `GET /api/admin/users` / `GET /api/admin/users/:id`
- `POST /api/admin/license/generate` — direct issuance (admin)
- `POST /api/admin/licenses/:id/revoke`
- `GET /api/admin/licenses/:id/dat`

### Pricing & Plans (constants)
```js
FREE_MONTHLY_LIMIT  = 15
PLAN_LIMITS         = { free: FREE_MONTHLY_LIMIT, monthly: 30, yearly: null, lifetime: null }
PLAN_VALIDITY_DAYS  = { monthly: 30, yearly: 455, lifetime: 36500 }
PLAN_AMOUNT_THB     = { monthly: 890, yearly: 8900, lifetime: 53400 }
```

---

## 7. Auth Flows

### Web sign-in (Free/Monthly)
1. User signs up / logs in at `https://www.cnccostify.cloud/login`
2. JWT issued as HttpOnly cookie `cnc_session`
3. Server checks `users.plan` for quota

### Desktop sign-in (Free/Monthly)
1. Desktop calls `POST /api/desktop/auth-link/start` with HW ID
2. Browser opens `/desktop-auth?code=...`
3. User clicks Authorize (logged in)
4. Desktop polls `GET /exchange?code=...` → gets `device_token`
5. Token + HW ID stored via Electron `safeStorage`

### Yearly/Lifetime (offline license.dat)
1. Admin runs `/admin/license/generate` (or auto from order confirm)
2. `lib/licenseSigner.js` signs JSON with Ed25519 private key (`LICENSE_PRIVATE_KEY` env)
3. User downloads `.dat` from `/account` → imports in Desktop
4. Desktop's `electron/licenseManager.js` verifies with `admin-key-2026` public key

---

## 8. Build / Deploy

### Desktop installer (Windows)
```bash
npx electron-builder --win --x64 --publish never
# Output: release_v5/CNC Costify AI V5.X Setup.exe (~635 MB)
```

### VPS backend
```bash
# Upload via SFTP using ~/.ssh/cnc_vps key:
python upload_v5XX.py
python deploy_v5X_backend.py   # uploads server.js + lib/ + restarts pm2
# Manually:
ssh root@72.62.254.216 "pm2 restart cnc-costify --update-env"
```

### Website (Vercel)
```bash
# From project root (with .vercel/ linked or use --archive):
rm -rf website/.next website/.vercel/output
vercel deploy --prod --yes --archive=tgz
# Production: https://www.cnccostify.cloud
```

### Version bump checklist (when releasing V5.X+1)
1. `package.json` — version, description, productName, artifactName, shortcutName, verify script
2. `lib/licenseSigner.js` — comment "Desktop V5.X+ verifies..."
3. `website/messages/{th,en}.json` — Brand.version, Hero.badge
4. `website/src/app/[locale]/{layout,docs,download,page,features}/page.tsx`
5. Build + upload installer to VPS at `/opt/cnc-costify/backend/downloads/`
6. Deploy website to Vercel

---

## 9. VPS Reference

- **Host:** `72.62.254.216` (root)
- **SSH key:** `~/.ssh/cnc_vps` (Ed25519, no password)
- **Backend path:** `/opt/cnc-costify/backend/`
- **DB:** `/root/.cnc-costify/data/cnc.db`
- **Downloads:** `/opt/cnc-costify/backend/downloads/`
- **Logs:** `/root/.pm2/logs/cnc-costify-{out,error}.log`
- **PM2 process:** `cnc-costify`

### Critical env vars (`/opt/cnc-costify/backend/.env`)
- `LICENSE_PRIVATE_KEY` — Ed25519 PEM (with `\n` escapes) — for signing license.dat
- `SMTP_*` — Hostinger SMTP credentials for emails
- `ADMIN_EMAILS` — comma-separated admin email allowlist
- `JWT_SECRET` — session token signing
- *(Reserved, currently empty)* `SHARED_GEMINI_API_KEY`, `SHARED_OPENROUTER_API_KEY`, `SHARED_OPENAI_API_KEY` — for AI proxy mode

---

## 10. AI Pipeline (PDF/JPG analysis)

**Provider selection (`/api/aey-analyze`, `/api/chat`):** use the explicitly saved provider and that provider's saved model. Supported providers are Gemini, OpenRouter, and OpenAI.
- Provider/model/credentials are snapshotted before asynchronous work; an error must not trigger another provider or model.
- Gemini may rotate the user's configured Gemini keys for retryable failures; this stays within the selected provider/model.
- Legacy settings without a provider derive an initial provider from existing configured keys. Save an explicit choice in Settings; this compatibility rule is not an error fallback.
- Missing/invalid keys, unsupported models, timeouts, and exhausted quota are reported to the user. A switch requires the user's settings choice.

**PDF/JPG processing (retained and hardened in V5.93):**
- File-hash cache (LRU 100); cached analysis is scoped to the selected provider/model so a settings change cannot silently reuse another provider's result
- Image resize to 2048px before sending if file > 500KB
- Connection pre-warm on mount
- ETA timer based on rolling 5-file average
- AI worker pool concurrency=3; preview rendering has a separate concurrency=2 queue with cancellation and stale-result rejection
- Per-row elapsed-time badge
- V5.94 drawing analysis gives Gemini up to 180 seconds. Failed PDF/JPG files can be retried explicitly without clearing successful rows; no automatic cross-provider/model switch is introduced.
- Multi-Assembly pairs revision-suffixed filenames conservatively and can enrich one matched single-page drawing; STEP geometry and quantity remain authoritative. A generic Aluminum label must remain unresolved until the user chooses the actual grade.
- V5.95 recognizes explicit same-grade material spellings (for example Aluminium5083 → configured A5083), not an arbitrary nearest alloy. When no reliable configured material matches, keep the row unresolved and tell the user to choose material. Step 4 is gray only after at least one real AI request succeeds, even with unresolved material; local PDF matching alone, no eligible target or total API failure is not AI completion. Gray does not guarantee all materials or prices are valid.

**Bring-your-own-key only.** Installer defaults, screenshots, guides, logs, and shared backups must never contain user API keys. Users configure their own credentials after installation. Shared company AI proxy endpoints remain reserved/inactive; do not enable them without explicit owner approval.

---

## 11. Common Commands

```bash
# Build desktop installer
npx electron-builder --win --x64 --publish never

# Deploy backend code to VPS
python deploy_backend.py

# Upload installer to VPS
python upload_v512.py   # or matching version

# Deploy website (from project root)
rm -rf website/.next website/.vercel/output && \
  vercel deploy --prod --yes --archive=tgz

# SSH into VPS
ssh root@72.62.254.216 -i ~/.ssh/cnc_vps

# View backend logs
ssh root@72.62.254.216 "pm2 logs cnc-costify --nostream --lines 50"

# Restart backend
ssh root@72.62.254.216 "pm2 restart cnc-costify --update-env"

# Query DB
ssh root@72.62.254.216 "sqlite3 /root/.cnc-costify/data/cnc.db 'SELECT ...'"
```

---

## 12. Working Rules

1. **Always bump version** in **all 5 places** when changing functionality:
   `package.json` (4 fields) + `licenseSigner.js` comment + 4 website files (`messages/*.json`, `layout.tsx`, `download/page.tsx`, `page.tsx`).
2. **Test schema migrations on VPS manually** — `_addColumnIfMissing` in `feedbackDb.js` has historically failed to run on existing DBs. Always verify with `PRAGMA table_info(...)` and run `ALTER TABLE` manually if missing.
3. **License.dat keys:** Current = `admin-key-2026` (V5.2+). Legacy `admin-key-2025` still in `LEGACY_KEYS` for backward compat. Never remove legacy.
4. **Hardware ID binding** — 1 license = 1 device. To move, contact admin (no self-service).
5. **Free plan policy (V5.10+):** ALL plans must bring their own API key. Company does NOT provide free AI.
   Free usage is limited to 15 STEP files per Bangkok calendar month; there is no per-day limit, and PDF/JPG or Multi-Assembly require a paid plan.
6. **iframe access:** trusted app frames use validated Electron IPC/parent bridges. Do not expose privileged APIs to arbitrary iframe origins; preserve sender/owner checks.
7. **Storage events:** Used to cross-sync iframe ↔ main window when settings change.

---

## 13. Out of Scope / Future Tasks

- Admin dashboard for AI cost tracking per user
- Mac/Linux desktop versions
- Multi-user (team) plan
- Online viewer for `.docx` user manual (currently sent on request)
- AI proxy as paid add-on (infrastructure ready, not exposed)
- Auto-update mechanism (currently manual download)
