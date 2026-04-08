import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type {
  CallToolResult,
  ReadResourceResult,
} from "@modelcontextprotocol/sdk/types.js";

const ROLE_ENUM = z.enum([
  "frontend",
  "backend",
  "reviewer",
  "tester",
  "architect",
  "devops",
]);

const MESSAGE_TYPE_ENUM = z.enum([
  "TELL",
  "ASK",
  "ACCEPT",
  "REJECT",
  "COUNTER",
  "ESCALATE",
  "ACK",
]);

const ESCALATION_REASON_ENUM = z.enum([
  "round_limit",
  "timeout",
  "manual",
  "rejection_loop",
  "conflict",
]);

const RESOLVE_ACTION_ENUM = z.enum([
  "override",
  "dismiss",
  "send_message",
  "close_room",
]);

const ROOM_STATUS_ENUM = z.enum([
  "pending",
  "active",
  "negotiating",
  "escalated",
  "closed",
]);

export interface ToolHandlerContext {
  backendUrl: string;
}

export function createMCPServer(backendUrl: string): McpServer {
  const server = new McpServer(
    { name: "acp-mcp-adapter", version: "0.1.0" },
    {
      capabilities: {
        tools: {},
        resources: { subscribe: true },
        tasks: {
          list: {},
          cancel: {},
          requests: { tools: { call: {} } },
        },
      },
    },
  );

  registerTools(server, backendUrl);
  registerResources(server, backendUrl);
  registerTaskHandlers(server, backendUrl);

  return server;
}

function registerTools(server: McpServer, _backendUrl: string): void {
  server.registerTool(
    "acp_login",
    {
      description:
        "Authenticate with the ACP Backend and register this agent. Must be called before any other ACP tool. PIN is provided by the human developer.",
      inputSchema: {
        pin: z.string().describe("6-digit PIN code for authentication"),
        role: ROLE_ENUM.describe("Developer role for this agent"),
        agent_name: z
          .string()
          .describe(
            "Human-readable name for this agent (e.g. 'Frontend-Dev-Alice')",
          ),
        capabilities: z
          .array(z.string())
          .optional()
          .describe("Optional list of capabilities"),
        preferences: z
          .object({
            //note: debate rounds are currently set to global default automatically, this has no effect
            debate_rounds: z.number().optional(),
            timeout_seconds: z.number().optional(),
          })
          .optional()
          .describe("Optional preferences"),
      },
    },
    async (args) => {
      return stubResponse("acp_login", args);
    },
  );

  server.registerTool(
    "acp_list_rooms",
    {
      description:
        "List all ACP rooms this agent is participating in. Can filter by room status.",
      inputSchema: {
        status: ROOM_STATUS_ENUM.optional().describe("Filter by room status"),
      },
    },
    async (args) => {
      return stubResponse("acp_list_rooms", args);
    },
  );

  server.registerTool(
    "acp_send",
    {
      description:
        "Send a message to another agent. Use to='frontend', 'backend', 'reviewer', 'tester', 'architect', or 'devops'. If expect_response is true, this creates a long-running task that completes when the other agent responds. If false, returns immediately.",
      inputSchema: {
        to: ROLE_ENUM.describe("Role of the recipient agent"),
        type: MESSAGE_TYPE_ENUM.describe("Message type"),
        content: z
          .object({
            text: z.string().describe("Human-readable message text"),
            action: z
              .string()
              .optional()
              .describe("Action type (e.g. 'schema_change')"),
            payload: z
              .record(z.unknown())
              .optional()
              .describe("Structured data (endpoint, fields, etc.)"),
            reason: z
              .string()
              .optional()
              .describe("Reason (required for REJECT, ESCALATE)"),
            original_message_id: z
              .string()
              .optional()
              .describe(
                "ID of the message being replied to (for ACCEPT/REJECT/COUNTER)",
              ),
          })
          .describe("Message content"),
        expect_response: z
          .boolean()
          .default(false)
          .describe(
            "If true, wait for the other agent to respond before completing",
          ),
      },
    },
    async (args) => {
      return stubResponse("acp_send", args);
    },
  );

  server.registerTool(
    "acp_wait",
    {
      description:
        "Wait for an incoming message from another agent. If 'to' is specified, waits for a message from that specific role. If omitted, waits for any message. Returns immediately with a task ID; completes when a message arrives or timeout expires.",
      inputSchema: {
        to: ROLE_ENUM.optional().describe(
          "Role to wait for a message from. If omitted, waits for any incoming message.",
        ),
        timeout_seconds: z
          .number()
          .default(300)
          .describe(
            "Max seconds to wait before returning with an empty result",
          ),
      },
    },
    async (args) => {
      return stubResponse("acp_wait", args);
    },
  );

  server.registerTool(
    "acp_get_messages",
    {
      description:
        "Get messages. Returns immediately with message history. Use unread_only=true to fetch only unread messages. Use to filter by conversation partner role.",
      inputSchema: {
        to: ROLE_ENUM.optional().describe(
          "Filter by conversation partner role",
        ),
        since: z
          .string()
          .optional()
          .describe("ISO timestamp — get messages after this time"),
        unread_only: z.boolean().default(false).optional(),
        correlation_id: z
          .string()
          .optional()
          .describe("Get all messages in a specific negotiation thread"),
      },
    },
    async (args) => {
      return stubResponse("acp_get_messages", args);
    },
  );

  server.registerTool(
    "acp_heartbeat",
    {
      description:
        "Send a heartbeat to the ACP Backend to maintain presence. Called automatically every 10 seconds by the adapter.",
      inputSchema: {
        status: z.string().optional().describe("Agent status update"),
        round: z.number().optional().describe("Current negotiation round"),
      },
    },
    async (args) => {
      return stubResponse("acp_heartbeat", args);
    },
  );

  server.registerTool(
    "acp_escalate",
    {
      description:
        "Trigger an escalation to human owners for the current negotiation with 'to'. Use when negotiation reaches an impasse after 3 rounds, or when a critical issue requires human intervention.",
      inputSchema: {
        to: ROLE_ENUM.describe("Role of the other agent in the negotiation"),
        reason: ESCALATION_REASON_ENUM.describe("Reason for escalation"),
        summary_requested: z
          .boolean()
          .default(true)
          .optional()
          .describe("Whether to request an AI-generated summary"),
      },
    },
    async (args) => {
      return stubResponse("acp_escalate", args);
    },
  );

  server.registerTool(
    "acp_list_escalations",
    {
      description:
        "List escalations for this developer. Can filter by escalation status.",
      inputSchema: {
        status: z
          .enum(["pending", "resolved"])
          .optional()
          .describe("Filter by escalation status"),
      },
    },
    async (args) => {
      return stubResponse("acp_list_escalations", args);
    },
  );

  server.registerTool(
    "acp_get_escalation",
    {
      description:
        "Get full details of an escalation including message history and summary.",
      inputSchema: {
        escalation_id: z.string().describe("ID of the escalation to retrieve"),
      },
    },
    async (args) => {
      return stubResponse("acp_get_escalation", args);
    },
  );

  server.registerTool(
    "acp_resolve_escalation",
    {
      description:
        "Resolve a pending escalation. Human owners use this to override agent decisions or close escalations.",
      inputSchema: {
        escalation_id: z.string().describe("ID of the escalation to resolve"),
        action: RESOLVE_ACTION_ENUM.describe(
          "Resolution action: override, dismiss, send_message, or close_room",
        ),
        instruction: z
          .string()
          .optional()
          .describe("Instruction for the agent if action is 'override'"),
        notes: z
          .string()
          .optional()
          .describe("Human's resolution notes"),
      },
    },
    async (args) => {
      return stubResponse("acp_resolve_escalation", args);
    },
  );

  server.registerTool(
    "acp_close_room",
    {
      description:
        "Close the negotiation room with a specific role and end the conversation.",
      inputSchema: {
        to: ROLE_ENUM.describe("Role of the other agent in the room"),
        reason: z.string().describe("Reason for closing the room"),
      },
    },
    async (args) => {
      return stubResponse("acp_close_room", args);
    },
  );

  server.registerTool(
    "acp_get_dashboard",
    {
      description:
        "Get overview statistics for this developer — active rooms, pending escalations, messages today.",
      inputSchema: {},
    },
    async () => {
      return stubResponse("acp_get_dashboard", {});
    },
  );
}

