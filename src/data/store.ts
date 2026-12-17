import {
  requireStudentAccess,
  resolveAssignedCoachId,
  resolvePrincipal,
} from '../domain/authorization';
import { parseInstant } from '../domain/clock';
import type {
  ActionEvent,
  CoachRecord,
  CoachTaskRecord,
  FaqRecord,
  FeedbackRecord,
  ParentRecord,
  ProgressRecord,
  RoadmapRecord,
  SessionRecord,
  StudentRecord,
} from '../domain/types';
import { normalizeId } from '../utils/normalize';
import type { Baseline } from './loader';

export interface WorkingState {
  studentsById: Map<string, StudentRecord>;
  parentsById: Map<string, ParentRecord>;
  coachesById: Map<string, CoachRecord>;
  roadmapsByStudent: Map<string, RoadmapRecord>;
  sessionsById: Map<string, SessionRecord>;
  progressByStudent: Map<string, ProgressRecord[]>;
  faqs: readonly FaqRecord[];
  tasksById: Map<string, CoachTaskRecord>;
  feedbackById: Map<string, FeedbackRecord>;
  actionEvents: ActionEvent[];
}

export interface Store {
  readonly baseline: Readonly<Baseline>;
  getState(): WorkingState;
  replaceState(next: WorkingState): void;
  reset(): void;
  replayEvents(events: readonly ActionEvent[]): void;
  runExclusive<T>(fn: () => T | Promise<T>): Promise<T>;
}

export function buildWorkingState(baseline: Baseline): WorkingState {
  const cloned = structuredClone(baseline);
  const progressByStudent = new Map<string, ProgressRecord[]>();
  for (const entry of cloned.progressLogs) {
    const list = progressByStudent.get(entry.student_id) ?? [];
    list.push(entry);
    progressByStudent.set(entry.student_id, list);
  }

  return {
    studentsById: new Map(cloned.students.map((s) => [s.student_id, s])),
    parentsById: new Map(cloned.parents.map((p) => [p.parent_id, p])),
    coachesById: new Map(cloned.coaches.map((c) => [c.coach_id, c])),
    roadmapsByStudent: new Map(cloned.roadmaps.map((r) => [r.student_id, r])),
    sessionsById: new Map(cloned.sessions.map((s) => [s.session_id, s])),
    progressByStudent,
    faqs: cloned.faqs,
    tasksById: new Map(),
    feedbackById: new Map(),
    actionEvents: [],
  };
}

export function cloneWorkingState(state: WorkingState): WorkingState {
  return {
    studentsById: structuredClone(state.studentsById),
    parentsById: structuredClone(state.parentsById),
    coachesById: structuredClone(state.coachesById),
    roadmapsByStudent: structuredClone(state.roadmapsByStudent),
    sessionsById: structuredClone(state.sessionsById),
    progressByStudent: structuredClone(state.progressByStudent),
    faqs: structuredClone(state.faqs),
    tasksById: structuredClone(state.tasksById),
    feedbackById: structuredClone(state.feedbackById),
    actionEvents: structuredClone(state.actionEvents),
  };
}

