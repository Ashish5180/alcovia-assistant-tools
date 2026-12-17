# Engineering Notes — Alcovia Tool Layer

## Current Status

- **Current Phase:** Final independent audit remediation complete (Phases 0–7 verified; ready for user review & repository push)
- **Overall Completion:** 97% (39 / 40 `docs/PLAN.md` tasks verified; only final git push & email submission remain for user action)

## Completed Functionality

- All 8 tools (`list_students`, `get_roadmap`, `list_sessions`, `get_progress`, `search_faqs`, `reschedule_session`, `escalate_to_coach`, `log_feedback`), `GET /tools`, and `POST /reset`.
- **Audit Remediation Pass (verified):**
  - **FAQ precision & intent matching (`src/services/faqs.ts`):** Added multi-word intent/phrase normalization (`how long`→`duration`, `how much`→`cost`, `how many`→`count`, `who is/are`→`identity`, `money back`/`fee refund`→`refund`, `second child`→`sibling`, `check-in`→`checkin`), direct question-grounding requirement (`questionHits >= 1`), explicit intent compatibility checks (pricing vs duration/discount, identity vs contact, count vs mentor-change, coach vs mentor subject isolation), and required qualifier gating (`weekend`, `evening`, `early`, `retention`, `workshop`, etc.).
  - **Journal replay consistency (`src/data/store.ts`, `src/data/journal.ts`):** Enforced strict Gregorian/offset instant checks on `timestamp`, `old_start`, and `new_start` in `journal.readAll()` and `store.replayEvents()`, plus duplicate `event_id` rejection, caller authorization verification, reschedule session-owner & `old_start` instant matching, no-op rejection, escalation assigned-coach verification, and duplicate `task_id`/`feedback_id` rejection. Replay builds full next state before publishing so failures never leak partial state.
  - **Node.js engine alignment (`package.json`, `package-lock.json`):** Updated root `engines.node` from `>=20` to `^22.12.0 || ^24.0.0 || >=26.0.0` matching locked `vitest@5.1.2`.
  - **Concise README (`README.md`):** Tightened to 394 words (one page) preserving all commands, required Node.js range (`v26.8.1` verified), endpoints, anomalies, assumptions (including `not_found` vs `forbidden` enumeration tradeoff), and accurate single-process durability limits.

- **Audit Remediation Pass 2 (verified):**
  - **FAQ intent precision ([src/services/faqs.ts](src/services/faqs.ts)):** Added `frequency` question-intent enforcement (separating session frequency from `F004` duration while preserving `F007` progress-report frequency), `personal_schedule` phrase detection (`when is/are my/our`, `my/our next/upcoming/last/previous`) so personal schedule lookups return `not_found` instead of `F005`, and removed internal `faq.category` metadata from answer tokens while adding `support` to required qualifiers so general support contact queries no longer match `F006` (coach contact).
  - **Regression tests ([tests/faqs.test.ts](tests/faqs.test.ts)):** Added dedicated regression test covering the 3 reported false positives + 5 generalized variants alongside positive checks for `F007`, `F009`, `F006`, and `F022`.

## Pending Functionality

- User-initiated push to a separate GitHub repository and submission email (intentionally withheld per instruction).

## Files Created or Modified (Remediation Pass)

- `src/services/faqs.ts`
- `src/data/store.ts`
- `src/data/journal.ts`
- `tests/faqs.test.ts`
- `tests/reset.test.ts`
- `package.json`, `package-lock.json`
- `README.md`, `NOTES.md`

## Dataset Findings (Independently Verified Against `data/*.json`)

- 15 students, 15 parents, 3 coaches, 14 roadmaps, 69 raw sessions (68 unique), 57 progress logs, 24 FAQs, 8 sample calls, 1 `meta.json` (`2026-12-21T10:00:00+05:30`, `Asia/Kolkata`).
- Original fixtures verified byte-unchanged (`git diff --stat data/` empty).

## Assumptions and Deviations from Design

- No material conflicts between `ASSIGNMENT.md`, `sample_calls.json`, and `BUSINESS_RULES.md`.
- `not_found` vs `forbidden` distinction on direct IDs is kept per documented assumption (acknowledging ID-enumeration tradeoff for production).
- Upstream authenticated identity (`caller_id`, `role`) is preserved per `ASSIGNMENT.md`.

## Actual Test Execution Results

- `npm ci`: exited 0 (142 packages, 0 vulnerabilities).
- `npm run typecheck` (`tsc --noEmit`): exited 0 (0 errors).
- `npm test` (default TZ): 7 test files, **51/51 tests passed** (489ms).
- Prior TZ runs (`TZ=UTC`, `TZ=America/New_York`) and live 10-endpoint smoke (`ALL_10_ENDPOINTS_LIVE_SMOKE_OK`) all passed; original fixtures verified unchanged (`git diff --stat data/` empty).
- Hidden evaluator suite (50+ checks): unavailable locally; no claim made about hidden test results.

## Known Limitations

- Single-process local service; append-file JSONL journaling does not provide `fsync`/power-loss crash atomicity or multi-worker locking.
- `POST /reset` is a test-harness endpoint; mentor availability reflects booked sessions only; no external notifications are sent.
- `alcovia-tools.zip` from prior turn exists in workspace root and predates this remediation pass.

## Current Blockers

- None.

## Next Implementation Steps

- Review changes, remove or regenerate `alcovia-tools.zip` if needed, commit, and push to your own GitHub repository.
