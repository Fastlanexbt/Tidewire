/** Domain errors. Route handlers map `code` and `status` to problem+json (API_SPECIFICATION.md §1). */
export class DomainError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number = 400,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class InvalidTransitionError extends DomainError {
  constructor(
    message: string,
    readonly detail?: Record<string, unknown>,
  ) {
    super('invalid_transition', message, 409);
  }
}

/** 401: no valid session. The message never says whether an account exists. */
export class UnauthenticatedError extends DomainError {
  constructor(message = 'Sign in to continue') {
    super('unauthenticated', message, 401);
  }
}

/** 403: the signed-in user has not verified their email yet (required before payments or invoices). */
export class EmailNotVerifiedError extends DomainError {
  constructor() {
    super('email_not_verified', 'Verify your email address to continue', 403);
  }
}

/** 409: the request is fine but conflicts with existing data (a taken handle, a duplicate wallet). */
export class ConflictError extends DomainError {
  constructor(message: string) {
    super('conflict', message, 409);
  }
}

/** 429: too many requests; `retryAfterSeconds` becomes the Retry-After header. */
export class RateLimitedError extends DomainError {
  constructor(
    readonly retryAfterSeconds: number,
    message = 'Too many requests. Try again shortly.',
  ) {
    super('rate_limited', message, 429);
  }
}

/**
 * 401: a signing request (wallet login or wallet linking) is invalid, expired or was already used. One message
 * for every reason, so a replay probe learns nothing about which check failed.
 */
export class InvalidChallengeError extends DomainError {
  constructor() {
    super(
      'invalid_challenge',
      'This signing request is invalid, expired or already used. Start again.',
      401,
    );
  }
}

export class ForbiddenError extends DomainError {
  constructor(message = 'You do not have permission to do this') {
    super('forbidden', message, 403);
  }
}

export class NotFoundError extends DomainError {
  constructor(message = 'Not found') {
    super('not_found', message, 404);
  }
}

export class ValidationError extends DomainError {
  constructor(message: string) {
    super('validation_failed', message, 422);
  }
}

export class UnbalancedLedgerError extends DomainError {
  constructor(debits: bigint, credits: bigint) {
    super(
      'unbalanced_ledger',
      `Ledger transaction is unbalanced: debits ${debits} vs credits ${credits}`,
      500,
    );
  }
}

export class IdempotencyKeyReusedError extends DomainError {
  constructor() {
    super(
      'idempotency_key_reused',
      'This Idempotency-Key was already used with a different request',
      422,
    );
  }
}

export class RequestInProgressError extends DomainError {
  constructor() {
    super(
      'request_in_progress',
      'A request with this Idempotency-Key is still being processed',
      409,
    );
  }
}
