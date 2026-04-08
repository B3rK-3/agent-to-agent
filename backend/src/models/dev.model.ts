import { v4 as uuid } from "uuid";
import { getDb } from "../db/connection.js";
import bcrypt from "bcrypt";

export interface Dev {
  id: string;
  pin_hash: string;
  created_at: string;
  last_login: string | null;
}

export function createDev(pin: string): Dev {
  const db = getDb();
  const id = uuid();
  const pin_hash = bcrypt.hashSync(pin, 10);
  const now = new Date().toISOString();
  db.prepare(
    "INSERT INTO devs (id, pin_hash, created_at) VALUES (?, ?, ?)",
  ).run(id, pin_hash, now);
  return { id, pin_hash, created_at: now, last_login: null };
}

export function findByPin(pin: string): Dev | undefined {
  const db = getDb();
  const rows = db.prepare("SELECT * FROM devs").all() as Dev[];
  return rows.find((d) => bcrypt.compareSync(pin, d.pin_hash));
}

export function findById(id: string): Dev | undefined {
  const db = getDb();
  return db.prepare("SELECT * FROM devs WHERE id = ?").get(id) as
    | Dev
    | undefined;
}

export function updateLastLogin(id: string): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare("UPDATE devs SET last_login = ? WHERE id = ?").run(now, id);
}
