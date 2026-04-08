import { Router } from "express";
import * as authService from "../services/auth.service.js";
import { validate } from "../middleware/validation.middleware.js";
import { authenticate, type AuthenticatedRequest } from "../middleware/auth.middleware.js";
import { loginSchema } from "../utils/validation.util.js";

const router = Router();

router.post("/login", validate(loginSchema), (req: AuthenticatedRequest, res) => {
  const { pin, role, agent_name, capabilities, preferences } = req.body;
  const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";

  const result = authService.login(pin, role, ip, agent_name, capabilities, preferences);
  res.status(200).json(result);
});

router.post("/refresh", authenticate, (req: AuthenticatedRequest, res) => {
  const header = req.headers.authorization!;
  const token = header.slice(7);

  const result = authService.refresh(token);
  res.status(200).json(result);
});

export default router;
