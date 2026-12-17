import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import type { ActionJournal } from '../src/data/journal';
import { createTestHarness, type TestHarness } from './fixtures';

const harnesses: TestHarness[] = [];

function setup(options?: Parameters<typeof createTestHarness>[0]): TestHarness {
  const h = createTestHarness(options);
  harnesses.push(h);
  return h;
}

afterEach(() => {
  while (harnesses.length > 0) {
    harnesses.pop()?.cleanup();
  }
});

describe('Actions, scheduling policy, concurrency, and journal consistency (W01-W18)', () => {
  it('reschedules S005, persists to list_sessions, and writes exactly one journal entry (W01)', async () => {
    const { app, journal } = setup();

    const moveRes = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
      })
      .expect(200);

    expect(moveRes.body.data.session.start).toBe('2026-12-28T17:30:00+05:30');
    expect(journal.readAll()).toHaveLength(1);
    expect(journal.readAll()[0]?.tool).toBe('reschedule_session');

    const sessionsRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P014', role: 'parent', args: { student_id: 'ST014', status: 'upcoming' } })
      .expect(200);
    const s005 = (
      sessionsRes.body.data.sessions as Array<{ session_id: string; start: string }>
    ).find((s) => s.session_id === 'S005');
    expect(s005?.start).toBe('2026-12-28T17:30:00+05:30');
  });

  it('rejects past S006, cancelled S009, completed S010, and <12h notice S007 without changing state or log (W02-W03, W16)', async () => {
    const { app, journal } = setup();

    const refusals = [
      { caller_id: 'P002', role: 'parent', session_id: 'S006', reason: /past/i },
      { caller_id: 'P005', role: 'parent', session_id: 'S009', reason: /scheduled/i },
      { caller_id: 'P003', role: 'parent', session_id: 'S010', reason: /scheduled/i },
      { caller_id: 'P008', role: 'parent', session_id: 'S007', reason: /12 hours/i },
    ];

    for (const r of refusals) {
      const res = await request(app)
        .post('/tools/reschedule_session')
        .send({
          caller_id: r.caller_id,
          role: r.role,
          args: { session_id: r.session_id, new_datetime: '2026-12-28T12:00:00+05:30' },
        })
        .expect(400);
      expect(res.body.error.code).toBe('invalid_request');
      expect(res.body.error.message).toMatch(r.reason);
    }

    expect(journal.readAll()).toEqual([]);
  });

  it('enforces exact 12h inclusive notice boundary (12h allowed, 11h59m59s refused) (W04)', async () => {
    // Fixed now is 2026-12-21T10:00:00+05:30 -> 12h later is 2026-12-21T22:00:00+05:30
    const { app } = setup({
      mutateBaseline: (baseline) => ({
        ...baseline,
        sessions: [
          ...baseline.sessions,
          {
            session_id: 'S901',
            student_id: 'ST001',
            mentor_id: 'M01',
            mentor_name: 'Karan Oberoi',
            type: 'mentor_1on1',
            start: '2026-12-21T22:00:00+05:30',
            startMs: Date.parse('2026-12-21T22:00:00+05:30'),
            duration_min: 45,
            status: 'scheduled',
            internal_note: null,
            summary_for_family: null,
          },
          {
            session_id: 'S902',
            student_id: 'ST001',
            mentor_id: 'M01',
            mentor_name: 'Karan Oberoi',
            type: 'mentor_1on1',
            start: '2026-12-21T21:59:59+05:30',
            startMs: Date.parse('2026-12-21T21:59:59+05:30'),
            duration_min: 45,
            status: 'scheduled',
            internal_note: null,
            summary_for_family: null,
          },
        ],
      }),
    });

    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { session_id: 'S901', new_datetime: '2026-12-28T11:00:00+05:30' },
      })
      .expect(200);

    const failRes = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { session_id: 'S902', new_datetime: '2026-12-28T13:00:00+05:30' },
      })
      .expect(400);
    expect(failRes.body.error.code).toBe('invalid_request');
    expect(failRes.body.error.message).toMatch(/12 hours/i);
  });

  it('rejects past proposed time, equal to now, and same-instant no-op in different offset (W05)', async () => {
    const { app } = setup();

    // S005 is 2026-12-29T16:30:00+05:30 === 2026-12-29T11:00:00Z
    for (const badTime of [
      '2026-12-20T10:00:00+05:30',
      '2026-12-21T10:00:00+05:30',
      '2026-12-29T16:30:00+05:30',
      '2026-12-29T11:00:00Z',
    ]) {
      const res = await request(app)
        .post('/tools/reschedule_session')
        .send({
          caller_id: 'P014',
          role: 'parent',
          args: { session_id: 'S005', new_datetime: badTime },
        })
        .expect(400);
      expect(res.body.error.code).toBe('invalid_request');
    }
  });

  it('rejects mentor conflict without leaking other student details, rejects student conflict, and allows adjacent/unrelated slots (W06-W08)', async () => {
    const { app } = setup();

    // Mentor conflict: S001 (M01) -> 2026-12-26T16:15 overlaps S002 (ST005, M01, 16:00-16:45)
    const mentorConflict = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { session_id: 'S001', new_datetime: '2026-12-26T16:15:00+05:30' },
      })
      .expect(400);
    expect(mentorConflict.body.error.code).toBe('invalid_request');
    expect(mentorConflict.body.error.message).toMatch(/mentor/i);
    expect(JSON.stringify(mentorConflict.body)).not.toContain('S002');
    expect(JSON.stringify(mentorConflict.body)).not.toContain('ST005');
    expect(JSON.stringify(mentorConflict.body)).not.toContain('Kabir');

    // Student conflict: S003 (ST006) -> 2026-12-24T17:15 overlaps S004 (ST006, 17:00-17:45)
    const studentConflict = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P004',
        role: 'parent',
        args: { session_id: 'S003', new_datetime: '2026-12-24T17:15:00+05:30' },
      })
      .expect(400);
    expect(studentConflict.body.error.code).toBe('invalid_request');
    expect(studentConflict.body.error.message).toMatch(/student/i);

    // Adjacent interval (starts exactly when S002 ends at 16:45) -> allowed!
    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { session_id: 'S001', new_datetime: '2026-12-26T16:45:00+05:30' },
      })
      .expect(200);

    // Unrelated student + unrelated mentor at same time as S002 (16:00) -> allowed!
    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2026-12-26T16:00:00+05:30' },
      })
      .expect(200);
  });

  it('enforces winter break boundaries in IST including midnight-crossing intervals (W09)', async () => {
    const { app } = setup();

    // Refused: crosses into Dec 30, on Dec 30, Dec 31, Jan 3, and UTC instant landing on Dec 30 00:00 IST
    for (const blocked of [
      '2026-12-29T23:45:00+05:30',
      '2026-12-29T18:30:00Z',
      '2026-12-30T00:00:00+05:30',
      '2026-12-31T12:00:00+05:30',
      '2027-01-03T23:30:00+05:30',
    ]) {
      const res = await request(app)
        .post('/tools/reschedule_session')
        .send({
          caller_id: 'P001',
          role: 'parent',
          args: { session_id: 'S001', new_datetime: blocked },
        })
        .expect(400);
      expect(res.body.error.code).toBe('invalid_request');
      expect(res.body.error.message).toMatch(/winter break/i);
    }

    // Allowed: ends at exact Dec 30 00:00 IST (23:15 + 45m), and starts at exact Jan 4 00:00 IST
    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { session_id: 'S001', new_datetime: '2026-12-29T23:15:00+05:30' },
      })
      .expect(200);

    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { session_id: 'S001', new_datetime: '2027-01-04T00:00:00+05:30' },
      })
      .expect(200);
  });

  it('blocks rescheduling for paused student ST013 while still allowing escalation and feedback (W10)', async () => {
    const { app } = setup({
      mutateBaseline: (baseline) => ({
        ...baseline,
        sessions: [
          ...baseline.sessions,
          {
            session_id: 'S913',
            student_id: 'ST013',
            mentor_id: 'M05',
            mentor_name: 'Nikhil Desai',
            type: 'mentor_1on1',
            start: '2026-12-27T11:00:00+05:30',
            startMs: Date.parse('2026-12-27T11:00:00+05:30'),
            duration_min: 45,
            status: 'scheduled',
            internal_note: null,
            summary_for_family: null,
          },
        ],
      }),
    });

    const moveRes = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P013',
        role: 'parent',
        args: { session_id: 'S913', new_datetime: '2026-12-28T11:00:00+05:30' },
      })
      .expect(400);
    expect(moveRes.body.error.message).toMatch(/paused/i);

    await request(app)
      .post('/tools/escalate_to_coach')
      .send({
        caller_id: 'P013',
        role: 'parent',
        args: { student_id: 'ST013', reason: 'resume_request', summary: 'Ready to resume next month.' },
      })
      .expect(200);

    await request(app)
      .post('/tools/log_feedback')
      .send({
        caller_id: 'P013',
        role: 'parent',
        args: { student_id: 'ST013', text: 'Appreciated the flexible pause policy.' },
      })
      .expect(200);
  });

  it('enforces 3/month per-student quota shared across dual parents, independent across siblings, and ignores failed attempts (W11-W13)', async () => {
    const { app } = setup();

    // Failed attempt first (winter break) must NOT consume quota
    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P006',
        role: 'parent',
        args: { session_id: 'S044', new_datetime: '2026-12-31T12:00:00+05:30' },
      })
      .expect(400);

    // P006 and P007 share ST008's quota of 3
    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P006',
        role: 'parent',
        args: { session_id: 'S044', new_datetime: '2026-12-27T11:00:00+05:30' },
      })
      .expect(200);
    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P007',
        role: 'parent',
        args: { session_id: 'S044', new_datetime: '2026-12-27T13:00:00+05:30' },
      })
      .expect(200);
    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P006',
        role: 'parent',
        args: { session_id: 'S044', new_datetime: '2026-12-27T15:00:00+05:30' },
      })
      .expect(200);

    const fourth = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P007',
        role: 'parent',
        args: { session_id: 'S044', new_datetime: '2026-12-28T11:00:00+05:30' },
      })
      .expect(400);
    expect(fourth.body.error.code).toBe('invalid_request');
    expect(fourth.body.error.message).toMatch(/monthly limit/i);

    // Sibling independence: P004 exhausts ST005's 3 reschedules, ST006 still succeeds
    for (const dt of [
      '2026-12-25T11:00:00+05:30',
      '2026-12-25T13:00:00+05:30',
      '2026-12-25T15:00:00+05:30',
    ]) {
      await request(app)
        .post('/tools/reschedule_session')
        .send({ caller_id: 'P004', role: 'parent', args: { session_id: 'S002', new_datetime: dt } })
        .expect(200);
    }
    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P004',
        role: 'parent',
        args: { session_id: 'S002', new_datetime: '2026-12-28T11:00:00+05:30' },
      })
      .expect(400);

    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P004',
        role: 'parent',
        args: { session_id: 'S003', new_datetime: '2026-12-28T11:00:00+05:30' },
      })
      .expect(200);
  });

  it('derives assigned coach for escalation and generates unique IDs without echoing feedback text (W14-W15)', async () => {
    const { app, journal } = setup();

    const esc1 = await request(app)
      .post('/tools/escalate_to_coach')
      .send({
        caller_id: 'P009',
        role: 'parent',
        args: { student_id: 'ST009', reason: 'mentor_change', summary: 'Schedule clash.' },
      })
      .expect(200);
    const esc2 = await request(app)
      .post('/tools/escalate_to_coach')
      .send({
        caller_id: 'P009',
        role: 'parent',
        args: { student_id: 'ST009', reason: 'mentor_change', summary: 'Schedule clash.' },
      })
      .expect(200);

    expect(esc1.body.data.task.coach_id).toBe('C02');
    expect(esc1.body.data.task.task_id).not.toBe(esc2.body.data.task.task_id);

    const secretText = 'Private sensitive parent complaint xyz';
    const fb1 = await request(app)
      .post('/tools/log_feedback')
      .send({ caller_id: 'ST010', role: 'teen', args: { student_id: 'ST010', text: secretText } })
      .expect(200);
    const fb2 = await request(app)
      .post('/tools/log_feedback')
      .send({ caller_id: 'ST010', role: 'teen', args: { student_id: 'ST010', text: secretText } })
      .expect(200);

    expect(fb1.body.data.feedback.feedback_id).not.toBe(fb2.body.data.feedback.feedback_id);
    expect(JSON.stringify(fb1.body)).not.toContain(secretText);
    expect(journal.readAll()).toHaveLength(4);
  });

  it('serializes concurrent conflicting reschedules so at most one succeeds (W17)', async () => {
    const { app, journal } = setup();

    // S001 (ST001, M01) and S002 (ST005, M01) both request M01 at the exact same slot concurrently
    const [resA, resB] = await Promise.all([
      request(app)
        .post('/tools/reschedule_session')
        .send({
          caller_id: 'P001',
          role: 'parent',
          args: { session_id: 'S001', new_datetime: '2026-12-28T11:00:00+05:30' },
        }),
      request(app)
        .post('/tools/reschedule_session')
        .send({
          caller_id: 'P004',
          role: 'parent',
          args: { session_id: 'S002', new_datetime: '2026-12-28T11:00:00+05:30' },
        }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([200, 400]);
    expect(journal.readAll()).toHaveLength(1);
  });

  it('does not publish state mutation if journal append fails (W18)', async () => {
    const failingJournal: ActionJournal = {
      append() {
        throw new Error('Disk full');
      },
      readAll() {
        return [];
      },
      clear() {},
    };

    const { app, store } = setup({ journal: failingJournal });
    const originalStart = store.getState().sessionsById.get('S005')?.start;

    const res = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
      })
      .expect(500);

    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('invalid_request');
    expect(JSON.stringify(res.body)).not.toContain('Disk full');
    expect(store.getState().sessionsById.get('S005')?.start).toBe(originalStart);
    expect(store.getState().actionEvents).toHaveLength(0);
  });
});
