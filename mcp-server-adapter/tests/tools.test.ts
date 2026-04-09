import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { handleToolCall } from "../src/handlers/tools.handler.js";
import type { ToolsHandlerDeps } from "../src/handlers/tools.handler.js";
import { TokenStore } from "../src/auth/token.store.js";
import { TaskStore } from "../src/tasks/task.store.js";

if (typeof globalThis.crypto === "undefined") {
  Object.assign(globalThis, { crypto: webcrypto });
}
import { WaitManager } from "../src/tasks/wait.manager.js";
import { APIClient } from "../src/backend/api.client.js";
import { SSEClient } from "../src/backend/sse.client.js";
import type { LoginResult, SendMessageResult, Message } from "../src/backend/api.client.js";

function createMockAPIClient() {
  let loginResult: LoginResult = {
    token: "mock-jwt-token",
    dev_id: "dev-1",
    agent_id: "agent-1",
    role: "frontend",
    agent_name: "TestAgent",
    expires_at: new Date(Date.now() + 86400000).toISOString(),
  };

  let sendMessageResult: SendMessageResult = {
    message_id: "msg-1",
    room_id: "room-1",
    correlation_id: "corr-1",
    round: 1,
    status: "negotiating",
    timestamp: new Date().toISOString(),
  };

  const messagesResult: { messages: Message[] } = {
    messages: [
      {
        id: "msg-1",
        room_id: "room-1",
        correlation_id: "corr-1",
        type: "ASK",
        round: 1,
        from_dev_id: "dev-2",
        from_role: "backend",
        to_dev_id: "dev-1",
        to_role: "frontend",
        content: { text: "Hello" },
        timestamp: new Date().toISOString(),
        delivered_at: null,
        read_at: null,
      },
    ],
  };

  const client = new APIClient("http://localhost:0");

  client.login = async () => loginResult;
  client.sendMessage = async () => sendMessageResult;
  client.getMessages = async () => messagesResult;
  client.heartbeat = async () => ({
    agent_id: "agent-1",
    status: "online",
    server_time: new Date().toISOString(),
  });
  client.escalate = async () => sendMessageResult;
  client.listEscalations = async () => ({
    escalations: [],
  });
  client.getEscalation = async () => ({
    id: "esc-1",
    room_id: "room-1",
    correlation_id: "corr-1",
    triggered_by: "dev-1",
    target_dev_id: "dev-2",
    reason: "round_limit",
    summary: null,
    priority: "medium",
    status: "pending",
    resolution: null,
    created_at: new Date().toISOString(),
    resolved_at: null,
  });
  client.resolveEscalation = async () => ({
    id: "esc-1",
    room_id: "room-1",
    correlation_id: "corr-1",
    triggered_by: "dev-1",
    target_dev_id: "dev-2",
    reason: "round_limit",
    summary: null,
    priority: "medium",
    status: "resolved",
    resolution: { action: "override", instruction: "Do X" },
    created_at: new Date().toISOString(),
    resolved_at: new Date().toISOString(),
  });
  client.listRooms = async () => [];
  client.closeRoom = async () => ({
    id: "room-1",
    status: "closed",
    created_at: new Date().toISOString(),
    closed_at: new Date().toISOString(),
    participants: [],
  });
  client.getDashboard = async () => ({
    agent_status: [],
    active_rooms: 0,
    pending_escalations: 0,
    total_messages_today: 0,
  });

  return { client, setLoginResult: (r: LoginResult) => { loginResult = r; }, setSendMessageResult: (r: SendMessageResult) => { sendMessageResult = r; } };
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

function createDeps(): ToolsHandlerDeps & { cleanup: () => void } {
  const { client } = createMockAPIClient();
  const tokenStore = new TokenStore();
  const taskStore = new TaskStore();
  const waitManager = new WaitManager(taskStore, client);
  const sseClient = createMockSSEClient();

  return { apiClient: client, tokenStore, waitManager, sseClient, cleanup: () => waitManager.shutdown() };
}

function parseContent(result: { content: Array<Record<string, unknown>> }) {
  const item = result.content[0];
  assert.equal(item.type, "text");
  return JSON.parse(item.text as string);
}

describe("Tools Handler — acp_login", () => {
  let deps: ReturnType<typeof createDeps>;

  beforeEach(() => {
    deps = createDeps();
  });

  afterEach(() => {
    deps.cleanup();
  });

  it("should login and store token on success", async () => {
    const result = await handleToolCall(
      "acp_login",
      { pin: "123456", role: "frontend", agent_name: "TestAgent" },
      deps,
    );

    const data = parseContent(result);
    assert.equal(data.agent_id, "agent-1");
    assert.equal(data.dev_id, "dev-1");
    assert.equal(data.role, "frontend");

    assert.equal(deps.tokenStore.getToken(), "mock-jwt-token");
    assert.equal(deps.tokenStore.getAgentId(), "agent-1");
    assert.equal(deps.tokenStore.getDevId(), "dev-1");
  });

  it("should return error when pin is missing", async () => {
    const result = await handleToolCall(
      "acp_login",
      { role: "frontend" },
      deps,
    );

    assert.equal(result.isError, true);
    const data = parseContent(result);
    assert.equal(data.code, "-32602");
  });

  it("should return error when role is missing", async () => {
    const result = await handleToolCall(
      "acp_login",
      { pin: "123456" },
      deps,
    );

    assert.equal(result.isError, true);
    const data = parseContent(result);
    assert.equal(data.code, "-32602");
  });
});

describe("Tools Handler — acp_send", () => {
  let deps: ReturnType<typeof createDeps>;

  beforeEach(() => {
    deps = createDeps();
    deps.tokenStore.setToken(
      "test-token",
      new Date(Date.now() + 86400000).toISOString(),
      "agent-1",
      "dev-1",
    );
  });

  afterEach(() => {
    deps.cleanup();
  });

  it("should send message and return message_id when expect_response=false", async () => {
    const result = await handleToolCall(
      "acp_send",
      {
        to: "backend",
        type: "ASK",
        content: { text: "Hello" },
        expect_response: false,
      },
      deps,
    );

    const data = parseContent(result);
    assert.equal(data.message_id, "msg-1");
    assert.equal(data.room_id, "room-1");
    assert.equal(data.round, 1);
    assert.ok(!result.isError);
  });

  it("should return task metadata when expect_response=true with taskToken", async () => {
    const result = await handleToolCall(
      "acp_send",
      {
        to: "backend",
        type: "ASK",
        content: { text: "Hello" },
        expect_response: true,
      },
      deps,
      "task-abc",
    );

    const data = parseContent(result);
    assert.equal(data.task_id, "task-abc");
    assert.equal(data.status, "working");
    assert.equal(data.target_role, "backend");

    const task = deps.waitManager.getTask("task-abc");
    assert.ok(task);
    assert.equal(task!.status, "working");
    assert.equal(task!.targetRole, "backend");
    assert.equal(task!.type, "send");
  });

  it("should return error when not authenticated", async () => {
    deps.tokenStore.clear();

    const result = await handleToolCall(
      "acp_send",
      { to: "backend", type: "ASK", content: { text: "Hi" } },
      deps,
    );

    assert.equal(result.isError, true);
    const data = parseContent(result);
    assert.equal(data.code, "AUTH_REQUIRED");
  });

  it("should return error when required args missing", async () => {
    const result = await handleToolCall(
      "acp_send",
      { content: { text: "Hi" } },
      deps,
    );

    assert.equal(result.isError, true);
    const data = parseContent(result);
    assert.equal(data.code, "-32602");
  });
});

describe("Tools Handler — acp_wait", () => {
  let deps: ReturnType<typeof createDeps>;

  beforeEach(() => {
    deps = createDeps();
    deps.tokenStore.setToken(
      "test-token",
      new Date(Date.now() + 86400000).toISOString(),
      "agent-1",
      "dev-1",
    );
  });

  afterEach(() => {
    deps.cleanup();
  });

  it("should return task metadata with working status", async () => {
    const result = await handleToolCall(
      "acp_wait",
      { to: "backend", timeout_seconds: 60 },
      deps,
    );

    const data = parseContent(result);
    assert.equal(data.status, "working");
    assert.equal(data.type, "wait");
    assert.equal(data.target_role, "backend");
    assert.ok(data.task_id);
  });

  it("should return task with null target_role when to is omitted", async () => {
    const result = await handleToolCall(
      "acp_wait",
      { timeout_seconds: 60 },
      deps,
    );

    const data = parseContent(result);
    assert.equal(data.status, "working");
    assert.equal(data.target_role, null);
  });

  it("should return error when not authenticated", async () => {
    deps.tokenStore.clear();

    const result = await handleToolCall(
      "acp_wait",
      { timeout_seconds: 60 },
      deps,
    );

    assert.equal(result.isError, true);
    const data = parseContent(result);
    assert.equal(data.code, "AUTH_REQUIRED");
  });
});

describe("Tools Handler — acp_get_messages", () => {
  let deps: ReturnType<typeof createDeps>;

  beforeEach(() => {
    deps = createDeps();
    deps.tokenStore.setToken(
      "test-token",
      new Date(Date.now() + 86400000).toISOString(),
      "agent-1",
      "dev-1",
    );
  });

  afterEach(() => {
    deps.cleanup();
  });

  it("should return filtered messages", async () => {
    const result = await handleToolCall(
      "acp_get_messages",
      { to: "backend", unread_only: true },
      deps,
    );

    const data = parseContent(result);
    assert.ok(Array.isArray(data.messages));
    assert.equal(data.messages.length, 1);
    assert.equal(data.messages[0].from_role, "backend");
  });

  it("should return all messages when no filters provided", async () => {
    const result = await handleToolCall(
      "acp_get_messages",
      {},
      deps,
    );

    const data = parseContent(result);
    assert.ok(Array.isArray(data.messages));
  });

  it("should return error when not authenticated", async () => {
    deps.tokenStore.clear();

    const result = await handleToolCall(
      "acp_get_messages",
      {},
      deps,
    );

    assert.equal(result.isError, true);
    const data = parseContent(result);
    assert.equal(data.code, "AUTH_REQUIRED");
  });
});

describe("Tools Handler — unknown tool", () => {
  it("should return error for unknown tool name", async () => {
    const deps = createDeps();
    const result = await handleToolCall(
      "acp_nonexistent",
      {},
      deps,
    );

    assert.equal(result.isError, true);
    const data = parseContent(result);
    assert.equal(data.code, "-32602");
    assert.ok(data.error.includes("Unknown tool"));
  });
});
