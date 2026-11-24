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
