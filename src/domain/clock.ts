export interface ParsedInstant {
  raw: string;
  epochMs: number;
}

export interface Clock {
  readonly nowIso: string;
  readonly nowMs: number;
  readonly timezone: string;
  readonly localDate: string;
  readonly localMonth: string;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DMY_DATE_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const INSTANT_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/;

function isValidGregorianDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function parseIsoDate(input: string): string | null {
  const match = ISO_DATE_RE.exec(input);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidGregorianDate(year, month, day)) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

export function parseFixtureDate(input: string): string | null {
  const trimmed = input.trim();
  const iso = parseIsoDate(trimmed);
  if (iso) return iso;

  const dmy = DMY_DATE_RE.exec(trimmed);
  if (!dmy) return null;
  const day = Number(dmy[1]);
  const month = Number(dmy[2]);
  const year = Number(dmy[3]);
  if (!isValidGregorianDate(year, month, day)) return null;
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function parseInstant(input: string): ParsedInstant | null {
  const match = INSTANT_RE.exec(input);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const msStr = match[7] ?? '';
  const ms = msStr ? Number(msStr.padEnd(3, '0')) : 0;

  if (!isValidGregorianDate(year, month, day)) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;

  let offsetMinutes = 0;
  if (match[8] !== 'Z') {
    const sign = match[9] === '+' ? 1 : -1;
    const offH = Number(match[10]);
    const offM = Number(match[11]);
    if (offH > 14 || offM > 59 || (offH === 14 && offM > 0)) return null;
    offsetMinutes = sign * (offH * 60 + offM);
  }

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const epochMs = utcMs - offsetMinutes * 60_000;
  return { raw: input, epochMs };
}

export function getLocalDateParts(
  epochMs: number,
  timezone: string,
): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(epochMs));

  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  const day = Number(parts.find((p) => p.type === 'day')?.value);
  return { year, month, day };
}

export function formatLocalDate(epochMs: number, timezone: string): string {
  const { year, month, day } = getLocalDateParts(epochMs, timezone);
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function formatLocalMonth(epochMs: number, timezone: string): string {
  const { year, month } = getLocalDateParts(epochMs, timezone);
  return `${year}-${pad2(month)}`;
}

export function createFixedClock(nowIso: string, timezone: string): Clock {
  const parsed = parseInstant(nowIso);
  if (!parsed) {
    throw new Error(`Invalid meta.now timestamp: ${nowIso}`);
  }

  // Validate timezone eagerly at startup.
  new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date(parsed.epochMs));

  return Object.freeze({
    nowIso: parsed.raw,
    nowMs: parsed.epochMs,
    timezone,
    localDate: formatLocalDate(parsed.epochMs, timezone),
    localMonth: formatLocalMonth(parsed.epochMs, timezone),
  });
}
