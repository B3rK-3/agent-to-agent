import jwt, { type SignOptions } from "jsonwebtoken";
import { config } from "../config/server.js";

export interface TokenPayload {
  devId: string;
  role: string;
}

export function generateToken(
  devId: string,
  role: string,
  expiresIn: SignOptions["expiresIn"] = "24h",
): string {
  return jwt.sign({ devId, role }, config.JWT_SECRET, { expiresIn });
}

export function verifyToken(token: string): TokenPayload {
  return jwt.verify(token, config.JWT_SECRET) as TokenPayload;
}

export function refreshToken(token: string): string {
  const payload = verifyToken(token);
  return generateToken(payload.devId, payload.role);
}
