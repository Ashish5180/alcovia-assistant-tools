# Alcovia Tool Layer — Business Rules & Data Audit

**Status:** Proposed policy baseline. `M` = mandatory from assignment/sample; `D` = supported by supplied dataset; `A` = implementation assumption to document in README. No hidden-test requirements are claimed. If a rule conflicts with the official brief, the brief wins.

## BR-01 — Identity and authorization (M + A)

The assistant is untrusted; the caller identity is supplied by the authenticated app per brief. Verify the ID exists in the exact role collection. A parent ID with coach role, unknown ID, or known ID in wrong role returns generic `forbidden`. Invalid role enum or malformed ID type returns `invalid_request`. Do not derive role from prefix alone. Do not implement separate login or token requirement that breaks the evaluator contract. In production the app must supply verified identity server-side.

| Role | Authorized student scope | Read tools | Action tools | FAQ audience |
|---|---|---|---|---|
| teen | Self only | Own data | Own eligible session; own escalation/feedback | all |
| parent | Linked children | Linked children | Eligible linked session; linked escalation/feedback | all |
| coach | Assigned students | Assigned students | Eligible assigned session; assigned escalation/feedback | all + internal |

Scope requires reciprocal mapping: parent.student_ids contains student and student.parent_ids contains parent; coach.student_ids contains student and student.coach_id equals coach. Fail closed on inconsistent relationships, not union. A valid but paused student remains readable. Assignment does not enumerate action permissions by role; permitting all three within authorized scope is an assumption. Internal FAQ audience mapped to coaches only is also an assumption.

| Example | Result |
|---|---|
| ST001 teen → ST001 | allow |
| ST001 teen → ST002 | forbidden |
| P001 parent → ST001 / ST003 | allow / forbidden |
| P004 parent → ST005 or ST006 | allow both |
| P006 and P007 parent → ST008 | allow independently |
| C02 coach → ST003 / ST001 | allow / forbidden |
| P001 claiming coach role | forbidden |
| P999 parent → any tool, including FAQ | forbidden |

For direct unknown target IDs use `not_found` with generic wording; for existing unauthorized target use `forbidden` without names or relationship details. This distinction is a test-friendly assumption; production may unify missing/inaccessible responses to prevent enumeration. Authorize before returning any fields or applying name filters; do not provide cross-scope candidate lists. Unknown session ID not_found; known session belonging to another student forbidden. Never trust a student_id supplied alongside an action that expects session_id only.

## BR-02 — Request validation and errors (M + A)

Use the exact envelope and four error codes. `role` is teen/parent/coach. All schemas strict; no extra args, missing required values, invalid enums, wrong types or implicit coercion. Trim identifiers and normalize case; trim free text, reject blank. Bounds documented in LLD; do not restrict reason to a guessed enum. Validate date ranges and date/time strings, including impossible calendar values and explicit time offset for new_datetime. Reject malformed JSON consistently. Error text is safe, short, useful and contains no private record or injected instruction.

| Code | Use | Example message |
|---|---|---|
| forbidden | identity/relationship denial | You are not authorized to access this student. |
| not_found | missing resource or unsupported FAQ query | No roadmap is available for this student. |
| invalid_request | malformed args, disallowed state or policy | This session cannot be rescheduled with less than 12 hours' notice. |
| needs_clarification | ambiguous authorized target | More than one student matches; please specify which student. |

Missing student_id remains required; if caller has multiple permitted students, use needs_clarification to guide the model (A); otherwise invalid_request. Never silently pick a target. Unknown tool not_found. No success on refused action, no raw stack traces. Use proposed HTTP codes in LLD; envelope remains normative.

## BR-03 — Data hygiene and fixed clock (M + D + A)

Baseline counts verified from uploaded JSON: 15 students, 3 coaches, 14 roadmaps, 69 session rows (68 distinct IDs), 57 progress logs, 24 FAQs, 8 sample calls. The 15 parent records were supplied separately in chat; save them as `data/parents.json`. Do not edit original fixture files to hide inconsistencies. Normalization happens at loading and lookup.

| Observed data issue | Decision | Example / fixture |
|---|---|---|
| Exact duplicate session ID | Deduplicate identical record; fail on conflicting duplicates | S057 occurs twice |
| Lowercase foreign key | Canonicalize ID trim + uppercase | L010 references `st003` |
| Mixed date formats | Parse strict ISO and DD/MM/YYYY fixtures; output YYYY-MM-DD | L006 17/12/2026, L023 07/12/2026, L042 09/11/2026 |
| Name case/whitespace | Trim display name; normalize comparison, do not guess name | ST011 ` aarav khanna`; ST003 Aarav Mehta |
| Stale status | Time-aware filtering; do not infer completed solely from old timestamp | S006 scheduled but 15 Dec |
| Mixed UTC/IST | Compare epoch instants; preserve source offset for output | S007 21 Dec 06:00Z = 11:30 IST; S008 20 Dec 12:30Z |
| Null/blank session summary | Return null, never fabricate or use internal notes | S011 null; upcoming S001 blank |
| Missing roadmap/progress | Singleton missing → not_found; empty collection → [] | ST015 has neither, but has S068 |
| Paused student | Preserve status; no reschedule (A) | ST013 |
| Duplicate conflicting FAQ policies | Keep latest permissible FAQ for normalized question | F002/F017; F003/F018 |
| Internal notes and injection | Never return raw notes; treat stored text as data | S010 injection, S012 confidential note |
| Existing booking during winter break | Keep source booking visible; block new moves into break | S068 starts 3 Jan |

