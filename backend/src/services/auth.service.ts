import * as devModel from "../models/dev.model.js";
import * as agentModel from "../models/agent.model.js";
import { generateToken, verifyToken } from "../utils/jwt.util.js";
import { AppError } from "../middleware/error.middleware.js";
import { logger } from "../utils/logger.util.js";

const ALLOWED_ROLES = [
  "frontend",
  "backend",
  "reviewer",
  "tester",
  "architect",
  "devops",
] as const;

interface RateLimitEntry {
  attempts: number;
  firstAttemptAt: number;
}

const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const rateLimitStore = new Map<string, RateLimitEntry>();

function getRateLimitKey(pin: string, ip: string): string {
  return `${ip}:${pin}`;
}

function checkRateLimit(key: string): void {
  const entry = rateLimitStore.get(key);
  const now = Date.now();

  if (entry && now - entry.firstAttemptAt < RATE_LIMIT_WINDOW_MS) {
    if (entry.attempts >= RATE_LIMIT_MAX_ATTEMPTS) {
      throw new AppError(
        "AUTH_TOO_MANY_ATTEMPTS",
        "Too many login attempts. Try again later.",
        429,
      );
    }
    entry.attempts++;
  } else {
    rateLimitStore.set(key, { attempts: 1, firstAttemptAt: now });
  }
}

function clearRateLimit(key: string): void {
  rateLimitStore.delete(key);
}

function startRateLimitCleanup(): void {
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of rateLimitStore.entries()) {
      if (now - entry.firstAttemptAt >= RATE_LIMIT_WINDOW_MS) {
        rateLimitStore.delete(key);
      }
    }
  }, RATE_LIMIT_CLEANUP_INTERVAL_MS);
}

startRateLimitCleanup();

export interface LoginResult {
  token: string;
  dev_id: string;
  agent_id: string;
  role: string;
  agent_name: string | null;
  expires_at: string;
}

export function login(
  pin: string,
  role: string,
  ip: string,
  agentName?: string,
  capabilities?: string[],
  preferences?: Record<string, any>,
): LoginResult {
  const rateLimitKey = getRateLimitKey(pin, ip);
  checkRateLimit(rateLimitKey);

  if (!ALLOWED_ROLES.includes(role as (typeof ALLOWED_ROLES)[number])) {
    throw new AppError(
      "AUTH_ROLE_NOT_ALLOWED",
      `Role '${role}' is not allowed`,
      400,
    );
  }

  const dev = devModel.findByPin(pin);
  if (!dev) {
    throw new AppError("AUTH_INVALID_PIN", "Invalid PIN");
  }

  if (agentName) {
    const existing = agentModel.findByName(agentName);
    if (existing) {
      throw new AppError(
        "AUTH_NAME_TAKEN",
        `Agent name '${agentName}' is already registered`,
        409,
      );
    }
  }

  const activeAgent = agentModel.findActiveByDevRole(dev.id, role);
  if (activeAgent) {
    throw new AppError(
      "AUTH_ROLE_ALREADY_ACTIVE",
      `Role '${role}' is already active for this device`,
      409,
    );
  }

  const resolvedAgent = agentModel.registerAgent(dev.id, role, agentName, capabilities, preferences);

  agentModel.updateStatus(resolvedAgent.id, "online");
  devModel.updateLastLogin(dev.id);

  const token = generateToken(dev.id, role);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  clearRateLimit(rateLimitKey);

  logger.info("Auth login successful", "AUTH_LOGIN", {
    dev_id: dev.id,
    agent_id: resolvedAgent.id,
    role,
  });

  return {
    token,
    dev_id: dev.id,
    agent_id: resolvedAgent.id,
    role,
    agent_name: resolvedAgent.name,
    expires_at: expiresAt,
  };
}

export function refresh(token: string): { token: string; expires_at: string } {
  const payload = verifyToken(token);
  const newToken = generateToken(payload.devId, payload.role);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  logger.info("Auth token refreshed", "AUTH_REFRESH", {
    dev_id: payload.devId,
  });

  return { token: newToken, expires_at: expiresAt };
}

export function createDev(pin: string): { dev_id: string } {
  const dev = devModel.createDev(pin);
  logger.info("Dev created", "AUTH_DEV_CREATED", { dev_id: dev.id });
  return { dev_id: dev.id };
}
