import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { RELATED_TASK_META_KEY } from "@modelcontextprotocol/sdk/types.js";
import { APIClient, APIError } from "../backend/api.client.js";
import type { TokenStore } from "../auth/token.store.js";
import type { WaitManager } from "../tasks/wait.manager.js";
import type { SSEClient } from "../backend/sse.client.js";
import type { TaskState } from "../tasks/task.store.js";

export interface ToolsHandlerDeps {
  apiClient: APIClient;
  tokenStore: TokenStore;
  waitManager: WaitManager;
  sseClient: SSEClient;
}

function success(data: unknown): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  };
}

function err(message: string, code?: string): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify({ error: message, code }) }],
    isError: true,
  };
}

function taskResult(task: TaskState): CallToolResult {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            task_id: task.id,
            status: task.status,
            type: task.type,
            target_role: task.targetRole,
            created_at: task.createdAt.toISOString(),
          },
          null,
          2,
        ),
      },
    ],
    _meta: {
      [RELATED_TASK_META_KEY]: { taskId: task.id },
    },
  };
}

function requireAuth(tokenStore: TokenStore): CallToolResult | null {
  if (!tokenStore.isAuthenticated()) {
    return err("Not authenticated. Call acp_login first.", "AUTH_REQUIRED");
  }
  return null;
}

function wrapHandler(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  return fn().catch((e: unknown) => {
    if (e instanceof APIError) {
      if (e.statusCode === 401) {
        return err(e.message, "AUTH_REQUIRED");
      }
      return err(e.message, e.code);
    }
    console.error("Tool call error:", e);
    return err(
      e instanceof Error ? e.message : String(e),
      "-32603",
    );
  });
}

export async function handleToolCall(
  name: string,
  args: Record<string, unknown>,
  deps: ToolsHandlerDeps,
  taskToken?: string,
): Promise<CallToolResult> {
  switch (name) {
    case "acp_login":
      return wrapHandler(() => handleLogin(args, deps));
    case "acp_list_rooms":
      return wrapHandler(() => {
        const auth = requireAuth(deps.tokenStore);
        if (auth) return Promise.resolve(auth);
        return handleListRooms(deps);
      });
    case "acp_send":
      return wrapHandler(() => {
        const auth = requireAuth(deps.tokenStore);
        if (auth) return Promise.resolve(auth);
        return handleSend(args, deps, taskToken);
      });
    case "acp_wait":
      return wrapHandler(() => {
        const auth = requireAuth(deps.tokenStore);
        if (auth) return Promise.resolve(auth);
        return handleWait(args, deps);
      });
    case "acp_get_messages":
      return wrapHandler(() => {
        const auth = requireAuth(deps.tokenStore);
        if (auth) return Promise.resolve(auth);
        return handleGetMessages(args, deps);
      });
    case "acp_heartbeat":
      return wrapHandler(() => {
        const auth = requireAuth(deps.tokenStore);
        if (auth) return Promise.resolve(auth);
        return handleHeartbeat(args, deps);
      });
    case "acp_escalate":
      return wrapHandler(() => {
        const auth = requireAuth(deps.tokenStore);
        if (auth) return Promise.resolve(auth);
        return handleEscalate(args, deps);
      });
    case "acp_list_escalations":
      return wrapHandler(() => {
        const auth = requireAuth(deps.tokenStore);
        if (auth) return Promise.resolve(auth);
        return handleListEscalations(args, deps);
      });
    case "acp_get_escalation":
      return wrapHandler(() => {
        const auth = requireAuth(deps.tokenStore);
        if (auth) return Promise.resolve(auth);
        return handleGetEscalation(args, deps);
      });
    case "acp_resolve_escalation":
      return wrapHandler(() => {
        const auth = requireAuth(deps.tokenStore);
        if (auth) return Promise.resolve(auth);
        return handleResolveEscalation(args, deps);
      });
    case "acp_close_room":
      return wrapHandler(() => {
        const auth = requireAuth(deps.tokenStore);
        if (auth) return Promise.resolve(auth);
        return handleCloseRoom(args, deps);
      });
    case "acp_get_dashboard":
      return wrapHandler(() => {
        const auth = requireAuth(deps.tokenStore);
        if (auth) return Promise.resolve(auth);
        return handleGetDashboard(deps);
      });
    default:
      return err(`Unknown tool: ${name}`, "-32602");
  }
}

async function handleLogin(
  args: Record<string, unknown>,
  deps: ToolsHandlerDeps,
): Promise<CallToolResult> {
  const pin = args.pin as string | undefined;
  const role = args.role as string | undefined;

  if (!pin || !role) {
    return err("Missing required arguments: pin, role", "-32602");
  }

  const agentName = args.agent_name as string | undefined;
  const capabilities = args.capabilities as string[] | undefined;
  const preferences = args.preferences as Record<string, unknown> | undefined;

  const result = await deps.apiClient.login(pin, role, agentName, capabilities, preferences);

  deps.tokenStore.setToken(result.token, result.expires_at, result.agent_id, result.dev_id);

  deps.sseClient.connect();

  return success({
    agent_id: result.agent_id,
    dev_id: result.dev_id,
    role: result.role,
    agent_name: result.agent_name,
    expires_at: result.expires_at,
  });
}

