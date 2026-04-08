import { v4 as uuid } from "uuid";
import { getDb } from "../db/connection.js";

export interface Agent {
  id: string;
  dev_id: string;
  role: string;
  name: string | null;
  status: string;
  last_heartbeat: string | null;
  created_at: string;
}

export function registerAgent(
  devId: string,
  role: string,
  name?: string,
): Agent {
  const db = getDb();
  const id = uuid();
  const now = new Date().toISOString();
  db.prepare(
    "INSERT INTO agents (id, dev_id, role, name, status, created_at) VALUES (?, ?, ?, ?, 'offline', ?)",
  ).run(id, devId, role, name ?? null, now);
  return {
    id,
    dev_id: devId,
    role,
    name: name ?? null,
    status: "offline",
    last_heartbeat: null,
    created_at: now,
  };
}

export function findByDevId(devId: string): Agent | undefined {
  const db = getDb();
  return db.prepare("SELECT * FROM agents WHERE dev_id = ?").get(devId) as
    | Agent
    | undefined;
}

export function findById(id: string): Agent | undefined {
  const db = getDb();
  return db.prepare("SELECT * FROM agents WHERE id = ?").get(id) as
    | Agent
    | undefined;
}

export function updateStatus(id: string, status: string): void {
  const db = getDb();
  db.prepare("UPDATE agents SET status = ? WHERE id = ?").run(status, id);
}

export function updateHeartbeat(id: string): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    "UPDATE agents SET last_heartbeat = ?, status = 'online' WHERE id = ?",
  ).run(now, id);
}

export function deleteAgent(id: string): void {
  const db = getDb();
  db.prepare("UPDATE agents SET status = 'offline' WHERE id = ?").run(id);
}

export function findActiveByDevRole(
  devId: string,
  role: string,
): Agent | undefined {
  const db = getDb();
  return db.prepare(
    "SELECT * FROM agents WHERE dev_id = ? AND role = ? AND status != 'offline'",
  ).get(devId, role) as Agent | undefined;
}
