import { Router, type Request } from "express";
import * as escalationService from "../services/escalation.service.js";
import { authenticate, type AuthenticatedRequest } from "../middleware/auth.middleware.js";
import { resolveEscalationSchema } from "../utils/validation.util.js";

const router = Router();

router.get("/", authenticate, (req: AuthenticatedRequest, res) => {
  const filters = {
    status: req.query["status"] as string | undefined,
    room_id: req.query["room_id"] as string | undefined,
  };

  const escalations = escalationService.getEscalations(req.devId!, filters);
  res.json({ escalations });
});

router.get("/:id", authenticate, (req: Request<{ id: string }>, res) => {
  const escalation = escalationService.getEscalation(req.params.id);
  res.json(escalation);
});

router.post("/:id/resolve", authenticate, (req: Request<{ id: string }>, res) => {
  const parsed = resolveEscalationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      code: "VALIDATION_ERROR",
      message: "Request body validation failed",
      details: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
    return;
  }

  const escalation = escalationService.resolveEscalation(
    req.params.id,
    (req as AuthenticatedRequest).devId!,
    parsed.data.action,
    parsed.data.instruction,
    parsed.data.notes,
  );
  res.json(escalation);
});

export default router;
