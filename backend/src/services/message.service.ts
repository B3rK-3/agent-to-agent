import { v4 as uuid } from "uuid";
import * as messageModel from "../models/message.model.js";
import * as roomModel from "../models/room.model.js";
import * as agentModel from "../models/agent.model.js";
import { getDb } from "../db/connection.js";
import { AppError } from "../middleware/error.middleware.js";
import { logger } from "../utils/logger.util.js";
import { config } from "../config/server.js";
import type { SSEConnectionManager } from "../sse/sse.manager.js";
import * as escalationService from "./escalation.service.js";

let sseManager: SSEConnectionManager | null = null;

export function setSSEManager(manager: SSEConnectionManager): void {
  sseManager = manager;
}

export interface SendMessageResult {
  message_id: string;
  room_id: string;
  correlation_id: string;
  round: number;
  status: string;
  timestamp: string;
}

function findTargetDevId(toRole: string, fromDevId: string): string {
  const db = getDb();
  const targetRows = db.prepare(
    "SELECT a.dev_id FROM agents a WHERE a.role = ? AND a.status != 'offline' AND a.dev_id != ? LIMIT 1",
  ).all(toRole, fromDevId) as { dev_id: string }[];

  if (targetRows.length === 0) {
    throw new AppError(
      "AGENT_OFFLINE",
      `No active agent found for role '${toRole}'`,
    );
  }
  return targetRows[0].dev_id;
}

export function sendMessage(
  fromDevId: string,
  fromRole: string,
  toRole: string,
  type: string,
  content: Record<string, unknown>,
  correlationId?: string,
): SendMessageResult {
  const agent = agentModel.findByDevId(fromDevId);

  let room = roomModel.findByParticipantRole(fromDevId, toRole);
  if (!room) {
    const targetDevId = findTargetDevId(toRole, fromDevId);
    room = roomModel.createRoom(fromDevId, fromRole, targetDevId, toRole);

    if (agent) {
      roomModel.addParticipant(room.id, fromDevId, agent.id, fromRole);
    }
  }

  if (room.status === "closed") {
    throw new AppError("ROOM_NOT_ACTIVE", "Room is closed");
  }

  let resolvedCorrelationId = correlationId;
  if (!resolvedCorrelationId) {
    resolvedCorrelationId = uuid();
  }

  const existingCount = messageModel.countByCorrelationId(resolvedCorrelationId);
  const round = existingCount + 1;

  if (round > config.DEFAULT_DEBATE_ROUNDS && type !== "ESCALATE" && type !== "ACCEPT") {
    logger.warn("Round limit exceeded, auto-escalating", "AUTO_ESCALATE", {
      room_id: room.id,
      correlation_id: resolvedCorrelationId,
      round,
    });
    try {
      escalationService.createEscalation(room.id, fromDevId, "round_limit", "high");
    } catch (escalationErr) {
      logger.warn("Auto-escalation failed", "AUTO_ESCALATE_FAILED", {
        room_id: room.id,
        error: String(escalationErr),
      });
    }
  }

  const participants = room.participants;
  const toParticipant = participants.find((p) => p.dev_id !== fromDevId);
  const toDevId = toParticipant?.dev_id ?? "";
  const effectiveToRole = toParticipant?.role ?? toRole;

  const message = messageModel.createMessage(
    room.id,
    resolvedCorrelationId,
    type,
    round,
    fromDevId,
    fromRole,
    toDevId,
    effectiveToRole,
    content,
  );

  if (room.status === "pending") {
    roomModel.updateStatus(room.id, "negotiating");
  }

  if (sseManager) {
    sseManager.broadcastToRoom(room.id, "message", {
      message,
      room_id: room.id,
    });
  }
  if (type === "ESCALATE") {
    const reason = (content?.reason as string) ?? "No reason provided";
    const priority = (content?.priority as string) ?? "medium"; // Extract priority
    try {
      // Pass priority as the 4th argument
      escalationService.createEscalation(room.id, fromDevId, reason, priority);
    } catch (err) {
      logger.warn("Escalation creation failed", "ESCALATION_FAILED", {
        room_id: room.id,
        error: String(err),
      });
    }
  }


  logger.info("Message sent", "MESSAGE_SENT", {
    message_id: message.id,
    room_id: room.id,
    correlation_id: resolvedCorrelationId,
    round,
    type,
  });

  return {
    message_id: message.id,
    room_id: room.id,
    correlation_id: resolvedCorrelationId,
    round,
    status: room.status === "pending" ? "negotiating" : room.status,
    timestamp: message.timestamp,
  };
}

export function getMessages(
  devId: string,
  filters: messageModel.MessageFilters,
) {
  return messageModel.findWithFilters(devId, filters);
}

export function getMessage(messageId: string, devId: string) {
  const message = messageModel.findById(messageId);
  if (!message) {
    throw new AppError("MESSAGE_NOT_FOUND", `Message '${messageId}' not found`);
  }
  if (message.from_dev_id !== devId && message.to_dev_id !== devId) {
    throw new AppError(
      "AUTH_NOT_AUTHORIZED",
      "Not authorized to view this message",
      403,
    );
  }
  return message;
}

export function markRead(messageId: string, devId: string) {
  const message = messageModel.findById(messageId);
  if (!message) {
    throw new AppError("MESSAGE_NOT_FOUND", `Message '${messageId}' not found`);
  }
  if (message.to_dev_id !== devId) {
    throw new AppError(
      "AUTH_NOT_AUTHORIZED",
      "Not authorized to mark this message",
      403,
    );
  }
  messageModel.markRead(messageId, devId);
  return { success: true };
}

export function getUnreadForAgent(agentId: string) {
  const agent = agentModel.findById(agentId);
  if (!agent) {
    throw new AppError("AGENT_OFFLINE", `Agent '${agentId}' not found`);
  }
  return messageModel.getUnreadForDev(agent.dev_id);
}
