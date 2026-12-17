# Alcovia Tool Layer

Deterministic, privacy-first HTTP tool service for the Alcovia AI assistant (Node.js, Express 5, TypeScript, Zod v4, immutable JSON fixtures + in-memory store, JSONL journal).

## Live Demo

- **Platform:** Render Free Tier (Node.js Web Service) — *free instances spin down when idle, so the first request may experience a brief cold start.*
- **Base URL:** https://alcovia-assistant-tools.onrender.com
- **API Discovery:** [https://alcovia-assistant-tools.onrender.com/tools](https://alcovia-assistant-tools.onrender.com/tools)

```bash
curl -X POST https://alcovia-assistant-tools.onrender.com/tools/list_students \
  -H "Content-Type: application/json" \
  -d '{"caller_id":"P004","role":"parent","args":{}}'
# Verified: returns authorized siblings ST005 and ST006 in the standard { ok, data } envelope.
```

## Local Setup & Verification

- **Node.js:** `^22.12.0 || ^24.0.0 || >=26.0.0` (locked `vitest@5.1.2`; tested on `v26.8.1`).

```bash
npm ci               # install locked dependencies
npm start            # start service (default PORT=3000)
npm run typecheck    # strict TypeScript check (0 errors)
npm test             # Vitest + Supertest suite (51/51 passed)
```

**Verified results:** `tsc --noEmit` clean; **51/51** tests pass in default TZ, `UTC`, and `America/New_York` (**153/153** runs); `npm audit` 0 vulnerabilities; hosted `list_students` smoke test passed. *(Hidden evaluator checks are external and not claimed.)*

## Endpoints

- `GET /tools` — model descriptions and JSON Schemas from runtime Zod schemas.
- `POST /tools/:tool_name` — `{ caller_id, role, args }` → `{ ok: true, data }` or `{ ok: false, error: { code, message } }`.
- `POST /reset` — restores baseline state and clears `actions_log.jsonl`.
- **Tools:** `list_students`, `get_roadmap`, `list_sessions`, `get_progress`, `search_faqs`, `reschedule_session`, `escalate_to_coach`, `log_feedback`.

## Dataset Anomalies Handled

Fixtures in `data/` stay immutable; anomalies normalize at load/lookup against `data/meta.json` (`2026-12-21T10:00:00+05:30`, `Asia/Kolkata`):

- Duplicate `S057` collapsed (69→68 unique; conflicting duplicates fail startup).
- Mixed UTC/IST (`S007`, `S008`), stale past `scheduled` (`S006`), and future `cancelled` (`S009`) use parsed epoch + status with stored labels preserved.
- Lowercase `L010` (`st003`), `DD/MM/YYYY` dates (`L006`, `L023`, `L042`), and `ST011` whitespace/case normalized; `C02` has two Aaravs (`ST003`, `ST011`).
- `ST015` lacks roadmap/progress (`not_found`/`[]`) with winter-break booking `S068`; `ST013` is `paused`; `ST002` roadmap vs `L057` kept verbatim.
- `S010` prompt injection and `S012` private notes stripped via allowlist DTOs; superseded (`F002`→`F017`, `F003`→`F018`) and internal (`F020`, `F021`) FAQs filtered.

## Assumptions & Limitations

- **Auth & privacy:** `caller_id`/`role` assume trusted upstream authentication per brief, verified per role collection with fail-closed reciprocal links. All roles can run in-scope actions; internal FAQs are coach-only. Distinguishing `not_found` vs `forbidden` aids testing (enumeration tradeoff; unify in production).
- **Grounding & scheduling:** Ambiguous `name` filters or omitted `student_id` for multi-student callers return `needs_clarification`; unsupported FAQs return `not_found` via intent/entity checks. Reschedules require active student, future `scheduled` session, ≥12h notice (`F017`), explicit-offset future `new_datetime` (no no-ops), ≤3 moves/student/IST month, no `30 Dec–3 Jan` IST break overlap (`F016`), and half-open `[start, end)` student/mentor conflict checks.
- **Deployment & durability:** Hosted demo serves synthetic data only, has no production auth, and runs on Render Free's ephemeral filesystem (runtime mutations and `actions_log.jsonl` do not persist across restarts/redeploys). Local single-process service uses an in-process mutex and append-before-commit replay validation (no `fsync`/crash atomicity); `POST /reset` is test-only; local evaluator contract is unchanged.

Extended docs: [HLD.md](docs/HLD.md), [LLD.md](docs/LLD.md), [BUSINESS_RULES.md](docs/BUSINESS_RULES.md).
