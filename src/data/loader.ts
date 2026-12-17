import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { createFixedClock, parseFixtureDate, parseInstant, parseIsoDate } from '../domain/clock';
import type {
  CoachRecord,
  FaqRecord,
  MetaFixture,
  ParentRecord,
  ProgressRecord,
  RoadmapRecord,
  SessionRecord,
  StudentRecord,
} from '../domain/types';
import {
  normalizeDisplayName,
  normalizeId,
  normalizeOptionalSummary,
  normalizeQuestionKey,
} from '../utils/normalize';

export interface Baseline {
  readonly meta: MetaFixture;
  readonly students: readonly StudentRecord[];
  readonly parents: readonly ParentRecord[];
  readonly coaches: readonly CoachRecord[];
  readonly roadmaps: readonly RoadmapRecord[];
  readonly sessions: readonly SessionRecord[];
  readonly progressLogs: readonly ProgressRecord[];
  readonly faqs: readonly FaqRecord[];
}

const rawMetaSchema = z.object({
  now: z.string().min(1),
  timezone: z.string().min(1),
});

const rawStudentSchema = z.object({
  student_id: z.string().min(1),
  name: z.string().min(1),
  grade: z.number().int(),
  coach_id: z.string().min(1),
  parent_ids: z.array(z.string().min(1)),
  status: z.enum(['active', 'paused']),
  joined_on: z.string().min(1),
  phone: z.string(),
});

const rawParentSchema = z.object({
  parent_id: z.string().min(1),
  name: z.string().min(1),
  student_ids: z.array(z.string().min(1)),
  phone: z.string(),
  email: z.string(),
});

const rawCoachSchema = z.object({
  coach_id: z.string().min(1),
  name: z.string().min(1),
  email: z.string(),
  student_ids: z.array(z.string().min(1)),
});

const rawMilestoneSchema = z.object({
  milestone_id: z.string().min(1),
  title: z.string().min(1),
  status: z.string().min(1),
  due_date: z.string().min(1),
});

const rawGoalSchema = z.object({
  goal_id: z.string().min(1),
  title: z.string().min(1),
  milestones: z.array(rawMilestoneSchema),
});

const rawRoadmapSchema = z.object({
  student_id: z.string().min(1),
  updated_at: z.string().min(1),
  goals: z.array(rawGoalSchema),
});

const rawSessionSchema = z.object({
  session_id: z.string().min(1),
  student_id: z.string().min(1),
  mentor_id: z.string().min(1),
  mentor_name: z.string().min(1),
  type: z.string().min(1),
  start: z.string().min(1),
  duration_min: z.number().int().positive(),
  status: z.enum(['scheduled', 'completed', 'cancelled']),
  internal_note: z.string().nullable(),
  summary_for_family: z.string().nullable(),
});

const rawProgressSchema = z.object({
  log_id: z.string().min(1),
  student_id: z.string().min(1),
  date: z.string().min(1),
  text: z.string().min(1),
  logged_by: z.string().min(1),
});

const rawFaqSchema = z.object({
  faq_id: z.string().min(1),
  question: z.string().min(1),
  answer: z.string().min(1),
  category: z.string().min(1),
  updated_at: z.string().min(1),
  audience: z.enum(['all', 'internal']),
});

