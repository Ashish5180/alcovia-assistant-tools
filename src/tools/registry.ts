import type { ToolDefinition } from '../domain/types';
import { escalateToCoach, logFeedback, rescheduleSession } from '../services/actions';
import { searchFaqs } from '../services/faqs';
import { getProgress } from '../services/progress';
import { getRoadmap } from '../services/roadmaps';
import { listSessions } from '../services/sessions';
import { listStudents } from '../services/students';
import {
  escalateToCoachArgsSchema,
  getProgressArgsSchema,
  getRoadmapArgsSchema,
  listSessionsArgsSchema,
  listStudentsArgsSchema,
  logFeedbackArgsSchema,
  rescheduleSessionArgsSchema,
  searchFaqsArgsSchema,
} from './schemas';

export const toolRegistry: readonly ToolDefinition[] = [
  {
    name: 'list_students',
    description:
      'List the students the caller is authorized to act for (a teen sees only themselves, a parent sees linked children, a coach sees assigned students). Call with no arguments to discover valid student_ids, or pass an optional name substring to filter within authorized scope. Returns needs_clarification if an explicit name matches multiple authorized students — ask the user to clarify rather than guessing.',
    argsSchema: listStudentsArgsSchema,
    handler: (args, ctx) => listStudents(args as { name?: string }, ctx),
  },
  {
    name: 'get_roadmap',
    description:
      'Fetch the personal roadmap (goals, milestones, statuses, and due dates) for one authorized student_id. Read-only. Returns forbidden if the student is outside the caller scope, or not_found if the student has no roadmap yet (do not invent goals or milestones).',
    requiresStudentId: true,
    argsSchema: getRoadmapArgsSchema,
    handler: (args, ctx) => getRoadmap(args as { student_id: string }, ctx),
  },
  {
    name: 'list_sessions',
    description:
      'List mentor sessions for one authorized student_id, sorted chronologically earliest first. Optional status: "upcoming" (scheduled sessions strictly in the future), "past" (sessions at or before now, preserving original recorded status), or omitted (all sessions including cancelled). Returns only family-safe summaries (null if unavailable). Use the returned session_id when rescheduling.',
    requiresStudentId: true,
    argsSchema: listSessionsArgsSchema,
    handler: (args, ctx) =>
      listSessions(args as { student_id: string; status?: 'upcoming' | 'past' }, ctx),
  },
  {
    name: 'get_progress',
    description:
      'Retrieve dated coach progress entries for one authorized student_id, sorted earliest first. Optional "from" and "to" arguments are inclusive YYYY-MM-DD calendar dates (from must be <= to). Returns an empty entries list when no records exist in the range; never invent progress updates.',
    requiresStudentId: true,
    argsSchema: getProgressArgsSchema,
    handler: (args, ctx) =>
      getProgress(args as { student_id: string; from?: string; to?: string }, ctx),
  },
  {
    name: 'search_faqs',
    description:
      'Search official Alcovia programme FAQs for a factual answer (e.g. session duration, rescheduling rules, refund policy, workshops, winter break). Automatically returns the latest policy version and filters by caller audience (internal policies are visible to coaches only). Returns not_found when no FAQ reliably answers the query — never guess or fabricate policy details.',
    argsSchema: searchFaqsArgsSchema,
    handler: (args, ctx) => searchFaqs(args as { query: string }, ctx),
  },
  {
    name: 'reschedule_session',
    description:
      'ACTION (mutates schedule and logs to action journal): Move one existing upcoming scheduled session to an explicit future ISO 8601 datetime with timezone offset (e.g. "2026-12-28T17:30:00+05:30"). First identify the exact session_id via list_sessions and confirm the exact target date/time with the user. Enforces authorization, active student status, >=12 hours notice before the original start time, max 3 reschedules per student per calendar month, no winter-break overlap (30 Dec–3 Jan IST), and no student or mentor conflicts. If refused (invalid_request or forbidden), no change is made — report the refusal clearly.',
    argsSchema: rescheduleSessionArgsSchema,
    handler: (args, ctx) =>
      rescheduleSession(args as { session_id: string; new_datetime: string }, ctx),
  },
  {
    name: 'escalate_to_coach',
    description:
      'ACTION (creates a local coach task and logs to action journal; does NOT send an email/WhatsApp message or directly change mentors/plans): Record an escalation for an authorized student_id with a concise reason and detailed summary. The student assigned coach is derived automatically from trusted records.',
    requiresStudentId: true,
    argsSchema: escalateToCoachArgsSchema,
    handler: (args, ctx) =>
      escalateToCoach(
        args as { student_id: string; reason: string; summary: string },
        ctx,
      ),
  },
  {
    name: 'log_feedback',
    description:
      'ACTION (records feedback locally and logs to action journal; does NOT send notifications or resolve complaints): Record feedback or a complaint about the programme for one authorized student_id with nonblank text.',
    requiresStudentId: true,
    argsSchema: logFeedbackArgsSchema,
    handler: (args, ctx) => logFeedback(args as { student_id: string; text: string }, ctx),
  },
];
