# Alcovia Tool Layer — Low-Level Design

**Status:** Implementation specification, not existing code. See [HLD.md](HLD.md) and [BUSINESS_RULES.md](BUSINESS_RULES.md). Match the assignment and `sample_calls.json` first; these contracts are proposed where unspecified.

## 1. Repository structure

```text
alcovia-tools/
├── data/                      # original, never mutate
│   ├── students.json
│   ├── parents.json
│   ├── coaches.json
│   ├── roadmaps.json
│   ├── sessions.json
│   ├── progress_logs.json
│   ├── faqs.json
│   ├── meta.json
│   └── sample_calls.json
├── src/
│   ├── app.ts                 # createApp(dependencies), no listen in tests
│   ├── server.ts              # composition root and listen
│   ├── config.ts              # port, absolute data/journal paths
│   ├── routes/tools.ts        # GET /tools + POST /tools/:name
│   ├── routes/reset.ts
│   ├── tools/registry.ts      # typed schema + description + handler
│   ├── tools/schemas.ts       # envelope and eight args schemas
│   ├── domain/types.ts        # raw/normalized types + DTOs + events
│   ├── domain/errors.ts
│   ├── domain/clock.ts
│   ├── domain/authorization.ts
│   ├── domain/projectors.ts
│   ├── domain/scheduling-policy.ts
│   ├── data/loader.ts
│   ├── data/store.ts          # indexes and baseline snapshot
│   ├── data/journal.ts        # append/read/clear
│   ├── services/students.ts
│   ├── services/roadmaps.ts
│   ├── services/sessions.ts
│   ├── services/progress.ts
│   ├── services/faqs.ts
│   ├── services/actions.ts   # escalation, feedback, coordinated writes
│   └── utils/normalize.ts
├── tests/
│   ├── fixtures.ts            # temp journal, independent app/store
│   ├── contract.test.ts
│   ├── authorization.test.ts
│   ├── reads.test.ts
│   ├── faqs.test.ts
│   ├── actions.test.ts
│   ├── reset.test.ts
│   └── normalization.test.ts
├── docs/                      # HLD, LLD, BUSINESS_RULES, PLAN
├── actions_log.jsonl           # runtime-generated, gitignored
├── .gitignore
├── package.json
├── package-lock.json
├── tsconfig.json
└── README.md                  # <= one page
```

Keep modules small; combine files if fewer functions make sense. Suggested packages: `express`, `zod`; dev: `typescript`, `tsx`, `vitest`, `supertest`, `@types/node`, `@types/express`, `@types/supertest`. Use Zod v4 native JSON Schema conversion or a compatible adapter for installed version; verify actual installed API. Choose ESM or CommonJS consistently; strict TypeScript, no `any` in handlers. Scripts: `start` (e.g. `tsx src/server.ts` if tsx installed), `dev`, `test` (`vitest run`), `typecheck` (`tsc --noEmit`). Document `npm ci` then `npm start` as one start command after dependency installation. Default port 3000; environment override `PORT`; test app uses ephemeral ports.

## 2. Core types and interfaces

```ts
type Role = 'teen' | 'parent' | 'coach';
type ErrorCode = 'forbidden' | 'not_found' | 'invalid_request' | 'needs_clarification';
type ToolResult<T> = { ok: true; data: T } |
  { ok: false; error: { code: ErrorCode; message: string } };
type Principal = { id: string; role: Role; studentIds: ReadonlySet<string> };
interface Clock { nowMs: number; timezone: string; localDate: string; }
interface Session {
  session_id: string; student_id: string; mentor_id: string; mentor_name: string;
  type: string; start: string; startMs: number; duration_min: number;
  status: 'scheduled' | 'completed' | 'cancelled';
  internal_note: string | null; summary_for_family: string | null;
}
interface StudentDTO {
  student_id: string; name: string; grade: number; coach_id: string; status: string;
}
interface SessionDTO {
  session_id: string; student_id: string; type: string; mentor_name: string;
  start: string; duration_min: number; status: Session['status']; summary: string | null;
}
interface ProgressDTO { log_id: string; student_id: string; date: string; text: string; }
interface FaqDTO { faq_id: string; question: string; answer: string; updated_at: string; }
```