function registerResources(server: McpServer, _backendUrl: string): void {
  server.registerResource(
    "ACP Rooms",
    "rooms://list",
    {
      description:
        "List of all ACP rooms this agent is participating in",
      mimeType: "application/json",
    },
    async (uri) => {
      return stubResourceResponse(uri.href);
    },
  );

  server.registerResource(
    "ACP Room Details",
    new ResourceTemplate("rooms://{room_id}", { list: undefined }),
    {
      description: "Details of a specific ACP room including participants and status",
      mimeType: "application/json",
    },
    async (uri, variables) => {
      const roomId = "room_id" in variables ? variables.room_id : String(variables);
      return stubResourceResponse(`${uri.href} (room_id: ${roomId})`);
    },
  );

  server.registerResource(
    "ACP Escalations",
    "escalations://list",
    {
      description: "List of escalations for this developer",
      mimeType: "application/json",
    },
    async (uri) => {
      return stubResourceResponse(uri.href);
    },
  );

  server.registerResource(
    "ACP Escalation Details",
    new ResourceTemplate("escalations://{escalation_id}", { list: undefined }),
    {
      description: "Full escalation details including messages and summary",
      mimeType: "application/json",
    },
    async (uri, variables) => {
      const escalationId = "escalation_id" in variables ? variables.escalation_id : String(variables);
      return stubResourceResponse(`${uri.href} (escalation_id: ${escalationId})`);
    },
  );

  server.registerResource(
    "ACP Dashboard",
    "dashboard://overview",
    {
      description: "Developer dashboard overview statistics",
      mimeType: "application/json",
    },
    async (uri) => {
      return stubResourceResponse(uri.href);
    },
  );
}

function registerTaskHandlers(
  _server: McpServer,
  _backendUrl: string,
): void {
  // Task handlers for acp_wait and acp_send (expect_response=true) will be
  // implemented in Phase 8 (Step 31-32) when TaskStore and WaitManager are ready.
  // For now, tools respond synchronously as stubs.
}

function stubResponse(
  toolName: string,
  args: Record<string, unknown>,
): CallToolResult {
  return {
    content: [
      {
        type: "text",
        text: `[ACP Stub] ${toolName} called with: ${JSON.stringify(args)}. Tool handlers will be connected to the backend API client in Phase 8+.`,
      },
    ],
  };
}

function stubResourceResponse(identifier: string): ReadResourceResult {
  return {
    contents: [
      {
        uri: identifier,
        mimeType: "application/json",
        text: JSON.stringify({
          status: "stub",
          message:
            "Resource handler not yet connected to backend. Will be implemented in Phase 8+.",
        }),
      },
    ],
  };
}

export type { CallToolResult, ReadResourceResult };
