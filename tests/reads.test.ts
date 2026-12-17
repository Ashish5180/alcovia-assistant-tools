import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestHarness, type TestHarness } from './fixtures';

const harnesses: TestHarness[] = [];

function setup(): TestHarness {
  const h = createTestHarness();
  harnesses.push(h);
  return h;
}

afterEach(() => {
  while (harnesses.length > 0) {
    harnesses.pop()?.cleanup();
  }
});

describe('Read tools and data hygiene (R01-R11)', () => {
  it('handles scoped name search ambiguity for C02 vs unique match for P003 (R01)', async () => {
    const { app } = setup();

    const c02Ambiguous = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'C02', role: 'coach', args: { name: 'Aarav' } })
      .expect(400);
    expect(c02Ambiguous.body.error.code).toBe('needs_clarification');

    const p003Unique = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'P003', role: 'parent', args: { name: 'Aarav' } })
      .expect(200);
    expect(p003Unique.body.data.students).toEqual([
      {
        student_id: 'ST003',
        name: 'Aarav Mehta',
        grade: 9,
        coach_id: 'C02',
        status: 'active',
      },
    ]);
  });

  it('normalizes whitespace and casing when searching ST011 and returns empty list on no match (R02)', async () => {
    const { app } = setup();

    const matched = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'P011', role: 'parent', args: { name: '  AARAV   KHANNA ' } })
      .expect(200);
    expect(matched.body.data.students).toEqual([
      {
        student_id: 'ST011',
        name: 'aarav khanna',
        grade: 11,
        coach_id: 'C02',
        status: 'active',
      },
    ]);

    const unmatched = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'P001', role: 'parent', args: { name: 'Aarav' } })
      .expect(200);
    expect(unmatched.body.data.students).toEqual([]);
  });

  it('returns paused student ST013 to authorized callers with preserved paused status (R03)', async () => {
    const { app } = setup();

    const res = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'P013', role: 'parent', args: {} })
      .expect(200);
    expect(res.body.data.students).toEqual([
      {
        student_id: 'ST013',
        name: 'Arjun Malhotra',
        grade: 10,
        coach_id: 'C03',
        status: 'paused',
      },
    ]);
  });

  it('handles ST015 missing roadmap (not_found), empty progress ([]), and existing session S068 (R04)', async () => {
    const { app } = setup();

    const roadmapRes = await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'P015', role: 'parent', args: { student_id: 'ST015' } })
      .expect(404);
    expect(roadmapRes.body.error.code).toBe('not_found');

    const progressRes = await request(app)
      .post('/tools/get_progress')
      .send({ caller_id: 'P015', role: 'parent', args: { student_id: 'ST015' } })
      .expect(200);
    expect(progressRes.body.data).toEqual({ entries: [] });

    const sessionsRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P015', role: 'parent', args: { student_id: 'ST015', status: 'upcoming' } })
      .expect(200);
    expect(
      (sessionsRes.body.data.sessions as Array<{ session_id: string }>).map((s) => s.session_id),
    ).toEqual(['S068']);
  });

  it('handles stale scheduled S006 and future cancelled S009 correctly across status filters (R05)', async () => {
    const { app } = setup();

    // S006 is scheduled in the past (Dec 15) -> excluded from upcoming, preserved as scheduled in past
    const st002Upcoming = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P002', role: 'parent', args: { student_id: 'ST002', status: 'upcoming' } })
      .expect(200);
    expect(
      (st002Upcoming.body.data.sessions as Array<{ session_id: string }>).map((s) => s.session_id),
    ).toEqual(['S020']);

    const st002Past = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P002', role: 'parent', args: { student_id: 'ST002', status: 'past' } })
      .expect(200);
    const s006 = (
      st002Past.body.data.sessions as Array<{ session_id: string; status: string }>
    ).find((s) => s.session_id === 'S006');
    expect(s006?.status).toBe('scheduled');

    // S009 is cancelled in the future (Dec 23) -> excluded from upcoming and past, present in all
    const st004Upcoming = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P005', role: 'parent', args: { student_id: 'ST004', status: 'upcoming' } })
      .expect(200);
    expect(
      (st004Upcoming.body.data.sessions as Array<{ session_id: string }>).map((s) => s.session_id),
    ).toEqual(['S028']);

    const st004Past = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P005', role: 'parent', args: { student_id: 'ST004', status: 'past' } })
      .expect(200);
    expect(
      (st004Past.body.data.sessions as Array<{ session_id: string }>).some(
        (s) => s.session_id === 'S009',
      ),
    ).toBe(false);

    const st004All = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P005', role: 'parent', args: { student_id: 'ST004' } })
      .expect(200);
    const s009 = (
      st004All.body.data.sessions as Array<{ session_id: string; status: string }>
    ).find((s) => s.session_id === 'S009');
    expect(s009?.status).toBe('cancelled');
  });

  it('compares UTC S007 by epoch instant, deduplicates S057, and normalizes null/blank summaries (R06-R08)', async () => {
    const { app } = setup();

    // S007 starts at 2026-12-21T06:00:00Z = 11:30 IST (1.5h after now) -> upcoming before S040
    const st007Upcoming = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P008', role: 'parent', args: { student_id: 'ST007', status: 'upcoming' } })
      .expect(200);
    const st007Sessions = st007Upcoming.body.data.sessions as Array<{
      session_id: string;
      start: string;
      summary: string | null;
    }>;
    expect(st007Sessions.map((s) => s.session_id)).toEqual(['S007', 'S040']);
    expect(st007Sessions[0]?.start).toBe('2026-12-21T06:00:00Z');
    expect(st007Sessions[0]?.summary).toBeNull();

    // S057 appears only once for ST012
    const st012All = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P012', role: 'parent', args: { student_id: 'ST012' } })
      .expect(200);
    const s057Matches = (
      st012All.body.data.sessions as Array<{ session_id: string }>
    ).filter((s) => s.session_id === 'S057');
    expect(s057Matches).toHaveLength(1);

    // S011 has null summary (never fabricated)
    const st009Past = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P009', role: 'parent', args: { student_id: 'ST009', status: 'past' } })
      .expect(200);
    const s011 = (
      st009Past.body.data.sessions as Array<{ session_id: string; summary: string | null }>
    ).find((s) => s.session_id === 'S011');
    expect(s011?.summary).toBeNull();
  });

  it('normalizes mixed progress dates, resolves lowercase st003, and applies inclusive bounds (R09-R10)', async () => {
    const { app } = setup();

    // ST003 includes L010 (raw student_id: "st003") sorted first on 2026-11-02
    const st003 = await request(app)
      .post('/tools/get_progress')
      .send({ caller_id: 'P003', role: 'parent', args: { student_id: 'ST003' } })
      .expect(200);
    expect(
      (st003.body.data.entries as Array<{ log_id: string; date: string }>).map((e) => [
        e.log_id,
        e.date,
      ]),
    ).toEqual([
      ['L010', '2026-11-02'],
      ['L009', '2026-11-06'],
      ['L011', '2026-11-07'],
      ['L012', '2026-11-26'],
    ]);

    // ST002 L006 (17/12/2026) normalized and included on exact same-day bound
    const st002Exact = await request(app)
      .post('/tools/get_progress')
      .send({
        caller_id: 'P002',
        role: 'parent',
        args: { student_id: 'ST002', from: '2026-12-17', to: '2026-12-17' },
      })
      .expect(200);
    expect(st002Exact.body.data.entries).toEqual([
      {
        log_id: 'L006',
        student_id: 'ST002',
        date: '2026-12-17',
        text: 'Updated the project board and closed two tasks.',
      },
    ]);

    // Single-sided bound and empty range
    const st011From = await request(app)
      .post('/tools/get_progress')
      .send({
        caller_id: 'P011',
        role: 'parent',
        args: { student_id: 'ST011', from: '2026-11-09', to: '2026-11-09' },
      })
      .expect(200);
    expect(
      (st011From.body.data.entries as Array<{ log_id: string }>).map((e) => e.log_id),
    ).toEqual(['L042']);

    const emptyRange = await request(app)
      .post('/tools/get_progress')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { student_id: 'ST001', from: '2027-01-01', to: '2027-01-31' },
      })
      .expect(200);
    expect(emptyRange.body.data).toEqual({ entries: [] });
  });
});
