import { v4 as uuid } from "uuid";
import { getDb } from "../db/connection.js";

export interface Message {
  id: string;
  room_id: string;
  correlation_id: string;
  type: string;
  round: number;
  from_dev_id: string;
  from_role: string;
  to_dev_id: string;
  to_role: string;
  content: string;
  timestamp: string;
  delivered_at: string | null;
  read_at: string | null;
}

export interface MessageFilters {
  room_id?: string;
  to_role?: string;
  since?: string;
  unread_only?: boolean;
  correlation_id?: string;
  limit?: number;
  offset?: number;
}

export function createMessage(
  roomId: string,
  correlationId: string,
  type: string,
  round: number,
  fromDevId: string,
  fromRole: string,
  toDevId: string,
  toRole: string,
  content: Record<string, unknown>,
): Message {
  const db = getDb();
  const id = uuid();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO messages (id, room_id, correlation_id, type, round, from_dev_id, from_role, to_dev_id, to_role, content, timestamp, delivered_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    roomId,
    correlationId,
    type,
    round,
    fromDevId,
    fromRole,
    toDevId,
    toRole,
    JSON.stringify(content),
    now,
    now,
  );
  return {
    id,
    room_id: roomId,
    correlation_id: correlationId,
    type,
    round,
    from_dev_id: fromDevId,
    from_role: fromRole,
    to_dev_id: toDevId,
    to_role: toRole,
    content: JSON.stringify(content),
    timestamp: now,
    delivered_at: now,
    read_at: null,
  };
}

export function findByRoom(
  roomId: string,
  filters?: MessageFilters,
): Message[] {
  const db = getDb();
  let sql = "SELECT * FROM messages WHERE room_id = ?";
  const params: unknown[] = [roomId];
  if (filters?.correlation_id) {
    sql += " AND correlation_id = ?";
    params.push(filters.correlation_id);
  }
  if (filters?.since) {
    sql += " AND timestamp > ?";
    params.push(filters.since);
  }
  if (filters?.unread_only) {
    sql += " AND read_at IS NULL";
  }
  sql += " ORDER BY timestamp ASC";
  if (filters?.limit) {
    sql += " LIMIT ?";
    params.push(filters.limit);
  }
  if (filters?.offset) {
    sql += " OFFSET ?";
    params.push(filters.offset);
  }
  return db.prepare(sql).all(...params) as Message[];
}

export function findByCorrelationId(corrId: string): Message[] {
  const db = getDb();
  return db.prepare(
    "SELECT * FROM messages WHERE correlation_id = ? ORDER BY timestamp ASC",
  ).all(corrId) as Message[];
}

export function findById(id: string): Message | undefined {
  const db = getDb();
  return db.prepare("SELECT * FROM messages WHERE id = ?").get(id) as
    | Message
    | undefined;
}

export function markDelivered(msgId: string): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare("UPDATE messages SET delivered_at = ? WHERE id = ?").run(
    now,
    msgId,
  );
}

export function markRead(msgId: string, devId: string): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    "UPDATE messages SET read_at = ? WHERE id = ? AND to_dev_id = ?",
  ).run(now, msgId, devId);
}

export function countByCorrelationId(corrId: string): number {
  const db = getDb();
  const row = db.prepare(
    "SELECT COUNT(*) as count FROM messages WHERE correlation_id = ?",
  ).get(corrId) as { count: number };
  return row.count;
}

export function getUnreadForDev(devId: string): Message[] {
  const db = getDb();
  return db.prepare(
    "SELECT * FROM messages WHERE to_dev_id = ? AND read_at IS NULL ORDER BY timestamp ASC",
  ).all(devId) as Message[];
}

export function findWithFilters(
  devId: string,
  filters: MessageFilters,
): Message[] {
  const db = getDb();
  const conditions: string[] = [
    "(from_dev_id = ? OR to_dev_id = ?)",
  ];
  const params: unknown[] = [devId, devId];

  if (filters.room_id) {
    conditions.push("room_id = ?");
    params.push(filters.room_id);
  }
  if (filters.to_role) {
    conditions.push("(from_role = ? OR to_role = ?)");
    params.push(filters.to_role, filters.to_role);
  }
  if (filters.since) {
    conditions.push("timestamp > ?");
    params.push(filters.since);
  }
  if (filters.unread_only) {
    conditions.push("to_dev_id = ? AND read_at IS NULL");
    params.push(devId);
  }
  if (filters.correlation_id) {
    conditions.push("correlation_id = ?");
    params.push(filters.correlation_id);
  }

  const sql = `SELECT * FROM messages WHERE ${conditions.join(" AND ")} ORDER BY timestamp ASC`;
  return db.prepare(sql).all(...params) as Message[];
}
