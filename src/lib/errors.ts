export type ErrorCode =
  | 'VALIDATION'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'SEPARATION_OF_DUTIES'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RULE'
  | 'TALLY_MISMATCH'
  | 'OVER_LIMIT_REASON_REQUIRED'
  | 'HE_TWO_ITEMS'
  | 'OTHER_REQUIRED'
  | 'NO_ACTIVE_ARRANGEMENT'
  | 'ITEM_UNAVAILABLE'
  | 'AGREEMENT_OVERLAP'
  | 'RATE_LIMIT'
  | 'INTERNAL';

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly httpStatus: number;
  public readonly field?: string;
  public readonly details?: unknown;

  constructor(code: ErrorCode, message: string, httpStatus = 400, field?: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.field = field;
    this.details = details;
  }
}