Store has `studentsById`, `parentsById`, `coachesById`, `roadmapsByStudent`, `sessionsById`, `progressByStudent`, `faqs`, `tasksById`, `feedbackById`, `actionEvents`. A `Map` for unique IDs makes direct access O(1) average; session collision checks may scan 68 records. No elaborate cache needed. Keep baseline deep-cloned and read-only by convention. Avoid exposing mutable references in DTOs.

### Suggested function signatures

```ts
loadBaseline(dataDir: string): Baseline
createStore(baseline: Baseline): Store
resolvePrincipal(callerId: string, role: Role, store: Store): Principal
requireStudentAccess(principal: Principal, studentId: string, store: Store): Student
projectStudent(student: Student): StudentDTO
projectSession(session: Session): SessionDTO
rankFaqs(query: string, principal: Principal, store: Store): FaqDTO[]
validateReschedule(ctx: ToolContext, session: Session, newStart: ParsedInstant): void
commitAction(event: ActionEvent, preparedState: Store): void
resetStore(): void
```

`ToolContext` carries principal, store, clock and mutation coordinator. Controllers never decide access or policy themselves. Use typed `DomainError` with `code`, safe message. Map errors centrally; no raw exception messages. Unknown tool → `not_found`; malformed JSON and bad args → `invalid_request`. Proposed HTTP status: 200 for success, 400 invalid/clarification, 403 forbidden, 404 not found, 500 unexpected (still four-code envelope, generic `invalid_request` because brief has no internal code). HTTP statuses unspecified; if evaluator expects 200 for business errors, change central mapping only.

## 3. Validation and discovery

Envelope: strict object with `caller_id` nonblank string, `role` enum, `args` object; validate against role-specific collection even for FAQs. Reject unknown fields in envelope/args, arrays, null, wrong types, unsupported status and invalid dates. Never coerce numbers to IDs. Normalize identifiers only after validating type. Bounds as defensive assumptions: IDs 64 chars, names 200, query 500, reason 100, summary/text 4000; request JSON 64 KiB. No hidden constraint on reason vocabulary, because no enum provided.

Tool registry source of truth includes each runtime schema, JSON schema and handler. Use representable JSON Schema strings/enum/required/additionalProperties and separately enforce semantic date validity. JSON Schema covers args only, not envelope. Do not include private IDs, examples containing confidential fields, or policy guesses in descriptions.

Proposed `GET /tools` response (brief does not mandate container/key names):

```json
{"tools":[{"name":"list_students","description":"List only students you may act for. Omit name to list all; use a name to narrow candidates. If ambiguous, ask which student before calling another tool.","parameters":{"type":"object","properties":{"name":{"type":"string","minLength":1,"maxLength":200}},"additionalProperties":false}}]}
```

Include all eight entries exactly once. `parameters` is the chosen JSON Schema property; document it. No `required` entries for all-optional args. For required args, populate JSON Schema `required`. Proposed `/reset` response `{ "ok": true, "data": {} }`; no body required. Discovery and reset only are outside the standard tool envelope convention.

| Tool | Args (required unless ?) | Description for model |
|---|---|---|
| list_students | `name?: string` | Discover authorized student IDs; ask caller to clarify ambiguous name, never invent IDs. |
| get_roadmap | `student_id: string` | Read goals and milestone statuses; missing roadmap is not_found, do not invent a plan. |
| list_sessions | `student_id`, `status?: upcoming/past` | List scheduled future sessions or historical records; omit status for all, use session_id for action. |
| get_progress | `student_id`, `from?: YYYY-MM-DD`, `to?: YYYY-MM-DD` | List dated progress, inclusive bounds; empty entries means no records for range. |
| search_faqs | `query: string` | Retrieve latest matching permitted FAQ; not_found means no reliable answer; no private FAQ guessing. |
| reschedule_session | `session_id`, `new_datetime: ISO with offset` | Move one existing upcoming session only if policy and conflicts allow; get session ID and explicit intended time first; report refusal without claiming a change. |
| escalate_to_coach | `student_id`, `reason`, `summary` | Create a task for assigned coach when human help is needed; does not send a message or change mentor. |
| log_feedback | `student_id`, `text` | Record feedback/complaint; does not send notification or resolve complaint. |

