import type { WorkingState } from '../data/store';
import { normalizeId } from '../utils/normalize';
import { DomainError } from './errors';
import type { FaqAudience, Principal, Role, StudentRecord } from './types';

export function resolvePrincipal(
  callerId: string,
  role: Role,
  state: WorkingState,
): Principal {
  const id = normalizeId(callerId);

  if (role === 'teen') {
    const student = state.studentsById.get(id);
    if (!student) {
      throw new DomainError('forbidden', 'Caller identity is not authorized.');
    }
    return {
      id: student.student_id,
      role,
      studentIds: new Set([student.student_id]),
    };
  }

  if (role === 'parent') {
    const parent = state.parentsById.get(id);
    if (!parent) {
      throw new DomainError('forbidden', 'Caller identity is not authorized.');
    }
    // Reciprocal link check (fail closed if either side disagrees).
    const allowed = new Set<string>();
    for (const sid of parent.student_ids) {
      const student = state.studentsById.get(sid);
      if (student && student.parent_ids.includes(parent.parent_id)) {
        allowed.add(student.student_id);
      }
    }
    return { id: parent.parent_id, role, studentIds: allowed };
  }

  const coach = state.coachesById.get(id);
  if (!coach) {
    throw new DomainError('forbidden', 'Caller identity is not authorized.');
  }
  const allowed = new Set<string>();
  for (const sid of coach.student_ids) {
    const student = state.studentsById.get(sid);
    if (student && student.coach_id === coach.coach_id) {
      allowed.add(student.student_id);
    }
  }
  return { id: coach.coach_id, role, studentIds: allowed };
}

export function requireStudentAccess(
  principal: Principal,
  rawStudentId: string,
  state: WorkingState,
): StudentRecord {
  const studentId = normalizeId(rawStudentId);
  const student = state.studentsById.get(studentId);
  if (!student) {
    throw new DomainError('not_found', 'Student not found.');
  }
  if (!principal.studentIds.has(student.student_id)) {
    throw new DomainError('forbidden', 'You are not authorized to access this student.');
  }
  return student;
}

export function resolveAssignedCoachId(student: StudentRecord, state: WorkingState): string {
  const coach = state.coachesById.get(student.coach_id);
  if (!coach || !coach.student_ids.includes(student.student_id)) {
    throw new DomainError(
      'invalid_request',
      'Assigned coach relationship is inconsistent and cannot be used.',
    );
  }
  return coach.coach_id;
}

export function canAccessFaqAudience(principal: Principal, audience: FaqAudience): boolean {
  if (audience === 'all') return true;
  return principal.role === 'coach';
}
