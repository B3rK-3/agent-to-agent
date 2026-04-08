import { v4 as uuid } from "uuid";
import { getDb } from "../db/connection.js";

export interface Agent {
  id: string;
  dev_id: string;
  role: string;
  name: string | null;
  capabilities: string[];
  preferences: Record<string, any>;
  status: string;
  last_heartbeat: string | null;
  created_at: string;
}

export function registerAgent(
  devId: string,
  role: string,
  name?: string,
  capabilities?: string[],
  preferences?: Record<string, any>,
): Agent {
  const db = getDb();
  const id = uuid();
  const now = new Date().toISOString();
  const capsJson = JSON.stringify(capabilities || []);
  const prefsJson = JSON.stringify(preferences || {});
  db.prepare(
    "INSERT INTO agents (id, dev_id, role, name, capabilities, preferences, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'offline', ?)",
  ).run(id, devId, role, name ?? null, capsJson, prefsJson, now);
  return {
    id,
    dev_id: devId,
    role,
    name: name ?? null,
    capabilities: capabilities || [],
    preferences: preferences || {},
    status: "offline",
    last_heartbeat: null,
    created_at: now,
  };
}

export function findByDevId(devId: string): Agent | undefined {
  const db = getDb();
  const agent = db.prepare("SELECT * FROM agents WHERE dev_id = ?").get(devId) as any;
  if (!agent) return undefined;
  return {
    ...agent,
    capabilities: JSON.parse(agent.capabilities || "[]"),
    preferences: JSON.parse(agent.preferences || "{}"),
  };
}

export function findById(id: string): Agent | undefined {
  const db = getDb();
  const agent = db.prepare("SELECT * FROM agents WHERE id = ?").get(id) as any;
  if (!agent) return undefined;
  return {
    ...agent,
    capabilities: JSON.parse(agent.capabilities || "[]"),
    preferences: JSON.parse(agent.preferences || "{}"),
  };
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
  const agent = db.prepare(
    "SELECT * FROM agents WHERE dev_id = ? AND role = ? AND status != 'offline'",
  ).get(devId, role) as any;
  if (!agent) return undefined;
  return {
    ...agent,
    capabilities: JSON.parse(agent.capabilities || "[]"),
    preferences: JSON.parse(agent.preferences || "{}"),
  };
}

export function findByName(name: string): Agent | undefined {
  const db = getDb();
  return db.prepare("SELECT * FROM agents WHERE name = ?").get(name) as
    | Agent
    | undefined;
}