## 4. Exact success payloads

See original `sample_calls.json` for full values. No extra fields in tool `data`.

```text
list_students      { students: StudentDTO[] }
get_roadmap        { student_id, updated_at, goals: [{goal_id,title,milestones:[{milestone_id,title,status,due_date}]}] }
list_sessions      { sessions: SessionDTO[] }
get_progress       { entries: ProgressDTO[] }
search_faqs        { results: FaqDTO[] }
reschedule_session { session: SessionDTO }
escalate_to_coach  { task: { task_id, student_id, coach_id, reason } }
log_feedback       { feedback: { feedback_id, student_id } }
```

Use the family summary as `summary`, convert blank/null to null; never use internal note as fallback. Roadmap nested projection includes all sample fields, not private unknown fields. Preserve genuine stored milestone status even if due date has passed. IDs for task/feedback may be UUIDs with `T-` / `FB-` prefix; tests should assert unique nonblank ID rather than exact sample counter.

## 5. Handler algorithms

### Common dispatch

1. Parse JSON/envelope and look up tool. Validate role identity and compute authorized student set.
2. Validate args with schema. Missing student_id on a student-targeted tool: if multiple authorized candidates, return needs_clarification (safe model guidance); otherwise invalid_request; no implicit selection. Other missing required args invalid_request.
3. Dispatch; scoped lookup for all object IDs. Project response. Catch expected domain errors centrally.

### Reads

- `list_students`: get scoped students, then apply normalized case-insensitive name substring match (collapse whitespace); if explicit nonblank filter matches multiple scoped candidates, needs_clarification; no filter returns all; zero matches returns empty list. Stable student ID order. No search outside scope.
- `get_roadmap`: authorize student before lookup; missing roadmap not_found; return exact nested DTO.
- `list_sessions`: authorize, find unique rows, filter by parsed epoch and status according to BR-05; sort ascending epoch then ID, even for past. Keep original valid `start` representation (UTC or offset) rather than changing sample values; normalize only for comparisons.
- `get_progress`: authorize, parse strict date-only input, inclusive filtering of normalized dates and stable ascending date then ID. Return empty list if no records. No invented summary.
- `search_faqs`: authorize identity, filter audience, dedupe normalized question by latest updated_at before ranking. Match exact normalized question first, then score meaningful query tokens in question (strong) and answer/category (weak). Explicit small alias map for refund, reschedule, missed session, duration, coach/contact, programme pause, discount, privacy, progress, workshop. Remove stopwords; require strong relevant evidence, reject unsupported queries rather than always return top result. Return top 3 relevant candidates max; stable score/date/ID order. Golden F004 first. For forbidden internal-only or unrelated query, generic not_found; do not disclose why. Test against misleading near matches (discount vs retention discount, change mentor vs reschedule, refund vs payment).

### Rescheduling

```text
inside mutation boundary:
  lookup session by normalized ID; require authorization on its student
  check student active, session scheduled and start > fixed now
  check current start - now >= 12 hours; validate new time > now
  reject identical instant; reject interval overlapping annual winter break
  count successful reschedules for student in action month (IST), reject >= 3
  for each other scheduled session: if same mentor OR same student,
      reject when newStart < otherEnd && otherStart < newEnd
  prepare changed session with original duration, IDs and scheduled status
  append one journal event and publish prepared store
  return { session: projectSession(updated) }
```

