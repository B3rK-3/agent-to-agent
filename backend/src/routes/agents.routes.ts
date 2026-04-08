import { Router, type Request } from "express";
import * as presenceService from "../services/presence.service.js";
import * as agentModel from "../models/agent.model.js";
import { authenticate, type AuthenticatedRequest } from "../middleware/auth.middleware.js";
import { AppError } from "../middleware/error.middleware.js";

const router = Router();

router.post("/:id/heartbeat", authenticate, (req: Request<{ id: string }>, res) => {
  const authReq = req as AuthenticatedRequest;
  const agent = agentModel.findById(req.params.id);

  if (!agent) {
    throw new AppError("AGENT_OFFLINE", `Agent '${req.params.id}' not found`);
  }
  if (agent.dev_id !== authReq.devId) {
    throw new AppError("AUTH_NOT_AUTHORIZED", "Not authorized for this agent", 403);
  }

  const { status, round } = req.body as { status?: string; round?: number };
  const result = presenceService.heartbeat(req.params.id, status, round);
  res.json(result);
});

router.delete("/:id", authenticate, (req: Request<{ id: string }>, res) => {
  const authReq = req as AuthenticatedRequest;
  const agent = agentModel.findById(req.params.id);

  if (!agent) {
    throw new AppError("AGENT_OFFLINE", `Agent '${req.params.id}' not found`);
  }
  if (agent.dev_id !== authReq.devId) {
    throw new AppError("AUTH_NOT_AUTHORIZED", "Not authorized for this agent", 403);
  }

  presenceService.markOffline(req.params.id);
  res.json({ success: true });
});

export default router;
