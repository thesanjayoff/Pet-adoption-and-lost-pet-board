# Uyir Nanbar · உயிர் நண்பர்

A mobile-first, installable bilingual (Tamil & English) city pet adoption and lost-and-found board. Built to be self-hostable in a single container, privacy-preserving by design, and usable on low-end Android phones and weak connections.

- **No ads · No tracking · No data sales · No payments handled by the app · No pet sales**
- **Single rename constant:** edit `APP_CONFIG.APP_NAME` (and `APP_NAME_TA`) in [`server/config.js`](server/config.js).

> **Legal & Medical Disclaimer:** The privacy notice, legal summaries, and veterinary/welfare guidance in this repository are **informational only** and **NOT legal advice or veterinary diagnosis**. Local rules vary by state/municipality and every guidance/directory entry must be verified by a licensed veterinarian and local welfare organisation before a live city pilot.

---

## Quick Start (Local)

Requires **Node.js ≥ 22.13** (uses built-in `node:sqlite`, zero native C++ addons).

```bash
npm install
npm run build
npm start
```

Open `http://localhost:3000`. On first run with an empty database and `SEED_DEMO_DATA=true`, fictional demo data for **Kaveri Nagar (காவேரி நகர்)** is created automatically:
- **14 lost posts** (13 open + 1 reunited story with hidden photos after the 7-day grace period)
- **9 found posts** (including 1 flagged duplicate image repost)
- **31 adoptable posts** (29 published via 3 verified rescuers + 2 pending moderation from unverified individuals)
- **3 verified rescuers** (`DEMO-REG-*` placeholders with verification dates and capacity status)
- **1 scam attempt** (flagged relay message in moderation queue)
- **2 community animal records** (approximate ward area only)
- **5 directory entries** (clearly labelled demo clinics + official portals) & **6 sourced bilingual resource guides**

### Development mode
```bash
npm run dev:server   # API server on :3000 (auto-reload)
npm run dev          # Vite dev server on :5173 (proxies /api and /uploads)
```

### Demo OTP accounts (only when `DEV_SHOW_OTP=true` / non-production)
| Role | Phone | Notes |
| --- | --- | --- |
| Admin | `+919000000001` | Verifies rescuers, full moderation console & audit log |
| Moderator | `+919000000002` | Reviews pending adoptions, scam flags, duplicates |
| Verified Rescuer | `+919000000011` | Kaveri Paws Trust (Demo) |
| Owner | `+919000000021` | Owns demo lost posts |
| Finder | `+919000000022` | Owns demo found posts |

Never enable `DEV_SHOW_OTP=true` in production.

---

## Single-Container Self-Hosting (Docker)

```bash
docker build -t uyir-nanbar .
docker run -d \
  -p 3000:3000 \
  -v uyir_data:/app/data \
  -e APP_ENCRYPTION_KEY="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")" \
  -e SESSION_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")" \
  -e PUBLIC_BASE_URL="https://pets.example.org" \
  -e SEED_DEMO_DATA="false" \
  -e DEV_SHOW_OTP="false" \
  uyir-nanbar
```

### Backups & Restore
```bash
npm run backup                         # writes timestamped snapshot to data/backups/
npm run restore data/backups/<file>    # atomic replace restore
```

---

## Reusable Modules

Since no existing civic reporter/events/neighbourhood-sharing modules were present in this empty repository, the core building blocks live cleanly as standalone reusable modules under `server/modules/`:
- [`privacy.js`](server/modules/privacy.js) — coordinate rounding (`~500m` grid), PII scrubbing, upload magic-byte & EICAR malware scan, pure-JS EXIF/PNG/WebP metadata stripping, 64-bit `dHash` perceptual image hashing, offline graphic-injury / face-blur flag adapter.
- [`moderation.js`](server/modules/moderation.js) — XSS sanitizer, anti-sale/breeder detector (English/Tamil/Tanglish), scam pattern detector (UPI, advance, courier, off-platform links, impersonation, urgency), Jaccard text duplicate detection, sliding-window rate limiter, SHA-256 hash-chained audit log verifier.
- [`mapposts.js`](server/modules/mapposts.js) — Haversine distance, radius filtering, lightweight zoom-scaled grid clustering for low-end phones, GeoJSON circle polygon generator for lost pets.
- [`tamil.js`](server/modules/tamil.js) — Tamil Unicode NFC normalization, Tamil-to-Latin transliteration, phonetic folding, and bilingual synonym expansion.

---

## Policy Summary