async function handleListRooms(deps: ToolsHandlerDeps): Promise<CallToolResult> {
  const rooms = await deps.apiClient.listRooms();
  return success(rooms);
}

async function handleSend(
  args: Record<string, unknown>,
  deps: ToolsHandlerDeps,
  taskToken?: string,
): Promise<CallToolResult> {
  const to = args.to as string | undefined;
  const type = args.type as string | undefined;
  const rawContent = args.content as Record<string, unknown> | undefined;

  if (!to || !type) {
    return err("Missing required arguments: to, type", "-32602");
  }

  const content: Record<string, unknown> = {};
  if (rawContent) {
    if (rawContent.text !== undefined) content.text = rawContent.text;
    if (rawContent.action !== undefined) content.action = rawContent.action;
    if (rawContent.payload !== undefined) content.payload = rawContent.payload;
    if (rawContent.reason !== undefined) content.reason = rawContent.reason;
    if (rawContent.original_message_id !== undefined)
      content.original_message_id = rawContent.original_message_id;
  }

  const correlationId = args.correlation_id as string | undefined;
  const expectResponse = args.expect_response as boolean | undefined;

  const result = await deps.apiClient.sendMessage(to, type, content, correlationId);

  if (expectResponse === true && taskToken) {
    const task = deps.waitManager.startWait(taskToken, to, "send", 300);
    return taskResult(task);
  }

  return success(result);
}

async function handleWait(
  args: Record<string, unknown>,
  deps: ToolsHandlerDeps,
): Promise<CallToolResult> {
  const to = (args.to ?? null) as string | null;
  const timeoutSeconds = (args.timeout_seconds ?? 300) as number;
  const taskId = crypto.randomUUID();

  const task = deps.waitManager.startWait(taskId, to, "wait", timeoutSeconds);
  return taskResult(task);
}

async function handleGetMessages(
  args: Record<string, unknown>,
  deps: ToolsHandlerDeps,
): Promise<CallToolResult> {
  const filters: Record<string, unknown> = {};
  if (args.to !== undefined) filters.to_role = args.to;
  if (args.since !== undefined) filters.since = args.since;
  if (args.unread_only !== undefined) filters.unread_only = args.unread_only;
  if (args.correlation_id !== undefined) filters.correlation_id = args.correlation_id;

  const result = await deps.apiClient.getMessages(
    Object.keys(filters).length > 0 ? filters : undefined,
  );
  return success(result);
}

async function handleHeartbeat(
  args: Record<string, unknown>,
  deps: ToolsHandlerDeps,
): Promise<CallToolResult> {
  const status = args.status as string | undefined;
  const round = args.round as number | undefined;

  const result = await deps.apiClient.heartbeat(status, round);
  return success(result);
}

async function handleEscalate(
  args: Record<string, unknown>,
  deps: ToolsHandlerDeps,
): Promise<CallToolResult> {
  const to = args.to as string | undefined;
  const reason = args.reason as string | undefined;

  if (!to || !reason) {
    return err("Missing required arguments: to, reason", "-32602");
  }

  const result = await deps.apiClient.escalate(to, reason);
  return success(result);
}

async function handleListEscalations(
  args: Record<string, unknown>,
  deps: ToolsHandlerDeps,
): Promise<CallToolResult> {
  const filters: Record<string, unknown> = {};
  if (args.status !== undefined) filters.status = args.status;

  const result = await deps.apiClient.listEscalations(
    Object.keys(filters).length > 0 ? filters : undefined,
  );
  return success(result);
}

async function handleGetEscalation(
  args: Record<string, unknown>,
  deps: ToolsHandlerDeps,
): Promise<CallToolResult> {
  const escalationId = args.escalation_id as string | undefined;

  if (!escalationId) {
    return err("Missing required argument: escalation_id", "-32602");
  }

  const result = await deps.apiClient.getEscalation(escalationId);
  return success(result);
}

async function handleResolveEscalation(
  args: Record<string, unknown>,
  deps: ToolsHandlerDeps,
): Promise<CallToolResult> {
  const escalationId = args.escalation_id as string | undefined;
  const action = args.action as string | undefined;

  if (!escalationId || !action) {
    return err("Missing required arguments: escalation_id, action", "-32602");
  }

  const instruction = args.instruction as string | undefined;
  const notes = args.notes as string | undefined;

  const result = await deps.apiClient.resolveEscalation(
    escalationId,
    action,
    instruction,
    notes,
  );
  return success(result);
}

async function handleCloseRoom(
  args: Record<string, unknown>,
  deps: ToolsHandlerDeps,
): Promise<CallToolResult> {
  const to = args.to as string | undefined;
  const reason = args.reason as string | undefined;

  if (!to) {
    return err("Missing required argument: to", "-32602");
  }

  const rooms = await deps.apiClient.listRooms();
  const room = rooms.find(
    (r) =>
      r.status === "active" &&
      r.participants.some((p) => p.role === to),
  );

  if (!room) {
    return err(`No active room found with participant role: ${to}`, "-32602");
  }

  const result = await deps.apiClient.closeRoom(room.id, reason);
  return success(result);
}

async function handleGetDashboard(deps: ToolsHandlerDeps): Promise<CallToolResult> {
  const result = await deps.apiClient.getDashboard();
  return success(result);
}
