import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { handleToolCall } from "../src/handlers/tools.handler.js";
import { TokenStore } from "../src/auth/token.store.js";
import { TaskStore } from "../src/tasks/task.store.js";
import { WaitManager } from "../src/tasks/wait.manager.js";
import { APIClient, APIError } from "../src/backend/api.client.js";
import { SSEClient } from "../src/backend/sse.client.js";
import type { LoginResult, SendMessageResult, Message } from "../src/backend/api.client.js";

if (typeof globalThis.crypto === "undefined") {
  Object.assign(globalThis, { crypto: webcrypto });
}

interface CallLog {
  method: string;
  args: unknown[];
}

function createTrackingMockClient() {
  const calls: CallLog[] = [];

  let correlationCounter = 0;
  let roundCounter = 0;

  const makeLoginResult = (): LoginResult => ({
    token: "jwt-token-" + Date.now(),
    dev_id: "dev-frontend",
    agent_id: "agent-frontend",
    role: "frontend",
    agent_name: "FrontendAgent",
    expires_at: new Date(Date.now() + 86400000).toISOString(),
  });

  const makeSendMessageResult = (corrId?: string): SendMessageResult => {
    correlationCounter++;
    roundCounter++;
    return {
      message_id: `msg-${correlationCounter}`,
      room_id: "room-1",
      correlation_id: corrId ?? `corr-${correlationCounter}`,
      round: roundCounter,
      status: "negotiating",
      timestamp: new Date().toISOString(),
    };
  };

  const client = new APIClient("http://localhost:0");

  client.login = async (...args) => {
    calls.push({ method: "login", args });
    return makeLoginResult();
  };

  client.sendMessage = async (...args) => {
    calls.push({ method: "sendMessage", args });
    return makeSendMessageResult(args[3] as string | undefined);
  };

  client.getMessages = async (filters) => {
    calls.push({ method: "getMessages", args: [filters] });
    const msgs: Message[] = [
      {
        id: "msg-reply",
        room_id: "room-1",
        correlation_id: "corr-1",
        type: "COUNTER",
        round: 2,
        from_dev_id: "dev-backend",
        from_role: "backend",
        to_dev_id: "dev-frontend",
        to_role: "frontend",
        content: { text: "How about this?" },
        timestamp: new Date().toISOString(),
        delivered_at: null,
        read_at: null,
      },
    ];
    return { messages: msgs };
  };

  client.heartbeat = async (...args) => {
    calls.push({ method: "heartbeat", args });
    return { agent_id: "agent-frontend", status: "online", server_time: new Date().toISOString() };
  };

  client.listRooms = async () => {
    calls.push({ method: "listRooms", args: [] });
    return [];
  };

  client.escalate = async (...args) => {
    calls.push({ method: "escalate", args });
    return makeSendMessageResult();
  };

  client.listEscalations = async (filters) => {
    calls.push({ method: "listEscalations", args: [filters] });
    return { escalations: [] };
  };

  client.getEscalation = async (id) => {
    calls.push({ method: "getEscalation", args: [id] });
    return {
      id,
      room_id: "room-1",
      correlation_id: "corr-1",
      triggered_by: "dev-frontend",
      target_dev_id: "dev-backend",
      reason: "round_limit",
      summary: null,
      priority: "medium",
      status: "pending",
      resolution: null,
      created_at: new Date().toISOString(),
      resolved_at: null,
    };
  };

  client.resolveEscalation = async (...args) => {
    calls.push({ method: "resolveEscalation", args });
    return {
      id: args[0] as string,
      room_id: "room-1",
      correlation_id: "corr-1",
      triggered_by: "dev-frontend",
      target_dev_id: "dev-backend",
      reason: "round_limit",
      summary: null,
      priority: "medium",
      status: "resolved",
      resolution: { action: args[1], instruction: args[2] },
      created_at: new Date().toISOString(),
      resolved_at: new Date().toISOString(),
    };
  };

  client.closeRoom = async (...args) => {
    calls.push({ method: "closeRoom", args });
    return {
      id: "room-1",
      status: "closed",
      created_at: new Date().toISOString(),
      closed_at: new Date().toISOString(),
      participants: [],
    };
  };

  client.getDashboard = async () => {
    calls.push({ method: "getDashboard", args: [] });
    return {
      agent_status: [],
      active_rooms: 0,
      pending_escalations: 0,
      total_messages_today: 0,
    };
  };

  return { client, calls };
}

function createMockSSEClient(): SSEClient {
  const sse = new SSEClient({
    baseUrl: "http://localhost:0",
    getToken: () => null,
    getAgentId: () => null,
    waitManager: null as unknown as WaitManager,
  });
  sse.connect = () => {};
  sse.disconnect = () => {};
  return sse;
}

function parseContent(result: { content: Array<Record<string, unknown>> }) {
  const item = result.content[0];
  assert.equal(item.type, "text");
  return JSON.parse(item.text as string);
}

const managersToCleanup: WaitManager[] = [];

