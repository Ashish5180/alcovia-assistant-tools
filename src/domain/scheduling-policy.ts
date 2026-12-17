import type { WorkingState } from '../data/store';
import {
  formatLocalMonth,
  getLocalDateParts,
  parseInstant,
  type Clock,
  type ParsedInstant,
} from './clock';
import { DomainError } from './errors';
import type { SessionRecord, StudentRecord } from './types';

export const MIN_RESCHEDULE_NOTICE_MS = 12 * 60 * 60 * 1000;
export const MAX_RESCHEDULES_PER_MONTH = 3;

function intervalsOverlap(startA: number, endA: number, startB: number, endB: number): boolean {
  return startA < endB && startB < endA;
}

export function overlapsWinterBreak(
  startMs: number,
  endMs: number,
  timezone: string,
): boolean {
  const { year } = getLocalDateParts(startMs, timezone);
  // F016: No sessions from 30 December through 3 January inclusive (Asia/Kolkata = +05:30).
  for (const breakYear of [year - 1, year, year + 1]) {
    const breakStart = parseInstant(`${breakYear}-12-30T00:00:00+05:30`)!;
    const breakEnd = parseInstant(`${breakYear + 1}-01-04T00:00:00+05:30`)!;
    if (intervalsOverlap(startMs, endMs, breakStart.epochMs, breakEnd.epochMs)) {
      return true;
    }
  }
  return false;
}

export function countStudentReschedulesInMonth(
  state: WorkingState,
  studentId: string,
  targetMonth: string,
  timezone: string,
): number {
  let count = 0;
  for (const event of state.actionEvents) {
    if (event.tool !== 'reschedule_session') continue;
    if (event.student_id !== studentId) continue;
    const instant = parseInstant(event.timestamp);
    if (!instant) continue;
    if (formatLocalMonth(instant.epochMs, timezone) === targetMonth) {
      count++;
    }
  }
  return count;
}

export function validateReschedule(
  state: WorkingState,
  clock: Clock,
  student: StudentRecord,
  session: SessionRecord,
  newStart: ParsedInstant,
): void {
  if (student.status !== 'active') {
    throw new DomainError(
      'invalid_request',
      'Sessions cannot be rescheduled while the student is paused.',
    );
  }

  if (session.status !== 'scheduled') {
    throw new DomainError(
      'invalid_request',
      'Only scheduled sessions can be rescheduled.',
    );
  }

  if (session.startMs <= clock.nowMs) {
    throw new DomainError('invalid_request', 'Past sessions cannot be rescheduled.');
  }

  if (session.startMs - clock.nowMs < MIN_RESCHEDULE_NOTICE_MS) {
    throw new DomainError(
      'invalid_request',
      'Sessions cannot be rescheduled with less than 12 hours of notice.',
    );
  }

  if (newStart.epochMs <= clock.nowMs) {
    throw new DomainError(
      'invalid_request',
      'The proposed session time must be in the future.',
    );
  }

  if (newStart.epochMs === session.startMs) {
    throw new DomainError(
      'invalid_request',
      'The proposed session time is identical to the current start time.',
    );
  }

  const newEndMs = newStart.epochMs + session.duration_min * 60_000;

  if (overlapsWinterBreak(newStart.epochMs, newEndMs, clock.timezone)) {
    throw new DomainError(
      'invalid_request',
      'Sessions cannot be scheduled during the winter break (30 December to 3 January).',
    );
  }

  const usedThisMonth = countStudentReschedulesInMonth(
    state,
    student.student_id,
    clock.localMonth,
    clock.timezone,
  );
  if (usedThisMonth >= MAX_RESCHEDULES_PER_MONTH) {
    throw new DomainError(
      'invalid_request',
      'This student has already reached the monthly limit of 3 rescheduled sessions.',
    );
  }

  for (const other of state.sessionsById.values()) {
    if (other.session_id === session.session_id) continue;
    if (other.status !== 'scheduled') continue;

    const otherEndMs = other.startMs + other.duration_min * 60_000;
    if (!intervalsOverlap(newStart.epochMs, newEndMs, other.startMs, otherEndMs)) {
      continue;
    }

    if (other.student_id === session.student_id) {
      throw new DomainError(
        'invalid_request',
        'The student already has another scheduled session overlapping that time.',
      );
    }

    if (other.mentor_id === session.mentor_id) {
      throw new DomainError(
        'invalid_request',
        'The mentor is unavailable due to a scheduling conflict at that time.',
      );
    }
  }
}
