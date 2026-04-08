import { v4 as uuid } from "uuid";
import { getDb } from "../db/connection.js";

export interface Escalation {
  id: string;
  room_id: string;
  correlation_id: string;
  triggered_by: string;
  target_dev_id: string;
  reason: string;
  summary: string | null;
  priority: string;
  status: string;
  resolution: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface EscalationFilters {
  status?: string;
  room_id?: string;
}

export function create(
  roomId: string,
  correlationId: string,
  triggeredByDevId: string,
  targetDevId: string,
  reason: string,
  priority: string = "medium",
): Escalation {
  const db = getDb();
  const id = uuid();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO escalations (id, room_id, correlation_id, triggered_by, target_dev_id, reason, priority, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
  ).run(id, roomId, correlationId, triggeredByDevId, targetDevId, reason, priority, now);
  return {
    id,
    room_id: roomId,
    correlation_id: correlationId,
    triggered_by: triggeredByDevId,
    target_dev_id: targetDevId,
    reason,
    summary: null,
    priority,
    status: "pending",
    resolution: null,
    created_at: now,
    resolved_at: null,
  };
}

export function findById(id: string): Escalation | undefined {
  const db = getDb();
  return db.prepare("SELECT * FROM escalations WHERE id = ?").get(id) as
    | Escalation
    | undefined;
}

export function findByDevId(
  devId: string,
  filters?: EscalationFilters,
): Escalation[] {
  const db = getDb();
  const conditions: string[] = ["(triggered_by = ? OR target_dev_id = ?)"];
  const params: unknown[] = [devId, devId];

  if (filters?.status) {
    conditions.push("status = ?");
    params.push(filters.status);
  }
  if (filters?.room_id) {
    conditions.push("room_id = ?");
    params.push(filters.room_id);
  }

  const sql = `SELECT * FROM escalations WHERE ${conditions.join(" AND ")} ORDER BY created_at DESC`;
  return db.prepare(sql).all(...params) as Escalation[];
}

export function updateStatus(id: string, status: string): void {
  const db = getDb();
  db.prepare("UPDATE escalations SET status = ? WHERE id = ?").run(status, id);
}

export function addResolution(
  id: string,
  resolution: Record<string, unknown>,
): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    "UPDATE escalations SET status = 'resolved', resolution = ?, resolved_at = ? WHERE id = ?",
  ).run(JSON.stringify(resolution), now, id);
}

export function updateSummary(id: string, summary: string): void {
  const db = getDb();
  db.prepare("UPDATE escalations SET summary = ? WHERE id = ?").run(summary, id);
}

export function findPendingForDev(devId: string): Escalation[] {
  const db = getDb();
  return db.prepare(
    "SELECT * FROM escalations WHERE target_dev_id = ? AND status = 'pending' ORDER BY created_at DESC",
  ).all(devId) as Escalation[];
}