describe("Integration — full flow: login → send → wait → receive → respond", () => {
  after(() => {
    for (const wm of managersToCleanup) {
      wm.shutdown();
    }
  });

  it("should complete the full message lifecycle", async () => {
    const { client, calls } = createTrackingMockClient();
    const tokenStore = new TokenStore();
    const taskStore = new TaskStore();
    const waitManager = new WaitManager(taskStore, client);
    managersToCleanup.push(waitManager);
    const sseClient = createMockSSEClient();
    const deps = { apiClient: client, tokenStore, waitManager, sseClient };

    const loginResult = await handleToolCall(
      "acp_login",
      { pin: "123456", role: "frontend", agent_name: "FrontendAgent" },
      deps,
    );
    {
      const data = parseContent(loginResult);
      assert.equal(data.role, "frontend");
      assert.equal(tokenStore.isAuthenticated(), true);
      assert.equal(calls[0].method, "login");
    }

    const sendResult = await handleToolCall(
      "acp_send",
      { to: "backend", type: "ASK", content: { text: "Can you change the schema?" } },
      deps,
    );
    {
      const data = parseContent(sendResult);
      assert.equal(data.message_id, "msg-1");
      assert.equal(data.round, 1);
      const sendCall = calls.find((c) => c.method === "sendMessage");
      assert.ok(sendCall);
    }

    const waitResult = await handleToolCall(
      "acp_wait",
      { to: "backend", timeout_seconds: 60 },
      deps,
    );
    {
      const data = parseContent(waitResult);
      assert.equal(data.status, "working");
      assert.equal(data.type, "wait");
      assert.equal(data.target_role, "backend");
    }

    await waitManager.onBackendMessage("backend", { text: "Counter offer" });

    const completedTask = waitManager.getTask(
      parseContent(waitResult).task_id,
    );
    assert.ok(completedTask);
    assert.equal(completedTask!.status, "completed");
    const taskMessages = (completedTask!.result as { messages: Message[] }).messages;
    assert.equal(taskMessages.length, 1);
    assert.equal(taskMessages[0].from_role, "backend");

    const respondResult = await handleToolCall(
      "acp_send",
      { to: "backend", type: "ACCEPT", content: { text: "Agreed!" } },
      deps,
    );
    {
      const data = parseContent(respondResult);
      assert.ok(data.message_id);
      assert.ok(data.round >= 2);
    }
  });

  it("should handle escalation flow", async () => {
    const { client, calls } = createTrackingMockClient();
    const tokenStore = new TokenStore();
    const taskStore = new TaskStore();
    const waitManager = new WaitManager(taskStore, client);
    managersToCleanup.push(waitManager);
    const sseClient = createMockSSEClient();
    const deps = { apiClient: client, tokenStore, waitManager, sseClient };

    await handleToolCall(
      "acp_login",
      { pin: "123456", role: "frontend", agent_name: "FrontendAgent" },
      deps,
    );

    const escalateResult = await handleToolCall(
      "acp_escalate",
      { to: "backend", reason: "round_limit" },
      deps,
    );
    {
      const data = parseContent(escalateResult);
      assert.ok(data.message_id);
      const escCall = calls.find((c) => c.method === "escalate");
      assert.ok(escCall);
      assert.equal((escCall!.args[0] as unknown), "backend");
    }

    const listResult = await handleToolCall(
      "acp_list_escalations",
      {},
      deps,
    );
    {
      const data = parseContent(listResult);
      assert.ok(Array.isArray(data.escalations));
    }

    const getResult = await handleToolCall(
      "acp_get_escalation",
      { escalation_id: "esc-1" },
      deps,
    );
    {
      const data = parseContent(getResult);
      assert.equal(data.id, "esc-1");
      assert.equal(data.status, "pending");
    }

    const resolveResult = await handleToolCall(
      "acp_resolve_escalation",
      { escalation_id: "esc-1", action: "override", instruction: "Use schema A" },
      deps,
    );
    {
      const data = parseContent(resolveResult);
      assert.equal(data.status, "resolved");
      assert.equal(data.resolution.action, "override");
    }
  });

  it("should handle API errors gracefully", async () => {
    const client = new APIClient("http://localhost:0");
    client.login = async () => {
      throw new APIError("AUTH_INVALID_PIN", "Invalid PIN", 401);
    };

    const tokenStore = new TokenStore();
    const taskStore = new TaskStore();
    const waitManager = new WaitManager(taskStore, client);
    managersToCleanup.push(waitManager);
    const sseClient = createMockSSEClient();
    const deps = { apiClient: client, tokenStore, waitManager, sseClient };

    const result = await handleToolCall(
      "acp_login",
      { pin: "wrong", role: "frontend" },
      deps,
    );

    assert.equal(result.isError, true);
    const data = parseContent(result);
    assert.equal(data.code, "AUTH_REQUIRED");
  });

  it("should handle send with expect_response creating a wait task", async () => {
    const { client } = createTrackingMockClient();
    const tokenStore = new TokenStore();
    const taskStore = new TaskStore();
    const waitManager = new WaitManager(taskStore, client);
    managersToCleanup.push(waitManager);
    const sseClient = createMockSSEClient();
    const deps = { apiClient: client, tokenStore, waitManager, sseClient };

    tokenStore.setToken(
      "test-token",
      new Date(Date.now() + 86400000).toISOString(),
      "agent-1",
      "dev-1",
    );

    const result = await handleToolCall(
      "acp_send",
      {
        to: "backend",
        type: "ASK",
        content: { text: "Ping" },
        expect_response: true,
      },
      deps,
      "task-wait-1",
    );

    const data = parseContent(result);
    assert.equal(data.task_id, "task-wait-1");
    assert.equal(data.status, "working");

    const task = waitManager.getTask("task-wait-1");
    assert.ok(task);
    assert.equal(task!.status, "working");
    assert.equal(task!.type, "send");
    assert.equal(task!.targetRole, "backend");

    await waitManager.onBackendMessage("backend", { text: "Pong" });

    const completed = waitManager.getTask("task-wait-1");
    assert.ok(completed);
    assert.equal(completed!.status, "completed");
  });
});
