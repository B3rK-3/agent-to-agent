import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { initDb, closeDb, getDb } from "../src/db/connection.js";
import * as devModel from "../src/models/dev.model.js";
import * as agentModel from "../src/models/agent.model.js";
import * as messageService from "../src/services/message.service.js";
import { setSSEManager } from "../src/services/message.service.js";
import * as escalationService from "../src/services/escalation.service.js";
import { SSEConnectionManager } from "../src/sse/sse.manager.js";

function createTestDev(pin: string, role: string) {
  const dev = devModel.createDev(pin);
  const agent = agentModel.registerAgent(dev.id, role, `${role}-agent-${dev.id.slice(0, 4)}`);
  agentModel.updateStatus(agent.id, "online");
  agentModel.updateHeartbeat(agent.id);
  return { dev, agent };
}

function resetDatabase() {
  const db = getDb();
  db.exec("DELETE FROM escalations");
  db.exec("DELETE FROM messages");
  db.exec("DELETE FROM room_participants");
  db.exec("DELETE FROM rooms");
  db.exec("DELETE FROM agents");
  db.exec("DELETE FROM devs");
}

describe("Message Service", () => {
  let frontend: ReturnType<typeof createTestDev>;
  let backend: ReturnType<typeof createTestDev>;
  let sseManager: SSEConnectionManager;

  before(() => {
    initDb(":memory:");
    sseManager = new SSEConnectionManager();
    setSSEManager(sseManager);
  });

  after(() => {
    sseManager.shutdown();
    closeDb();
  });

  beforeEach(() => {
    resetDatabase();
    frontend = createTestDev("1111", "frontend");
    backend = createTestDev("2222", "backend");
  });

  it("should send ASK and create message with round 1 and correlation_id", () => {
    const result = messageService.sendMessage(
      frontend.dev.id,
      "frontend",
      "backend",
      "ASK",
      { text: "Can you change the schema?" },
    );

    assert.equal(result.round, 1);
    assert.ok(result.correlation_id, "correlation_id should be assigned");
    assert.ok(result.message_id);
    assert.ok(result.room_id);
    assert.equal(result.status, "negotiating");

    const messages = messageService.getMessages(frontend.dev.id, {});
    assert.equal(messages.length, 1);
    assert.equal(messages[0].type, "ASK");
    assert.equal(messages[0].round, 1);
  });

  it("should send COUNTER and increment round to 2", () => {
    const first = messageService.sendMessage(
      frontend.dev.id,
      "frontend",
      "backend",
      "ASK",
      { text: "Can you change the schema?" },
    );

    const second = messageService.sendMessage(
      backend.dev.id,
      "backend",
      "frontend",
      "COUNTER",
      { text: "How about a different approach?" },
      first.correlation_id,
    );

    assert.equal(second.round, 2);
    assert.equal(second.correlation_id, first.correlation_id);

    const messages = messageService.getMessages(frontend.dev.id, {
      correlation_id: first.correlation_id,
    });
    assert.equal(messages.length, 2);
    assert.equal(messages[0].type, "ASK");
    assert.equal(messages[1].type, "COUNTER");
  });

  it("should allow ACCEPT to conclude negotiation", () => {
    const first = messageService.sendMessage(
      frontend.dev.id,
      "frontend",
      "backend",
      "ASK",
      { text: "Can you change the schema?" },
    );

    messageService.sendMessage(
      backend.dev.id,
      "backend",
      "frontend",
      "COUNTER",
      { text: "How about this?" },
      first.correlation_id,
    );

    const accept = messageService.sendMessage(
      frontend.dev.id,
      "frontend",
      "backend",
      "ACCEPT",
      { text: "Agreed!" },
      first.correlation_id,
    );

    assert.equal(accept.round, 3);

    const messages = messageService.getMessages(frontend.dev.id, {
      correlation_id: first.correlation_id,
    });
    assert.equal(messages.length, 3);
    const lastMsg = messages[messages.length - 1];
    assert.equal(lastMsg.type, "ACCEPT");
  });

  it("should create escalation record on ESCALATE message", () => {
    const first = messageService.sendMessage(
      frontend.dev.id,
      "frontend",
      "backend",
      "ASK",
      { text: "Change the API?" },
    );

    const escalate = messageService.sendMessage(
      frontend.dev.id,
      "frontend",
      "backend",
      "ESCALATE",
      { text: "Cannot agree", reason: "Irreconcilable differences" },
      first.correlation_id,
    );

    assert.ok(escalate.message_id);

    const escalations = escalationService.getEscalations(backend.dev.id);
    assert.equal(escalations.length, 1);
    assert.equal(escalations[0].room_id, first.room_id);
    assert.equal(escalations[0].status, "pending");
  });

  it("should auto-escalate room when round limit is exceeded", () => {
    const first = messageService.sendMessage(
      frontend.dev.id,
      "frontend",
      "backend",
      "ASK",
      { text: "Round 1" },
    );

    const corrId = first.correlation_id;

    messageService.sendMessage(
      backend.dev.id,
      "backend",
      "frontend",
      "COUNTER",
      { text: "Round 2" },
      corrId,
    );

    messageService.sendMessage(
      frontend.dev.id,
      "frontend",
      "backend",
      "COUNTER",
      { text: "Round 3" },
      corrId,
    );

    const result = messageService.sendMessage(
      backend.dev.id,
      "backend",
      "frontend",
      "COUNTER",
      { text: "Round 4 — should auto-escalate" },
      corrId,
    );

    assert.equal(result.round, 4);

    const escalations = escalationService.getEscalations(backend.dev.id);
    assert.equal(escalations.length, 1);
    assert.equal(escalations[0].room_id, first.room_id);
    assert.equal(escalations[0].status, "pending");
    assert.equal(escalations[0].reason, "round_limit");

    const room = getDb().prepare("SELECT status FROM rooms WHERE id = ?").get(first.room_id) as { status: string };
    assert.equal(room.status, "escalated");
  });

  it("should get unread messages filtered correctly", () => {
    messageService.sendMessage(
      frontend.dev.id,
      "frontend",
      "backend",
      "ASK",
      { text: "Hello backend" },
    );

    const allMessages = messageService.getMessages(backend.dev.id, {});
    assert.equal(allMessages.length, 1);

    const unread = messageService.getMessages(backend.dev.id, {
      unread_only: true,
    });
    assert.equal(unread.length, 1);
    assert.equal(unread[0].read_at, null);

    const unreadFrontend = messageService.getMessages(frontend.dev.id, {
      unread_only: true,
    });
    assert.equal(unreadFrontend.length, 0);
  });

  it("should mark message as read with read_at timestamp", () => {
    const result = messageService.sendMessage(
      frontend.dev.id,
      "frontend",
      "backend",
      "ASK",
      { text: "Please review" },
    );

    const beforeRead = messageService.getMessages(backend.dev.id, {
      unread_only: true,
    });
    assert.equal(beforeRead.length, 1);

    messageService.markRead(result.message_id, backend.dev.id);

    const afterRead = messageService.getMessages(backend.dev.id, {
      unread_only: true,
    });
    assert.equal(afterRead.length, 0);

    const msg = messageService.getMessage(result.message_id, backend.dev.id);
    assert.ok(msg.read_at, "read_at should be set");
  });

  it("should broadcast SSE event when new message is sent", () => {
    const broadcastSpy: { roomId: string | null; eventType: string | null; data: unknown } = {
      roomId: null,
      eventType: null,
      data: null,
    };

    const originalBroadcast = sseManager.broadcastToRoom.bind(sseManager);
    sseManager.broadcastToRoom = (
      roomId: string,
      eventType: string,
      data: unknown,
    ) => {
      broadcastSpy.roomId = roomId;
      broadcastSpy.eventType = eventType;
      broadcastSpy.data = data;
    };

    try {
      const result = messageService.sendMessage(
        frontend.dev.id,
        "frontend",
        "backend",
        "ASK",
        { text: "SSE test" },
      );

      assert.equal(broadcastSpy.eventType, "message");
      assert.equal(broadcastSpy.roomId, result.room_id);
      assert.ok(broadcastSpy.data);
      const data = broadcastSpy.data as { message: unknown; room_id: string };
      assert.equal(data.room_id, result.room_id);
    } finally {
      sseManager.broadcastToRoom = originalBroadcast;
    }
  });
});
