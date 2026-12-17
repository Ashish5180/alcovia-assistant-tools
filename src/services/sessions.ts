import { requireStudentAccess } from '../domain/authorization';
import { projectSession } from '../domain/projectors';
import type { SessionDTO, SessionRecord, ToolContext } from '../domain/types';

export interface ListSessionsArgs {
  student_id: string;
  status?: 'upcoming' | 'past';
}

export function listSessions(
  args: ListSessionsArgs,
  ctx: ToolContext,
): { sessions: SessionDTO[] } {
  const state = ctx.store.getState();
  const student = requireStudentAccess(ctx.principal, args.student_id, state);

  const matched: SessionRecord[] = [];
  for (const session of state.sessionsById.values()) {
    if (session.student_id !== student.student_id) continue;

    if (args.status === 'upcoming') {
      if (session.status === 'scheduled' && session.startMs > ctx.clock.nowMs) {
        matched.push(session);
      }
    } else if (args.status === 'past') {
      if (session.startMs <= ctx.clock.nowMs) {
        matched.push(session);
      }
    } else {
      matched.push(session);
    }
  }

  matched.sort((a, b) => a.startMs - b.startMs || a.session_id.localeCompare(b.session_id));

  return { sessions: matched.map(projectSession) };
}
