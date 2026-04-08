import type { Response } from "express";
import { logger } from "../utils/logger.util.js";
import { getDb } from "../db/connection.js";

interface SSEConnection {
  res: Response;
  connectedAt: number;
}

export class SSEConnectionManager {
  private connections = new Map<string, SSEConnection>();
  private cleanupInterval: ReturnType<typeof setInterval> | null = null;

  register(agentId: string, res: Response): void {
    const existing = this.connections.get(agentId);
    if (existing) {
      this.sendEvent(agentId, "error", { message: "Connection replaced by new connection" });
      try {
        existing.res.end();
      } catch {
        // ignore
      }
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    res.write(`data: ${JSON.stringify({ type: "connected", timestamp: new Date().toISOString() })}\n\n`);

    this.connections.set(agentId, { res, connectedAt: Date.now() });

    res.on("close", () => {
      this.unregister(agentId);
    });

    logger.info("SSE connection registered", "SSE_REGISTER", { agent_id: agentId });
  }

  unregister(agentId: string): void {
    const conn = this.connections.get(agentId);
    if (conn) {
      try {
        conn.res.end();
      } catch {
        // ignore
      }
      this.connections.delete(agentId);
      logger.info("SSE connection unregistered", "SSE_UNREGISTER", { agent_id: agentId });
    }
  }

  sendEvent(agentId: string, eventType: string, data: unknown): boolean {
    const conn = this.connections.get(agentId);
    if (!conn) return false;

    try {
      conn.res.write(`event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`);
      return true;
    } catch (err) {
      logger.warn("SSE send failed", "SSE_SEND_FAILED", {
        agent_id: agentId,
        error: String(err),
      });
      this.unregister(agentId);
      return false;
    }
  }

  broadcastToRoom(roomId: string, eventType: string, data: unknown): void {
    try {
      const db = getDb();
      const participants = db.prepare(
        "SELECT agent_id FROM room_participants WHERE room_id = ? AND agent_id IS NOT NULL",
      ).all(roomId) as { agent_id: string }[];

      for (const p of participants) {
        this.sendEvent(p.agent_id, eventType, data);
      }
    } catch (err) {
      logger.warn("SSE broadcast failed", "SSE_BROADCAST_FAILED", {
        room_id: roomId,
        error: String(err),
      });
    }
  }

  getConnectedAgentIds(): string[] {
    return Array.from(this.connections.keys());
  }

  isAgentConnected(agentId: string): boolean {
    return this.connections.has(agentId);
  }

  startCleanup(intervalMs: number = 10_000): void {
    if (this.cleanupInterval) return;

    this.cleanupInterval = setInterval(() => {
      for (const [agentId, conn] of this.connections) {
        if (conn.res.writableEnded || conn.res.destroyed) {
          this.connections.delete(agentId);
          logger.debug("SSE stale connection cleaned", { agent_id: agentId });
        }
      }
    }, intervalMs);
  }

  stopCleanup(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
  }

  shutdown(): void {
    this.stopCleanup();
    for (const [agentId] of this.connections) {
      this.sendEvent(agentId, "shutdown", { message: "Server shutting down" });
      this.unregister(agentId);
    }
  }
}