### Trust, Anti-Scam & No Pet Sales
- Contact details and the owner's hidden identifying detail are **AES-256-GCM encrypted** at rest and **never returned** on public endpoints.
- Contact is released **only** to a specific approved relay thread after the poster manually approves the claimant's hidden-detail answer and message.
- Standing warnings appear on every post and message screen (no payment for return, no adoption fee via message links, meet in public, verify vet records).
- Pet sales, breeders, and commercial listings are blocked/flagged via rules and moderation. Verified rescuers may enter a plain sterilisation/medical cost note only; **the app handles zero payments**.

### Verified Rescuers & Moderation
- Unverified individuals may post lost and found listings. Adoption posts from unverified individuals are automatically placed in `pending` moderation.
- Verified rescuers display a badge and verification date (`recheck_due_at` = 180 days).
- Moderation actions, rescuer verifications, and contact releases are written to a tamper-evident **hash-chained audit log**.
- Community guidelines: no sales, no abuse, no harassment, no commercial promotion, no naming/shaming of residents.

### Privacy Design (DPDP Act 2023 Aligned — Not Legal Advice)
- Approximate locations only (`~500m` rounded grid); exact home addresses and feeding spots are never exposed.
- EXIF/GPS/XMP/PNG `tEXt`/`eXIf` metadata stripped from uploaded photos before storage.
- Closed/reunited/adopted post photos are automatically hidden after 7 days (configurable).
- Minimum data collection, OTP login or anonymous post tokens, zero third-party trackers, full JSON export (`/api/privacy/export`) and account/post deletion (`/api/privacy/account`).

### Neutrality
- The board does **not** adjudicate feeding disputes, street-animal relocation claims, or bite incidents; it links to official channels and dated guidance.

---

## Sourced Guidance References (All dated `2026-12-30`, draft pending vet/welfare sign-off)
- **Animal Welfare Board of India (AWBI):** `https://awbi.gov.in` — Animal Birth Control (ABC) Rules 2023, PCA Act 1960, Dog Breeding & Marketing Rules 2017, Pet Shop Rules 2018.
- **Government of India ERSS:** `https://112.gov.in` — National Emergency Response (`112`).
- **India DPDP Act, 2023 (MeitY):** Consent withdrawal and data erasure principles (informational summary only).
- **Lost-pet recovery patterns (observed only, original code & copy):** PetFBI (`https://petfbi.org`), Petco Love Lost, PawBoost.
- **Map data:** OpenStreetMap contributors (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`, configurable via `MAP_TILE_URL`).

---

## Evaluation & Tests

Run all unit + API security/authorization tests:
```bash
npm test
```

Run the matching & anti-scam evaluation harness (`110` synthetic realistic labelled pairs including hard negatives and noisy positives):
```bash
npm run eval
```

### Current Harness Results (`2026-12-30`)
| Metric | Metadata only | Metadata + dHash image similarity |
| --- | ---: | ---: |
| Precision | `0.600` | `0.615` |
| Recall | `0.918` | `0.980` |
| F1 | `0.726` | `0.756` |
| Est. review time saved | `69.7%` | `68.5%` |

- **Seeded anti-scam test suite (7 scam + 5 benign EN/TA messages):** `100%` detection, `0%` false positives.
- **Seeded anti-sale test suite (4 sale + 1 benign):** `100%` blocked, `0` false positives.
- **Authorization & contact-harvesting tests:** `15/15` test cases passing (contact details and hidden identifying detail cannot be retrieved via public APIs, ID guessing, or unapproved threads).

### Honest Pilot Status & Known Limitations
- **Field pilot pending:** The 8-week live city pilot (≥3 verified rescuers, ≥15 usability participants, WhatsApp baseline comparison) and veterinarian/welfare review of every guidance page and real clinic directory entry have **not yet been conducted**; no real-world pilot outcomes are fabricated.
- **PDF Tamil font:** Server-generated PDFKit posters use Helvetica (ASCII) with a QR code linking to the live Tamil & English page; use the in-app **Print EN/TA Poster** button for full Tamil Unicode printing via browser fonts.
- **Image similarity & safety:** Pure-JS `dHash` and offline keyword/pixel heuristics are fast and dependency-free for low-end self-hosting, but real-world cross-angle photo matching, nudity, and human-face blurring should be paired with a local self-hosted ML model where required.
- **Malware scanning:** Includes magic-byte validation, polyglot script checks, and EICAR test-signature blocking; connect ClamAV/clamd on high-traffic public deployments.
- **Web Push:** Subscription storage, quiet hours, and daily caps are implemented; live server-side Web Push delivery requires setting `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` and a `web-push` transport worker.
- **Optional AI:** Off by default (`AI_ENABLED=false`). Supports a local Ollama endpoint with prompt-injection delimiting and shows the exact payload sent.
