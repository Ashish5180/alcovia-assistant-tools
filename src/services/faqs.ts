import { canAccessFaqAudience } from '../domain/authorization';
import { DomainError } from '../domain/errors';
import { projectFaq } from '../domain/projectors';
import type { FaqDTO, FaqRecord, ToolContext } from '../domain/types';
import { normalizeQuestionKey } from '../utils/normalize';

export interface SearchFaqsArgs {
  query: string;
}

// Multi-word domain and question-intent phrases normalized before token splitting.
const PHRASE_REPLACEMENTS: ReadonlyArray<[RegExp, string]> = [
  [/\bhow\s+long\b/g, 'duration'],
  [/\bhow\s+often\b/g, 'frequency'],
  [/\bhow\s+much\s+notice\b/g, 'notice'],
  [/\bhow\s+many\s+(?:times|sessions|reschedules)\b/g, 'reschedule'],
  [/\bhow\s+much\b/g, 'cost'],
  [/\bhow\s+many\b/g, 'count'],
  [/\bwho\s+(?:is|are)\b/g, 'identity'],
  [/\bwhen\s+(?:is|are)\s+(?:my|our)\b/g, 'personal_schedule'],
  [/\b(?:my|our)\s+(?:next|upcoming|last|previous)\b/g, 'personal_schedule'],
  [/\b(?:get\s+(?:my|our|a)\s+)?money\s+back\b/g, 'refund'],
  [/\brefund\s+money\b/g, 'refund'],
  [/\bfee\s+refund\b/g, 'refund'],
  [/\bsecond\s+child\b/g, 'sibling'],
  [/\bcheck\s+ins?\b/g, 'checkin'],
  [/\bone\s+on\s+one\b/g, '1on1'],
  [/\bguidance\s+coach\b/g, 'coach'],
];

const STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'to',
  'of',
  'in',
  'on',
  'at',
  'for',
  'with',
  'by',
  'do',
  'does',
  'did',
  'can',
  'could',
  'would',
  'should',
  'will',
  'may',
  'might',
  'i',
  'my',
  'me',
  'we',
  'our',
  'us',
  'you',
  'your',
  'he',
  'she',
  'his',
  'her',
  'it',
  'its',
  'they',
  'them',
  'their',
  'there',
  'this',
  'that',
  'these',
  'those',
  'what',
  'when',
  'where',
  'how',
  'who',
  'which',
  'why',
  'if',
  'about',
  'any',
  'some',
  'from',
  'as',
  'or',
  'and',
  'but',
  'so',
  'am',
  'get',
  'got',
  'have',
  'has',
  'had',
  'make',
  'take',
  'happen',
  'happens',
  'tell',
  'know',
  'please',
  'want',
  'need',
  'needed',
  'ask',
  'asking',
  'request',
  'requesting',
  'policy',
  'policies',
  'rule',
  'rules',
  'info',
  'information',
  'detail',
  'details',
  'per',
  'via',
  'during',
  'between',
  'within',
  'into',
  'out',
  'up',
  'down',
  'more',
  'most',
  'very',
  'just',
  'also',
  'only',
  'allowed',
  'allow',
  'possible',
  'available',
  'give',
  'given',
  'use',
  'using',
  'used',
  'still',
  'way',
  'ways',
  'after',
]);

// Explicit, small domain canonicalization map for deterministic paraphrase support.
const CANONICAL_TOKEN: Record<string, string> = {
  // Sessions & rescheduling
  sessions: 'session',
  appointment: 'session',
  appointments: 'session',
  meeting: 'session',
  meetings: 'session',
  call: 'session',
  calls: 'session',
  slot: 'session',
  slots: 'session',
  rescheduled: 'reschedule',
  rescheduling: 'reschedule',
  reschedules: 'reschedule',
  move: 'reschedule',
  moving: 'reschedule',
  shift: 'reschedule',
  postpone: 'reschedule',
  rebook: 'reschedule',
  // Duration
  length: 'duration',
  long: 'duration',
  minutes: 'minute',
  mins: 'minute',
  // Pricing
  price: 'cost',
  pricing: 'cost',
  costs: 'cost',
  fees: 'fee',
  // Missed session
  missed: 'miss',
  misses: 'miss',
  missing: 'miss',
  skip: 'miss',
  skipped: 'miss',
  absent: 'miss',
  // Mentor change
  mentors: 'mentor',
  switch: 'change',
  replace: 'change',
  swap: 'change',
  changing: 'change',
  // Coach & contact & support
  coaches: 'coach',
  reach: 'contact',
  message: 'contact',
  talk: 'contact',
  hours: 'hour',
  timing: 'hour',
  timings: 'hour',
  // Refund & payments & discounts
  refunds: 'refund',
  reimburse: 'refund',
  reimbursement: 'refund',
  payments: 'payment',
  pay: 'payment',
  paying: 'payment',
  methods: 'method',
  instalments: 'instalment',
  installment: 'instalment',
  installments: 'instalment',
  cards: 'card',
  discounts: 'discount',
  siblings: 'sibling',
  brother: 'sibling',
  sister: 'sibling',
  // Pause & programme
  program: 'programme',
  programs: 'programme',
  programmes: 'programme',
  paused: 'pause',
  pausing: 'pause',
  pauses: 'pause',
  freeze: 'pause',
  suspend: 'pause',
  hold: 'pause',
  exams: 'exam',
  // Progress & roadmap & workshops
  reports: 'report',
  tracked: 'track',
  tracking: 'track',
  tracks: 'track',
  roadmaps: 'roadmap',
  milestones: 'milestone',
  goals: 'goal',
  workshops: 'workshop',
  // Winter break
  holiday: 'break',
  holidays: 'break',
  vacation: 'break',
  vacations: 'break',
  // Privacy
  protected: 'protect',
  protection: 'protect',
  protecting: 'protect',
  privacy: 'protect',
  private: 'protect',
  safe: 'protect',
  safety: 'protect',
  secure: 'protect',
  security: 'protect',
  see: 'visible',
  view: 'visible',
  // App / certificate / university
  install: 'download',
  certificates: 'certificate',
  completing: 'complete',
  completed: 'complete',
  applications: 'application',
  college: 'university',
  colleges: 'university',
  admissions: 'application',
  // Internal / SLA
  escalations: 'escalation',
  escalate: 'escalation',
  offered: 'offer',
  offering: 'offer',
  // People & units
  students: 'student',
  parents: 'parent',
  days: 'day',
  weeks: 'week',
  months: 'month',
  years: 'year',
};

