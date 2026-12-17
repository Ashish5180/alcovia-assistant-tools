import { DomainError } from '../domain/errors';
import { projectStudent } from '../domain/projectors';
import type { StudentDTO, StudentRecord, ToolContext } from '../domain/types';
import { normalizeSearchText } from '../utils/normalize';

export interface ListStudentsArgs {
  name?: string;
}

export function listStudents(
  args: ListStudentsArgs,
  ctx: ToolContext,
): { students: StudentDTO[] } {
  const state = ctx.store.getState();
  const scoped: StudentRecord[] = [];
  for (const sid of ctx.principal.studentIds) {
    const student = state.studentsById.get(sid);
    if (student) scoped.push(student);
  }
  scoped.sort((a, b) => a.student_id.localeCompare(b.student_id));

  if (!args.name) {
    return { students: scoped.map(projectStudent) };
  }

  const needle = normalizeSearchText(args.name);
  const matches = scoped.filter((student) =>
    normalizeSearchText(student.name).includes(needle),
  );

  if (matches.length > 1) {
    const candidates = matches.map((s) => `${s.student_id} (${s.name})`).join(', ');
    throw new DomainError(
      'needs_clarification',
      `More than one authorized student matches "${args.name.trim()}": ${candidates}. Please specify which student.`,
    );
  }

  return { students: matches.map(projectStudent) };
}
