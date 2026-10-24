// src/domain/errors.ts
export abstract class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends DomainError {
  constructor(public readonly problems: string[]) {
    super(problems.join('; '));
  }
}

export class NotFoundError extends DomainError {}

export class ConflictError extends DomainError {}
