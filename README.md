# Alcovia Tool Layer

Deterministic, privacy-first HTTP tool service for the Alcovia AI assistant (Node.js, Express 5, TypeScript, Zod v4, JSON fixtures + in-memory store, JSONL journal).

## Requirements & Commands

- **Node.js:** `^22.12.0 || ^24.0.0 || >=26.0.0` (locked `vitest@5.1.2`; recommended LTS 22/24 or 26; tested on `v26.8.1`).

```bash
npm ci               # install
npm start            # start (PORT=3000)
npm run typecheck    # typecheck
npm test             # tests
```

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

## Assumptions & Decisions

- **Auth & privacy:** `caller_id`/`role` are upstream-authenticated per brief, verified per role collection with fail-closed reciprocal links. All roles can run in-scope actions; internal FAQs are coach-only. Distinguishing `not_found` vs `forbidden` aids testing (enumeration tradeoff; unify in production).
- **Grounding:** Ambiguous `name` filters or omitted `student_id` for multi-student callers return `needs_clarification`. Unsupported FAQ queries return `not_found` via intent/entity checks.
- **Scheduling:** Active student, future `scheduled` session, ≥12h notice (`F017`), explicit-offset future `new_datetime` (no no-ops), ≤3 moves/student/IST month (shared across dual parents, independent per sibling), no `30 Dec–3 Jan` IST winter-break overlap (`F016`), and half-open `[start, end)` student/mentor conflicts.
- **Consistency:** Writes and `/reset` share an in-process mutex; events append before in-memory commit, and startup replay validates semantic consistency before publishing.

## Known Limitations

- Single-process local service; append-file logging lacks `fsync`/crash atomicity and multi-worker locking.
- `POST /reset` is test-only; mentor availability reflects booked sessions only; no external notifications are sent.

Details: [HLD.md](docs/HLD.md), [LLD.md](docs/LLD.md), [BUSINESS_RULES.md](docs/BUSINESS_RULES.md).
