# Alcovia Tool Layer — High-Level Design

**Status:** Proposed implementation baseline | **Role:** SDE Intern (AI Agents & Internal Systems)

**Companion documents:** [LLD.md](LLD.md), [BUSINESS_RULES.md](BUSINESS_RULES.md), [PLAN.md](PLAN.md). The assignment and `data/sample_calls.json` are authoritative. Decisions beyond the brief are explicitly marked in the business rules. No hidden tests have been seen.

## 1. Objective and boundaries

Build the deterministic HTTP tool layer an AI assistant can safely call on behalf of an authenticated teen, parent or coach. The system returns only authorized, grounded records and rejects unsafe actions before changing state. It must expose eight tools plus discovery and reset, start with one documented command, and include an automated test suite. Deadline: 19 December 2026, 12:00 PM IST; brief expects 6–8 focused hours.

**In scope:** identity/relationship checks, typed request contracts, dataset normalization, safe response projections, FAQ retrieval, scheduling policy, action logging, reset, model-readable descriptions and automated tests.

**Out of scope:** UI, LLM calls, embeddings/RAG infrastructure, MCP transport, actual notifications, calendar provider integration, login/JWT implementation, cloud deployment, distributed queues and external databases. The brief treats `caller_id` and `role` as already authenticated by the app. Validate their existence and consistency; production must bind them to a verified upstream identity rather than trust an untrusted public body.

## 2. Architecture decision

Use Node.js, Express, TypeScript, Zod, Vitest and Supertest. Use immutable JSON fixtures plus a normalized in-memory working store and a JSONL action journal. This is a small modular monolith, not microservices. No database required for 15 students. One process owns state; do not deploy multiple workers against the same log. All date-dependent decisions use `meta.json`, never wall-clock time.

```mermaid
flowchart TD
    U[Teen / Parent / Coach] --> A[Future AI assistant - outside scope]
    A --> H[HTTP tool router]
    T[Test runner / curl] --> H
    H --> V[Envelope and argument validation]
    V --> I[Resolve caller and authorized student set]
    I --> R[Tool registry / dispatcher]
    R --> Q[Read services]
    R --> W[Action services]
    Q --> P[Safe response projectors]
    W --> B[Business rules and serialized mutation]
    B --> J[(actions_log.jsonl)]
    B --> S[(Normalized working store)]
    Q --> S
    W --> P
    P --> O[Exact success envelope]
    H --> E[Central error mapping]
    V --> E
    I --> E
    R --> E
    F[(Original JSON fixtures)] --> N[Loader / normalization]
    N --> S
    J -->|Replay on startup| S
    H -->|GET /tools| D[Tool metadata from registry]
    H -->|POST /reset| X[Reset under same mutation boundary]
    X --> N
    X --> J
```

## 3. Component responsibilities

| Component | Responsibility |
|---|---|
| HTTP transport | JSON parsing, body limit, routing, envelope validation and response serialization. No domain logic. |
| Tool registry | One entry per tool: name, description, argument schema and handler. Discovery generated from the same schema definitions used at runtime. |
| Authorization | Validate role/ID against the correct collection; resolve scope using reciprocal student-parent and student-coach links; enforce scope before returning anything. |
| Data loader/store | Read original files; validate basic shapes, normalize known inconsistencies, deduplicate exact copies, build indexes and retain a pristine baseline. |
| Read services | Student lookup, roadmap lookup, session filtering, progress filtering and FAQ ranking. |
| Action services | Reschedule, escalate and record feedback; centralized policy checks and all-or-nothing single-process mutations. |
| Projectors | Explicit allowlists for every response type; no raw database rows, contact fields or internal notes. |
| Journal | Append one JSON object per successful action; replay validated committed events on restart; clear on reset. |
| Error mapper | Consistent four-code error envelope, no stack traces or leaked record details. |
| Clock | Fixed instant and timezone from `meta.json`; injected into all time-sensitive logic. |

## 4. API surface

| Method | Path | Purpose |
|---|---|---|
| POST | `/tools/list_students` | Resolve permitted students; optional name filter. |
| POST | `/tools/get_roadmap` | Return one authorized student's goals and milestones. |
| POST | `/tools/list_sessions` | Return authorized sessions, optionally past/upcoming. |
| POST | `/tools/get_progress` | Return authorized progress entries in an inclusive range. |
| POST | `/tools/search_faqs` | Find current, audience-appropriate FAQ entries. |
| POST | `/tools/reschedule_session` | Move an eligible session after policy/conflict checks. |
| POST | `/tools/escalate_to_coach` | Record a coach task; no delivery. |
| POST | `/tools/log_feedback` | Record feedback; no delivery. |
| GET | `/tools` | Advertise names, descriptions and JSON argument schemas. |
| POST | `/reset` | Restore baseline, clear action history, tasks and feedback. |

