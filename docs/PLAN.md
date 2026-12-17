# Alcovia Tool Layer — Implementation Plan

**Target:** deliver a clean, safe and testable service for the SDE Intern take-home. **Deadline:** Saturday, 19 December 2026, 12:00 PM IST. **Budget:** 7h 30m focused implementation + optional 30m buffer; not a promise of completion. **Status:** design prepared, implementation unverified. Use [HLD.md](HLD.md), [LLD.md](LLD.md), [BUSINESS_RULES.md](BUSINESS_RULES.md), `ASSIGNMENT.md`, and original `data/sample_calls.json` as source of truth. No model/UI work earns marks.

## 1. Working agreement

- Keep existing project setup if compatible; do not reinitialize or overwrite user code. Inspect `package.json`, `tsconfig`, current source, fixture paths and git status first.
- Use TypeScript + Express + Zod, with in-memory normalized store and JSONL journal. Prefer readable modules and explicit DTOs over frameworks or abstractions without value.
- Do not edit original JSON data or golden samples. Parent data was supplied in chat: ensure `data/parents.json` is present (15 records). Do not invent or omit records if original repo contains this file.
- Before each phase, read the corresponding rules. After each phase, run relevant tests and typecheck, update checkbox status and actual findings. Never mark a phase done based on intentions. If official contract conflicts with proposed assumptions, update docs and tests accordingly.
- Do not make unsupported claims about hidden test passes. Do not connect to external services, use a real AI model, or build a UI.

## 2. Priority and schedule

| Phase | Deliverable | Budget | Priority |
|---|---|---:|---|
| 0 | Setup and fixture audit | 30m | P0 |
| 1 | Contracts, loader, fixed clock and error handling | 60m | P0 |
| 2 | Authorization and safe projections | 45m | P0 |
| 3 | Five read tools including FAQ | 75m | P0 |
| 4 | Three actions, conflict policy and journal | 90m | P0 |
| 5 | Discovery, reset, startup replay | 35m | P0 |
| 6 | Tests and regressions | 80m | P0 |
| 7 | README and submission checks | 35m | P0 |
| | Total | 450m (7h 30m) | |

Write tests during each implementation phase, not only Phase 6. If running short, keep all ten endpoints, privacy, golden contract, action consistency and critical security tests; drop optional production features, not mandatory behavior. Journal replay is a proposed bonus reliability choice, not a requirement; if omitted, document restart behavior and keep log/reset semantics correct.

## 3. Phase-by-phase implementation

### Phase 0 — Setup & data audit

- [x] Confirm project root, dependencies, lockfile and strict TS configuration; add start/test/typecheck scripts.
- [x] Create `data/` with all nine input files; check parent mapping against students/coaches. Ensure sample file and meta remain unchanged.
- [x] Add `.gitignore` for node_modules, dist, temp journals, `.env`, runtime `actions_log.jsonl`.
- [x] Copy four design docs into `docs/`; keep README separate and one page max.
- [x] Verify counts and exact duplicate S057, mixed dates/IDs, stale status, UTC, missing roadmap/progress and FAQ policy conflicts. Record actual deviations if any.

**Acceptance:** `npm ci` works after lockfile; source fixtures present; audit matches BR-03 or differences explained. Suggested commit: `chore: initialize tool service and fixture audit`.

### Phase 1 — Contracts and data foundation

- [x] Define role/error/result types and strict envelope/eight args schemas.
- [x] Implement domain error mapper, malformed JSON handling and body limit.
- [x] Implement fixed clock from meta; strict date-only, timezone-aware instant parsing, name and ID normalization.
- [x] Load baseline and indexes, validate basic types/references, dedupe exact sessions and normalize logs; preserve immutable raw files.
- [x] Wire `createApp` and `server` with injected dependencies; smoke test invalid envelope/unknown tool.

**Acceptance:** 69 raw sessions become 68 unique, L006/L023/L042 dates normalize, L010 resolves ST003, no actual system clock in business logic; startup errors actionable. Suggested commit: `feat: add deterministic data and tool contracts`.

### Phase 2 — Authorization and safe DTOs

- [x] Resolve identity by actual role-specific collection; reject unknown and mismatched role.
- [x] Compute reciprocal authorized student set; implement target access check shared by every service.
- [x] Implement explicit response projectors from sample field lists. Never spread raw student/session/FAQ objects into HTTP response.
- [x] Add role mismatch, unknown principal, sibling and dual-parent tests. Test coach scope and forbidden session lookup.
- [x] Assert S010/S012 private notes, contacts and internal fields never leak, including error responses.

**Acceptance:** direct and indirect access controlled; no read/write route bypasses authorization; common DTO contract enforced. Suggested commit: `feat: enforce scoped authorization and response privacy`.

### Phase 3 — Five read tools

