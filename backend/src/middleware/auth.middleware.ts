import type { Request, Response, NextFunction } from "express";
import { verifyToken } from "../utils/jwt.util.js";

export interface AuthenticatedRequest extends Request {
  devId?: string;
  role?: string;
}

export function authenticate(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ code: "AUTH_SESSION_EXPIRED", message: "Missing or invalid Authorization header" });
    return;
  }

  const token = header.slice(7);
  try {
    const payload = verifyToken(token);
    req.devId = payload.devId;
    req.role = payload.role;
    next();
  } catch {
    res.status(401).json({ code: "AUTH_SESSION_EXPIRED", message: "Token is invalid or expired" });
  }
}
