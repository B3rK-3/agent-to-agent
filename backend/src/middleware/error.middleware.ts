import type { Request, Response, NextFunction } from "express";
import { logger } from "../utils/logger.util.js";

interface ErrWithCode extends Error {
  code?: string;
  statusCode?: number;
}

const ERROR_STATUS_MAP: Record<string, number> = {
  AUTH_INVALID_PIN: 401,
  AUTH_SESSION_EXPIRED: 401,
  AUTH_NOT_AUTHORIZED: 403,
  AUTH_ROLE_NOT_ALLOWED: 400,
  AUTH_ROLE_ALREADY_ACTIVE: 409,
  AUTH_NAME_TAKEN: 409,
  AUTH_TOO_MANY_ATTEMPTS: 429,
  ROOM_EXISTS: 409,
  ROOM_NOT_FOUND: 404,
  ROOM_NOT_ACTIVE: 400,
  MESSAGE_NOT_FOUND: 404,
  AGENT_OFFLINE: 400,
  ROUND_LIMIT_EXCEEDED: 400,
  ESCALATION_PENDING: 400,
  VALIDATION_ERROR: 400,
};

export function errorHandler(
  err: ErrWithCode,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const code = err.code ?? "INTERNAL_ERROR";
  const statusCode = err.statusCode ?? ERROR_STATUS_MAP[code] ?? 500;

  if (statusCode >= 500) {
    logger.error(err.message, code, { stack: err.stack });
  } else {
    logger.warn(err.message, code);
  }

  res.status(statusCode).json({
    code,
    message: err.message,
  });
}

export class AppError extends Error {
  code: string;
  statusCode: number;

  constructor(code: string, message: string, statusCode?: number) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.statusCode = statusCode ?? ERROR_STATUS_MAP[code] ?? 500;
  }
}
