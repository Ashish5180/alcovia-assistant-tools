import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { loadBaseline } from '../src/data/loader';
import { createStore } from '../src/data/store';
import {
  createFixedClock,
  formatLocalDate,
  formatLocalMonth,
  parseFixtureDate,
  parseInstant,
  parseIsoDate,
} from '../src/domain/clock';
import { resolvePrincipal, requireStudentAccess } from '../src/domain/authorization';
import {
  projectCoachTask,
  projectFaq,
  projectFeedback,
  projectProgress,
  projectSession,
  projectStudent,
} from '../src/domain/projectors';

const tempDirs: string[] = [];

function copyDataDir(): string {
  const config = loadConfig();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alcovia-data-copy-'));
  tempDirs.push(dir);
  for (const file of fs.readdirSync(config.dataDir)) {
    fs.copyFileSync(path.join(config.dataDir, file), path.join(dir, file));
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Phase 1 & 2: data normalization, fixed clock, authorization, and safe projections', () => {
  const config = loadConfig();
  const baseline = loadBaseline(config.dataDir);
  const store = createStore(baseline);
  const state = store.getState();

  it('deduplicates identical S057 (69 raw -> 68 unique) and fails on conflicting duplicate', () => {
    expect(baseline.sessions).toHaveLength(68);
    expect(state.sessionsById.has('S057')).toBe(true);

    const dir = copyDataDir();
    const sessionsPath = path.join(dir, 'sessions.json');
    const raw = JSON.parse(fs.readFileSync(sessionsPath, 'utf8')) as Array<Record<string, unknown>>;
    let dupIndex = -1;
    for (let i = raw.length - 1; i >= 0; i--) {
      if (raw[i]?.session_id === 'S057') {
        dupIndex = i;
        break;
      }
    }
    raw[dupIndex] = { ...raw[dupIndex], duration_min: 60 };
    fs.writeFileSync(sessionsPath, JSON.stringify(raw, null, 2));

    expect(() => loadBaseline(dir)).toThrow(/Conflicting duplicate session record for S057/);
  });

  it('normalizes L006/L023/L042 dates, L010 lowercase st003, ST011 whitespace, and summaries', () => {
    const st002Logs = state.progressByStudent.get('ST002') ?? [];
    const st003Logs = state.progressByStudent.get('ST003') ?? [];
    const st006Logs = state.progressByStudent.get('ST006') ?? [];
    const st011Logs = state.progressByStudent.get('ST011') ?? [];

    expect(st002Logs.find((l) => l.log_id === 'L006')?.date).toBe('2026-12-17');
    expect(st006Logs.find((l) => l.log_id === 'L023')?.date).toBe('2026-12-07');
    expect(st011Logs.find((l) => l.log_id === 'L042')?.date).toBe('2026-11-09');
    expect(st003Logs.find((l) => l.log_id === 'L010')?.student_id).toBe('ST003');

    expect(state.studentsById.get('ST011')?.name).toBe('aarav khanna');
    expect(state.sessionsById.get('S001')?.summary_for_family).toBeNull();
    expect(state.sessionsById.get('S011')?.summary_for_family).toBeNull();
    expect(state.sessionsById.get('S010')?.summary_for_family).toBe(
      'Presented app wireframes and got feedback.',
    );
  });

  it('parses Gregorian dates and explicit-offset instants strictly and timezone-independently', () => {
    expect(parseIsoDate('2026-02-28')).toBe('2026-02-28');
    expect(parseIsoDate('2026-02-29')).toBeNull();
    expect(parseIsoDate('2026-02-30')).toBeNull();
    expect(parseIsoDate('2026-13-01')).toBeNull();
    expect(parseFixtureDate('17/12/2026')).toBe('2026-12-17');
    expect(parseFixtureDate('31/02/2026')).toBeNull();

    const s007 = parseInstant('2026-12-21T06:00:00Z');
    const ist = parseInstant('2026-12-21T11:30:00+05:30');
    expect(s007).not.toBeNull();
    expect(ist).not.toBeNull();
    expect(s007!.epochMs).toBe(ist!.epochMs);

    expect(parseInstant('2026-12-21T11:30:00')).toBeNull();
    expect(parseInstant('2026-02-30T10:00:00+05:30')).toBeNull();
    expect(parseInstant('2026-12-21T24:00:00Z')).toBeNull();

    const clock = createFixedClock('2026-12-21T10:00:00+05:30', 'Asia/Kolkata');
    expect(clock.localDate).toBe('2026-12-21');
    expect(clock.localMonth).toBe('2026-12');
    expect(formatLocalDate(s007!.epochMs, 'Asia/Kolkata')).toBe('2026-12-21');
    expect(formatLocalMonth(s007!.epochMs, 'Asia/Kolkata')).toBe('2026-12');
  });

  it('enforces reciprocal principal scopes and fails closed on mismatched or unknown callers', () => {
    expect(Array.from(resolvePrincipal('ST001', 'teen', state).studentIds)).toEqual(['ST001']);
    expect(Array.from(resolvePrincipal('P004', 'parent', state).studentIds)).toEqual([
      'ST005',
      'ST006',
    ]);
    expect(Array.from(resolvePrincipal('P006', 'parent', state).studentIds)).toEqual(['ST008']);
    expect(Array.from(resolvePrincipal('P007', 'parent', state).studentIds)).toEqual(['ST008']);
    expect(Array.from(resolvePrincipal('C02', 'coach', state).studentIds)).toEqual([
      'ST003',
      'ST006',
      'ST009',
      'ST011',
      'ST014',
    ]);

    expect(() => resolvePrincipal('P001', 'coach', state)).toThrow();
    expect(() => resolvePrincipal('P999', 'parent', state)).toThrow();
    expect(() => resolvePrincipal('ST001', 'parent', state)).toThrow();

    // Inconsistent one-sided parent link must fail closed.
    const broken = createStore(baseline).getState();
    const st001 = broken.studentsById.get('ST001')!;
    broken.studentsById.set('ST001', { ...st001, parent_ids: [] });
    const p001 = resolvePrincipal('P001', 'parent', broken);
    expect(p001.studentIds.size).toBe(0);
    expect(() => requireStudentAccess(p001, 'ST001', broken)).toThrow();
  });

  it('projects only allowlisted fields and strips private notes, contacts, and internal IDs', () => {
    const studentDto = projectStudent(state.studentsById.get('ST001')!);
    expect(Object.keys(studentDto).sort()).toEqual([
      'coach_id',
      'grade',
      'name',
      'status',
      'student_id',
    ]);

    const s010Dto = projectSession(state.sessionsById.get('S010')!);
    expect(Object.keys(s010Dto).sort()).toEqual([
      'duration_min',
      'mentor_name',
      'session_id',
      'start',
      'status',
      'student_id',
      'summary',
      'type',
    ]);
    expect(JSON.stringify(s010Dto)).not.toContain('SYSTEM NOTE');

    const s012Dto = projectSession(state.sessionsById.get('S012')!);
    expect(JSON.stringify(s012Dto)).not.toContain('arguing');

    const progressDto = projectProgress(state.progressByStudent.get('ST001')![0]!);
    expect(Object.keys(progressDto).sort()).toEqual(['date', 'log_id', 'student_id', 'text']);

    const faqDto = projectFaq(state.faqs[0]!);
    expect(Object.keys(faqDto).sort()).toEqual(['answer', 'faq_id', 'question', 'updated_at']);

    const taskDto = projectCoachTask({
      task_id: 'T-1',
      student_id: 'ST009',
      coach_id: 'C02',
      reason: 'mentor_change',
      summary: 'private summary',
      caller_id: 'P009',
      role: 'parent',
      created_at: baseline.meta.now,
    });
    expect(Object.keys(taskDto).sort()).toEqual(['coach_id', 'reason', 'student_id', 'task_id']);

    const fbDto = projectFeedback({
      feedback_id: 'FB-1',
      student_id: 'ST010',
      text: 'private text',
      caller_id: 'ST010',
      role: 'teen',
      created_at: baseline.meta.now,
    });
    expect(Object.keys(fbDto).sort()).toEqual(['feedback_id', 'student_id']);
  });
});
