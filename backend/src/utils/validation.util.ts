import { z } from "zod";

export const loginSchema = z.object({
  pin: z.string().min(1),
  role: z.string().min(1),
  agent_name: z.string().optional(),
  capabilities: z.array(z.string()).optional(),
  preferences: z.record(z.unknown()).optional(),
});

export const createRoomSchema = z.object({
  participant_dev_id: z.string().min(1),
  participant_role: z.string().min(1),
});

export const sendMessageSchema = z.object({
  to_role: z.string().min(1),
  type: z.enum(["TELL", "ASK", "ACCEPT", "REJECT", "COUNTER", "ESCALATE", "ACK"]),
  content: z.object({
    text: z.string().optional(),
    action: z.string().optional(),
    payload: z.record(z.unknown()).optional(),
    reason: z.string().optional(),
  }),
  correlation_id: z.string().optional(),
});

export const escalateSchema = z.object({
  reason: z.string().min(1),
  priority: z.enum(["low", "medium", "high"]).optional(),
});

export const resolveEscalationSchema = z.object({
  action: z.enum(["override", "dismiss", "send_message", "close_room"]),
  instruction: z.string().optional(),
  notes: z.string().optional(),
});
