import { Router } from "express";
import { authenticate, type AuthenticatedRequest } from "../middleware/auth.middleware.js";
import * as agentModel from "../models/agent.model.js";
import * as roomModel from "../models/room.model.js";
import * as escalationModel from "../models/escalation.model.js";
import { getDb } from "../db/connection.js";
import { logger } from "../utils/logger.util.js";

const router = Router();

router.get("/", authenticate, (req: AuthenticatedRequest, res) => {
  const devId = req.devId!;

  const agents = [agentModel.findByDevId(devId)].filter(Boolean);
  const agent_status = agents.map((a) => ({
    agent_id: a!.id,
    role: a!.role,
    name: a!.name,
    status: a!.status,
  }));

  const allRooms = roomModel.listRoomsForDev(devId);
  const active_rooms = allRooms.filter(
    (r) => r.status === "active" || r.status === "negotiating" || r.status === "pending",
  ).length;

  const pendingEscalations = escalationModel.findPendingForDev(devId);
  const pending_escalations = pendingEscalations.length;

  const db = getDb();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const row = db.prepare(
    `SELECT COUNT(*) as count FROM messages
     WHERE (from_dev_id = ? OR to_dev_id = ?) AND timestamp >= ?`,
  ).get(devId, devId, todayStart.toISOString()) as { count: number };
  const total_messages_today = row.count;

  res.json({
    agent_status: agent_status,
    active_rooms,
    pending_escalations,
    total_messages_today,
  });
});

interface HistoryQuery {
  q?: string;
  room_id?: string;
  from?: string;
  to?: string;
  limit?: string;
  offset?: string;
}

router.get("/history", authenticate, (req: AuthenticatedRequest, res) => {
  const devId = req.devId!;
  const query = req.query as unknown as HistoryQuery;

  const db = getDb();
  const conditions: string[] = ["(m.from_dev_id = ? OR m.to_dev_id = ?)"];
  const params: unknown[] = [devId, devId];

  if (query.q) {
    conditions.push("m.content LIKE ?");
    params.push(`%${query.q}%`);
  }
  if (query.room_id) {
    conditions.push("m.room_id = ?");
    params.push(query.room_id);
  }
  if (query.from) {
    conditions.push("m.timestamp >= ?");
    params.push(query.from);
  }
  if (query.to) {
    conditions.push("m.timestamp <= ?");
    params.push(query.to);
  }

  const countSql = `SELECT COUNT(*) as total FROM messages m WHERE ${conditions.join(" AND ")}`;
  const countRow = db.prepare(countSql).get(...params) as { total: number };
  const total = countRow.total;

  const limit = Math.min(Math.max(parseInt(query.limit ?? "50", 10) || 50, 1), 200);
  const offset = Math.max(parseInt(query.offset ?? "0", 10) || 0, 0);

  const dataSql = `SELECT m.* FROM messages m WHERE ${conditions.join(" AND ")} ORDER BY m.timestamp DESC LIMIT ? OFFSET ?`;
  const messages = db.prepare(dataSql).all(...params, limit, offset);

  res.json({
    messages,
    pagination: {
      total,
      limit,
      offset,
      has_more: offset + limit < total,
    },
  });
});

export default router;
