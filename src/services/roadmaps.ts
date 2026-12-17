import { requireStudentAccess } from '../domain/authorization';
import { DomainError } from '../domain/errors';
import { projectRoadmap } from '../domain/projectors';
import type { RoadmapDTO, ToolContext } from '../domain/types';

export interface GetRoadmapArgs {
  student_id: string;
}

export function getRoadmap(args: GetRoadmapArgs, ctx: ToolContext): RoadmapDTO {
  const state = ctx.store.getState();
  const student = requireStudentAccess(ctx.principal, args.student_id, state);
  const roadmap = state.roadmapsByStudent.get(student.student_id);
  if (!roadmap) {
    throw new DomainError('not_found', 'No roadmap is available for this student.');
  }
  return projectRoadmap(roadmap);
}
