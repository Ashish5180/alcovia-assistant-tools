# Engineering Notes — Alcovia Tool Layer

## Current Status

- **Current Phase:** Engineering implementation, local verification, GitHub push, and Render Free Tier deployment completed; documentation finalized for submission review
- **Overall Completion:** 98% (40 / 41 `docs/PLAN.md` tasks verified; only final submission email reply remains for user action)

## Completed Functionality

- All 8 tools (`list_students`, `get_roadmap`, `list_sessions`, `get_progress`, `search_faqs`, `reschedule_session`, `escalate_to_coach`, `log_feedback`), `GET /tools`, and `POST /reset`.
- **Audit Remediation Pass 1 (verified):**
  - FAQ precision & intent matching (`src/services/faqs.ts`): multi-word phrase/intent normalization, direct question-grounding (`questionHits >= 1`), explicit intent compatibility (pricing vs duration/discount, identity vs contact, count vs mentor-change, coach vs mentor isolation), and required qualifier gating.
  - Journal replay consistency (`src/data/store.ts`, `src/data/journal.ts`): strict Gregorian/offset instant checks on `timestamp`/`old_start`/`new_start`, duplicate `event_id`/`task_id`/`feedback_id` rejection, caller authorization check, reschedule owner & `old_start` matching, assigned-coach check, and full pre-publish validation.
  - Node.js engine alignment (`package.json`, `package-lock.json`): updated root `engines.node` to `^22.12.0 || ^24.0.0 || >=26.0.0` matching locked `vitest@5.1.2`.
- **Audit Remediation Pass 2 (verified):**
  - FAQ intent precision (`src/services/faqs.ts`): enforced `frequency` question-intent compatibility, `personal_schedule` phrase rejection, and removed internal `faq.category` metadata from answer tokens with `support` as a required qualifier.
  - Added dedicated regression test block in `tests/faqs.test.ts`.
- **GitHub & Live Demo Deployment (verified):**
  - Fresh repository pushed to `https://github.com/Ashish5180/alcovia-assistant-tools.git` (`main`).
  - Deployed on Render Free Tier (Node.js Web Service):
    - Base URL: `https://alcovia-assistant-tools.onrender.com`
    - Discovery URL: `https://alcovia-assistant-tools.onrender.com/tools`
  - Hosted smoke test verified (`POST /tools/list_students` with `caller_id: "P004"`, `role: "parent"`, `args: {}` returned `ST005` and `ST006` in the expected `{ ok: true, data }` contract).

## Pending Functionality

- User review of documentation diff, final commit/push of doc updates, and sending the submission email reply (not yet submitted).

## Files Modified (Documentation Update)

- `README.md`
- `NOTES.md`
- `docs/PLAN.md`

## Dataset Findings (Independently Verified Against `data/*.json`)

- 15 students, 15 parents, 3 coaches, 14 roadmaps, 69 raw sessions (68 unique), 57 progress logs, 24 FAQs, 8 sample calls, 1 `meta.json` (`2026-12-21T10:00:00+05:30`, `Asia/Kolkata`).
- Original fixtures remain unchanged.

## Assumptions and Deviations from Design

- No material conflicts between `ASSIGNMENT.md`, `sample_calls.json`, and `BUSINESS_RULES.md`.
- `not_found` vs `forbidden` distinction on direct IDs is kept per documented assumption (acknowledging ID-enumeration tradeoff for production).
- Upstream authenticated identity (`caller_id`, `role`) is preserved per `ASSIGNMENT.md`; local evaluator contract is unchanged.

## Actual Verification Results

- `npm ci`: exited 0 (142 packages); `npm audit`: **0 vulnerabilities**.
- `npm run typecheck` (`tsc --noEmit`): exited 0 (**0 errors**).
- `npm test` (default TZ): 7 test files, **51/51 tests passed** (1.21s).
- `TZ=UTC npm test`: 7 test files, **51/51 tests passed** (440ms).
- `TZ=America/New_York npm test`: 7 test files, **51/51 tests passed** (412ms).
- **Total timezone matrix:** **153/153** test executions passed across 3 timezone configurations.
- Local live 10-endpoint smoke (`PORT=3456 npm start`): passed (`ALL_10_ENDPOINTS_LIVE_SMOKE_OK`).
- Hosted Render smoke (`POST /tools/list_students`, `P004`): manually verified returning `ST005` and `ST006`.
- Hidden evaluator suite (50+ checks) and full hosted API suite: not executed; no claim made.

## Known Limitations & Deployment Constraints

- Hosted demo serves synthetic assignment data only, has no production authentication (relies on upstream-trusted `caller_id`/`role` per assignment), and may experience free-tier cold starts.
- Render Free uses an ephemeral filesystem: runtime mutations and `actions_log.jsonl` may be lost across restarts or redeployments.
- Single-process local service; append-file JSONL logging lacks `fsync`/power-loss crash atomicity and multi-worker locking.
- `POST /reset` is a test-harness endpoint; mentor availability reflects booked sessions only; no external notifications are sent.

## Current Blockers

- None.

## Next Steps

- Review `git diff`, approve commit/push of the documentation updates, and submit the GitHub link before the deadline.
