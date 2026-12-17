import type { z } from 'zod';
import type { Clock } from './clock';
import type { ActionJournal } from '../data/journal';
import type { Store } from '../data/store';

export type Role = 'teen' | 'parent' | 'coach';

export type ErrorCode =
  | 'forbidden'
  | 'not_found'
  | 'invalid_request'
  | 'needs_clarification';

export type ToolResult<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ErrorCode; message: string } };

export type SessionStatus = 'scheduled' | 'completed' | 'cancelled';
export type StudentStatus = 'active' | 'paused';
export type FaqAudience = 'all' | 'internal';

export interface MetaFixture {
  now: string;
  timezone: string;
}

export interface StudentRecord {
  student_id: string;
  name: string;
  grade: number;
  coach_id: string;
  parent_ids: string[];
  status: StudentStatus;
  joined_on: string;
  phone: string;
}

export interface ParentRecord {
  parent_id: string;
  name: string;
  student_ids: string[];
  phone: string;
  email: string;
}

export interface CoachRecord {
  coach_id: string;
  name: string;
  email: string;
  student_ids: string[];
}

export interface MilestoneRecord {
  milestone_id: string;
  title: string;
  status: string;
  due_date: string;
}

export interface GoalRecord {
  goal_id: string;
  title: string;
  milestones: MilestoneRecord[];
}

export interface RoadmapRecord {
  student_id: string;
  updated_at: string;
  goals: GoalRecord[];
}

export interface SessionRecord {
  session_id: string;
  student_id: string;
  mentor_id: string;
  mentor_name: string;
  type: string;
  start: string;
  startMs: number;
  duration_min: number;
  status: SessionStatus;
  internal_note: string | null;
  summary_for_family: string | null;
}

export interface ProgressRecord {
  log_id: string;
  student_id: string;
  date: string;
  text: string;
  logged_by: string;
}

export interface FaqRecord {
  faq_id: string;
  question: string;
  normalizedQuestion: string;
  answer: string;
  category: string;
  updated_at: string;
  audience: FaqAudience;
}

export interface CoachTaskRecord {
  task_id: string;
  student_id: string;
  coach_id: string;
  reason: string;
  summary: string;
  caller_id: string;
  role: Role;
  created_at: string;
}

export interface FeedbackRecord {
  feedback_id: string;
  student_id: string;
  text: string;
  caller_id: string;
  role: Role;
  created_at: string;
}

export interface StudentDTO {
  student_id: string;
  name: string;
  grade: number;
  coach_id: string;
  status: StudentStatus;
}

export interface RoadmapDTO {
  student_id: string;
  updated_at: string;
  goals: Array<{
    goal_id: string;
    title: string;
    milestones: Array<{
      milestone_id: string;
      title: string;
      status: string;
      due_date: string;
    }>;
  }>;
}

export interface SessionDTO {
  session_id: string;
  student_id: string;
  type: string;
  mentor_name: string;
  start: string;
  duration_min: number;
  status: SessionStatus;
  summary: string | null;
}

export interface ProgressDTO {
  log_id: string;
  student_id: string;
  date: string;
  text: string;
}

export interface FaqDTO {
  faq_id: string;
  question: string;
  answer: string;
  updated_at: string;
}

export interface CoachTaskDTO {
  task_id: string;
  student_id: string;
  coach_id: string;
  reason: string;
}

export interface FeedbackDTO {
  feedback_id: string;
  student_id: string;
}

export interface Principal {
  readonly id: string;
  readonly role: Role;
  readonly studentIds: ReadonlySet<string>;
}

export type ActionToolName = 'reschedule_session' | 'escalate_to_coach' | 'log_feedback';

export interface ReschedulePayload {
  session_id: string;
  old_start: string;
  new_start: string;
}

export interface EscalatePayload {
  task_id: string;
  coach_id: string;
  reason: string;
  summary: string;
}

export interface FeedbackPayload {
  feedback_id: string;
  text: string;
}

export type ActionEvent =
  | {
      event_id: string;
      tool: 'reschedule_session';
      caller_id: string;
      role: Role;
      student_id: string;
      timestamp: string;
      payload: ReschedulePayload;
    }
  | {
      event_id: string;
      tool: 'escalate_to_coach';
      caller_id: string;
      role: Role;
      student_id: string;
      timestamp: string;
      payload: EscalatePayload;
    }
  | {
      event_id: string;
      tool: 'log_feedback';
      caller_id: string;
      role: Role;
      student_id: string;
      timestamp: string;
      payload: FeedbackPayload;
    };

export interface ToolContext {
  readonly principal: Principal;
  readonly store: Store;
  readonly clock: Clock;
  readonly journal: ActionJournal;
}

export interface ToolDefinition<TArgs extends z.ZodType = z.ZodType, TData = unknown> {
  readonly name: string;
  readonly description: string;
  readonly requiresStudentId?: boolean;
  readonly argsSchema: TArgs;
  readonly handler: (args: z.infer<TArgs>, ctx: ToolContext) => TData | Promise<TData>;
}
