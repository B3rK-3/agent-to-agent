import * as agentModel from "../models/agent.model.js";
import { getDb } from "../db/connection.js";
import { AppError } from "../middleware/error.middleware.js";
import { logger } from "../utils/logger.util.js";

const HEARTBEAT_TIMEOUT_MS = 30_000;
const HEARTBEAT_AWAY_MS = 5 * 60_000;
let cleanupInterval: ReturnType<typeof setInterval> | null = null;

export interface PresenceState {
  agent_id: string;
  status: "online" | "away" | "offline";
}

export function heartbeat(
  agentId: string,
  status?: string,
  _round?: number,
): { agent_id: string; status: string; server_time: string } {
  const agent = agentModel.findById(agentId);
  if (!agent) {
    throw new AppError("AGENT_OFFLINE", `Agent '${agentId}' not found`);
  }

  agentModel.updateHeartbeat(agentId);
  if (status && ["online", "away", "busy"].includes(status)) {
    agentModel.updateStatus(agentId, status);
  } else {
    agentModel.updateStatus(agentId, "online");
  }

  return {
    agent_id: agentId,
    status: status ?? "online",
    server_time: new Date().toISOString(),
  };
}

export function getPresence(roomId: string): PresenceState[] {
  const db = getDb();
  const participants = db.prepare(
    "SELECT dev_id, agent_id FROM room_participants WHERE room_id = ?",
  ).all(roomId) as { dev_id: string; agent_id: string | null }[];

  return participants
    .filter((p) => p.agent_id)
    .map((p) => {
      const agent = agentModel.findById(p.agent_id!);
      if (!agent) {
        return { agent_id: p.agent_id!, status: "offline" as const };
      }
      return {
        agent_id: agent.id,
        status: computePresenceStatus(agent.last_heartbeat),
      };
    });
}

export function markOffline(agentId: string): void {
  agentModel.updateStatus(agentId, "offline");
}

export function isOnline(agentId: string): boolean {
  const agent = agentModel.findById(agentId);
  if (!agent || !agent.last_heartbeat) return false;
  const elapsed = Date.now() - new Date(agent.last_heartbeat).getTime();
  return elapsed < HEARTBEAT_TIMEOUT_MS;
}

function computePresenceStatus(
  lastHeartbeat: string | null,
): "online" | "away" | "offline" {
  if (!lastHeartbeat) return "offline";
  const elapsed = Date.now() - new Date(lastHeartbeat).getTime();
  if (elapsed < HEARTBEAT_TIMEOUT_MS) return "online";
  if (elapsed < HEARTBEAT_AWAY_MS) return "away";
  return "offline";
}

export function startPresenceCleanup(intervalMs: number = 10_000): void {
  if (cleanupInterval) return;

  cleanupInterval = setInterval(() => {
    try {
      const db = getDb();
      const agents = db.prepare(
        "SELECT id, last_heartbeat FROM agents WHERE status != 'offline'",
      ).all() as { id: string; last_heartbeat: string | null }[];

      const now = Date.now();
      for (const agent of agents) {
        if (!agent.last_heartbeat) {
          agentModel.updateStatus(agent.id, "offline");
          continue;
        }
        const elapsed = now - new Date(agent.last_heartbeat).getTime();
        if (elapsed > HEARTBEAT_TIMEOUT_MS) {
          agentModel.updateStatus(agent.id, "offline");
          logger.debug("Agent marked offline", { agent_id: agent.id });
        }
      }
    } catch (err) {
      logger.error("Presence cleanup error", "PRESENCE_CLEANUP_ERROR", {
        error: String(err),
      });
    }
  }, intervalMs);
}

export function stopPresenceCleanup(): void {
  if (cleanupInterval) {
    clearInterval(cleanupInterval);
    cleanupInterval = null;
  }
}