- [x] Implement list_students normalized scoped name lookup and ambiguity handling.
- [x] Implement get_roadmap missing-resource behavior and nested projection.
- [x] Implement list_sessions fixed-time filtering, dedupe, sorting and nullable summaries.
- [x] Implement get_progress strict inclusive date bounds and normalized sorting.
- [x] Implement FAQ audience filter, latest-policy selection and deterministic relevance ranking; no unsupported guess.
- [x] Golden tests for five reads; test known edge cases and FAQ paraphrases/negative queries.

**Acceptance:** read payload shapes match sample, stable ordering; F004 first; F017/F018 supersede old policies; no action log written by reads. Suggested commit: `feat: implement grounded read tools`.

### Phase 4 — Actions and write safety

- [x] Implement current-policy reschedule checks (12h, 3/month), eligible session/student checks, new instant, no-op, winter break and half-open student/mentor conflicts.
- [x] Implement append-only JSONL event format; shared mutation boundary; prepare next state then append then publish.
- [x] Implement reschedule; return exact projected DTO and verify updated list_sessions result.
- [x] Implement escalation and feedback with unique IDs, caller/target tracking and assigned coach derivation.
- [x] Test every refusal leaves state and journal unchanged; test append failure and simultaneous requests; ensure no notifications.

**Acceptance:** three action golden samples pass (dynamic IDs), one journal entry per success, student-level monthly quota, no double-bookings under concurrent calls. Suggested commit: `feat: implement guarded actions and journal`.

### Phase 5 — Discovery, reset and startup

- [x] Implement registry metadata generated from runtime schemas; exactly eight entries, clear model-oriented descriptions, required fields and enums.
- [x] Implement `GET /tools`, `POST /reset` and central dispatcher routing.
- [x] Reset from pristine baseline under same mutation boundary, truncate log and clear counters/tasks/feedback. Test twice.
- [x] Replay valid committed journal on startup if implemented; document restart semantics. Invalid journal should fail closed, not partially replay.
- [x] Verify `npm start` works with fixture paths and generated log from repo root.

**Acceptance:** all ten endpoints accessible, discovery matches runtime schemas, reset restores golden baseline after any action sequence. Suggested commit: `feat: add discovery and deterministic reset`.

### Phase 6 — Regression and security verification

- [x] Run all golden samples from clean fixtures; exact comparison for static responses, dynamic ID shape/uniqueness for task/feedback, FAQ first result + visibility.
- [x] Complete test matrix below; add targeted tests for newly discovered bugs. Test public HTTP interface, not only service functions.
- [x] Run `npm test` and `npm run typecheck`, check fresh setup and deterministic behavior with different process timezones.
- [x] Review all returned fields and logs; avoid leaking data via generic errors, cross-scope queries or raw exceptions.
- [x] Remove debug endpoints and dead code; keep dependency count small.

**Acceptance:** all locally authored tests green, actual counts recorded, no known privacy violation or invalid state change. Suggested commit: `test: cover security policy and action sequences`.

### Phase 7 — Final delivery

- [x] One-page README: problem summary, installation/start/test commands, actual data findings, important assumptions, known limitations. Link docs for detail.
- [x] Document test-only reset and upstream authenticated identity boundary. Do not claim production readiness or hidden test success.
- [x] Run smoke calls on clean startup: GET /tools, list_students, reschedule, list_sessions, reset, verify baseline.
- [x] Confirm original data unchanged, generated action log gitignored, no secrets, no node_modules committed. Include lockfile and tests.
- [x] Push to own repository (`https://github.com/Ashish5180/alcovia-assistant-tools.git`, no PR against assignment repo) and deploy optional Render demo (`https://alcovia-assistant-tools.onrender.com`, verified `list_students` smoke call).
- [ ] Verify reviewer access and send repository link in reply to assignment email before deadline.

**Acceptance:** reviewer can clone, install and start with documented command; no external credentials required; repo contains code/tests/data and concise README. Suggested commit: `docs: finalize run instructions and decisions`.

## 4. Test matrix (proposed, not yet executed)

Use independent app and temporary log per test. Test expected envelope, exact field allowlists, returned values and side effects. Use actual fixture IDs where stated; synthetic fixture additions for boundary cases must exist only in test copies.