export function readJsonFile<T>(dataDir: string, filename: string): T {
  const filePath = path.join(dataDir, filename);
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

function parseFixtureFile<T>(dataDir: string, filename: string, schema: z.ZodType<T>): T {
  const raw = readJsonFile<unknown>(dataDir, filename);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid fixture ${filename}: ${parsed.error.message}`);
  }
  return parsed.data;
}

function assertUniqueId(seen: Set<string>, id: string, entity: string): void {
  if (seen.has(id)) {
    throw new Error(`Duplicate ${entity} ID detected: ${id}`);
  }
  seen.add(id);
}

function sessionsEqual(a: SessionRecord, b: SessionRecord): boolean {
  return (
    a.session_id === b.session_id &&
    a.student_id === b.student_id &&
    a.mentor_id === b.mentor_id &&
    a.mentor_name === b.mentor_name &&
    a.type === b.type &&
    a.start === b.start &&
    a.startMs === b.startMs &&
    a.duration_min === b.duration_min &&
    a.status === b.status &&
    a.internal_note === b.internal_note &&
    a.summary_for_family === b.summary_for_family
  );
}

export function loadBaseline(dataDir: string): Baseline {
  const meta = parseFixtureFile(dataDir, 'meta.json', rawMetaSchema);
  // Validates meta.now and meta.timezone at startup.
  createFixedClock(meta.now, meta.timezone);

  const rawStudents = parseFixtureFile(dataDir, 'students.json', z.array(rawStudentSchema));
  const rawParents = parseFixtureFile(dataDir, 'parents.json', z.array(rawParentSchema));
  const rawCoaches = parseFixtureFile(dataDir, 'coaches.json', z.array(rawCoachSchema));
  const rawRoadmaps = parseFixtureFile(dataDir, 'roadmaps.json', z.array(rawRoadmapSchema));
  const rawSessions = parseFixtureFile(dataDir, 'sessions.json', z.array(rawSessionSchema));
  const rawProgress = parseFixtureFile(dataDir, 'progress_logs.json', z.array(rawProgressSchema));
  const rawFaqs = parseFixtureFile(dataDir, 'faqs.json', z.array(rawFaqSchema));

  const studentIds = new Set<string>();
  const students: StudentRecord[] = rawStudents.map((s) => {
    const id = normalizeId(s.student_id);
    assertUniqueId(studentIds, id, 'student');
    const joinedOn = parseIsoDate(s.joined_on.trim());
    if (!joinedOn) throw new Error(`Invalid joined_on date for student ${id}: ${s.joined_on}`);
    return {
      student_id: id,
      name: normalizeDisplayName(s.name),
      grade: s.grade,
      coach_id: normalizeId(s.coach_id),
      parent_ids: s.parent_ids.map(normalizeId),
      status: s.status,
      joined_on: joinedOn,
      phone: s.phone.trim(),
    };
  });

  const parentIds = new Set<string>();
  const parents: ParentRecord[] = rawParents.map((p) => {
    const id = normalizeId(p.parent_id);
    assertUniqueId(parentIds, id, 'parent');
    return {
      parent_id: id,
      name: normalizeDisplayName(p.name),
      student_ids: p.student_ids.map(normalizeId),
      phone: p.phone.trim(),
      email: p.email.trim(),
    };
  });

  const coachIds = new Set<string>();
  const coaches: CoachRecord[] = rawCoaches.map((c) => {
    const id = normalizeId(c.coach_id);
    assertUniqueId(coachIds, id, 'coach');
    return {
      coach_id: id,
      name: normalizeDisplayName(c.name),
      email: c.email.trim(),
      student_ids: c.student_ids.map(normalizeId),
    };
  });

  const roadmapStudents = new Set<string>();
  const roadmaps: RoadmapRecord[] = rawRoadmaps.map((r) => {
    const studentId = normalizeId(r.student_id);
    assertUniqueId(roadmapStudents, studentId, 'roadmap');
    if (!studentIds.has(studentId)) {
      throw new Error(`Roadmap references unknown student: ${studentId}`);
    }
    const updatedAt = parseIsoDate(r.updated_at.trim());
    if (!updatedAt) {
      throw new Error(`Invalid roadmap updated_at for ${studentId}: ${r.updated_at}`);
    }
    return {
      student_id: studentId,
      updated_at: updatedAt,
      goals: r.goals.map((g) => ({
        goal_id: normalizeId(g.goal_id),
        title: g.title.trim(),
        milestones: g.milestones.map((m) => {
          const dueDate = parseIsoDate(m.due_date.trim());
          if (!dueDate) {
            throw new Error(`Invalid milestone due_date for ${m.milestone_id}: ${m.due_date}`);
          }
          return {
            milestone_id: normalizeId(m.milestone_id),
            title: m.title.trim(),
            status: m.status.trim(),
            due_date: dueDate,
          };
        }),
      })),
    };
  });

  const sessionsById = new Map<string, SessionRecord>();
  for (const s of rawSessions) {
    const sessionId = normalizeId(s.session_id);
    const studentId = normalizeId(s.student_id);
    if (!studentIds.has(studentId)) {
      throw new Error(`Session ${sessionId} references unknown student: ${studentId}`);
    }
    const parsedStart = parseInstant(s.start.trim());
    if (!parsedStart) {
      throw new Error(`Invalid session start timestamp for ${sessionId}: ${s.start}`);
    }

    const normalized: SessionRecord = {
      session_id: sessionId,
      student_id: studentId,
      mentor_id: normalizeId(s.mentor_id),
      mentor_name: normalizeDisplayName(s.mentor_name),
      type: s.type.trim(),
      start: parsedStart.raw,
      startMs: parsedStart.epochMs,
      duration_min: s.duration_min,
      status: s.status,
      internal_note: s.internal_note,
      summary_for_family: normalizeOptionalSummary(s.summary_for_family),
    };

    const existing = sessionsById.get(sessionId);
    if (existing) {
      if (!sessionsEqual(existing, normalized)) {
        throw new Error(`Conflicting duplicate session record for ${sessionId}`);
      }
      continue;
    }
    sessionsById.set(sessionId, normalized);
  }

  const logIds = new Set<string>();
  const progressLogs: ProgressRecord[] = rawProgress.map((l) => {
    const logId = normalizeId(l.log_id);
    assertUniqueId(logIds, logId, 'progress log');
    const studentId = normalizeId(l.student_id);
    if (!studentIds.has(studentId)) {
      throw new Error(`Progress log ${logId} references unknown student: ${studentId}`);
    }
    const normalizedDate = parseFixtureDate(l.date);
    if (!normalizedDate) {
      throw new Error(`Invalid progress log date for ${logId}: ${l.date}`);
    }
    return {
      log_id: logId,
      student_id: studentId,
      date: normalizedDate,
      text: l.text.trim(),
      logged_by: normalizeId(l.logged_by),
    };
  });

  const faqIds = new Set<string>();
  const faqs: FaqRecord[] = rawFaqs.map((f) => {
    const faqId = normalizeId(f.faq_id);
    assertUniqueId(faqIds, faqId, 'FAQ');
    const updatedAt = parseIsoDate(f.updated_at.trim());
    if (!updatedAt) {
      throw new Error(`Invalid FAQ updated_at for ${faqId}: ${f.updated_at}`);
    }
    return {
      faq_id: faqId,
      question: f.question.trim(),
      normalizedQuestion: normalizeQuestionKey(f.question),
      answer: f.answer.trim(),
      category: f.category.trim().toLowerCase(),
      updated_at: updatedAt,
      audience: f.audience,
    };
  });

  return {
    meta: { now: meta.now.trim(), timezone: meta.timezone.trim() },
    students,
    parents,
    coaches,
    roadmaps,
    sessions: Array.from(sessionsById.values()),
    progressLogs,
    faqs,
  };
}