// Specific domain qualifiers that must not be silently ignored when unmatched.
const REQUIRED_QUALIFIER_TOKENS = new Set([
  'weekend',
  'weekday',
  'evening',
  'morning',
  'night',
  'saturday',
  'sunday',
  'retention',
  'early',
  'delete',
  'account',
  'cancel',
  'guarantee',
  'scholarship',
  'trial',
  'free',
  'discount',
  'workshop',
  'mentor',
  'coach',
  'support',
  'refund',
]);

function preprocessPhrases(text: string): string {
  let result = normalizeQuestionKey(text);
  for (const [pattern, replacement] of PHRASE_REPLACEMENTS) {
    result = result.replace(pattern, replacement);
  }
  return result.replace(/\s+/g, ' ').trim();
}

function tokenize(text: string): string[] {
  const cleaned = preprocessPhrases(text);
  if (!cleaned) return [];
  const out: string[] = [];
  for (const raw of cleaned.split(' ')) {
    if (!raw || STOPWORDS.has(raw)) continue;
    const mapped = CANONICAL_TOKEN[raw] ?? raw;
    if (!STOPWORDS.has(mapped)) {
      out.push(mapped);
    }
  }
  return Array.from(new Set(out));
}

interface DeduplicatedFaq {
  faq: FaqRecord;
  ambiguous: boolean;
}

function selectLatestPerQuestion(faqs: readonly FaqRecord[]): DeduplicatedFaq[] {
  const byQuestion = new Map<string, FaqRecord[]>();
  for (const faq of faqs) {
    const group = byQuestion.get(faq.normalizedQuestion) ?? [];
    group.push(faq);
    byQuestion.set(faq.normalizedQuestion, group);
  }

  const latest: DeduplicatedFaq[] = [];
  for (const group of byQuestion.values()) {
    group.sort(
      (a, b) =>
        b.updated_at.localeCompare(a.updated_at) || a.faq_id.localeCompare(b.faq_id),
    );
    const newest = group[0]!;
    const sameDateDifferentAnswer = group.some(
      (other) =>
        other.updated_at === newest.updated_at &&
        other.answer.trim() !== newest.answer.trim(),
    );
    latest.push({ faq: newest, ambiguous: sameDateDifferentAnswer });
  }

  return latest;
}

