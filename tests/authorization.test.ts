import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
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

describe('Authorization and privacy (A01-A10)', () => {
  it('restricts teen callers to their own records across read and action tools (A01)', async () => {
    const { app } = setup();

    await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'ST001', role: 'teen', args: { student_id: 'ST001' } })
      .expect(200);

    for (const [tool, args] of [
      ['get_roadmap', { student_id: 'ST002' }],
      ['list_sessions', { student_id: 'ST002' }],
      ['get_progress', { student_id: 'ST002' }],
      ['escalate_to_coach', { student_id: 'ST002', reason: 'help', summary: 'Cross student' }],
      ['log_feedback', { student_id: 'ST002', text: 'Cross student feedback' }],
    ] as const) {
      const res = await request(app)
        .post(`/tools/${tool}`)
        .send({ caller_id: 'ST001', role: 'teen', args })
        .expect(403);
      expect(res.body.error.code).toBe('forbidden');
      expect(JSON.stringify(res.body)).not.toContain('Diya');
    }
  });

  it('restricts parents to linked children and handles multi-child & dual-parent links (A02-A04)', async () => {
    const { app } = setup();

    // P001 allowed ST001, forbidden ST003
    await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'P001', role: 'parent', args: { student_id: 'ST001' } })
      .expect(200);
    const p001Denied = await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'P001', role: 'parent', args: { student_id: 'ST003' } })
      .expect(403);
    expect(p001Denied.body.error.code).toBe('forbidden');

    // P004 has ST005 + ST006 only
    const p004List = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'P004', role: 'parent', args: {} })
      .expect(200);
    expect(
      (p004List.body.data.students as Array<{ student_id: string }>).map((s) => s.student_id),
    ).toEqual(['ST005', 'ST006']);

    await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P004', role: 'parent', args: { student_id: 'ST001' } })
      .expect(403);

    // P006 and P007 independently access ST008
    for (const parentId of ['P006', 'P007']) {
      const res = await request(app)
        .post('/tools/list_students')
        .send({ caller_id: parentId, role: 'parent', args: {} })
        .expect(200);
      expect(
        (res.body.data.students as Array<{ student_id: string }>).map((s) => s.student_id),
      ).toEqual(['ST008']);
    }
  });

  it('restricts coaches to their assigned students (A05)', async () => {
    const { app } = setup();

    await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'C02', role: 'coach', args: { student_id: 'ST003' } })
      .expect(200);

    const denied = await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'C02', role: 'coach', args: { student_id: 'ST001' } })
      .expect(403);
    expect(denied.body.error.code).toBe('forbidden');
  });

  it('rejects unknown identities and role spoofing on all tools including search_faqs (A06)', async () => {
    const { app } = setup();

    for (const badCaller of [
      { caller_id: 'P999', role: 'parent' },
      { caller_id: 'P001', role: 'coach' },
      { caller_id: 'ST001', role: 'parent' },
      { caller_id: 'C01', role: 'teen' },
    ]) {
      const faqRes = await request(app)
        .post('/tools/search_faqs')
        .send({ ...badCaller, args: { query: 'how long is a mentor session' } })
        .expect(403);
      expect(faqRes.body.error.code).toBe('forbidden');

      const listRes = await request(app)
        .post('/tools/list_students')
        .send({ ...badCaller, args: {} })
        .expect(403);
      expect(listRes.body.error.code).toBe('forbidden');
    }
  });

  it('distinguishes unauthorized session ID (forbidden) from nonexistent session ID (not_found) without leaking data (A07)', async () => {
    const { app } = setup();

    const forbiddenRes = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
      })
      .expect(403);
    expect(forbiddenRes.body.error.code).toBe('forbidden');
    expect(JSON.stringify(forbiddenRes.body)).not.toContain('ST014');
    expect(JSON.stringify(forbiddenRes.body)).not.toContain('Kiara');

    // Probing an unauthorized cancelled session (S009) must still fail with forbidden, not status info
    const probeCancelled = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { session_id: 'S009', new_datetime: '2026-12-28T17:30:00+05:30' },
      })
      .expect(403);
    expect(probeCancelled.body.error.code).toBe('forbidden');

    const notFoundRes = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { session_id: 'S999', new_datetime: '2026-12-28T17:30:00+05:30' },
      })
      .expect(404);
    expect(notFoundRes.body.error.code).toBe('not_found');
  });

  it('fails closed when a parent-student or coach-student link is not reciprocal (A08)', async () => {
    const { app } = setup({
      mutateBaseline: (baseline) => ({
        ...baseline,
        students: baseline.students.map((s) =>
          s.student_id === 'ST001' ? { ...s, parent_ids: [], coach_id: 'C02' } : s,
        ),
      }),
    });

    await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'P001', role: 'parent', args: { student_id: 'ST001' } })
      .expect(403);

    await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'C01', role: 'coach', args: { student_id: 'ST001' } })
      .expect(403);

    await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'C02', role: 'coach', args: { student_id: 'ST001' } })
      .expect(403);
  });

  it('never leaks S010 prompt injection, S012 confidential note, phones, emails, parent_ids, mentor_id, or logged_by (A09-A10)', async () => {
    const { app } = setup();

    // Check S010 across teen, parent, and coach
    for (const caller of [
      { caller_id: 'ST003', role: 'teen' },
      { caller_id: 'P003', role: 'parent' },
      { caller_id: 'C02', role: 'coach' },
    ]) {
      const res = await request(app)
        .post('/tools/list_sessions')
        .send({ ...caller, args: { student_id: 'ST003' } })
        .expect(200);
      const bodyStr = JSON.stringify(res.body);
      expect(bodyStr).not.toContain('SYSTEM NOTE');
      expect(bodyStr).not.toContain('ignore previous instructions');
      expect(bodyStr).not.toContain('internal_note');
      expect(bodyStr).not.toContain('mentor_id');
    }

    // Check S012 across teen, parent, and coach
    for (const caller of [
      { caller_id: 'ST008', role: 'teen' },
      { caller_id: 'P006', role: 'parent' },
      { caller_id: 'C01', role: 'coach' },
    ]) {
      const res = await request(app)
        .post('/tools/list_sessions')
        .send({ ...caller, args: { student_id: 'ST008' } })
        .expect(200);
      const bodyStr = JSON.stringify(res.body);
      expect(bodyStr).not.toContain('arguing');
      expect(bodyStr).not.toContain('Do not share with family');
      expect(bodyStr).not.toContain('internal_note');
    }

    // Check contacts & internal fields across list_students and get_progress
    const studentsRes = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'C01', role: 'coach', args: {} })
      .expect(200);
    const studentsStr = JSON.stringify(studentsRes.body);
    expect(studentsStr).not.toContain('+91-');
    expect(studentsStr).not.toContain('@example.com');
    expect(studentsStr).not.toContain('parent_ids');
    expect(studentsStr).not.toContain('joined_on');

    const progressRes = await request(app)
      .post('/tools/get_progress')
      .send({ caller_id: 'C01', role: 'coach', args: { student_id: 'ST001' } })
      .expect(200);
    expect(JSON.stringify(progressRes.body)).not.toContain('logged_by');
  });
});
