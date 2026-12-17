import { randomUUID } from 'node:crypto';
import { cloneWorkingState } from '../data/store';
import { requireStudentAccess, resolveAssignedCoachId } from '../domain/authorization';
import { parseInstant } from '../domain/clock';
import { DomainError } from '../domain/errors';
import {
  projectCoachTask,
  projectFeedback,
  projectSession,
} from '../domain/projectors';
import { validateReschedule } from '../domain/scheduling-policy';
import type {
  ActionEvent,
  CoachTaskDTO,
  CoachTaskRecord,
  FeedbackDTO,
  FeedbackRecord,
  SessionDTO,
  SessionRecord,
  ToolContext,
} from '../domain/types';
import { normalizeId } from '../utils/normalize';

export interface RescheduleSessionArgs {
  session_id: string;
  new_datetime: string;
}

export interface EscalateToCoachArgs {
  student_id: string;
  reason: string;
  summary: string;
}

export interface LogFeedbackArgs {
  student_id: string;
  text: string;
}

export async function rescheduleSession(
  args: RescheduleSessionArgs,
  ctx: ToolContext,
): Promise<{ session: SessionDTO }> {
  return ctx.store.runExclusive(() => {
    const state = ctx.store.getState();
    const sessionId = normalizeId(args.session_id);
    const session = state.sessionsById.get(sessionId);
    if (!session) {
      throw new DomainError('not_found', 'Session not found.');
    }

    // Derive target student strictly from the stored session record.
    const student = requireStudentAccess(ctx.principal, session.student_id, state);

    const parsedNew = parseInstant(args.new_datetime.trim());
    if (!parsedNew) {
      throw new DomainError(
        'invalid_request',
        'Invalid new_datetime; expected a valid ISO 8601 timestamp with timezone offset.',
      );
    }

    validateReschedule(state, ctx.clock, student, session, parsedNew);

    const updatedSession: SessionRecord = {
      ...session,
      start: parsedNew.raw,
      startMs: parsedNew.epochMs,
    };

    const event: ActionEvent = {
      event_id: `EVT-${randomUUID()}`,
      tool: 'reschedule_session',
      caller_id: ctx.principal.id,
      role: ctx.principal.role,
      student_id: student.student_id,
      timestamp: ctx.clock.nowIso,
      payload: {
        session_id: session.session_id,
        old_start: session.start,
        new_start: updatedSession.start,
      },
    };

    const nextState = cloneWorkingState(state);
    nextState.sessionsById.set(updatedSession.session_id, updatedSession);
    nextState.actionEvents.push(event);

    // Append before publishing so a journal failure never mutates in-memory state.
    ctx.journal.append(event);
    ctx.store.replaceState(nextState);

    return { session: projectSession(updatedSession) };
  });
}

export async function escalateToCoach(
  args: EscalateToCoachArgs,
  ctx: ToolContext,
): Promise<{ task: CoachTaskDTO }> {
  return ctx.store.runExclusive(() => {
    const state = ctx.store.getState();
    const student = requireStudentAccess(ctx.principal, args.student_id, state);
    const coachId = resolveAssignedCoachId(student, state);

    const task: CoachTaskRecord = {
      task_id: `T-${randomUUID()}`,
      student_id: student.student_id,
      coach_id: coachId,
      reason: args.reason.trim(),
      summary: args.summary.trim(),
      caller_id: ctx.principal.id,
      role: ctx.principal.role,
      created_at: ctx.clock.nowIso,
    };

    const event: ActionEvent = {
      event_id: `EVT-${randomUUID()}`,
      tool: 'escalate_to_coach',
      caller_id: ctx.principal.id,
      role: ctx.principal.role,
      student_id: student.student_id,
      timestamp: ctx.clock.nowIso,
      payload: {
        task_id: task.task_id,
        coach_id: task.coach_id,
        reason: task.reason,
        summary: task.summary,
      },
    };

    const nextState = cloneWorkingState(state);
    nextState.tasksById.set(task.task_id, task);
    nextState.actionEvents.push(event);

    ctx.journal.append(event);
    ctx.store.replaceState(nextState);

    return { task: projectCoachTask(task) };
  });
}

export async function logFeedback(
  args: LogFeedbackArgs,
  ctx: ToolContext,
): Promise<{ feedback: FeedbackDTO }> {
  return ctx.store.runExclusive(() => {
    const state = ctx.store.getState();
    const student = requireStudentAccess(ctx.principal, args.student_id, state);

    const feedback: FeedbackRecord = {
      feedback_id: `FB-${randomUUID()}`,
      student_id: student.student_id,
      text: args.text.trim(),
      caller_id: ctx.principal.id,
      role: ctx.principal.role,
      created_at: ctx.clock.nowIso,
    };

    const event: ActionEvent = {
      event_id: `EVT-${randomUUID()}`,
      tool: 'log_feedback',
      caller_id: ctx.principal.id,
      role: ctx.principal.role,
      student_id: student.student_id,
      timestamp: ctx.clock.nowIso,
      payload: {
        feedback_id: feedback.feedback_id,
        text: feedback.text,
      },
    };

    const nextState = cloneWorkingState(state);
    nextState.feedbackById.set(feedback.feedback_id, feedback);
    nextState.actionEvents.push(event);

    ctx.journal.append(event);
    ctx.store.replaceState(nextState);

    return { feedback: projectFeedback(feedback) };
  });
}
