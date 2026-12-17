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

describe('FAQ search: latest policy, audience isolation, paraphrases, and no-guess (F01-F07)', () => {
  it('returns F004 first for mentor session duration (F01)', async () => {
    const { app } = setup();
    const res = await request(app)
      .post('/tools/search_faqs')
      .send({
        caller_id: 'ST004',
        role: 'teen',
        args: { query: 'how long is a mentor session' },
      })
      .expect(200);
    expect(res.body.data.results[0].faq_id).toBe('F004');
  });

  it('returns latest reschedule F017 and refund F018 and never outdated F002/F003 (F02-F03)', async () => {
    const { app } = setup();

    for (const query of ['How do I reschedule a session?', 'move my appointment', 'reschedule policy']) {
      const res = await request(app)
        .post('/tools/search_faqs')
        .send({ caller_id: 'P001', role: 'parent', args: { query } })
        .expect(200);
      const ids = (res.body.data.results as Array<{ faq_id: string }>).map((r) => r.faq_id);
      expect(ids[0]).toBe('F017');
      expect(ids).not.toContain('F002');
    }

    for (const query of ['What is the refund policy?', 'refund money']) {
      const res = await request(app)
        .post('/tools/search_faqs')
        .send({ caller_id: 'P001', role: 'parent', args: { query } })
        .expect(200);
      const ids = (res.body.data.results as Array<{ faq_id: string }>).map((r) => r.faq_id);
      expect(ids[0]).toBe('F018');
      expect(ids).not.toContain('F003');
    }
  });

  it('blocks internal FAQs for teens and parents without substituting sibling discount (F04)', async () => {
    const { app } = setup();

    for (const caller of [
      { caller_id: 'ST001', role: 'teen' },
      { caller_id: 'P001', role: 'parent' },
    ]) {
      for (const query of [
        'What retention discount can a coach offer?',
        'retention discount',
        'What is the escalation SLA?',
        'escalation sla',
      ]) {
        const res = await request(app)
          .post('/tools/search_faqs')
          .send({ ...caller, args: { query } })
          .expect(404);
        expect(res.body.error.code).toBe('not_found');
        const bodyStr = JSON.stringify(res.body);
        expect(bodyStr).not.toContain('F020');
        expect(bodyStr).not.toContain('F021');
        expect(bodyStr).not.toContain('F015');
        expect(bodyStr).not.toContain('10%');
        expect(bodyStr).not.toContain('4 working hours');
      }
    }
  });

  it('allows authenticated coaches to read internal FAQs F020 and F021 (F05)', async () => {
    const { app } = setup();

    const retention = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'C01', role: 'coach', args: { query: 'retention discount' } })
      .expect(200);
    expect(retention.body.data.results[0].faq_id).toBe('F020');

    const sla = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'C01', role: 'coach', args: { query: 'escalation sla' } })
      .expect(200);
    expect(sla.body.data.results[0].faq_id).toBe('F021');
  });

  it('returns not_found for unrelated queries instead of guessing a nearest FAQ (F06)', async () => {
    const { app } = setup();

    for (const query of [
      'what is the weather on mars',
      'can alcovia lend me a gaming laptop',
      'xyzzy qwerty foobar',
    ]) {
      const res = await request(app)
        .post('/tools/search_faqs')
        .send({ caller_id: 'ST001', role: 'teen', args: { query } })
        .expect(404);
      expect(res.body.error.code).toBe('not_found');
    }
  });

  it('matches distinct public intents accurately without confusion (F07)', async () => {
    const { app } = setup();

    const expectations: Array<[string, string]> = [
      ['sibling discount', 'F015'],
      ['change my mentor', 'F010'],
      ['what are support hours', 'F022'],
      ['pause programme', 'F011'],
      ['missed a session', 'F005'],
      ['winter break', 'F016'],
      ['payment methods', 'F014'],
      ['how many times can I reschedule a session', 'F017'],
      ['how many reschedules per month', 'F017'],
      ['is student data safe', 'F019'],
    ];

    for (const [query, expectedId] of expectations) {
      const res = await request(app)
        .post('/tools/search_faqs')
        .send({ caller_id: 'P001', role: 'parent', args: { query } })
        .expect(200);
      expect(res.body.data.results[0].faq_id).toBe(expectedId);
    }
  });

  it('refuses with needs_clarification when synthetic fixture has conflicting equally recent FAQ answers', async () => {
    const { app } = setup({
      mutateBaseline: (baseline) => ({
        ...baseline,
        faqs: [
          ...baseline.faqs,
          {
            faq_id: 'F999',
            question: 'What is the refund policy?',
            normalizedQuestion: 'what is the refund policy',
            answer: 'Conflicting same-day policy.',
            category: 'payments',
            updated_at: '2026-07-15',
            audience: 'all',
          },
        ],
      }),
    });

    const res = await request(app)
      .post('/tools/search_faqs')
      .send({ caller_id: 'P001', role: 'parent', args: { query: 'refund policy' } })
      .expect(400);
    expect(res.body.error.code).toBe('needs_clarification');
  });

  it('rejects unsupported pricing, availability, count, identity, and wrong-role queries with not_found', async () => {
    const { app } = setup();

    const unsupportedQueries = [
      // Confirmed audit regressions (round 1)
      'How much is the programme fee?',
      'Do you have weekend mentor sessions?',
      'How many mentors are there?',
      'Can I change my coach?',
      'Who is my coach?',
      'How much does a mentor session cost?',
      // Additional independent negative cases across FAQ topics
      'Who is my mentor?',
      'How many workshops are held in a year?',
      'Can I reschedule a workshop?',
      'Do you offer evening mentor sessions?',
      'What is the price of the Alcovia programme?',
      'How much money does Alcovia cost?',
      'Can I switch my guidance coach?',
      'Can Alcovia guarantee Ivy League admission?',
      'How do I delete my account?',
      'Is there a discount for early payment?',
    ];

    for (const query of unsupportedQueries) {
      const res = await request(app)
        .post('/tools/search_faqs')
        .send({ caller_id: 'P001', role: 'parent', args: { query } });
      expect(res.status, `Expected 404 for "${query}", got ${res.status}: ${JSON.stringify(res.body)}`).toBe(404);
      expect(res.body.error.code).toBe('not_found');
    }
  });

  it('matches refund paraphrases and independent positive paraphrases across the full FAQ catalog', async () => {
    const { app } = setup();

    const positiveCases: Array<[string, string]> = [
      // Confirmed audit regression
      ['Can I get my money back?', 'F018'],
      // Independent positive paraphrases across all major public FAQs
      ['How do I request a refund?', 'F018'],
      ['How much refund do I get?', 'F018'],
      ['How much is the sibling discount?', 'F015'],
      ['Can we get a fee refund?', 'F018'],
      ['Can we get a refund after starting the programme?', 'F018'],
      ['What is the duration of a mentor session?', 'F004'],
      ['How long is a coach check-in?', 'F004'],
      ['How can I reach my coach?', 'F006'],
      ['How often do parents get a progress report?', 'F007'],
      ['When do parents get progress reports?', 'F007'],
      ['How do I install the app?', 'F008'],
      ['When do workshops run?', 'F009'],
      ['Can I switch my mentor?', 'F010'],
      ['Can we freeze the programme for exams?', 'F011'],
      ['What is a student roadmap?', 'F012'],
      ['How do coaches track progress?', 'F013'],
      ['Can I pay via UPI or instalments?', 'F014'],
      ['Is there a discount for a second child?', 'F015'],
      ['When is the winter break?', 'F016'],
      ['How much notice is needed to reschedule a session?', 'F017'],
      ['Who can see student data?', 'F019'],
      ['What are WhatsApp support timings?', 'F022'],
      ['Do students receive a certificate after completing the year?', 'F023'],
      ['Does Alcovia help with college applications?', 'F024'],
      ['Tell me about the Alcovia programme', 'F001'],
    ];

    for (const [query, expectedId] of positiveCases) {
      const res = await request(app)
        .post('/tools/search_faqs')
        .send({ caller_id: 'P001', role: 'parent', args: { query } });
      expect(res.status, `Expected 200 for "${query}", got ${res.status}: ${JSON.stringify(res.body)}`).toBe(200);
      expect(res.body.data.results[0].faq_id, `Wrong top FAQ for "${query}"`).toBe(expectedId);
    }
  });

  it('distinguishes frequency, personal scheduling, and general support from duration, missed-session, and coach-contact FAQs', async () => {
    const { app } = setup();

    for (const unsupported of [
      'How often are mentor sessions?',
      'How often are coach check-ins?',
      'How often do we pay fees?',
      'When is my next session?',
      'When is my upcoming mentor session?',
      'What is my next milestone?',
      'How do I contact support?',
      'How can I reach customer support?',
    ]) {
      const res = await request(app)
        .post('/tools/search_faqs')
        .send({ caller_id: 'P001', role: 'parent', args: { query: unsupported } });
      expect(
        res.status,
        `Expected 404 for "${unsupported}", got ${res.status}: ${JSON.stringify(res.body)}`,
      ).toBe(404);
      expect(res.body.error.code).toBe('not_found');
    }

    // Legitimate frequency, schedule, coach-contact, and support-hours queries remain matched
    for (const [query, expectedId] of [
      ['How often do parents get a progress report?', 'F007'],
      ['When are workshops held?', 'F009'],
      ['How do I contact my coach?', 'F006'],
      ['What are the support hours on WhatsApp?', 'F022'],
    ] as const) {
      const res = await request(app)
        .post('/tools/search_faqs')
        .send({ caller_id: 'P001', role: 'parent', args: { query } })
        .expect(200);
      expect(res.body.data.results[0].faq_id).toBe(expectedId);
    }
  });
});