Only booked sessions give evidence of availability. Use epoch milliseconds; half-open intervals `[start,end)` allow exact adjacent bookings. Exclude current session ID from overlap check; ignore cancelled/completed bookings. Do not restrict unrelated mentor+student combinations. For sample S005 move to 28 Dec 17:30 IST must succeed on clean state. See business rules for assumptions and edge cases.

### Escalation / feedback

Authorize student; resolve assigned coach from consistent links for escalation; validate nonblank reason/summary/text. Prepare unique ID and record containing caller, student, content and fixed timestamp. Append journal then publish. Return only sample DTO. Paused students can request support. No external side effects or extra endpoint to read private feedback.

## 6. Journal, restart, reset and race control

Proposed event envelope (one compact JSON object per newline):

```json
{"event_id":"unique-id","tool":"reschedule_session","caller_id":"P014","role":"parent","student_id":"ST014","timestamp":"2026-12-21T10:00:00+05:30","payload":{"session_id":"S005","old_start":"2026-12-29T16:30:00+05:30","new_start":"2026-12-28T17:30:00+05:30"}}
```

For escalation payload store `task_id`, `coach_id`, `reason`, `summary`; feedback payload store `feedback_id`, `text`. Store event content internally (required recording), do not log raw request or return journal. Use generated local runtime path and gitignore; never commit action data. Use filesystem access restrictions where available. `JSON.stringify` prevents newline injection into JSONL; never execute text. Use one synchronous critical section for small local dataset or a shared async mutex; all writes and reset share it. Prepare complete next state first, append then atomically swap reference; read requests see old or new complete snapshot. If append throws, no state change; a partial line on disk is an operational error requiring reset/recovery, not silently skipped.

On startup load pristine baseline, then replay committed journal events in order (validate event shape and references; do not rerun time/business checks on already committed events). Missing journal → empty. Corrupt journal → fail startup with local diagnostic; no silent partial replay. Reset: build fresh baseline working state first, truncate journal, swap fresh state, clear tasks/feedback/counters; repeated reset succeeds. Keep reset local/test-only in deployment. Cross-process concurrency, power-loss fsync guarantees and production audit persistence are out of scope.

## 7. Normalization and clock implementation

- IDs: trim + uppercase canonical IDs on dataset and incoming ID lookup; reject blank and unknown identities. Names: trim display value; compare with lowercase normalized whitespace. Do not title-case or rewrite supplied spelling.
- Dates: implement strict Gregorian validation; parse input YYYY-MM-DD only; fixture progress supports YYYY-MM-DD and DD/MM/YYYY. Check year/month/day round-trip, never rely on permissive JS Date parsing for date-only. Store canonical date strings.
- Instants: require RFC3339-like date-time with explicit `Z` or offset, validate calendar/time components and offset, parse epoch. Use `Intl.DateTimeFormat` with `Asia/Kolkata` for business dates/month; avoid machine-local TZ. Fixed `now` from meta.
- Duplicates: collapse identical S057 rows; if same ID with conflicting records, fail startup with explicit diagnostic (no arbitrary winner). Latest FAQ selection by normalized question and audience-filtered visibility; tie deterministic by ID; conflicting equally recent answers should be treated as ambiguous rather than guessed.
- Validate relationships and references at load; reciprocal parent/coach scope intersection is fail-closed. Missing optional roadmap/progress allowed; malformed critical IDs/dates fail startup. Preserve original files unchanged.

## 8. Testing architecture

Use `createApp` with injected store/clock/journal path; per-test fixture copy and temp directory; no shared mutable module singleton. Supertest integration calls exact public routes; direct unit tests cover date parsing, normalization, authorization, overlap and FAQ ranking. Golden contract test loads eight sample calls; for dynamic IDs compare shape and uniqueness, FAQ first result/visibility per sample note. Each scenario starts clean except deliberate sequences. Test a failed append using injected journal adapter and ensure no published mutation. Use `npm test`, `npm run typecheck`, then manual one-command smoke test. Detailed test matrix in PLAN.md.
