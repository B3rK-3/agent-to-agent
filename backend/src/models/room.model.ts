import { v4 as uuid } from "uuid";
import { getDb } from "../db/connection.js";

export interface Room {
  id: string;
  status: string;
  created_at: string;
  closed_at: string | null;
}

export interface RoomParticipant {
  room_id: string;
  dev_id: string;
  role: string;
  agent_id: string | null;
  joined_at: string;
}

export interface RoomWithParticipants extends Room {
  participants: RoomParticipant[];
}

export function createRoom(
  devId: string,
  devRole: string,
  participantDevId: string,
  participantRole: string,
): RoomWithParticipants {
  const db = getDb();
  const id = uuid();
  const now = new Date().toISOString();

  db.prepare(
    "INSERT INTO rooms (id, status, created_at) VALUES (?, 'pending', ?)",
  ).run(id, now);

  const insertParticipant = db.prepare(
    "INSERT INTO room_participants (room_id, dev_id, role, joined_at) VALUES (?, ?, ?, ?)",
  );
  insertParticipant.run(id, devId, devRole, now);
  insertParticipant.run(id, participantDevId, participantRole, now);

  return {
    id,
    status: "pending",
    created_at: now,
    closed_at: null,
    participants: [
      { room_id: id, dev_id: devId, role: devRole, agent_id: null, joined_at: now },
      { room_id: id, dev_id: participantDevId, role: participantRole, agent_id: null, joined_at: now },
    ],
  };
}

export function findById(id: string): RoomWithParticipants | undefined {
  const db = getDb();
  const room = db.prepare("SELECT * FROM rooms WHERE id = ?").get(id) as
    | Room
    | undefined;
  if (!room) return undefined;
  const participants = db.prepare(
    "SELECT * FROM room_participants WHERE room_id = ?",
  ).all(id) as RoomParticipant[];
  return { ...room, participants };
}

export function addParticipant(
  roomId: string,
  devId: string,
  agentId: string,
  role: string,
): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    "UPDATE room_participants SET agent_id = ?, joined_at = ? WHERE room_id = ? AND dev_id = ?",
  ).run(agentId, now, roomId, devId);
}

export function updateStatus(roomId: string, status: string): void {
  const db = getDb();
  db.prepare("UPDATE rooms SET status = ? WHERE id = ?").run(status, roomId);
}

export function closeRoom(roomId: string, reason?: string): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    "UPDATE rooms SET status = 'closed', closed_at = ? WHERE id = ?",
  ).run(now, roomId);
}

export function listRoomsForDev(devId: string): RoomWithParticipants[] {
  const db = getDb();
  const rooms = db.prepare(
    `SELECT r.* FROM rooms r
     JOIN room_participants rp ON r.id = rp.room_id
     WHERE rp.dev_id = ?
     ORDER BY r.created_at DESC`,
  ).all(devId) as Room[];
  return rooms.map((room) => {
    const participants = db.prepare(
      "SELECT * FROM room_participants WHERE room_id = ?",
    ).all(room.id) as RoomParticipant[];
    return { ...room, participants };
  });
}

export function findByParticipantRole(
  devId: string,
  targetRole: string,
): RoomWithParticipants | undefined {
  const db = getDb();
  const room = db.prepare(
    `SELECT r.* FROM rooms r
     JOIN room_participants rp1 ON r.id = rp1.room_id
     JOIN room_participants rp2 ON r.id = rp2.room_id
     WHERE rp1.dev_id = ? AND rp2.role = ? AND r.status != 'closed'
     ORDER BY r.created_at DESC
     LIMIT 1`,
  ).get(devId, targetRole) as Room | undefined;
  if (!room) return undefined;
  const participants = db.prepare(
    "SELECT * FROM room_participants WHERE room_id = ?",
  ).all(room.id) as RoomParticipant[];
  return { ...room, participants };
}