| ID | Scenario | Expected |
|---|---|---|
| C01–C08 | Eight golden calls | Sample shapes/values; dynamic IDs unique; FAQ right first |
| V01 | Missing role/caller/args, null, arrays, malformed JSON | invalid_request, safe error |
| V02 | Unknown tool, unknown role, unexpected fields | not_found / invalid_request as applicable |
| V03 | Non-string IDs, blank query/text/reason, invalid enum | invalid_request |
| V04 | Invalid calendar date, no timezone, inverted date range | invalid_request |
| V05 | Missing student_id for P004 vs P001 | needs_clarification / invalid_request per assumption |
| A01 | Teen own vs other student across reads | allowed / forbidden |
| A02 | P001 own vs other student across reads/actions | allowed / forbidden |
| A03 | P004 returns ST005 + ST006; neither leaks others | two authorized students |
| A04 | P006 and P007 each see ST008 | both authorized |
| A05 | C02 scope incl ST003, excludes ST001 | scoped |
| A06 | Unknown ID and wrong role prefix/collection | forbidden even on FAQs |
| A07 | Known unauthorized session ID / nonexistent session | forbidden / not_found |
| A08 | Inconsistent relationship in test fixture | fail closed |
| A09 | S010 and S012 notes never appear in response (all roles) | allowlist only |
| A10 | No phone/email/parent IDs/logged_by/raw mentor ID in DTO | none leaked |
| R01 | C02 name `Aarav` vs P003 same search | clarification / ST003 |
| R02 | Case + whitespace search for ST011, no match | correct candidate / empty |
| R03 | Paused ST013 visible to authorized parent | status preserved |
| R04 | ST015 roadmap, progress, sessions | not_found / [] / existing session |
| R05 | S006 stale scheduled past, S009 future cancelled | excluded upcoming, status preserved in all |
| R06 | S007 UTC conversion + upcoming ordering | compare instants, S007 upcoming |
| R07 | S057 duplicated source | one row |
| R08 | S011 summary null, upcoming summary blank | summary null, no note fallback |
| R09 | Progress L006/L023/L042 mixed dates, L010 lower ID | normalized and correctly sorted |
| R10 | Same day inclusive bounds, one bound, empty range result | correct inclusion |
| R11 | Run with different process timezone | identical results |
| F01 | Mentor duration question | F004 first |
| F02 | Reschedule policy paraphrase | F017 first, F002 absent |
| F03 | Refund query | F018 first, F003 absent |
| F04 | Internal retention/SLA queries from teen/parent | no private results, no wrong substitute |
| F05 | Internal queries by valid coach | F020/F021 when relevant |
| F06 | Unrelated nonsense query | not_found; no nearest guess |
| F07 | Sibling discount, mentor change vs move, support hours | correct intent and public FAQ |
| W01 | Golden S005 move then list_sessions | updated start, one log entry |
| W02 | S006 past, S009 cancelled, completed S010 | invalid_request, unchanged |
| W03 | S007 under 12h notice | invalid_request |
| W04 | Synthetic original starts at exactly 12h / 11h59m | allow / refuse if otherwise eligible |
| W05 | Past/new equals now/invalid/no-op instant different offset | refuse |
| W06 | S001 proposed 26 Dec 16:15 IST | mentor conflict S002, no leaked details |
| W07 | S003 proposed 24 Dec 17:15 IST | student conflict S004 |
| W08 | Adjacent intervals; unrelated student+mentor overlap | allow if all other rules pass |
| W09 | Winter break start/end and interval crossing in IST | refuse overlap; allow outside |
| W10 | Paused student with synthetic upcoming booking | refuse reschedule, support still allowed |
| W11 | Three successful moves for one student, fourth | first 3 allowed, fourth refused |
| W12 | P006/P007 quota shared, P004 siblings independent | count per student |
| W13 | Failed moves do not consume quota | only successful events count |
| W14 | Escalation uses student's assigned coach | task + journal, no notification |
| W15 | Feedback nonblank and unique IDs on multiple calls | feedback + journal, no raw text in response |
| W16 | Invalid/forbidden action | no journal change or mutation |
| W17 | Concurrent moves to same occupied slot / last quota | at most one succeeds |
| W18 | Simulated append failure | error, no state publication |
| S01 | GET /tools | eight unique descriptions and schema, runtime agreement |
| S02 | Mixed successful actions then reset | baseline list, empty log, tasks/feedback/counters cleared |
| S03 | Reset repeated / action after reset | succeeds; quota restored |
| S04 | Restart replay / corrupt journal (if implemented) | committed changes restored / fail closed |
| S05 | Read calls + denied actions | never append journal |
| S06 | Original fixture file hashes before/after writes/reset | unchanged |

For tests involving overlaps or quota, use clean test state and explicitly assert the intended failure reason so a wrong validation branch doesn't make the test falsely pass. Exact threshold and concurrency cases can use cloned test fixtures without changing submitted data. Add assertions on serialized response content for privacy, not just status. This matrix lists scenarios, not a claimed test count.

## 5. Definition of done

All eight sample contracts verified locally; all ten endpoints implemented; `meta.now` fixed; normalized baseline verified; zero known unauthorized responses; forbidden/invalid writes never mutate; reschedule visible later; JSONL exactly once per successful invocation; reset clears state; own tests deterministic; start command verified; README one page; GitHub link ready. The hidden evaluator (50+ checks) remains unknown. Privacy has a 50% score cap, so security review takes precedence over optional features.
