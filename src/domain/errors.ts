import type { ErrorCode, ToolResult } from './types';

export class DomainError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}

export function errorHttpStatus(code: ErrorCode): number {
  switch (code) {
    case 'forbidden':
      return 403;
    case 'not_found':
      return 404;
    case 'invalid_request':
    case 'needs_clarification':
      return 400;
  }
}

export function errorEnvelope(code: ErrorCode, message: string): ToolResult<never> {
  return { ok: false, error: { code, message } };
}
