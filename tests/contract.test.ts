import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { readJsonFile } from '../src/data/loader';
import { createTestHarness, type TestHarness } from './fixtures';

interface SampleCall {
  tool: string;
  request: {
    caller_id: string;
    role: string;
    args: Record<string, unknown>;
  };
  response: {
    ok: true;
    data: Record<string, unknown>;
  };
  note?: string;
}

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

describe('Contract: golden sample_calls.json (C01-C08)', () => {
  const config = loadConfig();
  const sampleCalls = readJsonFile<SampleCall[]>(config.dataDir, 'sample_calls.json');

  it('matches all eight golden sample contracts from clean state', async () => {
    expect(sampleCalls).toHaveLength(8);

    for (const sample of sampleCalls) {
      const { app } = setup();
      const res = await request(app)
        .post(`/tools/${sample.tool}`)
        .send(sample.request)
        .expect(200);

      expect(res.body.ok).toBe(true);

      if (sample.tool === 'search_faqs') {
        const expectedFirst = (sample.response.data.results as Array<Record<string, unknown>>)[0];
        const actualResults = res.body.data.results as Array<Record<string, unknown>>;
        expect(actualResults.length).toBeGreaterThanOrEqual(1);
        expect(actualResults[0]).toEqual(expectedFirst);
        expect(actualResults.every((r) => !['F020', 'F021'].includes(String(r.faq_id)))).toBe(true);
      } else if (sample.tool === 'escalate_to_coach') {
        const expectedTask = sample.response.data.task as Record<string, unknown>;
        const actualTask = res.body.data.task as Record<string, unknown>;
        expect(Object.keys(actualTask).sort()).toEqual(Object.keys(expectedTask).sort());
        expect(typeof actualTask.task_id).toBe('string');
        expect(String(actualTask.task_id).length).toBeGreaterThan(0);
        expect(actualTask.student_id).toBe(expectedTask.student_id);
        expect(actualTask.coach_id).toBe(expectedTask.coach_id);
        expect(actualTask.reason).toBe(expectedTask.reason);
      } else if (sample.tool === 'log_feedback') {
        const expectedFb = sample.response.data.feedback as Record<string, unknown>;
        const actualFb = res.body.data.feedback as Record<string, unknown>;
        expect(Object.keys(actualFb).sort()).toEqual(Object.keys(expectedFb).sort());
        expect(typeof actualFb.feedback_id).toBe('string');
        expect(String(actualFb.feedback_id).length).toBeGreaterThan(0);
        expect(actualFb.student_id).toBe(expectedFb.student_id);
      } else {
        expect(res.body).toEqual(sample.response);
      }
    }
  });
});

describe('Contract: discovery GET /tools (S01)', () => {
  it('exposes all eight tools with unique names, model descriptions, and strict JSON schemas', async () => {
    const { app } = setup();
    const res = await request(app).get('/tools').expect(200);

    const tools = res.body.tools as Array<{
      name: string;
      description: string;
      parameters: {
        type: string;
        properties: Record<string, unknown>;
        required?: string[];
        additionalProperties: boolean;
      };
    }>;

    expect(tools).toHaveLength(8);
    expect(tools.map((t) => t.name)).toEqual([
      'list_students',
      'get_roadmap',
      'list_sessions',
      'get_progress',
      'search_faqs',
      'reschedule_session',
      'escalate_to_coach',
      'log_feedback',
    ]);

    for (const tool of tools) {
      expect(tool.description.length).toBeGreaterThan(40);
      expect(tool.parameters.type).toBe('object');
      expect(tool.parameters.additionalProperties).toBe(false);
    }

    const listStudentsMeta = tools.find((t) => t.name === 'list_students')!;
    expect(listStudentsMeta.parameters.required).toBeUndefined();

    const listSessionsMeta = tools.find((t) => t.name === 'list_sessions')!;
    expect(listSessionsMeta.parameters.required).toEqual(['student_id']);
    expect(
      (listSessionsMeta.parameters.properties.status as { enum: string[] }).enum,
    ).toEqual(['upcoming', 'past']);

    const rescheduleMeta = tools.find((t) => t.name === 'reschedule_session')!;
    expect(rescheduleMeta.parameters.required).toEqual(['session_id', 'new_datetime']);
  });
});

