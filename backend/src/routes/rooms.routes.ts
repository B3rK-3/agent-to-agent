import { Router, type Request } from "express";
import * as roomService from "../services/room.service.js";
import { authenticate, type AuthenticatedRequest } from "../middleware/auth.middleware.js";
import { z } from "zod";

const router = Router();

const closeRoomSchema = z.object({
  reason: z.string().optional(),
});

router.get("/", authenticate, (req: AuthenticatedRequest, res) => {
  const rooms = roomService.listRoomsForDev(req.devId!);
  res.json(rooms);
});

router.get("/:id", authenticate, (req: Request<{ id: string }>, res) => {
  const room = roomService.getRoom(req.params.id);
  res.json(room);
});

router.post("/:id/close", authenticate, (req: Request<{ id: string }>, res) => {
  const parsed = closeRoomSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      code: "VALIDATION_ERROR",
      message: "Request body validation failed",
      details: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
    return;
  }

  const room = roomService.closeRoom(req.params.id, parsed.data.reason);
  res.json(room);
});

export default router;
