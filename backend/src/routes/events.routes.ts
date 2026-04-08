import { Router, type Request } from "express";
import { authenticate, type AuthenticatedRequest } from "../middleware/auth.middleware.js";
import * as agentModel from "../models/agent.model.js";
import { logger } from "../utils/logger.util.js";
import type { SSEConnectionManager } from "../sse/sse.manager.js";

let sseManager: SSEConnectionManager | null = null;

export function setEventsSSEManager(manager: SSEConnectionManager): void {
  sseManager = manager;
}

const router = Router();

router.get(
  "/:id/events",
  authenticate,
  (req: AuthenticatedRequest & Request<{ id: string }>, res) => {
    if (!sseManager) {
      res.status(500).json({ code: "INTERNAL_ERROR", message: "SSE manager not initialized" });
      return;
    }

    const agentId = req.params.id;
    const agent = agentModel.findById(agentId);
    if (!agent) {
      res.status(404).json({ code: "AGENT_OFFLINE", message: "Agent not found" });
      return;
    }

    if (agent.dev_id !== req.devId) {
      res.status(403).json({ code: "AUTH_NOT_AUTHORIZED", message: "Agent does not belong to authenticated dev" });
      return;
    }

    req.socket.setNoDelay(true);
    req.socket.setKeepAlive(true);

    sseManager.register(agentId, res);

    logger.info("SSE stream opened", "SSE_STREAM_OPEN", {
      agent_id: agentId,
      dev_id: req.devId,
    });
  },
);

export default router;