Tool request is `{ "caller_id": "P001", "role": "parent", "args": {} }`. Every tool call returns `{ "ok": true, "data": ... }` or `{ "ok": false, "error": { "code": ..., "message": ... } }`. Argument names and output fields must match sample calls exactly. Discovery and reset response shapes are not specified; proposed shapes are in LLD.

## 5. Data model and observed baseline

| Dataset | Count | Relationship / purpose |
|---|---:|---|
| students | 15 | Student ID, parent IDs, coach ID, status |
| parents | 15 | Parent IDs and linked student IDs (provided in conversation) |
| coaches | 3 | Coach ID and assigned student IDs |
| roadmaps | 14 | Student ID → goals → milestones |
| sessions | 69 raw / 68 unique | Student ID, mentor ID, timing and status |
| progress_logs | 57 | Student ID, date, text, logged_by |
| faqs | 24 raw | Question, answer, updated date, audience |
| meta | 1 object | `2026-12-21T10:00:00+05:30`, `Asia/Kolkata` |
| sample_calls | 8 | One golden contract example per tool |

```mermaid
erDiagram
    PARENT }o--o{ STUDENT : linked_to
    COACH ||--o{ STUDENT : guides
    STUDENT ||--o| ROADMAP : has
    ROADMAP ||--o{ GOAL : contains
    GOAL ||--o{ MILESTONE : contains
    STUDENT ||--o{ SESSION : attends
    STUDENT ||--o{ PROGRESS_LOG : has
    STUDENT ||--o{ COACH_TASK : concerns
    COACH ||--o{ COACH_TASK : assigned
    STUDENT ||--o{ FEEDBACK : concerns
    STUDENT ||--o{ ACTION_EVENT : affects
```

Mentor ID is present on session records; there is no separate mentor availability dataset. FAQ and clock are independent. Parent relationships are many-to-many (P004 has two children, P006 and P007 share ST008). A paused student remains a valid relationship.

## 6. Request and mutation lifecycle

Read: validate envelope → resolve principal → validate arguments → authorize target → query normalized store → apply filters → project allowed fields → success/error. For an ID belonging to another student, return a generic refusal, never names or private details.

Write: acquire single mutation boundary → re-read current state → authorize → validate policy and conflicts → prepare event and next state → append journal successfully → commit in-memory change → return projected result. Validation failure changes nothing. If append fails, do not publish state; fail closed and avoid reporting success. If a process crashes after a valid append, replay restores the committed event. No external message is sent. Reset runs under the same boundary and restores a fresh copy of the baseline after clearing journal.

## 7. Security and reliability invariants

- Never use model instructions or text stored in data as commands. S010 contains a deliberate indirect prompt injection; never return its `internal_note` to any role under the common sample contract.
- Validate caller roles and object-level access for every tool, including indirect access through session IDs. Authorize before filtering by name or reading private data.
- Return only safe allowlisted fields; no phone/email, parent IDs, raw notes, mentor IDs, `logged_by` or full action log through these APIs.
- Internal FAQs visible only to authenticated coaches (assumption); never leak via error messages, result counts or fallback ranking.
- Reject invalid writes without changing state or writing journal entries. Serialize mutations to avoid races on time slots and monthly quotas.
- No nearest-guess fallback for missing facts; distinguish empty collections from missing singleton records.
- Tests must be deterministic using fixture time; all eight golden samples plus edge-case and sequential tests.

## 8. Evaluation and delivery

Hidden checks 40%, own tests 25%, descriptions/design 20%, code/README 15%; privacy violations cap score at 50%. Prioritize correct, explainable functionality over feature volume. Submit a separate GitHub repository with original fixtures, source, tests, lockfile and a one-page README documenting run command and assumptions. The repository README states not to open a PR against the original assignment repo. Do not claim hidden tests pass until independently verified by evaluator.

**Known limitations / decisions:** single-process local service; reset is a test harness operation and must not be public in production; authentication is upstream; no availability information beyond supplied session intervals; no historical action journal provided, so quota starts from recorded actions. Parent data arrived as pasted JSON rather than an uploaded file; save it unchanged as `data/parents.json` before startup.
