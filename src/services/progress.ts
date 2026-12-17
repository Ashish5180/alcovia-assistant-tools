import { requireStudentAccess } from '../domain/authorization';
import { parseIsoDate } from '../domain/clock';
import { DomainError } from '../domain/errors';
import { projectProgress } from '../domain/projectors';
import type { ProgressDTO, ToolContext } from '../domain/types';

export interface GetProgressArgs {
  student_id: string;
  from?: string;
  to?: string;
}

export function getProgress(
  args: GetProgressArgs,
  ctx: ToolContext,
): { entries: ProgressDTO[] } {
  const state = ctx.store.getState();
  const student = requireStudentAccess(ctx.principal, args.student_id, state);

  let fromDate: string | undefined;
  let toDate: string | undefined;

  if (args.from !== undefined) {
    const parsed = parseIsoDate(args.from);
    if (!parsed) {
      throw new DomainError(
        'invalid_request',
        'Invalid "from" date; expected a valid YYYY-MM-DD calendar date.',
      );
    }
    fromDate = parsed;
  }

  if (args.to !== undefined) {
    const parsed = parseIsoDate(args.to);
    if (!parsed) {
      throw new DomainError(
        'invalid_request',
        'Invalid "to" date; expected a valid YYYY-MM-DD calendar date.',
      );
    }
    toDate = parsed;
  }

  if (fromDate && toDate && fromDate > toDate) {
    throw new DomainError('invalid_request', '"from" date must be on or before "to" date.');
  }

  const allEntries = state.progressByStudent.get(student.student_id) ?? [];
  const filtered = allEntries
    .filter((entry) => {
      if (fromDate && entry.date < fromDate) return false;
      if (toDate && entry.date > toDate) return false;
      return true;
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.log_id.localeCompare(b.log_id));

  return { entries: filtered.map(projectProgress) };
}
