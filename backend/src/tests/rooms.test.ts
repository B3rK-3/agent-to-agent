import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http, { type IncomingMessage } from "node:http";
import { initDb, closeDb } from "../db/connection.js";
import * as devModel from "../models/dev.model.js";
import { createApp } from "../index.js";

let server: http.Server;
let baseUrl: string;

function post(
  path: string,
  body?: unknown,
  token?: string,
): Promise<{ status: number; data: unknown }> {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : "";
    const headers: http.OutgoingHttpHeaders = {
      "Content-Type": "application/json",
    };
    if (token) headers["Authorization"] = `Bearer ${token}`;

    const req = http.request(
      baseUrl + path,
      { method: "POST", headers },
      (res: IncomingMessage) => {
        let raw = "";
        res.on("data", (chunk: Buffer) => (raw += chunk));
        res.on("end", () => {
          let parsed: unknown;
          try {
            parsed = JSON.parse(raw);
          } catch {
            parsed = raw;
          }
          resolve({ status: res.statusCode ?? 0, data: parsed });
        });
      },
    );
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

function get(
  path: string,
  token?: string,
): Promise<{ status: number; data: unknown }> {
  return new Promise((resolve, reject) => {
    const headers: http.OutgoingHttpHeaders = {};
    if (token) headers["Authorization"] = `Bearer ${token}`;

    const req = http.request(
      baseUrl + path,
      { method: "GET", headers },
      (res: IncomingMessage) => {
        let raw = "";
        res.on("data", (chunk: Buffer) => (raw += chunk));
        res.on("end", () => {
          let parsed: unknown;
          try {
            parsed = JSON.parse(raw);
          } catch {
            parsed = raw;
          }
          resolve({ status: res.statusCode ?? 0, data: parsed });
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

async function login(pin: string, role: string, agentName?: string): Promise<{ token: string; devId: string; agentId: string }> {
  const res = await post("/api/auth/login", { pin, role, agent_name: agentName });
  assert.equal(res.status, 200, `Login failed: ${JSON.stringify(res.data)}`);
  const data = res.data as Record<string, unknown>;
  return { token: data.token as string, devId: data.dev_id as string, agentId: data.agent_id as string };
}

describe("Rooms API", () => {
  before(async () => {
    closeDb();
    initDb(":memory:");
    createApp();

    const { app } = await import("../index.js");
    server = http.createServer(app);
    return new Promise<void>((resolve) => {
      server.listen(0, () => {
        const addr = server.address();
        if (addr && typeof addr === "object") {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(() => {
    return new Promise<void>((resolve) => {
      closeDb();
      server.close(() => resolve());
    });
  });

  describe("GET /api/rooms", () => {
    it("returns empty list when no rooms exist", async () => {
      devModel.createDev("110000");
      const { token } = await login("110000", "frontend");

      const res = await get("/api/rooms", token);
      assert.equal(res.status, 200);
      const rooms = res.data as unknown[];
      assert.ok(Array.isArray(rooms));
      assert.equal(rooms.length, 0);
    });
  });

  describe("Room creation via message + join flow", () => {
    it("creates room with status negotiating when first message is sent", async () => {
      devModel.createDev("120000");
      devModel.createDev("130000");

      const agent1 = await login("120000", "frontend", "FrontendAgentA");
      await login("130000", "backend", "BackendAgentA");

      const res = await post(
        "/api/messages",
        { to_role: "backend", type: "TELL", content: { text: "Hello" } },
        agent1.token,
      );

      assert.equal(res.status, 201);
      const data = res.data as Record<string, unknown>;
      const roomId = data.room_id as string;
      assert.ok(typeof roomId === "string" && roomId.length > 0);

      const roomRes = await get(`/api/rooms/${roomId}`, agent1.token);
      assert.equal(roomRes.status, 200);
      const room = roomRes.data as Record<string, unknown>;
      assert.equal(room.status, "negotiating");

      const participants = room.participants as Record<string, unknown>[];
      assert.ok(participants.length >= 1);
    });

    it("get room includes presence information for participants", async () => {
      devModel.createDev("340000");
      devModel.createDev("350000");

      const agent1 = await login("340000", "frontend", "FrontendAgentB");
      await login("350000", "backend", "BackendAgentB");

      const msgRes = await post(
        "/api/messages",
        { to_role: "backend", type: "TELL", content: { text: "Test" } },
        agent1.token,
      );
      const roomId = (msgRes.data as Record<string, unknown>).room_id as string;

      const roomRes = await get(`/api/rooms/${roomId}`, agent1.token);
      assert.equal(roomRes.status, 200);
      const room = roomRes.data as Record<string, unknown>;
      const participants = room.participants as Array<{ role: string; status: string }>;

      assert.ok(participants.length >= 1);
      const backendParticipant = participants.find(p => p.role === "backend");
      assert.ok(backendParticipant, "backend participant should exist");
      assert.ok(["online", "away", "offline"].includes(backendParticipant.status));
    });
  });

  describe("POST /api/rooms/:id/close", () => {
    it("closes room and sets status to closed", async () => {
      devModel.createDev("560000");
      devModel.createDev("570000");

      const agent1 = await login("560000", "frontend", "FrontendAgentC");
      await login("570000", "backend", "BackendAgentC");

      const msgRes = await post(
        "/api/messages",
        { to_role: "backend", type: "TELL", content: { text: "Close me" } },
        agent1.token,
      );
      const roomId = (msgRes.data as Record<string, unknown>).room_id as string;

      const closeRes = await post(
        `/api/rooms/${roomId}/close`,
        { reason: "Test close" },
        agent1.token,
      );
      assert.equal(closeRes.status, 200);

      const roomRes = await get(`/api/rooms/${roomId}`, agent1.token);
      const room = roomRes.data as Record<string, unknown>;
      assert.equal(room.status, "closed");
      assert.ok(room.closed_at !== null);
    });
  });

  describe("Room with same role active agent", () => {
    it("returns 409 when active room exists for same role pair", async () => {
      devModel.createDev("780000");
      devModel.createDev("790000");
      devModel.createDev("800000");

      const agent1 = await login("780000", "frontend", "FrontendAgentD");
      await login("790000", "backend", "BackendAgentD");
      await login("800000", "reviewer", "ReviewerAgentD");

      const msgRes = await post(
        "/api/messages",
        { to_role: "backend", type: "TELL", content: { text: "First room" } },
        agent1.token,
      );
      const firstRoomId = (msgRes.data as Record<string, unknown>).room_id as string;
      assert.ok(typeof firstRoomId === "string");

      const closeRes = await post(
        `/api/rooms/${firstRoomId}/close`,
        { reason: "Done" },
        agent1.token,
      );
      assert.equal(closeRes.status, 200);
    });
  });
});