describe('Contract: envelope and argument validation (V01-V05)', () => {
  it('rejects malformed JSON, missing/null/array envelope fields, and extra envelope keys (V01)', async () => {
    const { app } = setup();

    const malformed = await request(app)
      .post('/tools/list_students')
      .set('Content-Type', 'application/json')
      .send('{"caller_id":')
      .expect(400);
    expect(malformed.body).toEqual({
      ok: false,
      error: { code: 'invalid_request', message: expect.any(String) },
    });

    for (const badBody of [
      {},
      { caller_id: 'P001', role: 'parent' },
      { caller_id: 'P001', role: 'parent', args: null },
      { caller_id: 'P001', role: 'parent', args: [] },
      { caller_id: '', role: 'parent', args: {} },
      { caller_id: 123, role: 'parent', args: {} },
      { caller_id: 'P001', role: 'parent', args: {}, extra: true },
    ]) {
      const res = await request(app).post('/tools/list_students').send(badBody).expect(400);
      expect(res.body.ok).toBe(false);
      expect(res.body.error.code).toBe('invalid_request');
    }
  });

  it('rejects unknown tools, invalid roles, and extra arguments (V02)', async () => {
    const { app } = setup();

    const unknownTool = await request(app)
      .post('/tools/delete_student')
      .send({ caller_id: 'P001', role: 'parent', args: {} })
      .expect(404);
    expect(unknownTool.body.error.code).toBe('not_found');

    const badRole = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'P001', role: 'admin', args: {} })
      .expect(400);
    expect(badRole.body.error.code).toBe('invalid_request');

    const extraArg = await request(app)
      .post('/tools/get_roadmap')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { student_id: 'ST001', include_private: true },
      })
      .expect(400);
    expect(extraArg.body.error.code).toBe('invalid_request');
  });

  it('rejects non-string IDs, blank text/query/reason, and invalid status enum (V03)', async () => {
    const { app } = setup();

    const cases = [
      {
        tool: 'get_roadmap',
        body: { caller_id: 'P001', role: 'parent', args: { student_id: 1 } },
      },
      {
        tool: 'list_sessions',
        body: {
          caller_id: 'P001',
          role: 'parent',
          args: { student_id: 'ST001', status: 'cancelled' },
        },
      },
      {
        tool: 'search_faqs',
        body: { caller_id: 'P001', role: 'parent', args: { query: '   ' } },
      },
      {
        tool: 'escalate_to_coach',
        body: {
          caller_id: 'P001',
          role: 'parent',
          args: { student_id: 'ST001', reason: '   ', summary: 'Need help' },
        },
      },
      {
        tool: 'log_feedback',
        body: {
          caller_id: 'P001',
          role: 'parent',
          args: { student_id: 'ST001', text: '   ' },
        },
      },
    ];

    for (const c of cases) {
      const res = await request(app).post(`/tools/${c.tool}`).send(c.body).expect(400);
      expect(res.body.error.code).toBe('invalid_request');
    }
  });

  it('rejects impossible calendar dates, missing timezone offsets, and inverted date ranges (V04)', async () => {
    const { app } = setup();

    const badFrom = await request(app)
      .post('/tools/get_progress')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { student_id: 'ST001', from: '2026-02-30' },
      })
      .expect(400);
    expect(badFrom.body.error.code).toBe('invalid_request');

    const inverted = await request(app)
      .post('/tools/get_progress')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { student_id: 'ST001', from: '2026-12-20', to: '2026-12-01' },
      })
      .expect(400);
    expect(inverted.body.error.code).toBe('invalid_request');

    const noOffset = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00' },
      })
      .expect(400);
    expect(noOffset.body.error.code).toBe('invalid_request');
  });

  it('returns needs_clarification when multi-student caller omits student_id, invalid_request for single-student caller (V05)', async () => {
    const { app } = setup();

    const p004 = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P004', role: 'parent', args: { status: 'upcoming' } })
      .expect(400);
    expect(p004.body.error.code).toBe('needs_clarification');

    // Extra bad argument should still be invalid_request rather than needs_clarification.
    const p004BadExtra = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P004', role: 'parent', args: { bogus: 1 } })
      .expect(400);
    expect(p004BadExtra.body.error.code).toBe('invalid_request');

    const p001 = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P001', role: 'parent', args: { status: 'upcoming' } })
      .expect(400);
    expect(p001.body.error.code).toBe('invalid_request');
  });
});
