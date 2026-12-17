import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { createJsonlJournal } from '../src/data/journal';
import { loadBaseline } from '../src/data/loader';
import { createStore } from '../src/data/store';
import { createFixedClock } from '../src/domain/clock';
import { toolRegistry } from '../src/tools/registry';
import { createTestHarness, type TestHarness } from './fixtures';

const harnesses: TestHarness[] = [];

function setup(): TestHarness {
  const h = createTestHarness();
  harnesses.push(h);
  return h;
}

function hashDataDir(dataDir: string): Record<string, string> {
  const hashes: Record<string, string> = {};
  for (const file of fs.readdirSync(dataDir).sort()) {
    const content = fs.readFileSync(path.join(dataDir, file));
    hashes[file] = createHash('sha256').update(content).digest('hex');
  }
  return hashes;
}

afterEach(() => {
  while (harnesses.length > 0) {
    harnesses.pop()?.cleanup();
  }
});

describe('Reset, startup replay, read-only journal hygiene, and fixture immutability (S02-S06)', () => {
  it('restores baseline sessions, clears journal/tasks/feedback/quotas on reset, and supports repeated resets (S02-S03)', async () => {
    const { app, store, journal } = setup();

    // Perform mixed actions including exhausting ST014's 3/month quota
    for (const dt of [
      '2026-12-28T11:00:00+05:30',
      '2026-12-28T13:00:00+05:30',
      '2026-12-28T15:00:00+05:30',
    ]) {
      await request(app)
        .post('/tools/reschedule_session')
        .send({ caller_id: 'P014', role: 'parent', args: { session_id: 'S005', new_datetime: dt } })
        .expect(200);
    }

    await request(app)
      .post('/tools/escalate_to_coach')
      .send({
        caller_id: 'P009',
        role: 'parent',
        args: { student_id: 'ST009', reason: 'check_in', summary: 'Follow up requested.' },
      })
      .expect(200);

    await request(app)
      .post('/tools/log_feedback')
      .send({
        caller_id: 'ST010',
        role: 'teen',
        args: { student_id: 'ST010', text: 'Great mentor session.' },
      })
      .expect(200);

    expect(journal.readAll()).toHaveLength(5);
    expect(store.getState().tasksById.size).toBe(1);
    expect(store.getState().feedbackById.size).toBe(1);

    // Reset once, then reset again
    await request(app).post('/reset').expect(200).expect({ ok: true, data: {} });
    await request(app).post('/reset').expect(200).expect({ ok: true, data: {} });

    expect(journal.readAll()).toEqual([]);
    expect(store.getState().tasksById.size).toBe(0);
    expect(store.getState().feedbackById.size).toBe(0);
    expect(store.getState().actionEvents).toEqual([]);

    // Original S005 time restored and quota restored
    const sessionsRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P014', role: 'parent', args: { student_id: 'ST014', status: 'upcoming' } })
      .expect(200);
    const s005 = (
      sessionsRes.body.data.sessions as Array<{ session_id: string; start: string }>
    ).find((s) => s.session_id === 'S005');
    expect(s005?.start).toBe('2026-12-29T16:30:00+05:30');

    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
      })
      .expect(200);
  });

  it('replays valid committed journal on restart and fails closed on corrupt journal (S04)', async () => {
    const config = loadConfig();
    const { app, journalPath } = setup();

    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
      })
      .expect(200);

    await request(app)
      .post('/tools/escalate_to_coach')
      .send({
        caller_id: 'P009',
        role: 'parent',
        args: { student_id: 'ST009', reason: 'mentor_change', summary: 'Requested change.' },
      })
      .expect(200);

    // Simulate fresh process startup replaying the persisted JSONL journal
    const freshBaseline = loadBaseline(config.dataDir);
    const freshClock = createFixedClock(freshBaseline.meta.now, freshBaseline.meta.timezone);
    const freshStore = createStore(freshBaseline);
    const freshJournal = createJsonlJournal(journalPath);
    freshStore.replayEvents(freshJournal.readAll());

    expect(freshStore.getState().tasksById.size).toBe(1);
    const freshApp = createApp({
      store: freshStore,
      clock: freshClock,
      journal: freshJournal,
      tools: toolRegistry,
    });
    const sessionsRes = await request(freshApp)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P014', role: 'parent', args: { student_id: 'ST014', status: 'upcoming' } })
      .expect(200);
    const s005 = (
      sessionsRes.body.data.sessions as Array<{ session_id: string; start: string }>
    ).find((s) => s.session_id === 'S005');
    expect(s005?.start).toBe('2026-12-28T17:30:00+05:30');

    // Corrupt journal must fail startup closed (no silent partial replay)
    fs.appendFileSync(journalPath, '{"corrupt": true\n', 'utf8');
    expect(() => freshJournal.readAll()).toThrow(/Corrupt JSONL/);
  });

  it('rejects semantically inconsistent journal events without publishing partial replay state', () => {
    const config = loadConfig();
    const baseline = loadBaseline(config.dataDir);
    const { journalPath } = setup();
    const journal = createJsonlJournal(journalPath);

    const validReschedule = {
      event_id: 'EVT-VALID-1',
      tool: 'reschedule_session' as const,
      caller_id: 'P014',
      role: 'parent' as const,
      student_id: 'ST014',
      timestamp: '2026-12-21T10:00:00+05:30',
      payload: {
        session_id: 'S005',
        old_start: '2026-12-29T16:30:00+05:30',
        new_start: '2026-12-28T17:30:00+05:30',
      },
    };

    // 1. Reschedule student_id mismatch with session owner (S005 belongs to ST014, not ST001)
    {
      const store = createStore(baseline);
      expect(() =>
        store.replayEvents([
          {
            ...validReschedule,
            event_id: 'EVT-OWNER-MISMATCH',
            caller_id: 'P001',
            student_id: 'ST001',
          },
        ]),
      ).toThrow(/does not match session S005 owner/);
    }

    // 2. Reschedule old_start mismatch with current replayed session instant
    {
      const store = createStore(baseline);
      expect(() =>
        store.replayEvents([
          validReschedule,
          {
            ...validReschedule,
            event_id: 'EVT-STALE-OLD-START',
            payload: {
              session_id: 'S005',
              old_start: '2026-12-29T16:30:00+05:30', // stale after EVT-VALID-1
              new_start: '2026-12-28T19:00:00+05:30',
            },
          },
        ]),
      ).toThrow(/old_start.*does not match/);
      // Must NOT have published EVT-VALID-1 partially
      expect(store.getState().sessionsById.get('S005')?.start).toBe('2026-12-29T16:30:00+05:30');
      expect(store.getState().actionEvents).toHaveLength(0);
    }

    // 3. Invalid calendar old_start / new_start timestamps rejected by both journal and store
    {
      const badTimestampEvent = {
        ...validReschedule,
        event_id: 'EVT-BAD-TS',
        payload: {
          session_id: 'S005',
          old_start: '2026-12-29T16:30:00+05:30',
          new_start: '2026-02-30T17:30:00+05:30',
        },
      };
      fs.writeFileSync(journalPath, `${JSON.stringify(badTimestampEvent)}\n`, 'utf8');
      expect(() => journal.readAll()).toThrow(/Invalid new_start/);

      const store = createStore(baseline);
      expect(() => store.replayEvents([badTimestampEvent])).toThrow(/invalid new_start/i);
    }

    // 4. Duplicate event_id
    {
      const store = createStore(baseline);
      expect(() =>
        store.replayEvents([
          validReschedule,
          {
            event_id: 'EVT-VALID-1',
            tool: 'log_feedback',
            caller_id: 'ST010',
            role: 'teen',
            student_id: 'ST010',
            timestamp: '2026-12-21T10:00:00+05:30',
            payload: { feedback_id: 'FB-1', text: 'Duplicate event id' },
          },
        ]),
      ).toThrow(/Duplicate or blank journal event_id/);
    }

    // 5. Escalation coach_id not assigned to target student (ST009 is assigned to C02, not C01)
    {
      const store = createStore(baseline);
      expect(() =>
        store.replayEvents([
          {
            event_id: 'EVT-WRONG-COACH',
            tool: 'escalate_to_coach',
            caller_id: 'P009',
            role: 'parent',
            student_id: 'ST009',
            timestamp: '2026-12-21T10:00:00+05:30',
            payload: {
              task_id: 'T-1',
              coach_id: 'C01',
              reason: 'mentor_change',
              summary: 'Wrong coach.',
            },
          },
        ]),
      ).toThrow(/does not match assigned coach C02/);
    }

    // 6. Duplicate task_id and duplicate feedback_id
    {
      const store = createStore(baseline);
      expect(() =>
        store.replayEvents([
          {
            event_id: 'EVT-T1',
            tool: 'escalate_to_coach',
            caller_id: 'P009',
            role: 'parent',
            student_id: 'ST009',
            timestamp: '2026-12-21T10:00:00+05:30',
            payload: { task_id: 'T-DUP', coach_id: 'C02', reason: 'r1', summary: 's1' },
          },
          {
            event_id: 'EVT-T2',
            tool: 'escalate_to_coach',
            caller_id: 'P009',
            role: 'parent',
            student_id: 'ST009',
            timestamp: '2026-12-21T10:00:00+05:30',
            payload: { task_id: 'T-DUP', coach_id: 'C02', reason: 'r2', summary: 's2' },
          },
        ]),
      ).toThrow(/duplicate task_id/i);

      expect(() =>
        store.replayEvents([
          {
            event_id: 'EVT-F1',
            tool: 'log_feedback',
            caller_id: 'ST010',
            role: 'teen',
            student_id: 'ST010',
            timestamp: '2026-12-21T10:00:00+05:30',
            payload: { feedback_id: 'FB-DUP', text: 'first' },
          },
          {
            event_id: 'EVT-F2',
            tool: 'log_feedback',
            caller_id: 'ST010',
            role: 'teen',
            student_id: 'ST010',
            timestamp: '2026-12-21T10:00:00+05:30',
            payload: { feedback_id: 'FB-DUP', text: 'second' },
          },
        ]),
      ).toThrow(/duplicate feedback_id/i);
    }

    // 7. Unauthorized caller in journal rejected
    {
      const store = createStore(baseline);
      expect(() =>
        store.replayEvents([
          {
            ...validReschedule,
            event_id: 'EVT-UNAUTH',
            caller_id: 'P001',
          },
        ]),
      ).toThrow(/unauthorized caller/i);
    }
  });

  it('never appends to journal on read calls or denied actions, and leaves original fixtures byte-identical (S05-S06)', async () => {
    const config = loadConfig();
    const hashesBefore = hashDataDir(config.dataDir);
    const { app, journal } = setup();

    await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'P001', role: 'parent', args: {} })
      .expect(200);
    await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'ST001', role: 'teen', args: { student_id: 'ST001' } })
      .expect(200);
    await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'ST001', role: 'teen', args: { student_id: 'ST001', status: 'upcoming' } })
      .expect(200);
    await request(app)
      .post('/tools/get_progress')
      .send({ caller_id: 'P012', role: 'parent', args: { student_id: 'ST012' } })
      .expect(200);
    await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'ST004', role: 'teen', args: { query: 'how long is a mentor session' } })
      .expect(200);
    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
      })
      .expect(403);

    expect(journal.readAll()).toEqual([]);

    // Now run a write and reset, then confirm data/ files are untouched
    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
      })
      .expect(200);
    await request(app).post('/reset').expect(200);

    expect(hashDataDir(config.dataDir)).toEqual(hashesBefore);
  });
});