function isIntentCompatible(
  querySet: ReadonlySet<string>,
  questionTokens: ReadonlySet<string>,
  allFaqTokens: ReadonlySet<string>,
): boolean {
  // Personal identity ("who is my coach?"), open counts ("how many mentors?"),
  // frequency ("how often are mentor sessions?"), and personal schedule lookups
  // ("when is my next session?") require matching question intent rather than fallback matches.
  if (querySet.has('identity') && !questionTokens.has('identity')) {
    return false;
  }
  if (querySet.has('count') && !questionTokens.has('count')) {
    return false;
  }
  if (querySet.has('frequency') && !questionTokens.has('frequency')) {
    return false;
  }
  if (querySet.has('personal_schedule') && !questionTokens.has('personal_schedule')) {
    return false;
  }

  // Pricing/fee queries ("how much is the programme fee?", "how much does a mentor session cost?")
  // must not match duration, sibling discount, or general programme descriptions unless the user
  // explicitly asks about a discount or refund.
  const asksPrice = querySet.has('cost') || querySet.has('fee');
  const asksDiscountOrRefund = querySet.has('discount') || querySet.has('refund');
  if (asksPrice && !asksDiscountOrRefund && !questionTokens.has('cost') && !questionTokens.has('fee')) {
    return false;
  }

  // Keep coach and mentor subjects distinct unless the FAQ explicitly covers a coach check-in.
  const queryHasCoachOnly = querySet.has('coach') && !querySet.has('mentor');
  const faqQuestionIsMentorOnly = questionTokens.has('mentor') && !questionTokens.has('coach');
  if (queryHasCoachOnly && faqQuestionIsMentorOnly) {
    const isCoachCheckinQuery = querySet.has('checkin') && allFaqTokens.has('checkin');
    if (!isCoachCheckinQuery) return false;
  }

  const queryHasMentorOnly = querySet.has('mentor') && !querySet.has('coach');
  const faqQuestionIsCoachOnly = questionTokens.has('coach') && !questionTokens.has('mentor');
  if (queryHasMentorOnly && faqQuestionIsCoachOnly) {
    return false;
  }

  // Reject candidates that drop a specific discriminating qualifier present in the query.
  for (const token of querySet) {
    if (REQUIRED_QUALIFIER_TOKENS.has(token) && !allFaqTokens.has(token)) {
      return false;
    }
  }

  return true;
}

export function searchFaqs(
  args: SearchFaqsArgs,
  ctx: ToolContext,
): { results: FaqDTO[] } {
  const state = ctx.store.getState();

  // Audience filter MUST run before deduplication and ranking.
  const visibleFaqs = state.faqs.filter((faq) =>
    canAccessFaqAudience(ctx.principal, faq.audience),
  );
  const candidates = selectLatestPerQuestion(visibleFaqs);
  const normalizedQuery = normalizeQuestionKey(args.query);

  // 1. Exact normalized question match.
  const exact = candidates.find((c) => c.faq.normalizedQuestion === normalizedQuery);
  if (exact) {
    if (exact.ambiguous) {
      throw new DomainError(
        'needs_clarification',
        'Conflicting equally recent FAQ entries exist for this topic.',
      );
    }
    return { results: [projectFaq(exact.faq)] };
  }

  // 2. Deterministic intent-compatible, question-grounded ranking.
  const queryTokens = tokenize(args.query);
  if (queryTokens.length === 0) {
    throw new DomainError('not_found', 'No matching FAQ was found for this query.');
  }
  const querySet = new Set(queryTokens);
  // When asking "how much" specifically about a discount or refund, treat "cost" as a quantity
  // qualifier satisfied by the discount/refund topic rather than requiring a literal "cost" word.
  const effectiveTokens =
    querySet.has('cost') && (querySet.has('discount') || querySet.has('refund'))
      ? queryTokens.filter((t) => t !== 'cost')
      : queryTokens;

  interface ScoredCandidate {
    entry: DeduplicatedFaq;
    score: number;
  }

  const scored: ScoredCandidate[] = [];

  for (const entry of candidates) {
    const questionTokens = new Set(tokenize(entry.faq.question));
    const answerTokens = new Set(tokenize(entry.faq.answer));
    const allFaqTokens = new Set([...questionTokens, ...answerTokens]);

    if (!isIntentCompatible(querySet, questionTokens, allFaqTokens)) {
      continue;
    }

    let questionHits = 0;
    let supportHits = 0;
    for (const token of effectiveTokens) {
      if (questionTokens.has(token)) {
        questionHits++;
      } else if (answerTokens.has(token)) {
        supportHits++;
      }
    }

    // Require direct question grounding so incidental answer words cannot fabricate a match.
    if (questionHits === 0) continue;

    const totalHits = questionHits + supportHits;
    const coverage = totalHits / effectiveTokens.length;
    const questionCoverage = questionHits / effectiveTokens.length;

    if (coverage < 0.65) continue;

    const questionPrecision =
      questionTokens.size > 0 ? questionHits / questionTokens.size : 0;
    const score =
      questionHits * 3.0 +
      supportHits * 1.0 +
      coverage * 2.5 +
      questionCoverage * 1.5 +
      questionPrecision;

    scored.push({ entry, score });
  }

  if (scored.length === 0) {
    throw new DomainError('not_found', 'No matching FAQ was found for this query.');
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.entry.faq.updated_at.localeCompare(a.entry.faq.updated_at) ||
      a.entry.faq.faq_id.localeCompare(b.entry.faq.faq_id),
  );

  const top = scored[0]!;
  if (top.entry.ambiguous) {
    throw new DomainError(
      'needs_clarification',
      'Conflicting equally recent FAQ entries exist for this topic.',
    );
  }

  const results = scored
    .filter((item) => !item.entry.ambiguous && item.score >= top.score * 0.6)
    .slice(0, 3)
    .map((item) => projectFaq(item.entry.faq));

  return { results };
}