function applyCommittedEvent(
  state: WorkingState,
  event: ActionEvent,
  seenEventIds: Set<string>,
): void {
  const eventId = event.event_id.trim();
  if (!eventId || seenEventIds.has(eventId)) {
    throw new Error(`Duplicate or blank journal event_id: ${event.event_id}`);
  }
  seenEventIds.add(eventId);

  if (!parseInstant(event.timestamp)) {
    throw new Error(`Journal event ${eventId} has invalid timestamp ${event.timestamp}`);
  }

  const studentId = normalizeId(event.student_id);
  const student = state.studentsById.get(studentId);
  if (!student) {
    throw new Error(`Journal event ${eventId} references unknown student ${studentId}`);
  }

  // Validate caller identity and authorization against the baseline relationship graph.
  try {
    const principal = resolvePrincipal(event.caller_id, event.role, state);
    requireStudentAccess(principal, studentId, state);
  } catch {
    throw new Error(
      `Journal event ${eventId} has unauthorized caller ${event.caller_id} (${event.role}) for student ${studentId}`,
    );
  }

  switch (event.tool) {
    case 'reschedule_session': {
      const sessionId = normalizeId(event.payload.session_id);
      const session = state.sessionsById.get(sessionId);
      if (!session) {
        throw new Error(`Journal event ${eventId} references unknown session ${sessionId}`);
      }
      if (session.student_id !== studentId) {
        throw new Error(
          `Journal event ${eventId} student_id ${studentId} does not match session ${sessionId} owner ${session.student_id}`,
        );
      }

      const parsedOld = parseInstant(event.payload.old_start);
      if (!parsedOld) {
        throw new Error(
          `Journal event ${eventId} has invalid old_start ${event.payload.old_start}`,
        );
      }
      const parsedNew = parseInstant(event.payload.new_start);
      if (!parsedNew) {
        throw new Error(
          `Journal event ${eventId} has invalid new_start ${event.payload.new_start}`,
        );
      }
      if (parsedOld.epochMs !== session.startMs) {
        throw new Error(
          `Journal event ${eventId} old_start ${event.payload.old_start} does not match current session ${sessionId} start ${session.start}`,
        );
      }
      if (parsedNew.epochMs === parsedOld.epochMs) {
        throw new Error(
          `Journal event ${eventId} has no-op reschedule where old_start equals new_start`,
        );
      }

      state.sessionsById.set(sessionId, {
        ...session,
        start: parsedNew.raw,
        startMs: parsedNew.epochMs,
      });
      break;
    }
    case 'escalate_to_coach': {
      const taskId = event.payload.task_id.trim();
      if (state.tasksById.has(taskId)) {
        throw new Error(`Journal event ${eventId} has duplicate task_id ${taskId}`);
      }

      const coachId = normalizeId(event.payload.coach_id);
      const assignedCoachId = resolveAssignedCoachId(student, state);
      if (coachId !== assignedCoachId) {
        throw new Error(
          `Journal event ${eventId} coach_id ${coachId} does not match assigned coach ${assignedCoachId} for student ${studentId}`,
        );
      }

      state.tasksById.set(taskId, {
        task_id: taskId,
        student_id: studentId,
        coach_id: coachId,
        reason: event.payload.reason,
        summary: event.payload.summary,
        caller_id: normalizeId(event.caller_id),
        role: event.role,
        created_at: event.timestamp,
      });
      break;
    }
    case 'log_feedback': {
      const feedbackId = event.payload.feedback_id.trim();
      if (state.feedbackById.has(feedbackId)) {
        throw new Error(`Journal event ${eventId} has duplicate feedback_id ${feedbackId}`);
      }

      state.feedbackById.set(feedbackId, {
        feedback_id: feedbackId,
        student_id: studentId,
        text: event.payload.text,
        caller_id: normalizeId(event.caller_id),
        role: event.role,
        created_at: event.timestamp,
      });
      break;
    }
  }

  state.actionEvents.push(structuredClone(event));
}

export function createStore(baseline: Baseline): Store {
  const frozenBaseline = structuredClone(baseline);
  let state = buildWorkingState(frozenBaseline);
  let mutexTail: Promise<void> = Promise.resolve();

  return {
    baseline: frozenBaseline,

    getState(): WorkingState {
      return state;
    },

    replaceState(next: WorkingState): void {
      state = next;
    },

    reset(): void {
      state = buildWorkingState(frozenBaseline);
    },

    replayEvents(events: readonly ActionEvent[]): void {
      // Build and validate complete replayed state before publishing to live memory.
      const next = buildWorkingState(frozenBaseline);
      const seenEventIds = new Set<string>();
      for (const event of events) {
        applyCommittedEvent(next, event, seenEventIds);
      }
      state = next;
    },

    async runExclusive<T>(fn: () => T | Promise<T>): Promise<T> {
      const previous = mutexTail;
      let release!: () => void;
      mutexTail = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        return await fn();
      } finally {
        release();
      }
    },
  };
}
