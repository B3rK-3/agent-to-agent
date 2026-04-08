import * as roomModel from "../models/room.model.js";
import * as agentModel from "../models/agent.model.js";
import { AppError } from "../middleware/error.middleware.js";
import { logger } from "../utils/logger.util.js";
import { config } from "../config/server.js";

export interface PresenceInfo {
  agent_id: string | null;
  dev_id: string;
  role: string;
  status: "online" | "away" | "offline";
  last_heartbeat: string | null;
}

export interface RoomWithPresence {
  id: string;
  status: string;
  created_at: string;
  closed_at: string | null;
  participants: PresenceInfo[];
}

const ONLINE_THRESHOLD_MS = config.HEARTBEAT_TIMEOUT_SECONDS * 1000;
const AWAY_THRESHOLD_MS = 5 * 60 * 1000;

function computePresence(
  lastHeartbeat: string | null,
): "online" | "away" | "offline" {
  if (!lastHeartbeat) return "offline";
  const elapsed = Date.now() - new Date(lastHeartbeat).getTime();
  if (elapsed < ONLINE_THRESHOLD_MS) return "online";
  if (elapsed < AWAY_THRESHOLD_MS) return "away";
  return "offline";
}

function buildPresenceList(
  participants: Array<{ room_id: string; dev_id: string; role: string; agent_id: string | null; joined_at: string }>,
): PresenceInfo[] {
  return participants.map((p) => {
    if (p.agent_id) {
      const agent = agentModel.findById(p.agent_id);
      if (agent) {
        return {
          agent_id: agent.id,
          dev_id: p.dev_id,
          role: p.role,
          status: computePresence(agent.last_heartbeat),
          last_heartbeat: agent.last_heartbeat,
        };
      }
    }
    const agent = agentModel.findByDevId(p.dev_id);
    if (agent) {
      return {
        agent_id: agent.id,
        dev_id: p.dev_id,
        role: p.role,
        status: computePresence(agent.last_heartbeat),
        last_heartbeat: agent.last_heartbeat,
      };
    }
    return {
      agent_id: null,
      dev_id: p.dev_id,
      role: p.role,
      status: "offline" as const,
      last_heartbeat: null,
    };
  });
}

export function createRoom(
  devId: string,
  devRole: string,
  participantDevId: string,
  participantRole: string,
) {
  const existing = roomModel.findByParticipantRole(devId, participantRole);
  if (existing && existing.status !== "closed") {
    throw new AppError(
      "ROOM_EXISTS",
      `Active room already exists with role '${participantRole}'`,
      409,
    );
  }

  const room = roomModel.createRoom(devId, devRole, participantDevId, participantRole);
  logger.info("Room created", "ROOM_CREATED", { room_id: room.id, dev_id: devId });
  return room;
}

export function joinRoom(roomId: string, devId: string, agentId: string) {
  const room = roomModel.findById(roomId);
  if (!room) {
    throw new AppError("ROOM_NOT_FOUND", `Room '${roomId}' not found`);
  }
  if (room.status !== "pending") {
    throw new AppError("ROOM_NOT_ACTIVE", `Room '${roomId}' is not in pending status`);
  }

  const participant = room.participants.find((p) => p.dev_id === devId);
  if (!participant) {
    throw new AppError(
      "AUTH_NOT_AUTHORIZED",
      "You are not a participant in this room",
      403,
    );
  }

  roomModel.addParticipant(roomId, devId, agentId, participant.role);
  roomModel.updateStatus(roomId, "active");

  logger.info("Room joined", "ROOM_JOINED", { room_id: roomId, dev_id: devId });
  return roomModel.findById(roomId);
}

export function getRoom(roomId: string): RoomWithPresence {
  const room = roomModel.findById(roomId);
  if (!room) {
    throw new AppError("ROOM_NOT_FOUND", `Room '${roomId}' not found`);
  }
  return {
    id: room.id,
    status: room.status,
    created_at: room.created_at,
    closed_at: room.closed_at,
    participants: buildPresenceList(room.participants),
  };
}

export function closeRoom(roomId: string, reason?: string) {
  const room = roomModel.findById(roomId);
  if (!room) {
    throw new AppError("ROOM_NOT_FOUND", `Room '${roomId}' not found`);
  }
  if (room.status === "closed") {
    throw new AppError("ROOM_NOT_ACTIVE", `Room '${roomId}' is already closed`);
  }

  roomModel.closeRoom(roomId, reason);
  logger.info("Room closed", "ROOM_CLOSED", { room_id: roomId, reason });
  return roomModel.findById(roomId);
}

export function listRoomsForDev(devId: string) {
  return roomModel.listRoomsForDev(devId);
}

export function getRoomPresence(roomId: string): PresenceInfo[] {
  const room = roomModel.findById(roomId);
  if (!room) {
    throw new AppError("ROOM_NOT_FOUND", `Room '${roomId}' not found`);
  }
  return buildPresenceList(room.participants);
}
