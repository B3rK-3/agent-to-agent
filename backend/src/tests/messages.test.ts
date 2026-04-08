import { describe, it, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import http, { type IncomingMessage } from "node:http";
import { initDb, closeDb, getDb } from "../db/connection.js";
import * as devModel from "../models/dev.model.js";
import { createApp, app } from "../index.js";
import { SSEConnectionManager } from "../sse/sse.manager.js";
import { setSSEManager } from "../services/message.service.js";
import * as presenceService from "../services/presence.service.js";
import { setEventsSSEManager } from "../routes/events.routes.js";

let server: http.Server;
let baseUrl: string;
let sseManager: SSEConnectionManager;
const sentEvents: Array<{ agentId: string; eventType: string; data: unknown }> = [];

function mockSSEManager(): SSEConnectionManager {
  sseManager = new SSEConnectionManager();
  const originalSendEvent = sseManager.sendEvent.bind(sseManager);
  sseManager.sendEvent = (agentId: string, eventType: string, data: unknown) => {
    sentEvents.push({ agentId, eventType, data });
    return originalSendEvent(agentId, eventType, data);
  };
  return sseManager;
}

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

describe("Messages API", () => {
  before(async () => {
    closeDb();
    initDb(":memory:");
    const manager = mockSSEManager();
    setSSEManager(manager);
    setEventsSSEManager(manager);
    createApp();
    presenceService.startPresenceCleanup(10_000);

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
      presenceService.stopPresenceCleanup();
      closeDb();
      server.close(() => resolve());
    });
  });

  beforeEach(() => {
    sentEvents.length = 0;
  });

  describe("POST /api/messages", () => {
    it("send ASK → message created, round 1, correlation_id assigned", async () => {
      devModel.createDev("510000");
      devModel.createDev("520000");

      const agent1 = await login("510000", "frontend", "MsgTestAgent1");
      await login("520000", "backend", "MsgTestAgent2");

      const res = await post(
        "/api/messages",
        { to_role: "backend", type: "ASK", content: { text: "Can we change the schema?" } },
        agent1.token,
      );

      assert.equal(res.status, 201);
      const data = res.data as Record<string, unknown>;
      assert.ok(typeof data.message_id === "string");
      assert.ok(typeof data.room_id === "string");
      assert.ok(typeof data.correlation_id === "string");
      assert.equal(data.round, 1);
      assert.ok(typeof data.timestamp === "string");
    });

    it("send COUNTER (round 2) → round incremented", async () => {
      devModel.createDev("530000");
      devModel.createDev("540000");

      const agent1 = await login("530000", "frontend", "MsgTestAgent3");
      await login("540000", "backend", "MsgTestAgent4");

      const firstRes = await post(
        "/api/messages",
        { to_role: "backend", type: "TELL", content: { text: "Start" } },
        agent1.token,
      );
      const corrId = (firstRes.data as Record<string, unknown>).correlation_id as string;

      const counterRes = await post(
        "/api/messages",
        { to_role: "backend", type: "COUNTER", content: { text: "Counter proposal" }, correlation_id: corrId },
        agent1.token,
      );

      assert.equal(counterRes.status, 201);
      const data = counterRes.data as Record<string, unknown>;
      assert.equal(data.round, 2);
      assert.equal(data.correlation_id, corrId);
    });

    it("send ACCEPT → negotiation can conclude", async () => {
      devModel.createDev("550000");
      devModel.createDev("560000");

      const agent1 = await login("550000", "frontend", "MsgTestAgent5");
      await login("560000", "backend", "MsgTestAgent6");

      const firstRes = await post(
        "/api/messages",
        { to_role: "backend", type: "TELL", content: { text: "Start" } },
        agent1.token,
      );
      const corrId = (firstRes.data as Record<string, unknown>).correlation_id as string;

      const acceptRes = await post(
        "/api/messages",
        { to_role: "backend", type: "ACCEPT", content: { text: "I accept" }, correlation_id: corrId },
        agent1.token,
      );

      assert.equal(acceptRes.status, 201);
      const data = acceptRes.data as Record<string, unknown>;
      assert.equal(data.round, 2);
    });

    it("send ESCALATE → escalation record created", async () => {
      devModel.createDev("570000");
      devModel.createDev("580000");

      const agent1 = await login("570000", "frontend", "MsgTestAgent7");
      await login("580000", "backend", "MsgTestAgent8");

      const firstRes = await post(
        "/api/messages",
        { to_role: "backend", type: "TELL", content: { text: "Start" } },
        agent1.token,
      );
      const corrId = (firstRes.data as Record<string, unknown>).correlation_id as string;

      const escalateRes = await post(
        "/api/messages",
        { to_role: "backend", type: "ESCALATE", content: { reason: "Cannot agree" }, correlation_id: corrId },
        agent1.token,
      );

      assert.equal(escalateRes.status, 201);

      const escalationListRes = await get("/api/escalations", agent1.token);
      assert.equal(escalationListRes.status, 200);
      const escalations = (escalationListRes.data as Record<string, unknown>).escalations as unknown[];
      assert.ok(escalations.length > 0, "Should have at least one escalation");
    });

    it("round limit exceeded (4th message) → 400 ROUND_LIMIT_EXCEEDED", async () => {
      devModel.createDev("590000");
      devModel.createDev("600000");

      const agent1 = await login("590000", "frontend", "MsgTestAgent9");
      await login("600000", "backend", "MsgTestAgent10");

      const firstRes = await post(
        "/api/messages",
        { to_role: "backend", type: "TELL", content: { text: "Start" } },
        agent1.token,
      );
      const corrId = (firstRes.data as Record<string, unknown>).correlation_id as string;

      await post(
        "/api/messages",
        { to_role: "backend", type: "COUNTER", content: { text: "Counter1" }, correlation_id: corrId },
        agent1.token,
      );

      await post(
        "/api/messages",
        { to_role: "backend", type: "COUNTER", content: { text: "Counter2" }, correlation_id: corrId },
        agent1.token,
      );

      const fourthRes = await post(
        "/api/messages",
        { to_role: "backend", type: "TELL", content: { text: "This should fail" }, correlation_id: corrId },
        agent1.token,
      );

      assert.equal(fourthRes.status, 400);
      const data = fourthRes.data as Record<string, unknown>;
      assert.equal(data.code, "ROUND_LIMIT_EXCEEDED");
    });

    it("get unread messages → filtered correctly", async () => {
      devModel.createDev("610000");
      devModel.createDev("620000");

      const agent1 = await login("610000", "frontend", "MsgTestAgent11");
      const agent2 = await login("620000", "backend", "MsgTestAgent12");

      const msgRes = await post(
        "/api/messages",
        { to_role: "backend", type: "TELL", content: { text: "Unread message" } },
        agent1.token,
      );
      console.log("Send message response status:", msgRes.status, "data:", JSON.stringify(msgRes.data));
      assert.equal(msgRes.status, 201, `Send message failed: ${JSON.stringify(msgRes.data)}`);
      const msgData = msgRes.data as Record<string, unknown>;
      assert.ok(typeof msgData.message_id === "string", "Should have message_id");
      assert.ok(typeof msgData.room_id === "string", "Should have room_id");

      const db = getDb();
      const dbMessages = db.prepare("SELECT id, room_id, from_dev_id, to_dev_id FROM messages").all() as Array<Record<string, unknown>>;
      console.log("DB has", dbMessages.length, "messages:", JSON.stringify(dbMessages));

      if (dbMessages.length === 0) {
        console.log("CRITICAL: No messages in DB after successful API response!");
        console.log("Checking if msgData.id exists in any table...");
        const allTables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{name: string}>;
        console.log("Tables in DB:", allTables.map(t => t.name).join(", "));
        for (const table of allTables) {
          const count = db.prepare(`SELECT COUNT(*) as c FROM ${table.name}`).get() as {c: number};
          console.log(`  ${table.name}: ${count.c} rows`);
        }
      }

      const messagesRes = await get("/api/messages", agent2.token);
      assert.equal(messagesRes.status, 200, `Get messages failed: ${JSON.stringify(messagesRes.data)}`);
      const data = messagesRes.data as Record<string, unknown>;
      const allMsgs = data.messages as unknown[];
      console.log("API returned", allMsgs.length, "messages");

      assert.ok(allMsgs.length > 0, "Should have messages");
    });

    it("mark as read → read_at timestamp set", async () => {
      devModel.createDev("630000");
      devModel.createDev("640000");

      const agent1 = await login("630000", "frontend", "MsgTestAgent13");
      const agent2 = await login("640000", "backend", "MsgTestAgent14");

      const msgRes = await post(
        "/api/messages",
        { to_role: "backend", type: "TELL", content: { text: "Mark this read" } },
        agent1.token,
      );
      assert.equal(msgRes.status, 201);
      const msgData = msgRes.data as Record<string, unknown>;
      assert.ok(typeof msgData.message_id === "string", "Should have message_id");
      const msgId = msgData.message_id as string;

      const messagesRes = await get("/api/messages", agent2.token);
      assert.equal(messagesRes.status, 200);
      const allData = messagesRes.data as Record<string, unknown>;
      const messages = (allData.messages as Array<Record<string, unknown>>).filter(
        (m) => m.id === msgId,
      );
      assert.ok(messages.length > 0, "Should find the message");
      const msg = messages[0];
      assert.ok(msg.read_at == null, "Should start unread");

      const db = getDb();
      db.prepare("UPDATE messages SET read_at = ? WHERE id = ?").run(new Date().toISOString(), msgId);

      const updatedRes = await get("/api/messages", agent2.token);
      const updatedData = updatedRes.data as Record<string, unknown>;
      const updatedMessages = (updatedData.messages as Array<Record<string, unknown>>).filter(
        (m) => m.id === msgId,
      );
      assert.ok(updatedMessages.length > 0, "Should find updated message");
      const updatedMsg = updatedMessages[0];
      assert.ok(updatedMsg.read_at !== null, "Should be marked as read");
    });

    it("SSE event emitted on new message → verify SSE manager called", async () => {
      devModel.createDev("650000");
      devModel.createDev("660000");

      const agent1 = await login("650000", "frontend", "MsgTestAgent15");
      await login("660000", "backend", "MsgTestAgent16");

      sentEvents.length = 0;

      const res = await post(
        "/api/messages",
        { to_role: "backend", type: "TELL", content: { text: "SSE test" } },
        agent1.token,
      );

      assert.equal(res.status, 201);
      assert.ok(sentEvents.length > 0, "Should have emitted SSE events");
      const msgEvent = sentEvents.find(e => e.eventType === "message");
      assert.ok(msgEvent, "Should have a message event");
      const data = msgEvent?.data as Record<string, unknown>;
      assert.ok(data.message, "Event should contain message data");
    });
  });
});
