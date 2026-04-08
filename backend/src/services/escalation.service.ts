import * as escalationModel from "../models/escalation.model.js";
import * as roomModel from "../models/room.model.js";
import * as messageModel from "../models/message.model.js";
import { AppError } from "../middleware/error.middleware.js";
import { logger } from "../utils/logger.util.js";
import { summarizeEscalation } from "./summary.service.js";

export function createEscalation(
  roomId: string,
  triggeredByDevId: string,
  reason: string,
  priority: string = "medium",
) {
  const room = roomModel.findById(roomId);
  if (!room) {
    throw new AppError("ROOM_NOT_FOUND", `Room '${roomId}' not found`);
  }

  const messages = messageModel.findByRoom(roomId);
  const correlationId =
    messages.length > 0 ? messages[messages.length - 1].correlation_id : "";

  const toParticipant = room.participants.find(
    (p) => p.dev_id !== triggeredByDevId,
  );
  const targetDevId = toParticipant?.dev_id ?? triggeredByDevId;

  const escalation = escalationModel.create(
    roomId,
    correlationId,
    triggeredByDevId,
    targetDevId,
    reason,
    priority,
  );

  roomModel.updateStatus(roomId, "escalated");

  summarizeEscalation(roomId, correlationId, messages)
    .then((summary) => {
      if (summary) {
        escalationModel.updateSummary(escalation.id, summary.summary_text);
        logger.info("Escalation summary generated", "ESCALATION_SUMMARY", {
          escalation_id: escalation.id,
        });
      }
    })
    .catch((err) => {
      logger.warn("Summary generation failed", "SUMMARY_FAILED", {
        error: String(err),
      });
    });

  logger.info("Escalation created", "ESCALATION_CREATED", {
    escalation_id: escalation.id,
    room_id: roomId,
  });

  return escalation;
}

export function getEscalations(
  devId: string,
  filters?: escalationModel.EscalationFilters,
) {
  return escalationModel.findByDevId(devId, filters);
}

export function getEscalation(id: string) {
  const escalation = escalationModel.findById(id);
  if (!escalation) {
    throw new AppError(
      "ESCALATION_NOT_FOUND",
      `Escalation '${id}' not found`,
      404,
    );
  }

  const messages = messageModel.findByRoom(escalation.room_id);
  return { ...escalation, messages };
}

export function resolveEscalation(
  id: string,
  resolvedByDevId: string,
  action: string,
  instruction?: string,
  notes?: string,
) {
  const escalation = escalationModel.findById(id);
  if (!escalation) {
    throw new AppError(
      "ESCALATION_NOT_FOUND",
      `Escalation '${id}' not found`,
      404,
    );
  }

  if (escalation.status === "resolved") {
    throw new AppError(
      "ESCALATION_RESOLVED",
      `Escalation '${id}' is already resolved`,
      400,
    );
  }

  const resolution = {
    action,
    instruction: instruction ?? null,
    notes: notes ?? null,
    resolved_by: resolvedByDevId,
    resolved_at: new Date().toISOString(),
  };

  escalationModel.addResolution(id, resolution);

  if (action === "close_room") {
    roomModel.closeRoom(escalation.room_id, "Escalation resolved with close_room action");
  } else {
    roomModel.updateStatus(escalation.room_id, "active");
  }

  logger.info("Escalation resolved", "ESCALATION_RESOLVED", {
    escalation_id: id,
    action,
  });

  return escalationModel.findById(id);
}