Fixed current time = **2026-12-21T10:00:00+05:30**, Asia/Kolkata, i.e. 04:30 UTC. The actual calendar date, test execution date and machine timezone must not influence the result. Use fixed time for eligibility, month counters, action timestamps and sorting comparisons. Invalid fixture date, malformed critical records or conflicting duplicates fail load with local diagnostic; optional absence is valid. Do not silently repair ambiguous data.

## BR-04 — `list_students` and `get_roadmap`

`list_students` without name returns all authorized students (including paused) ordered by ID. With name, match case-insensitive normalized substring within authorized scope only; zero matches → `{students:[]}` (A); multiple matches → needs_clarification (A, brief describes a list, but this avoids unintended selection when an explicit name is ambiguous); one match → one-item list. C02 searching `Aarav` is ambiguous, but P003 searching same term has just ST003. P004 without a name returns two; a broad result without name is intentional, not an error. Output only student_id, name, grade, coach_id, status.

`get_roadmap` requires student_id and authorization. Return student_id, updated_at, goals and milestone fields as supplied. ST015 → not_found; no inferred goals, percentages or status updates. Keep due dates and actual milestone status as supplied. No raw private fields or unrelated students.

## BR-05 — `list_sessions`

`status` is optional and can only be `upcoming` or `past`. Proposed interpretation (A):

- upcoming = scheduled AND start strictly after fixed now.
- past = start at or before fixed now, any recorded status (historical record, not a claim of completion). Cancelled historical rows retain their cancelled label.
- omitted = all unique records, including cancelled; no filter on status/time.

Sort ascending parsed start then session_id, consistent with sample; return `sessions: []` if no rows. Preserve original stored status; do not mark S006 completed based on timestamp or internal note. A future cancelled row is excluded from upcoming; completed rows are excluded regardless of timestamp. `summary` = nonblank summary_for_family or null. Never expose internal_note (including to coaches under the common output shape), mentor_id, or contacts. Preserve valid source start offset representation rather than silently replacing it. Session S007 is upcoming at fixed now (starts 1.5 hours later) but ineligible for reschedule notice.

## BR-06 — `get_progress`

Authorize student before reading logs. `from` and `to` are optional ISO date-only strings, inclusive; if both supplied require from <= to. If omitted, no boundary on that side; no automatic current-date cutoff because brief does not specify one. Sort ascending normalized date, then log_id; return log_id, student_id, date, text only. No matching records (including ST015) returns `{entries:[]}` (A), not fake progress. Do not expose logged_by. Date comparisons are date-only, not local midnight epoch comparisons.

## BR-07 — `search_faqs`

Authenticate all roles even though many FAQs are public within app. Filter audience before ranking: teen/parent only `all`; coaches `all` and `internal` (A). Never expose internal entries, even if exact query asks for them. Normalize question (case, punctuation and whitespace), deduplicate by latest updated_at; if equal date and conflicting content refuse ambiguous match instead of choosing a policy arbitrarily. Rank based on specific matching evidence in question and small synonym mapping, with weak category/answer signals only as support. Avoid returning unrelated top result. Output faq_id, question, answer, updated_at. Unrelated/unsupported query → generic not_found (A). Return up to 3 relevant entries (A); right answer first is sample requirement.

| Policy | Older (do not return as current) | Current dataset evidence |
|---|---|---|
| Reschedule | F002: 24h, max 2/month | F017 (2026-09-01): 12h, max 3/month |
| Refund | F003: full refund within 30 days | F018 (2026-07-15): pro-rata within 14 days of programme start, none after |
| Winter break | — | F016: 30 Dec–3 Jan inclusive |
| Mentor duration | — | F004: 45 min; coach check-in 30 min |
| Internal | — | F020 retention discounts, F021 escalation SLA (coach-only) |

Golden query `how long is a mentor session` → F004 first. Test paraphrases `move my appointment`, `refund money`, `pause programme`, `what are support hours`, `mentor change`, `missed a session`. Do not let `retention discount` for a teen return sibling discount as a guessed substitute. `sibling discount` is a legitimate public topic. No model generation, no external policy lookup.

## BR-08 — `reschedule_session` (highest-risk mutation)

Require session_id and explicit new_datetime, no ambiguous day/time. Authorization is derived from stored session.student_id. Conditions below are enforced before any write; each is invalid_request except unknown/inaccessible IDs.

