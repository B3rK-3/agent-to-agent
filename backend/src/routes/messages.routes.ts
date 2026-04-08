import { Router, type Request } from "express";
import * as messageService from "../services/message.service.js";
import { authenticate, type AuthenticatedRequest } from "../middleware/auth.middleware.js";
import { validate } from "../middleware/validation.middleware.js";
import { sendMessageSchema } from "../utils/validation.util.js";

const router = Router();

router.post("/", authenticate, validate(sendMessageSchema), (req: AuthenticatedRequest, res) => {
  const { to_role, type, content, correlation_id } = req.body;

  const result = messageService.sendMessage(
    req.devId!,
    req.role!,
    to_role,
    type,
    content,
    correlation_id,
  );

  res.status(201).json(result);
});

router.get("/", authenticate, (req: AuthenticatedRequest, res) => {
  const filters = {
    room_id: req.query["room_id"] as string | undefined,
    to_role: req.query["to_role"] as string | undefined,
    since: req.query["since"] as string | undefined,
    unread_only: req.query["unread_only"] === "true",
    correlation_id: req.query["correlation_id"] as string | undefined,
  };

  const messages = messageService.getMessages(req.devId!, filters);
  res.json({ messages });
});

router.get("/:msgId", authenticate, (req: Request<{ msgId: string }>, res) => {
  const message = messageService.getMessage(req.params.msgId, (req as AuthenticatedRequest).devId!);
  res.json(message);
});

// router.post("/:msgId/read", authenticate, (req: Request<{ msgId: string }>, res) => {
//   const result = messageService.markRead(req.params.msgId, (req as AuthenticatedRequest).devId!);
//   res.json(result);
// });

export default router;
