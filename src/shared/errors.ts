export class DomainError extends Error {
  constructor(
    message: string,
    readonly code: string = 'domain_error',
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class NotFoundError extends DomainError {
  constructor(what: string) {
    super(`${what} not found`, 'not_found');
  }
}

export class ForbiddenError extends DomainError {
  constructor(message = 'Access denied') {
    super(message, 'forbidden');
  }
}

export class UnauthorizedError extends DomainError {
  constructor(message = 'Unauthorized') {
    super(message, 'unauthorized');
  }
}

export class TooManyRequestsError extends DomainError {
  constructor(message = 'Too many requests') {
    super(message, 'rate_limited');
  }
}
