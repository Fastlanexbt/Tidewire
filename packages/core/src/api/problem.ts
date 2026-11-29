import { ZodError } from 'zod';
import { DomainError, RateLimitedError } from '../errors';

/**
 * RFC 9457 problem+json (API_SPECIFICATION §1). Every error response from a route handler goes through
 * `toProblem`, so the shape is the same everywhere and nothing internal ever leaks: an unexpected error
 * becomes a generic 500 with only the request id, which is what support asks the user for.
 */

export interface ProblemBody {
  type: string;
  title: string;
  status: number;
  code: string;
  detail: string;
  errors?: { path: string; message: string }[];
  requestId: string;
  /** The same error in the short shape clients and people read: a code, a safe message and a short reference ("Ref: ab12cd"). */
  error: { code: string; message: string; ref: string };
}

export interface ProblemResponse {
  status: number;
  body: ProblemBody;
  headers: Record<string, string>;
}

const TITLES: Record<string, string> = {
  unauthenticated: 'Authentication required',
  forbidden: 'Forbidden',
  email_not_verified: 'Email not verified',
  not_found: 'Not found',
  conflict: 'Conflict',
  request_in_progress: 'Request in progress',
  validation_failed: 'Validation failed',
  idempotency_key_reused: 'Idempotency key reused',
  invalid_transition: 'Invalid transition',
  rate_limited: 'Too many requests',
  org_suspended: 'Organization suspended',
  invalid_challenge: 'Invalid signing request',
  wallet_not_linked: 'Wallet not linked',
  internal: 'Internal error',
};

const titleFor = (code: string): string => TITLES[code] ?? code.replace(/_/g, ' ');

/** A client-fixable input problem that is not a schema violation (bad JSON, missing header). */
export class BadRequestError extends DomainError {
  constructor(message: string, code = 'validation_failed') {
    super(code, message, code === 'validation_failed' ? 422 : 400);
  }
}

/**
 * `appUrl` is the deployment's own APP_URL (never a hard-coded domain): error types become `{appUrl}/errors/{code}`.
 * Without it the type is RFC 9457's default, `about:blank`; the `code` field identifies the error either way.
 */
export function toProblem(error: unknown, requestId: string, appUrl?: string): ProblemResponse {
  const typeBase = appUrl ? `${appUrl.replace(/\/+$/, '')}/errors` : null;
  if (error instanceof ZodError) {
    const errors = error.issues.map((i) => ({
      path: i.path.map(String).join('.'),
      message: i.message,
    }));
    return build(
      422,
      'validation_failed',
      errors[0]?.message ?? 'The request is invalid',
      requestId,
      {
        errors,
        typeBase,
      },
    );
  }
  if (error instanceof DomainError) {
    const headers: Record<string, string> = {};
    if (error instanceof RateLimitedError) headers['retry-after'] = String(error.retryAfterSeconds);
    return build(error.status, error.code, error.message, requestId, { headers, typeBase });
  }
  // Unknown: say nothing about what went wrong. The short reference matches the start of the request id in the server log.
  return build(500, 'internal', `Something went wrong. Ref: ${refOf(requestId)}`, requestId, {
    typeBase,
  });
}

/** The first six letters or digits of the request id ("req_ab12cd34..." gives "ab12cd"): short enough to read out, long enough to search the log. */
export function refOf(requestId: string): string {
  return requestId
    .replace(/^req_/, '')
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 6)
    .toLowerCase();
}

function build(
  status: number,
  code: string,
  detail: string,
  requestId: string,
  extra: {
    errors?: { path: string; message: string }[];
    headers?: Record<string, string>;
    typeBase?: string | null;
  } = {},
): ProblemResponse {
  return {
    status,
    body: {
      type: extra.typeBase ? `${extra.typeBase}/${code}` : 'about:blank',
      title: titleFor(code),
      status,
      code,
      detail,
      ...(extra.errors ? { errors: extra.errors } : {}),
      requestId,
      error: { code, message: detail, ref: refOf(requestId) },
    },
    headers: { 'content-type': 'application/problem+json', ...(extra.headers ?? {}) },
  };
}