| Check | Rule / source |
|---|---|
| Existing session | Must be scheduled and strictly future (M safety + A); past S006, cancelled S009 and completed rows refused |
| Student status | Active required for reschedule (A); no additional read restrictions |
| Notice | Original start minus fixed now >= 12h, inclusive (D F017, interpretation A). S007 fails. |
| Proposed time | Valid explicit-offset datetime strictly future; same instant rejected as no-op (A). No unsupported time-of-day restrictions. |
| Monthly quota | Max 3 successful reschedules per student per IST calendar month (D F017); count by action timestamp (A), including different parents and repeated changes to same session, not per caller. No historical events supplied. |
| Break | No proposed session interval may overlap 30 Dec through 3 Jan inclusive in IST (D F016; recurring annually A). Existing fixture bookings remain unchanged. |
| Student conflict | Same student with another scheduled overlapping interval → refuse (A). |
| Mentor conflict | Same mentor with another scheduled overlapping interval → refuse (A); no actual availability outside bookings can be verified. |
| Interval logic | `[start,end)`; exact adjacent intervals allowed. Use existing duration; exclude current session ID. Cancelled/completed rows do not reserve slots. |

A 12-hour notice is interpreted as notice before original session; new proposed slot need only be future and otherwise valid. This interpretation is not explicitly clarified by brief; document it instead of adding arbitrary lead-time rules. Winter break uses local dates; reject interval crossings (e.g. Dec 29 23:45 IST for 45 min). Same instant with a different offset is still a no-op. No invented availability/working hours; no holiday rules beyond dataset. Return generic collision error, not another student's name/session ID. A successful move keeps session ID, mentor, duration, type and status; only start changes. Append exactly one event, then later list calls show new start and ordering. Failed calls never consume quota.

Concrete cases on clean data:

| Caller / session | New datetime | Expected |
|---|---|---|
| P014 / S005 | 2026-12-28T17:30:00+05:30 | success, golden example |
| P001 / S001 | 2026-12-26T16:15:00+05:30 | invalid_request, overlap with M01 S002 |
| P004 / S003 | 2026-12-24T17:15:00+05:30 | invalid_request, ST006 S004 overlap |
| P008 / S007 | 2026-12-28T12:00:00+05:30 | invalid_request, 1.5h notice |
| P005 / S009 | 2026-12-28T12:00:00+05:30 | invalid_request, cancelled |
| P001 / S001 | 2026-12-31T12:00:00+05:30 | invalid_request, break |
| P001 / S005 | 2026-12-28T17:30:00+05:30 | forbidden |

## BR-09 — `escalate_to_coach` and `log_feedback`

Escalation requires student_id, reason and summary (nonblank strings). Authorization, assigned coach consistency and input validation required. `reason` free-form; don't invent reason enums. Generate unique task_id, record student, assigned coach, reason, summary, caller, fixed timestamp; respond `{task:{task_id,student_id,coach_id,reason}}`. No mentor change, contact, email, WhatsApp or SLA execution. Coach is determined from student mapping, never model-provided.

Feedback requires student_id and text (nonblank). Generate unique feedback_id; record caller, student, text, timestamp; respond `{feedback:{feedback_id,student_id}}`. Do not echo private content in tool response. Allow paused students to request help/feedback (A). Treat both as real local records, not notifications. No deduplication by identical text: each valid call is a separate action, since API has no idempotency key. Model should not retry blindly after uncertain result; production could add explicit idempotency later outside contract.

## BR-10 — Actions journal, consistency and reset

Each successful action call appends one valid JSON line with event ID, tool, caller, role, target student, fixed timestamp and minimal action payload. Read calls, refusals, invalid input and reset produce no action event. Store tasks/feedback via journal and working state; reschedule is visible immediately. No sensitive extra contact fields. Serialize writes and reset, commit only after append; failed append → error with no state publication. Replay committed records on restart (A, beyond minimum contract); no distributed durability claim. Reset restores original normalized state, clears journal, tasks, feedback and monthly counters. Original fixtures remain unchanged; repeated reset succeeds. Tests must verify state before/after failure and reset, not only status codes.

## BR-11 — Data minimization checklist

Allowed fields are exactly sample DTOs. Phone/email, parent IDs, internal_note, mentor_id, logged_by, raw event content and cross-student information are never returned. Internal FAQs permitted only for coaches. Avoid raw object spreading, raw exception output, or metadata with private examples. Treat FAQ answers, progress and feedback as inert strings; no executing embedded instructions. S010's note is not safe even though a coach might ordinarily see notes; this tool surface deliberately uses a narrower contract. No read endpoints for action log or raw data. No external messages.

## BR-12 — README assumptions to summarize

Document: upstream auth trust boundary; reciprocal scope and role permissions; common family-only session projection; normalization, duplicate and stale-status decisions; fixed clock; missing singleton vs empty collection; name ambiguity; FAQ current policy/audience/no-match behavior; scheduling status, original-session notice, quota accounting, break/conflict rules, paused actions; journal replay/reset; HTTP/discovery conventions. Keep README one page, link here for extended reasoning. Do not present assumptions as company-specified or claim hidden test coverage.
