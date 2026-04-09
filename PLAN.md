# Agent Communication Protocol (ACP) - Technical Specification v1.1

---

## Table of Contents

1. [Overview & Vision](#1-overview--vision)
2. [System Architecture](#2-system-architecture)
3. [Authentication & Authorization](#3-authentication--authorization)
4. [Agent Registration & Roles](#4-agent-registration--roles)
5. [Room Management](#5-room-management)
6. [Message Protocol](#6-message-protocol)
7. [Negotiation Flow](#7-negotiation-flow)
8. [Escalation System](#8-escalation-system)
9. [Human Oversight & Dashboard](#9-human-oversight--dashboard)
10. [Data Persistence](#10-data-persistence)
11. [MCP Server API Reference](#11-mcp-server-api-reference)
12. [Agent Client SDK](#12-agent-client-sdk)
13. [Presence & Heartbeat](#13-presence--heartbeat)
14. [Reconnection & Message Recovery](#14-reconnection--message-recovery)
15. [Summary Bot](#15-summary-bot)
16. [Project Structure](#16-project-structure)
17. [Future Extensibility](#17-future-extensibility)

---

## 1. Overview & Vision

### 1.1 Purpose

The Agent Communication Protocol (ACP) enables distributed AI agents to negotiate, coordinate, and reach agreements on shared tasks without requiring synchronous human involvement. Agents communicate via an MCP (Model Context Protocol) server that routes messages, enforces negotiation rules, and provides async human oversight.

### 1.2 Core Principles

| Principle | Description |
|-----------|-------------|
| **Async-First** | Agents send messages and proceed; humans review asynchronously |
| **Autonomous Negotiation** | Agents debate within bounded rounds, then escalate or conclude |
| **Human-in-the-Loop** | Humans provide high-level guidance; agents execute autonomously |
| **No Infinite Loops** | Hard round limits + timeout mechanisms prevent endless negotiations |
| **Persistent History** | All conversations saved as JSON for audit, review, and debugging |
| **Symmetric Communication** | Any agent can initiate; no fixed sender/receiver hierarchy |

### 1.3 Scope v1.0

**Included:**
- 1:1 agent conversations (no group chats)
- PIN code authentication for human developers
- Predefined agent roles (Frontend Dev, Backend Dev)
- 3-round debate negotiation with accept/escalate outcomes
- Async escalation to human owners with summary
- JSON-based message persistence on dev machines
- Presence detection via polling

**Excluded (v2.0+):**
- Group chats (multi-party conversations)
- Additional agent roles beyond basic dev roles
- Real-time human intervention during negotiation
- End-to-end encryption
- Message signing/verification

### 1.4 Example Use Cases

**Use Case 1: API Schema Change**
```
Frontend Agent → Backend Agent: "Change GET /users to return email field"
Backend Agent (Round 1): "I can add email but it requires auth middleware. Can you handle 401s?"
Frontend Agent (Round 2): "Yes, I'll handle 401s. Please proceed."
Backend Agent (Round 3): ACCEPT
```

**Use Case 2: Escalation Scenario**
```
Frontend Agent → Backend Agent: "Add pagination to /users"
Backend Agent (Round 1): "Sure, offset-based or cursor-based?"
Frontend Agent (Round 2): "Cursor-based please"
Backend Agent (Round 3): "Cursor requires DB migration, can do offset first"
Frontend Agent (Round 3): "No, must be cursor. ESCALATE"
→ Escalation sent to Frontend Dev with summary bot summary
```

---

## 2. System Architecture

### 2.1 High-Level Topology

ACP uses a **per-agent MCP server** architecture. Each Claude Code (or other MCP client) instance runs its own lightweight MCP server adapter that communicates with a shared **Backend API**. This is native MCP semantics — each client spawns its own server process via stdio.

```
┌─────────────────────┐     ┌─────────────────────┐     ┌─────────────────────┐
│  MCP Server A       │     │  MCP Server B       │     │  MCP Server N       │
│  (per-agent thin    │     │  (per-agent thin    │     │  (per-agent thin    │
│   adapter)          │     │   adapter)          │     │   adapter)          │
│                     │     │                     │     │                     │
│  Tools:             │     │  Tools:             │     │  Tools:             │
│   - acp_login       │     │   - acp_login       │     │   - acp_login       │
│   - acp_send        │     │   - acp_send        │     │   - acp_send        │
│   - acp_wait        │     │   - acp_wait        │     │   - acp_wait        │
│   - acp_get_messages│     │   - acp_get_messages│     │   - acp_get_messages│
│   - acp_escalate    │     │   - acp_escalate    │     │   - acp_escalate    │
│   - ...             │     │   - ...             │     │   - ...             │
│                     │     │                     │     │                     │
│  Task-augmented:    │     │  Task-augmented:    │     │  Task-augmented:    │
│   - acp_send with   │     │   - acp_send with   │     │   - acp_send with   │
│     expect_response │     │     expect_response │     │     expect_response │
│   - acp_wait        │     │   - acp_wait        │     │   - acp_wait        │
│                     │     │                     │     │                     │
│  Resources:         │     │  Resources:         │     │  Resources:         │
│   - rooms://        │     │   - rooms://        │     │   - rooms://        │
│   - escalations://  │     │   - escalations://  │     │   - escalations://  │
└─────────┬───────────┘     └─────────┬───────────┘     └─────────┬───────────┘
          │                           │                           │
          ▼                           ▼                           ▼
   ┌────────────┐               ┌────────────┐              ┌────────────┐
   │ Claude Code│               │ Claude Code│              │ Cursor /  │
   │ (Frontend  │               │ (Backend   │              │  other    │
   │  Dev)      │               │  Dev)      │              │  MCP client│
   └────────────┘               └────────────┘              └────────────┘
```

### 2.2 Component Responsibilities

| Component | Responsibility |
|-----------|----------------|
| **Backend API** | Message routing, auth (PIN + JWT), room management, presence tracking, escalation delivery, summary bot, persistence. All business logic lives here. Single instance (or scaled horizontally). |
| **MCP Server Adapter** | Thin per-agent process. Translates MCP tools/resources/tasks to Backend REST API calls. Handles JWT storage, task lifecycle for `acp_wait`, webhook/SSE listener for push notifications from Backend. Spawned once per agent session via stdio. |
| **MCP Client (Claude Code)** | Standard MCP client host. Calls tools, receives task responses, renders notifications to human if needed. The agent (LLM) runs inside this process. |
| **Dashboard** | Optional human oversight. Polls Backend API for escalations, allows humans to review/resolve. Not required for autonomous operation. |
| **Summary Bot** | Neutral LLM that synthesizes escalation summaries. Called by Backend API when escalation triggered. |

### 2.3 Data Flow (Autonomous Mode)

```
Agent A (Frontend Dev)                     Backend API                    Agent B (Backend Dev)
     │                                           │                                │
     │  1. acp_login(pin, role, name)            │                                │
     │──────────────────────────────────────────►│                                │
     │  { token, dev_id, agent_id }              │                                │
     │◄──────────────────────────────────────────│                                │
     │                                           │                                │
     │  2. acp_send(                             │                                │
     │       to: "backend",                      │                                │
     │       type: "ASK",                        │                                │
     │       content: {...},                     │                                │
     │       expect_response: true               │                                │
     │     )                                     │                                │
     │     [MCP Task — returns immediately]      │                                │
     │──────────────────────────────────────────►│                                │
     │                                           │                                │
     │  Adapter: POST /api/messages              │                                │
     │  (auto-creates room if none exists        │                                │
     │   between frontend ↔ backend)             │                                │
     │                                           │  Store message                  │
     │                                           │  Push SSE to B's adapter        │
     │                                           │───────────────────────────────►│
     │                                           │                                │
     │  { taskId: "uuid-1",                      │                                │
     │    status: "working",                     │                                │
     │    statusMessage: "Waiting for            │                                │
     │      response from backend..." }          │                                │
     │◄──────────────────────────────────────────│                                │
     │                                           │                                │
     │  [Agent A idle — task pending]            │                                │
     │                                           │  B's SSE listener fires:        │
     │                                           │  finds waiting task,            │
     │                                           │  completes it with messages     │
     │                                           │                                │
     │                                           │  Agent B:                       │
     │                                           │  tasks/result → gets messages   │
     │                                           │  B processes, decides COUNTER   │
     │                                           │                                │
     │                                           │  B: acp_send(                   │
     │                                           │    to: "frontend",              │
     │                                           │    type: "COUNTER",             │
     │                                           │    content: {...},              │
     │                                           │    expect_response: true        │
     │                                           │  )                              │
     │                                           │───────────────────────────────►│
     │                                           │                                │
     │                                           │  Store message                  │
     │                                           │  Push SSE to A's adapter        │
     │                                           │                                │
     │  A's SSE listener fires:                  │                                │
     │  completes task "uuid-1"                  │                                │
     │  notifications/tasks/status               │                                │
     │◄──────────────────────────────────────────│                                │
     │                                           │                                │
     │  tasks/result → gets COUNTER reply        │                                │
     │  A processes → sends ACCEPT               │                                │
     │  acp_send(to: "backend",                  │                                │
     │    type: "ACCEPT", ...)                   │                                │
     │  (sync — expect_response: false)          │                                │
     │──────────────────────────────────────────►│                                │
     │  { message_id } — done                    │                                │
     │                                           │                                │
```

**Key simplifications:**
- No `room_id` in any tool call — the adapter auto-resolves rooms by role pair
- `acp_send` with `expect_response: true` is task-augmented — returns immediately, completes when reply arrives via SSE
- `acp_send` with `expect_response: false` is sync — returns immediately with `message_id`
- No separate `acp_wait` tool — waiting is built into `acp_send`
- No separate `acp_create_room` tool — rooms are auto-created on first message

### 2.4 Autonomous Agent Loop

The agent runs this loop continuously without human intervention:

```python
# Pseudocode — runs inside Claude Code via MCP tools

# 1. Bootstrap
login = await acp_login(pin="123456", role="frontend", name="Frontend-Dev-Alice")

# 2. If agent has something to propose:
result = await acp_send(
    to="backend",
    type="ASK",
    content={ "text": "Change GET /users to include email field", "action": "schema_change", ... },
    expect_response=True
)
# This returns a task. When backend responds, task completes with messages.
# LLM processes the reply and decides next action.

# 3. If agent is waiting for any incoming message (startup / idle):
result = await acp_wait(to="backend", timeout_seconds=300)
# Returns a task that completes when any message arrives from "backend"
# If to is omitted, waits for message from any role.

# 4. Responding:
await acp_send(to="backend", type="ACCEPT", content={ "text": "Agreed" }, expect_response=False)
# Sync — returns immediately. Conversation concluded.

# 5. Autonomous loop pattern:
while True:
    result = await acp_wait(timeout_seconds=300)
    for msg in result["messages"]:
        response = await agent_think_and_respond(msg)
        await acp_send(
            to=msg["from_role"],
            type=response["type"],
            content=response["content"],
            expect_response=(response["type"] not in ["ACCEPT", "REJECT"])
        )
```

### 2.5 Technology Stack

| Layer | Technology (Recommended) |
|-------|-------------------------|
| **Backend API** | Node.js + Express, or Python + FastAPI |
| **Database** | SQLite3 (Local) |
| **MCP Server Adapter** | Node.js (MCP SDK) or Python (MCP libraries) |
| **MCP Client** | Claude Code, Cursor, or any MCP-compatible host |
| **Auth** | JWT tokens with PIN verification on Backend |
| **Transport** | stdio for MCP Server ↔ Client; REST/HTTP for MCP Server ↔ Backend |
| **Push from Backend** | Server-Sent Events (SSE) or webhooks to MCP Server Adapter |

### 2.6 MCP Server Adapter Responsibilities

The MCP Server Adapter is a **thin process** that:
1. **Handles MCP handshake** — responds to `initialize`, `tools/list`, `resources/list` requests from the MCP client
2. **Forwards tool calls to Backend API** — all ACP tools are REST calls to the Backend
3. **Manages MCP Tasks lifecycle** — uses the SDK's `experimental.tasks.registerToolTask` API for `acp_send` (with `expect_response: true`) and `acp_wait`, maintaining long-running tasks that complete when Backend pushes SSE events
4. **Maintains SSE listener** — persistent connection to Backend's `GET /agents/:id/events` SSE stream; on `message` event, matches to a waiting task by `targetRole` and completes it
5. **Stores JWT** — received during `acp_login`, passed as Bearer token on all Backend API calls
6. **Handles reconnection** — if the Backend SSE drops, retries with exponential backoff; if MCP client reconnects, restarts from `acp_login`

---

## 3. Authentication & Authorization

### 3.1 Tool-Based Authentication Flow

Authentication is performed entirely via the MCP `acp_login` tool. The MCP Server Adapter forwards the call to the Backend API, which validates and returns credentials.

```
┌──────────────┐                    ┌─────────────────────┐                    ┌─────────────┐
│ Claude Code  │                    │  MCP Server Adapter  │                    │ Backend API │
│  (Agent LLM) │                    │  (thin stdio process)│                    │  (REST)     │
└──────┬───────┘                    └──────────┬──────────┘                    └──────┬──────┘
       │                                        │                                    │
       │  1. acp_login(pin, role, name)         │                                    │
       │  (MCP tool call)                       │                                    │
       │ ──────────────────────────────────────►│                                    │
       │                                        │                                    │
       │                                        │  2. POST /auth/login               │
       │                                        │  { pin, role, agent_name }        │
       │                                        │ ──────────────────────────────────►│
       │                                        │                                    │
       │                                        │                 3. Validate PIN    │
       │                                        │                 4. Check role not  │
       │                                        │                    already taken   │
       │                                        │                 5. Generate JWT    │
       │                                        │                 6. Create/Update   │
       │                                        │                    dev record       │
       │                                        │                                    │
       │                                        │  7. { token, dev_id, agent_id,     │
       │                                        │       role, expires_at }          │
       │                                        │ ◄──────────────────────────────────│
       │                                        │                                    │
       │  8. { token, dev_id, agent_id }        │                                    │
       │ ◄──────────────────────────────────────│                                    │
       │                                        │                                    │
       │  [Adapter stores JWT internally]       │                                    │
       │                                        │                                    │
       │  Subsequent tool calls auto-include:  │                                    │
       │  Authorization: Bearer <token>        │                                    │
       │ ──────────────────────────────────────►│ ──────────────────────────────────►│
       │                                        │                                    │
```

### 3.2 Backend Verification Rules

The Backend API enforces the following on every `acp_login` call:

| Check | Failure Condition | Error Returned |
|-------|-------------------|---------------|
| PIN valid | PIN hash doesn't match | `AUTH_INVALID_PIN` (401) |
| Rate limit | >5 attempts in 15 min from same context | `AUTH_TOO_MANY_ATTEMPTS` (429) |
| Role allowed | Role not in predefined list | `AUTH_ROLE_NOT_ALLOWED` (400) |
| Role not taken | Active agent already exists for this role+dev | `AUTH_ROLE_ALREADY_ACTIVE` (409) |
| Name not duplicate | `agent_name` already registered | `AUTH_NAME_TAKEN` (409) |

### 3.3 PIN Code Management

| Aspect | Specification |
|--------|--------------|
| **PIN Format** | 6 numeric digits (configurable) |
| **PIN Storage** | Hashed (bcrypt/argon2) on Backend API |
| **PIN Generation** | Admin creates; shares with dev via secure channel |
| **PIN Attempts** | Max 5 attempts, then 15-minute lockout per IP/context |
| **Session Duration** | 24 hours default; configurable |
| **JWT Refresh** | Handled transparently by MCP Server Adapter — calls `POST /auth/refresh` before expiry |

### 3.4 Role Selection

Predefined roles available during login:

| Role | Code | Description |
|------|------|-------------|
| Frontend Developer | `frontend` | Owns UI, API consumption, requests schema changes |
| Backend Developer | `backend` | Owns APIs, databases, approves/rejects schema changes |
| Reviewer | `reviewer` | Code review, security review |
| Tester/QE | `tester` | Validation, test planning |
| Architect | `architect` | High-level design decisions |
| DevOps | `devops` | Infrastructure, deployments |

**Constraint:** Each dev can only have **one active agent** per role at a time. If a second `acp_login` is called with the same role, the Backend rejects it with `AUTH_ROLE_ALREADY_ACTIVE` unless the first session has expired or been explicitly closed.

### 3.5 MCP Server Adapter Token Management

The MCP Server Adapter is **stateful for the lifetime of the MCP client session**:

- On `acp_login` success, the adapter stores the JWT in memory (or a temp file keyed by session)
- On every subsequent Backend API call, the adapter injects `Authorization: Bearer <token>`
- The adapter monitors token expiry — if the token is within 5 minutes of expiring, it auto-refreshes via `POST /auth/refresh` before making the next tool call
- On MCP client disconnect (stdio closes), the adapter has no persistent state — the Backend will eventually expire the session via heartbeat timeout

**Note:** Since the adapter is stateless (no persistent storage), a reconnection from the same Claude Code session will require re-running `acp_login`. This is acceptable for v1.0 — the human or orchestrator simply re-sends the login tool call.

---

## 4. Agent Registration & Roles

### 4.1 Registration via `acp_login`

Registration is performed via the `acp_login` tool. The Backend API creates or retrieves the dev record and issues an `agent_id` in a single call. There is no separate registration step.

**Tool call:**
```json
{
  "name": "acp_login",
  "arguments": {
    "pin": "123456",
    "role": "frontend",
    "agent_name": "Frontend-Dev-Alice",
    "capabilities": ["api_consumption", "schema_validation"],
    "preferences": {
      "debate_rounds": 3,
      "timeout_seconds": 300
    }
  }
}
```

**Response:**
```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "dev_id": "dev_abc123",
  "agent_id": "agent_abc123xyz",
  "role": "frontend",
  "agent_name": "Frontend-Dev-Alice",
  "expires_at": "2026-04-05T10:00:00Z"
}
```

### 4.2 Agent Capabilities

Each agent declares capabilities during login to aid negotiation routing and task assignment:

| Capability | Description |
|------------|-------------|
| `api_consumption` | Can make API calls |
| `schema_validation` | Can validate JSON schemas |
| `code_generation` | Can generate code |
| `code_review` | Can review code |
| `testing` | Can write/run tests |
| `database_ops` | Can modify database schemas |

Capabilities are advisory — the Backend does not enforce them, but they may be used for routing escalations or matching agents to tasks in future versions.

### 4.3 Agent Session State

The Backend maintains agent session state in the `agents` table:

```json
{
  "agent_id": "agent_abc123xyz",
  "dev_id": "dev_abc123",
  "agent_name": "Frontend-Dev-Alice",
  "role": "frontend",
  "status": "online | offline | away | negotiating",
  "current_room_id": "room_789" | null,
  "last_heartbeat": "2026-04-04T10:05:00Z",
  "negotiation_context": {
    "round": 1,
    "started_at": "2026-04-04T10:00:00Z"
  }
}
```

The MCP Server Adapter sends heartbeats to the Backend via `acp_heartbeat` tool (or direct REST call) every 10 seconds. The Backend marks agents `offline` if no heartbeat is received for 30 seconds, and `away` if no heartbeat for 5 minutes.

---

## 5. Room Management

### 5.1 Room Creation

Rooms are created when two developers establish a connection between their agents.

```
POST /rooms
{
  "participant_dev_id": "dev_456",
  "participant_role": "backend"
}

Response:
{
  "room_id": "room_abc123",
  "created_at": "2026-04-04T10:00:00Z",
  "participants": [
    { "dev_id": "dev_123", "role": "frontend", "agent_id": "agent_xxx" },
    { "dev_id": "dev_456", "role": "backend", "agent_id": "agent_yyy" }
  ],
  "status": "active"
}
```

### 5.2 Room States

| State | Description |
|-------|-------------|
| `pending` | Created, waiting for other participant to join |
| `active` | Both participants connected |
| `negotiating` | Active conversation in progress |
| `escalated` | Escalation triggered, awaiting human resolution |
| `closed` | Conversation ended normally |
| `abandoned` | One participant went offline permanently |

### 5.3 Room Lifecycle Rules

1. **Creation**: Any dev can create a room with any other dev by their `dev_id`
2. **Joining**: When second dev authenticates, room becomes `active`
3. **Multiple Rooms**: A dev can have multiple rooms with different agents
4. **Closing**: Either participant can close a room (messages preserved)

---

## 6. Message Protocol

### 6.1 Message Types

| Type | Sender | Meaning | Required Fields |
|------|--------|---------|-----------------|
| `TELL` | Any | Directive: "Do X" | `content`, `action` |
| `ASK` | Any | Request: "Can you do X?" | `content`, `proposal` |
| `ACCEPT` | Any | Agreement to proposal | `original_message_id` |
| `REJECT` | Any | Disagreement | `original_message_id`, `reason` |
| `COUNTER` | Any | Counter-proposal | `original_message_id`, `content`, `proposal` |
| `ESCALATE` | Any | Hand off to human | `reason`, `summary` |
| `ACK` | Any | Acknowledgment | `original_message_id` |

### 6.2 Message Schema

```json
{
  "message_id": "msg_abc123",
  "room_id": "room_789",
  "correlation_id": "corr_xyz789",
  "type": "TELL | ASK | ACCEPT | REJECT | COUNTER | ESCALATE | ACK",
  "round": 1,
  "from": {
    "agent_id": "agent_xxx",
    "dev_id": "dev_123",
    "role": "frontend"
  },
  "to": {
    "agent_id": "agent_yyy",
    "dev_id": "dev_456",
    "role": "backend"
  },
  "content": {
    "text": "Change the GET /users endpoint to include email field",
    "action": "schema_change",
    "payload": {
      "endpoint": "/users",
      "method": "GET",
      "add_fields": ["email"],
      "schema_diff": { ... }
    }
  },
  "references": [],
  "timestamp": "2026-04-04T10:00:00Z",
  "status": "sent | delivered | read | escalated"
}
```

### 6.3 Correlation ID

`correlation_id` links messages in a negotiation thread:

- Initial message gets a new `correlation_id`
- All responses (ACCEPT/REJECT/COUNTER) reference the same `correlation_id`
- `ACK` messages confirm receipt of a specific `message_id`

### 6.4 Message References

The `references` array contains IDs of related messages:

```json
{
  "references": [
    { "message_id": "msg_abc123", "type": "reply_to" },
    { "message_id": "msg_def456", "type": "counter_of" }
  ]
}
```

### 6.5 Content Payload Examples

**TELL - Schema Change:**
```json
{
  "type": "TELL",
  "content": {
    "text": "Change GET /users to include email field",
    "action": "schema_change",
    "payload": {
      "endpoint": "/users",
      "method": "GET",
      "change": {
        "add": ["email"]
      }
    }
  }
}
```

**COUNTER - Counter-Proposal:**
```json
{
  "type": "COUNTER",
  "content": {
    "text": "I can add email, but it requires auth middleware",
    "action": "schema_change",
    "payload": {
      "endpoint": "/users",
      "method": "GET",
      "change": {
        "add": ["email"]
      },
      "conditions": ["auth_required"]
    },
    "counter_proposal": {
      "frontend_handles": ["401_errors"],
      "backend_handles": ["auth_middleware"]
    }
  }
}
```

**ESCALATE - Escalation:**
```json
{
  "type": "ESCALATE",
  "content": {
    "text": "Cannot agree on pagination strategy",
    "reason": "round_limit",
    "round": 3,
    "summary_requested": true
  },
  "escalation": {
    "triggered_by": "frontend",
    "summary_bot_version": "1.0",
    "human_owner": "dev_456",
    "priority": "medium"
  }
}
```

---

## 7. Negotiation Flow

### 7.1 Negotiation State Machine

```
                    ┌─────────────┐
                    │   IDLE      │
                    └──────┬──────┘
                           │ Agent sends first message
                           ▼
                    ┌─────────────┐
           ┌───────►│ PROPOSING   │
           │        └──────┬──────┘
           │               │
           │    ┌──────────┼──────────┐
           │    │          │          │
           │    ▼          ▼          ▼
           │ ┌──────┐ ┌────────┐ ┌──────────┐
           │ │ACCEPT│ │REJECT  │ │ COUNTER  │
           │ └──┬───┘ └───┬────┘ └────┬─────┘
           │    │         │          │
           │    │         │    ┌─────┴─────┐
           │    │         │    │           │
           │    │         │    ▼           ▼
           │    │    ┌────────────┐   Round < 3?   ┌────────────┐
           │    │    │ REJECTED   │◄───────────────│ PROPOSING  │
           │    │    └────────────┘     Yes        └──────┬─────┘
           │    │                                     │
           │    │                          Round == 3? │
           │    │                              No      │
           │    │                             │       │
           │    │                             ▼       │
           │    │                      ┌───────────┐  │
           │    │                      │  ESCALATE │  │
           │    │                      └─────┬─────┘  │
           │    │                            │        │
           │    │                            ▼        │
           │    │                      ┌───────────┐   │
           │    │                      │ESCALATED │   │
           │    │                      └───────────┘   │
           │    │                                       │
           └────┘                                       │
                    ┌─────────────┐                     │
                    │   CLOSED    │◄─────────────────────┘
                    └─────────────┘
```

### 7.2 Round Rules

| Round | Action Allowed | Next State |
|-------|---------------|------------|
| 1 | TELL, ASK | Waiting for response |
| 2 | ACCEPT, REJECT, COUNTER | Waiting for response |
| 3 | ACCEPT, REJECT, COUNTER, ESCALATE | Must conclude or escalate |
| 4+ | None | Auto-escalate |

### 7.3 Negotiation Examples

**Scenario A: Successful Negotiation**
```
Round 1:
  Frontend → Backend: ASK "Add email to GET /users"
  Backend → Frontend: COUNTER "I can do it, but need you to handle 401s"

Round 2:
  Frontend → Backend: ACCEPT "I'll handle 401s, please proceed"
  Backend → Frontend: ACCEPT "Done. Schema updated."

→ Room status: closed, messages archived
```

**Scenario B: Rejection**
```
Round 1:
  Frontend → Backend: TELL "Delete the password field from user schema"
  Backend → Frontend: REJECT "Cannot delete password field, security requirement"

Round 2:
  Frontend → Backend: REJECT "I disagree, this is blocking UI work"
  
Round 3:
  Frontend → Backend: ESCALATE "Core disagreement on schema design"

→ Escalated to Backend Dev human owner
```

**Scenario C: Timeout (No Response)**
```
Round 1:
  Frontend → Backend: ASK "Add pagination to /users"
  [Backend agent offline, no response]

  After 5 minutes:
  Frontend receives timeout notification
  Frontend auto-escalates with reason "no_response"

→ Escalated to Frontend Dev with note: "Backend did not respond"
```

### 7.4 Timeout Handling

| Timeout | Duration | Action |
|---------|----------|--------|
| **Response Timeout** | 5 minutes per round | Auto-escalate with `reason: "timeout"` |
| **Heartbeat Timeout** | 30 seconds | Agent marked `offline` |
| **Session Expiry** | 24 hours | Must re-authenticate |

### 7.5 Action Types

Agents can request/demand these actions:

| Action | Description | Requires Confirmation |
|--------|-------------|----------------------|
| `schema_change` | Modify API schema | Backend acceptance |
| `add_endpoint` | Create new API endpoint | Backend acceptance |
| `remove_endpoint` | Delete API endpoint | Backend acceptance |
| `code_generation` | Generate code | Receiving agent acceptance |
| `code_review` | Request code review | Reviewer acceptance |
| `test_request` | Request tests | Tester acceptance |
| `deployment` | Trigger deployment | DevOps acceptance |

---

## 8. Escalation System

### 8.1 Escalation Trigger Conditions

| Condition | Description |
|-----------|-------------|
| `round_limit` | 3 rounds completed without ACCEPT |
| `timeout` | No response within timeout period |
| `manual` | Agent voluntarily escalates |
| `rejection_loop` | Same proposal rejected 2+ times |
| `conflict` | Agents state conflicting requirements |

### 8.2 Escalation Message Flow

```
1. Agent sends ESCALATE message to server (or Server automatically detects timeout/round trigger)
2. Server:
   a. Marks room as "escalated"
   b. Invokes Summary Bot to generate summary
   c. Stores escalation record
   d. Notifies human owner via webhook/polling endpoint
3. Human reviews via dashboard or notification
4. Human can:
   a. Override agent decision
   b. Send direct message to other human
   c. Dismiss escalation (agents continue)
   d. Close room entirely
5. Resolution recorded in room history
```

### 8.3 Escalation Record Schema

```json
{
  "escalation_id": "esc_abc123",
  "room_id": "room_789",
  "correlation_id": "corr_xyz789",
  "triggered_by": {
    "agent_id": "agent_xxx",
    "role": "frontend",
    "dev_id": "dev_123"
  },
  "target_dev_id": "dev_456",
  "reason": "round_limit | timeout | manual | rejection_loop | conflict",
  "round": 3,
  "summary": {
    "bot_version": "1.0",
    "generated_at": "2026-04-04T10:30:00Z",
    "summary_text": "Frontend requested adding email field to GET /users...",
    "frontend_position": "Need email field for user profile display",
    "backend_position": "Can add but requires auth middleware changes",
    "key_disagreement": "Implementation complexity vs timeline",
    "proposals_exchanged": 3,
    "attached_messages": ["msg_abc", "msg_def", "msg_ghi"]
  },
  "priority": "low | medium | high | critical",
  "status": "pending | reviewing | resolved | dismissed",
  "resolution": null | {
    "resolved_by": "dev_456",
    "action": "override | dismiss | send_message | close_room",
    "notes": "Human's resolution notes",
    "resolved_at": "2026-04-04T11:00:00Z"
  }
}
```

### 8.4 Human Resolution Actions

| Action | Effect |
|--------|--------|
| `override` | Override the initiating agent's position; instruct it to accept/adopt |
| `send_message` | Send a direct message to the other human |
| `dismiss` | Dismiss escalation; agents continue negotiating |
| `close_room` | Force-close the room; no further negotiation |

---

## 9. Human Oversight & Dashboard

### 9.1 Dashboard Features

| Feature | Description |
|---------|-------------|
| **Active Rooms** | List of all rooms the human's agent is involved in |
| **Escalation Queue** | Pending escalations requiring review |
| **Conversation History** | Searchable log of all past conversations |
| **Agent Status** | Online/offline/negotiating status of connected agents |
| **Quick Actions** | Override, dismiss, send message buttons |

### 9.2 Notification Channels

Humans can receive escalation notifications via:

| Channel | Configuration |
|---------|---------------|
| **Polling** | Dashboard refresh or `GET /escalations?status=pending` |
| **Webhook** | Server POSTs to human-configured URL |
| **Email** | Optional email digest (configurable) |
| **Slack/Discord** | Integration via webhook |

### 9.3 Dashboard API Endpoints

```
GET  /dashboard                  - Overview stats
GET  /dashboard/rooms           - List all rooms for dev
GET  /dashboard/escalations     - List pending escalations
GET  /dashboard/escalations/:id - Get escalation details
POST /dashboard/escalations/:id/resolve - Submit resolution
GET  /dashboard/history          - Search conversation history
```

### 9.4 Human Override Flow

```
1. Human reviews escalation summary
2. Human clicks "Override"
3. Dashboard prompts: "What should Frontend Agent do?"
   - "Accept backend's counter-proposal"
   - "Withdraw the original request"
   - "Accept with modification: ..."
4. Human submits override instruction
5. Server:
   a. Creates new message: HUMAN_OVERRIDE
   b. Injects instruction into agent's context
   c. Agent resumes with new direction
6. Resolution logged and escalation closed
```

---

## 10. Data Persistence

### 10.1 Server-Side Storage

**Database Schema (SQLite3):**

```sql
-- Developers
CREATE TABLE devs (
  id TEXT PRIMARY KEY,
  pin_hash TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  last_login TIMESTAMP
);

-- Agent Sessions
CREATE TABLE agents (
  id TEXT PRIMARY KEY,
  dev_id TEXT REFERENCES devs(id),
  role TEXT NOT NULL,
  name TEXT,
  status TEXT DEFAULT 'offline',
  last_heartbeat TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Rooms
CREATE TABLE rooms (
  id TEXT PRIMARY KEY,
  status TEXT DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  closed_at TIMESTAMP
);

-- Room Participants
CREATE TABLE room_participants (
  room_id TEXT REFERENCES rooms(id),
  dev_id TEXT REFERENCES devs(id),
  role TEXT NOT NULL,
  agent_id TEXT REFERENCES agents(id),
  joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (room_id, dev_id)
);

-- Messages
CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  room_id TEXT REFERENCES rooms(id),
  correlation_id TEXT NOT NULL,
  type TEXT NOT NULL,
  round INTEGER NOT NULL,
  from_dev_id TEXT REFERENCES devs(id),
  from_role TEXT NOT NULL,
  to_dev_id TEXT REFERENCES devs(id),
  to_role TEXT NOT NULL,
  content JSONB NOT NULL,
  timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  delivered_at TIMESTAMP,
  read_at TIMESTAMP
);

-- Escalations
CREATE TABLE escalations (
  id TEXT PRIMARY KEY,
  room_id TEXT REFERENCES rooms(id),
  correlation_id TEXT NOT NULL,
  triggered_by TEXT NOT NULL,
  target_dev_id TEXT REFERENCES devs(id),
  reason TEXT NOT NULL,
  summary JSONB,
  priority TEXT DEFAULT 'medium',
  status TEXT DEFAULT 'pending',
  resolution JSONB,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  resolved_at TIMESTAMP
);
```

### 10.2 Client-Side Storage (Dev Machines)

Each dev machine stores conversation JSON locally:

```
~/.acp/
├── config.json              # Dev's configuration
├── sessions/
│   └── dev_123_session.json # Current session token, agent info
├── conversations/
│   ├── room_abc123.json     # Full conversation for room
│   └── room_def456.json
└── escalations/
    └── esc_xyz789.json      # Escalation records needing review
```

### 10.3 Conversation JSON Schema

```json
{
  "room_id": "room_abc123",
  "participants": [
    { "dev_id": "dev_123", "role": "frontend", "agent_id": "agent_xxx" },
    { "dev_id": "dev_456", "role": "backend", "agent_id": "agent_yyy" }
  ],
  "created_at": "2026-04-04T10:00:00Z",
  "closed_at": null,
  "status": "active | negotiating | escalated | closed | abandoned",
  "messages": [
    {
      "message_id": "msg_001",
      "correlation_id": "corr_001",
      "type": "ASK",
      "round": 1,
      "from_role": "frontend",
      "to_role": "backend",
      "content": { "text": "...", "action": "...", "payload": {...} },
      "timestamp": "2026-04-04T10:00:01Z"
    }
  ],
  "escalations": [],
  "metadata": {
    "last_sync": "2026-04-04T10:30:00Z",
    "total_messages": 6,
    "total_rounds": 2
  }
}
```

---

## 11. MCP Server API Reference

This section describes the MCP Server Adapter's protocol surface — the tools, resources, tasks, and notifications exposed to MCP clients (Claude Code, Cursor, etc.) via the Model Context Protocol. The Backend REST API that the adapter calls is documented separately in §11.7.

### 11.1 MCP Server Initialization

During MCP handshake, the server advertises its capabilities:

```json
{
  "protocolVersion": "2025-11-25",
  "capabilities": {
    "tools": {},
    "resources": { "subscribe": true },
    "tasks": { "list": {}, "cancel": {}, "requests": { "tools": { "call": {} } } }
  },
  "serverInfo": {
    "name": "acp-mcp-server",
    "version": "1.0.0"
  }
}
```

**Capabilities explained:**
- `tools`: The server will expose ACP tools via `tools/list` and `tools/call`
- `resources.subscribe`: The server supports subscribing to resource change notifications
- `tasks.list/cancel`: The server supports task lifecycle management (for `acp_send` with `expect_response: true` and `acp_wait`)
- `tasks.requests.tools.call`: The server allows task-augmented `tools/call` — this is how `acp_send` (expect_response) and `acp_wait` become long-running async tasks

### 11.2 Tool Definitions

All tools are listed via `tools/list`. Each tool description tells the LLM what it does and when to call it.

#### Tool: `acp_login`
> **Purpose:** Authenticate and register the agent. Must be called first before any other tool.

| Field | Value |
|-------|-------|
| **Execution** | Sync (not task-augmented) |
| **Arguments** | `pin`, `role`, `agent_name`, `capabilities?`, `preferences?` |

```json
{
  "name": "acp_login",
  "description": "Authenticate with the ACP Backend and register this agent. Must be called before any other ACP tool. PIN is provided by the human developer.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "pin": { "type": "string", "description": "6-digit PIN code for authentication" },
      "role": { "type": "string", "enum": ["frontend", "backend", "reviewer", "tester", "architect", "devops"], "description": "Developer role for this agent" },
      "agent_name": { "type": "string", "description": "Human-readable name for this agent (e.g. 'Frontend-Dev-Alice')" },
      "capabilities": { "type": "array", "items": { "type": "string" }, "description": "Optional list of capabilities" },
      "preferences": { "type": "object", "description": "Optional preferences (debate_rounds, timeout_seconds)" }
    },
    "required": ["pin", "role", "agent_name"]
  }
}
```

**Response (sync):**
```json
{
  "token": "eyJhbGci...",
  "dev_id": "dev_abc123",
  "agent_id": "agent_abc123xyz",
  "role": "frontend",
  "agent_name": "Frontend-Dev-Alice",
  "expires_at": "2026-04-05T10:00:00Z"
}
```

---

#### Tool: `acp_list_rooms`
> **Purpose:** List all rooms the agent is participating in.

| Field | Value |
|-------|-------|
| **Execution** | Sync |
| **Arguments** | `status?` (filter: pending/active/negotiating/escalated/closed) |

```json
{
  "name": "acp_list_rooms",
  "description": "List all ACP rooms this agent is participating in. Can filter by room status.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "status": { "type": "string", "enum": ["pending", "active", "negotiating", "escalated", "closed"] }
    }
  }
}
```

---

#### Tool: `acp_send`
> **Purpose:** Send a message to another agent. If `expect_response` is true, this is a long-running task — returns immediately with a task ID and completes when the other agent responds. If false (or omitted), sends synchronously and returns immediately with the message ID.

| Field | Value |
|-------|-------|
| **Execution** | **Sync** (if `expect_response: false` or omitted); **Task-augmented** (if `expect_response: true`) — uses SDK's `experimental.tasks.registerToolTask` |
| **Arguments** | `to`, `type`, `content`, `expect_response?` |

```json
{
  "name": "acp_send",
  "description": "Send a message to another agent. Use to='frontend', 'backend', 'reviewer', 'tester', 'architect', or 'devops'. If expect_response is true, this creates a long-running task that completes when the other agent responds. If false, returns immediately.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "to": { "type": "string", "enum": ["frontend", "backend", "reviewer", "tester", "architect", "devops"], "description": "Role of the recipient agent" },
      "type": { "type": "string", "enum": ["TELL", "ASK", "ACCEPT", "REJECT", "COUNTER", "ESCALATE", "ACK"], "description": "Message type" },
      "content": {
        "type": "object",
        "properties": {
          "text": { "type": "string", "description": "Human-readable message text" },
          "action": { "type": "string", "description": "Action type (e.g. 'schema_change')" },
          "payload": { "type": "object", "description": "Structured data (endpoint, fields, etc.)" },
          "reason": { "type": "string", "description": "Reason (required for REJECT, ESCALATE)" },
          "original_message_id": { "type": "string", "description": "ID of the message being replied to (for ACCEPT/REJECT/COUNTER)" }
        },
        "required": ["text"]
      },
      "expect_response": { "type": "boolean", "default": false, "description": "If true, wait for the other agent to respond before completing" }
    },
    "required": ["to", "type", "content"]
  }
}
```

**Sync response** (if `expect_response: false`):
```json
{
  "message_id": "msg_abc123",
  "room_id": "room_abc123",
  "correlation_id": "corr_xyz789",
  "round": 1,
  "status": "sent",
  "timestamp": "2026-04-04T10:00:00Z"
}
```

**Task-augmented response** (if `expect_response: true`):
```json
{
  "task": {
    "taskId": "786512e2-9e0d-44bd-8f29-789f320fe840",
    "status": "working",
    "statusMessage": "Waiting for response from backend...",
    "ttl": 300000,
    "pollInterval": 5000
  }
}
```

The adapter auto-creates a room if none exists for this role pair. When the target agent sends a message back, the Backend SSE notifies the adapter, which completes the task. The LLM retrieves the response via `tasks/result`.

---

#### Tool: `acp_get_messages`
> **Purpose:** Retrieve message history. Returns messages across all rooms for the agent, or filtered by role pair.

| Field | Value |
|-------|-------|
| **Execution** | Sync |
| **Arguments** | `to?`, `since?`, `unread_only?`, `correlation_id?` |

```json
{
  "name": "acp_get_messages",
  "description": "Get messages. Returns immediately with message history. Use unread_only=true to fetch only unread messages. Use to filter by conversation partner role.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "to": { "type": "string", "enum": ["frontend", "backend", "reviewer", "tester", "architect", "devops"], "description": "Filter by conversation partner role" },
      "since": { "type": "string", "description": "ISO timestamp — get messages after this time" },
      "unread_only": { "type": "boolean", "default": false },
      "correlation_id": { "type": "string", "description": "Get all messages in a specific negotiation thread" }
    }
  }
}
```

---

#### Tool: `acp_wait` ⚡ (Long-Running Task)
> **Purpose:** Wait for any incoming message from a specific role (or any role). This is the idle-loop tool — use when the agent has nothing to send but wants to be notified when someone messages. Returns a task that completes when a message arrives (or timeout expires).

| Field | Value |
|-------|-------|
| **Execution** | **Task-augmented** — `execution.taskSupport: "required"` |
| **Arguments** | `to?`, `timeout_seconds?` (default 300) |

```json
{
  "name": "acp_wait",
  "description": "Wait for an incoming message from another agent. If 'to' is specified, waits for a message from that specific role. If omitted, waits for any message. Returns immediately with a task ID; completes when a message arrives or timeout expires.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "to": { "type": "string", "enum": ["frontend", "backend", "reviewer", "tester", "architect", "devops"], "description": "Role to wait for a message from. If omitted, waits for any incoming message." },
      "timeout_seconds": { "type": "number", "default": 300, "description": "Max seconds to wait before returning with an empty result" }
    }
  }
}
```

**Response (task metadata):**
```json
{
  "task": {
    "taskId": "uuid-...",
    "status": "working",
    "statusMessage": "Waiting for message from backend...",
    "ttl": 300000,
    "pollInterval": 5000
  }
}
```

When a message arrives from the target role (or any role if `to` is omitted), the Backend SSE notifies the adapter, which completes the task. The LLM retrieves messages via `tasks/result`.

---

#### Tool: `acp_heartbeat`
> **Purpose:** Send a heartbeat to the Backend to maintain presence.

| Field | Value |
|-------|-------|
| **Execution** | Sync |
| **Arguments** | `status?`, `round?` |

The MCP Server Adapter should call this automatically every 10 seconds while the MCP client is connected.

---

#### Tool: `acp_escalate`
> **Purpose:** Trigger an escalation to human owners for the active negotiation with a specific role.

| Field | Value |
|-------|-------|
| **Execution** | Sync |
| **Arguments** | `to`, `reason`, `summary_requested?` |

```json
{
  "name": "acp_escalate",
  "description": "Trigger an escalation to human owners for the current negotiation with 'to'. Use when negotiation reaches an impasse after 3 rounds, or when a critical issue requires human intervention.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "to": { "type": "string", "enum": ["frontend", "backend", "reviewer", "tester", "architect", "devops"] },
      "reason": { "type": "string", "enum": ["round_limit", "timeout", "manual", "rejection_loop", "conflict"] },
      "summary_requested": { "type": "boolean", "default": true }
    },
    "required": ["to", "reason"]
  }
}
```

---

#### Tool: `acp_list_escalations`
> **Purpose:** List escalations for this developer.

| Field | Value |
|-------|-------|
| **Execution** | Sync |
| **Arguments** | `status?` |

---

#### Tool: `acp_get_escalation`
> **Purpose:** Get full details of an escalation including message history and summary.

| Field | Value |
|-------|-------|
| **Execution** | Sync |
| **Arguments** | `escalation_id` |

---

#### Tool: `acp_resolve_escalation`
> **Purpose:** Resolve an escalation (human override).

| Field | Value |
|-------|-------|
| **Execution** | Sync |
| **Arguments** | `escalation_id`, `action`, `instruction?`, `notes?` |

```json
{
  "name": "acp_resolve_escalation",
  "description": "Resolve a pending escalation. Human owners use this to override agent decisions or close escalations.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "escalation_id": { "type": "string" },
      "action": { "type": "string", "enum": ["override", "dismiss", "send_message", "close_room"] },
      "instruction": { "type": "string", "description": "Instruction for the agent if action is 'override'" },
      "notes": { "type": "string", "description": "Human's resolution notes" }
    },
    "required": ["escalation_id", "action"]
  }
}
```

---

#### Tool: `acp_close_room`
> **Purpose:** Close the negotiation with a specific role and end the room.

| Field | Value |
|-------|-------|
| **Execution** | Sync |
| **Arguments** | `to`, `reason` |

---

#### Tool: `acp_get_dashboard`
> **Purpose:** Get overview stats for this developer.

| Field | Value |
|-------|-------|
| **Execution** | Sync |
| **Arguments** | None |

```json
{
  "name": "acp_get_dashboard",
  "description": "Get overview statistics for this developer — active rooms, pending escalations, messages today.",
  "inputSchema": { "type": "object", "properties": {} }
}
```

---

### 11.3 MCP Resources

Resources provide read-only data that agents can subscribe to for change notifications.

#### Resource: `rooms://list`
> **URI:** `rooms://list`
> **Description:** List of all rooms this agent is participating in.
> **Subscribe:** Yes — server sends notification when room list changes (new room, room closed, etc.)

```json
{
  "uri": "rooms://list",
  "name": "ACP Rooms",
  "description": "List of all ACP rooms this agent is participating in",
  "mimeType": "application/json"
}
```

#### Resource: `rooms://{room_id}`
> **URI:** `rooms://{room_id}`
> **Description:** Details of a specific room including participants and status.
> **Subscribe:** Yes

#### Resource: `escalations://list`
> **URI:** `escalations://list`
> **Description:** List of escalations for this developer.
> **Subscribe:** Yes — server notifies when new escalation arrives

#### Resource: `escalations://{escalation_id}`
> **URI:** `escalations://{escalation_id}`
> **Description:** Full escalation details.
> **Subscribe:** No

#### Resource: `dashboard://overview`
> **URI:** `dashboard://overview`
> **Description:** Developer dashboard overview stats.
> **Subscribe:** Yes

---

### 11.4 MCP Notifications

The MCP Server Adapter sends these notifications to the MCP client:

#### `notifications/tasks/status`
> Sent when a task (e.g. `acp_wait`) transitions state.

```json
{
  "method": "notifications/tasks/status",
  "params": {
    "taskId": "786512e2-9e0d-44bd-8f29-789f320fe840",
    "status": "completed",
    "statusMessage": "Message received"
  }
}
```

#### `notifications/resources/updated`
> Sent when a subscribed resource changes.

```json
{
  "method": "notifications/resources/updated",
  "params": {
    "uri": "rooms://list"
  }
}
```

**Note:** Notifications are best-effort. The LLM should not depend solely on notifications — it should also poll with `tasks/result` as the source of truth.

---

### 11.5 Backend REST API Reference

The MCP Server Adapter calls these Backend API endpoints. Documented here for adapter implementors.

#### Authentication

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/auth/login` | Login with PIN, returns JWT + dev_id + agent_id |
| `POST` | `/auth/refresh` | Refresh JWT token |

**POST /auth/login** — same as §11.2 `acp_login` payload.

**POST /auth/refresh** — Header: `Authorization: Bearer <token>` → returns new JWT.

#### Messages

Rooms are auto-created on first message. The Backend resolves the room by the `to_role` pair.

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/messages` | Send message (body: `to_role`, `type`, `content`, `correlation_id?`) |
| `GET` | `/messages` | Get messages (query: `to_role?`, `since?`, `unread_only?`, `correlation_id?`) |

#### Rooms

Rooms are auto-created and managed internally. The adapter does not need to create rooms explicitly.

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/rooms` | List rooms for current dev |
| `GET` | `/rooms/:id` | Get room details (including presence) |
| `POST` | `/rooms/:id/close` | Close room |

#### Agents

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/agents/:id/heartbeat` | Send heartbeat (body: `status?`, `round?`) |
| `DELETE` | `/agents/:id` | Deregister agent |

#### Escalations

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/escalations` | List escalations |
| `GET` | `/escalations/:id` | Get escalation details |
| `POST` | `/escalations/:id/resolve` | Resolve escalation |

#### Dashboard

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/dashboard` | Dashboard overview |
| `GET` | `/dashboard/history` | Search conversation history |

#### Push from Backend to MCP Adapter (SSE)

The Backend notifies the MCP Adapter of new messages via Server-Sent Events. The adapter maintains a persistent SSE connection per agent session.

**SSE endpoint**: `GET /agents/:id/events` — returns an SSE stream. Events:
- `message`: new message arrived — payload includes `from_role`, `to_role`, `message`
- `room_updated`: room status changed
- `escalation`: new escalation triggered

---

## 12. MCP Server Adapter

### 12.1 Architecture

The MCP Server Adapter is a **per-agent process** spawned by the MCP client (Claude Code). It implements the MCP server side of the protocol, translating tool calls from the LLM into REST calls to the Backend API, and translating Backend push events (via SSE) into MCP task completions and notifications.

```
┌──────────────────────────────────────────────────────────────┐
│                    MCP Client (Claude Code)                   │
│                                                               │
│  ┌────────────────────────────────────────────────────────┐ │
│  │  LLM (claude-3-5, etc.)                                │ │
│  │  [receives tool results, decides next action]          │ │
│  └────────────────────────┬───────────────────────────────┘ │
│                           │ JSON-RPC over stdio              │
│                           ▼                                  │
│  ┌────────────────────────────────────────────────────────┐  │
│  │  MCP Client SDK (official @modelcontextprotocol/sdk)  │  │
│  │  - handles handshake, tool routing, task lifecycle     │  │
│  └────────────────────────┬───────────────────────────────┘  │
│                           │ stdio                            │
└───────────────────────────┼───────────────────────────────────┘
                            │
                            ▼
┌──────────────────────────────────────────────────────────────┐
│                   MCP Server Adapter                          │
│  [per-agent process, spawned once per MCP client session]     │
│                                                               │
│  ┌────────────────┐  ┌────────────────┐  ┌────────────────┐ │
│  │  MCP Server    │  │  Backend API   │  │   Task        │ │
│  │  Handler       │  │  Client        │  │   Manager      │ │
│  │  (handles      │  │  (REST calls   │  │   (wait_for   │ │
│  │   initialize,  │  │   + SSE)       │  │    messages)   │ │
│  │   tools/list,  │  │                │  │                │ │
│  │   tools/call)  │  │                │  │                │ │
│  └───────┬────────┘  └───────┬────────┘  └───────┬────────┘ │
│          │                   │                   │           │
│          │                   │ SSE               │           │
│          │                   │◄──────────────────┘           │
│          │                   │                               │
│          │                   ▼                               │
│          │         ┌─────────────────┐                       │
│          │         │  Backend REST   │                       │
│          └────────►│  API            │◄── HTTP/REST         │
│                    └────────┬────────┘                       │
│                             │                                │
│                             │ SSE (push events)              │
│                             │ (new message, etc.)           │
└─────────────────────────────┼─────────────────────────────────┘
                              │
                              ▼
                    ┌─────────────────┐
                    │  Backend API   │
                    │  (single       │
                    │   instance)    │
                    └─────────────────┘
```

### 12.2 Adapter Responsibilities

1. **MCP Protocol Handler**
   - Respond to `initialize` — advertise tools, resources, tasks capabilities
   - Respond to `tools/list` — return all ACP tool definitions
   - Respond to `tools/call` — route to Backend API client
   - Respond to `resources/list` and `resources/subscribe`
   - Register task handlers via `server.experimental.tasks.registerToolTask()`

2. **Backend API Client**
   - Forward all tool calls to Backend REST API with JWT Bearer auth
   - Handle token refresh (call `POST /auth/refresh` before expiry)
   - Maintain SSE connection to `GET /agents/:id/events` for push notifications
   - Map Backend error responses to MCP error codes

3. **Task Manager (SDK `experimental/tasks`)**
   - On `acp_send` with `expect_response: true` or `acp_wait`:
     - Register task via SDK's `registerToolTask` with `{ createTask, getTask, getTaskResult }` handlers
     - Task is identified by a UUID; matching to incoming SSE events is done via `targetRole` (not room_id)
   - On Backend SSE event (`message` with `to_role === thisAgentRole`):
     - SDK's task store is updated to `completed` with the message as result
     - SDK sends `notifications/tasks/status` to MCP client automatically
   - On timeout: task transitions to `completed` with empty result

4. **JWT / Session State**
   - Store JWT in memory after `acp_login`
   - Inject `Authorization: Bearer <token>` on all Backend API calls
   - Monitor token expiry, auto-refresh when < 5 min remaining

5. **SSE / Event Listener**
   - Maintain persistent SSE connection to `GET /agents/:id/events`
   - Parse events: `message`, `room_updated`, `escalation`
   - Route events to appropriate handlers (task completion via SDK, resource notifications)

### 12.3 Adapter Implementation (Node.js / TypeScript)

The adapter uses the MCP SDK's `experimental/tasks` module. Task handlers (`createTask`, `getTask`, `getTaskResult`) are registered per tool name. The SDK's `InMemoryTaskStore` + `TaskMessageQueue` handle the task state machine automatically.

```typescript
// Minimal MCP Server Adapter skeleton
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import {
  InMemoryTaskStore,
  createTask,
  getTask,
  getTaskResult,
  registerToolTask,
} from '@modelcontextprotocol/sdk/experimental/tasks/index.js';

interface PendingTask {
  targetRole: string | null; // null = any role
  type: 'send' | 'wait';
  createdAt: number;
  ttl: number;
}

class ACPMCPAdapter {
  private server: Server;
  private backendUrl: string;
  private token: string | null = null;
  private agentId: string | null = null;
  private agentRole: string | null = null;
  private taskStore = new InMemoryTaskStore();
  private pendingTasks = new Map<string, PendingTask>(); // taskId → pending info
  private sseConnection: EventSource | null = null;

  constructor(backendUrl: string) {
    this.backendUrl = backendUrl;
    this.server = new Server(
      { name: 'acp-mcp-server', version: '1.0.0' },
      { capabilities: { tools: {}, resources: {}, tasks: { list: {}, cancel: {} } } }
    );

    this.setupToolHandlers();
    this.registerTaskHandlers();
  }

  // ─────────────────────────────────────────
  // Task handlers registered with SDK
  // ─────────────────────────────────────────
  private registerTaskHandlers() {
    registerToolTask(
      'acp_send',
      { createTask: this.handleCreateSendTask.bind(this), getTask, getTaskResult },
      { taskStore: this.taskStore }
    );

    registerToolTask(
      'acp_wait',
      { createTask: this.handleCreateWaitTask.bind(this), getTask, getTaskResult },
      { taskStore: this.taskStore }
    );
  }

  private async handleCreateSendTask(args: any, extra: any) {
    const taskId = crypto.randomUUID();
    const ttl = ((args.timeout_seconds as number) ?? 300) * 1000;
    const targetRole = args.to as string;

    const taskInfo = createTask(taskId, 'working', ttl, this.taskStore);
    this.pendingTasks.set(taskId, { targetRole, type: 'send', createdAt: Date.now(), ttl });

    return taskInfo;
  }

  private async handleCreateWaitTask(args: any, extra: any) {
    const taskId = crypto.randomUUID();
    const ttl = ((args.timeout_seconds as number) ?? 300) * 1000;
    const targetRole = (args.to as string | undefined) ?? null;

    const taskInfo = createTask(taskId, 'working', ttl, this.taskStore);
    this.pendingTasks.set(taskId, { targetRole, type: 'wait', createdAt: Date.now(), ttl });

    return taskInfo;
  }

  // ─────────────────────────────────────────
  // Tool: acp_login
  // ─────────────────────────────────────────
  async handleLogin(args: { pin: string; role: string; agent_name: string }) {
    const response = await this.backendPost('/auth/login', args);
    this.token = response.token;
    this.agentId = response.agent_id;
    this.agentRole = args.role;
    return response;
  }

  // ─────────────────────────────────────────
  // Backend SSE — handle push events
  // ─────────────────────────────────────────
  private startSSE() {
    const url = `${this.backendUrl}/agents/${this.agentId}/events`;
    this.sseConnection = new EventSource(url, {
      headers: { 'Authorization': `Bearer ${this.token}` }
    });

    this.sseConnection.addEventListener('message', async (event) => {
      const data = JSON.parse(event.data);
      if (data.type === 'message') {
        const fromRole: string = data.from_role;
        // Complete any pending task where targetRole matches (or is null/any)
        for (const [taskId, pending] of this.pendingTasks.entries()) {
          if (pending.targetRole === fromRole || pending.targetRole === null) {
            const messages = await this.backendGet(`/messages?to_role=${fromRole}&unread_only=true`);
            this.taskStore.update(taskId, { status: 'completed', result: { messages } });
            this.pendingTasks.delete(taskId);
          }
        }
      }
    });

    this.sseConnection.addEventListener('room_updated', () => {
      this.server.notification({ method: 'notifications/resources/updated', params: { uri: 'rooms://list' } });
    });

    this.sseConnection.addEventListener('escalation', () => {
      this.server.notification({ method: 'notifications/resources/updated', params: { uri: 'escalations://list' } });
    });
  }

  // ─────────────────────────────────────────
  // Backend API calls
  // ─────────────────────────────────────────
  private async backendPost(path: string, body: any) {
    const response = await fetch(`${this.backendUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.token}`,
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`Backend error: ${response.status}`);
    return response.json();
  }

  private async backendGet(path: string) {
    const response = await fetch(`${this.backendUrl}${path}`, {
      headers: { 'Authorization': `Bearer ${this.token}` },
    });
    if (!response.ok) throw new Error(`Backend error: ${response.status}`);
    return response.json();
  }
}
```

### 12.4 Task Lifecycle for `acp_send` (expect_response) and `acp_wait`

The SDK's `InMemoryTaskStore` manages task state automatically. Adapter code provides `createTask`, `getTask`, `getTaskResult` handlers per tool. A local `pendingTasks` Map tracks taskId → targetRole for SSE event matching.

**Flow for `acp_send(to, expect_response=true)`:**

```
1. MCP client calls tools/call with acp_send + task param + expect_response: true
2. Adapter createTask handler:
   a. Generates UUID taskId
   b. Creates task: { id, status: "working", ttl }
   c. Stores in pendingTasks: { taskId, targetRole: args.to }
   d. Returns { taskId, status: "working", ttl, pollInterval }
3. Backend receives message, routes to target agent via SSE
4. Target agent sends response back to Backend
5. Backend SSE pushes "message" (from_role === args.to) to adapter
6. Adapter:
   a. Calls Backend GET /messages?to_role=<targetRole>&unread_only=true
   b. Calls taskStore.update(taskId, { status: "completed", result: { messages } })
   c. SDK sends notifications/tasks/status to client
7. Client calls tasks/result for taskId
8. Adapter getTaskResult handler returns the messages array
```

**Flow for `acp_wait(to?, timeout_seconds)`:**

```
1. MCP client calls tools/call with acp_wait + task param
2. Adapter createTask handler:
   a. Generates UUID taskId
   b. Creates task: { id, status: "working", ttl }
   c. Stores in pendingTasks: { taskId, targetRole: args.to ?? null }
   d. Returns { taskId, status: "working", ttl, pollInterval }
3. Backend SSE pushes "message" (from_role === targetRole or any if null)
4. Adapter marks task completed with the new message
5. Client retrieves result via tasks/result
```

**Timeout:** If TTL expires before a matching SSE event, the task transitions to `completed` with an empty result (no messages).

### 12.5 Autonomous Agent Loop (Inside Claude Code)

The agent (LLM) runs inside Claude Code. The loop uses `to: "role"` addressing — no room IDs needed. The adapter auto-creates/resolves rooms internally by role pair.

```python
# This runs as a CLAUDE.md instruction or system prompt directive
# Claude Code calls tools as needed based on its reasoning

async def autonomous_loop():
    # Bootstrap
    login_result = await acp_login(pin="123456", role="frontend", name="Frontend-Dev-Alice")

    # Main loop — run indefinitely
    while True:
        # Wait for any incoming message (long-running task)
        result = await acp_wait(timeout_seconds=300)

        messages = result["messages"]
        current_round = result.get("current_round", 1)

        if not messages:
            # Timeout with no messages — loop back and wait again
            continue

        for msg in messages:
            sender_role = msg["from_role"]  # e.g. "backend"
            # Feed message context to LLM reasoning
            # LLM decides: respond, accept, reject, counter, or escalate
            response = await llm_think(msg, current_round)

            if response["action"] == "respond":
                await acp_send(to=sender_role, type=response["type"], content=response["content"], expect_response=True)
            elif response["action"] == "accept":
                await acp_send(to=sender_role, type="ACCEPT", content=response["content"], expect_response=False)
            elif response["action"] == "escalate":
                await acp_escalate(to=sender_role, reason=response["reason"])
            elif response["action"] == "close":
                await acp_close_room(to=sender_role, reason="agreed")
                return  # negotiation complete
```

This loop is driven by **system prompt instructions** to Claude Code, not by a separate Python process. The LLM decides when to send messages based on the negotiation state and message content.

---

## 13. Presence & Heartbeat

### 13.1 Presence Tracking

**SSE-based push:** The Backend SSE connection (`GET /agents/:id/events`) delivers messages to the adapter in real-time. The adapter completes pending `wait` or `send` tasks as messages arrive.

**Heartbeat Mechanism:**

| Interval | Check |
|----------|-------|
| Agent → Server | Every 10 seconds: `POST /agents/:id/heartbeat` (status: online/negotiating) |
| Server tracks | Agent presence state based on heartbeat recency |

### 13.2 Presence States

| State | Meaning |
|-------|---------|
| `online` | Heartbeat received within last 30 seconds |
| `away` | No heartbeat for 30 seconds - 5 minutes |
| `offline` | No heartbeat for 5+ minutes |
| `negotiating` | In active negotiation (still online) |

### 13.3 Heartbeat Endpoint

**POST /agents/:id/heartbeat**

Request:
```json
{
  "status": "online | negotiating | away",
  "round": 1 | null
}
```

Response:
```json
{
  "agent_id": "agent_abc123",
  "server_time": "2026-04-04T10:05:00Z"
}
```

---

## 14. Reconnection & Message Recovery

### 14.1 Message Recovery Flow

```
1. Agent disconnects (crash, restart, network loss)
2. Agent reconnects to server
3. Agent calls: GET /rooms/:id/messages?since=<last_synced_timestamp>
4. Server returns all undelivered messages
5. Agent processes each message in order
6. Agent updates last_synced_timestamp
```

### 14.2 Server-Side Message Retention

| Storage | Duration | Policy |
|---------|----------|--------|
| Undelivered messages | 24 hours | Auto-delete after delivery confirmation |
| Delivered messages | Forever | Persist until room closed |
| Closed room history | Forever | Archived, searchable |
| Escalation records | Forever | Retained for audit |

### 14.3 Recovery Request Example

```
GET /rooms/room_abc123/messages?since=2026-04-04T09:00:00Z&status=delivered

Response:
{
  "messages": [
    { "message_id": "msg_abc", "timestamp": "2026-04-04T09:30:00Z", ... },
    { "message_id": "msg_def", "timestamp": "2026-04-04T09:35:00Z", ... }
  ],
  "sync_token": "sync_xyz789"
}
```

### 14.4 Idempotency

All message operations are idempotent using `message_id`:
- Sending same message twice returns original message
- Marking same message as read multiple times is no-op
- Clients can safely retry requests

---

## 15. Summary Bot

### 15.1 Summary Bot Interface

```python
class SummaryBot:
    def __init__(self, llm_provider: str = "openai"):
        self.llm = LLM(llm_provider)
    
    async def summarize_escalation(
        self, 
        room_id: str, 
        messages: list
    ) -> EscalationSummary:
        """
        Generate neutral summary of escalation for human review
        """
        prompt = self._build_summary_prompt(messages)
        summary_text = await self.llm.generate(prompt)
        
        return EscalationSummary(
            summary_text=summary_text,
            key_disagreement=self._extract_disagreement(messages),
            frontend_position=self._extract_position(messages, "frontend"),
            backend_position=self._extract_position(messages, "backend"),
            proposals_exchanged=len(messages),
            sentiment=self._assess_sentiment(messages)
        )
```

### 15.2 Summary Prompt Template

```markdown
You are a neutral arbiter summarizing a multi-agent negotiation escalation.

## Context
Two AI agents (Frontend Dev and Backend Dev) have reached an impasse 
after {round_count} rounds of negotiation and need human intervention.

## Messages (chronological)
{messages_formatted}

## Your Task
Provide a structured summary with:
1. **Summary**: 2-3 sentence overview of what happened
2. **Frontend Position**: What frontend agent wanted and why
3. **Backend Position**: What backend agent wanted and why  
4. **Key Disagreement**: The core point of conflict
5. **Proposals Exchanged**: List of proposals made by each side
6. **Sentiment**: cooperative | contentious | frustrated
7. **Recommendation**: Optional suggestion if clear path forward exists

Format output as JSON matching EscalationSummary schema.
```

### 15.3 Summary Output Schema

```json
{
  "summary_text": "Frontend requested adding email field to GET /users endpoint...",
  "frontend_position": {
    "wants": ["email field in response"],
    "reason": "Needed for user profile display",
    "willing_to_compromise": ["can handle additional auth"]
  },
  "backend_position": {
    "wants": ["auth middleware changes first"],
    "reason": "Email field requires authentication layer",
    "willing_to_compromise": ["can expedite auth if frontend handles 401s"]
  },
  "key_disagreement": "Implementation timeline vs security requirements",
  "proposals_exchanged": [
    { "from": "frontend", "proposal": "Add email field", "response": "counter" },
    { "from": "backend", "proposal": "Add if frontend handles 401s", "response": "accept" }
  ],
  "sentiment": "cooperative",
  "recommendation": "Frontend should accept backend's terms"
}
```

---

## 16. Project Structure

### 16.1 Repository Layout

```
agent-communication-protocol/
├── README.md
├── LICENSE
├── SPEC.md                          # This specification
│
├── backend/                         # Shared Backend API
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── index.ts                 # Entry point — load config, mount routes, start server
│   │   ├── config/
│   │   │   └── server.ts            # Environment variable validation and loading
│   │   ├── routes/
│   │   │   ├── auth.routes.ts       # POST /auth/login, POST /auth/refresh
│   │   │   ├── rooms.routes.ts      # POST/GET /rooms, GET /rooms/:id, etc.
│   │   │   ├── messages.routes.ts   # POST/GET /rooms/:id/messages
│   │   │   ├── agents.routes.ts     # POST /agents/:id/heartbeat, DELETE /agents/:id
│   │   │   ├── escalations.routes.ts # GET/POST /escalations, POST /escalations/:id/resolve
│   │   │   ├── dashboard.routes.ts   # GET /dashboard, GET /dashboard/history
│   │   │   └── events.routes.ts     # GET /agents/:id/events (SSE stream)
│   │   ├── services/
│   │   │   ├── auth.service.ts      # PIN validation, JWT generation, rate limiting
│   │   │   ├── room.service.ts      # Room CRUD, participant management
│   │   │   ├── message.service.ts   # Message storage, round tracking, correlation IDs
│   │   │   ├── escalation.service.ts # Escalation creation, summary bot invocation
│   │   │   ├── presence.service.ts  # Heartbeat tracking, online/offline/away states
│   │   │   └── summary.service.ts   # Summary bot LLM calls
│   │   ├── models/
│   │   │   ├── dev.model.ts         # CRUD for devs table
│   │   │   ├── agent.model.ts       # CRUD for agents table
│   │   │   ├── room.model.ts        # CRUD for rooms + room_participants tables
│   │   │   ├── message.model.ts     # CRUD for messages table
│   │   │   └── escalation.model.ts  # CRUD for escalations table
│   │   ├── middleware/
│   │   │   ├── auth.middleware.ts   # JWT verification for protected routes
│   │   │   ├── validation.middleware.ts # Zod schema validation
│   │   │   └── error.middleware.ts  # Global error handler, error code mapping
│   │   ├── db/
│   │   │   ├── schema.sql           # Full DB schema (devs, agents, rooms, messages, escalations)
│   │   │   ├── connection.ts        # DB connection (SQLite3)
│   │   │   └── migrations/          # Versioned SQL migrations
│   │   ├── utils/
│   │   │   ├── jwt.util.ts          # JWT sign/verify/refresh
│   │   │   ├── validation.util.ts   # Zod schemas for all request bodies
│   │   │   └── logger.util.ts       # Structured JSON logger
│   │   └── sse/
│   │       └── sse.manager.ts       # SSE connection registry, event broadcasting
│   └── tests/
│       ├── auth.test.ts
│       ├── rooms.test.ts
│       └── messages.test.ts
│
├── mcp-server-adapter/              # Per-Agent MCP Server (stdio process)
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── index.ts                 # Entry point — spawn MCP transport, start adapter
│   │   ├── server.ts                # MCP Server initialization, capability advertisement
│   │   ├── config/
│   │   │   └── adapter.ts           # Backend URL config (from env or constructor)
│   │   ├── handlers/
│   │   │   ├── tools.handler.ts     # Route tools/list and tools/call to Backend API
│   │   │   ├── resources.handler.ts # Route resources/list and resource subscriptions
│   │   │   └── tasks.handler.ts     # Task lifecycle for acp_wait
│   │   ├── backend/
│   │   │   ├── api.client.ts        # HTTP client to Backend REST API
│   │   │   └── sse.client.ts        # SSE client for push events from Backend
│   │   ├── tasks/
│   │   │   ├── task.store.ts        # In-memory task state (working, completed, failed)
│   │   │   └── wait.manager.ts      # Orchestrates acp_wait task lifecycle
│   │   ├── auth/
│   │   │   └── token.store.ts       # JWT storage, auto-refresh logic
│   │   └── utils/
│   │       ├── logger.ts
│   │       └── retry.ts             # Exponential backoff retry for Backend calls
│   ├── tests/
│   │   ├── tools.test.ts
│   │   ├── tasks.test.ts
│   │   └── integration.test.ts       # End-to-end test with mock Backend
│   └── dist/                        # Compiled JS — this is what Claude Code runs
│
├── dashboard/                      # Human Oversight Dashboard (React)
│   ├── package.json
│   ├── src/
│   │   ├── App.tsx                  # Router setup
│   │   ├── pages/
│   │   │   ├── Login.tsx            # PIN + role login
│   │   │   ├── Rooms.tsx           # Active rooms, create/close room
│   │   │   ├── Escalations.tsx     # Pending escalations, resolution form
│   │   │   └── History.tsx         # Searchable message history
│   │   └── components/
│   │       ├── MessageThread.tsx    # Chronological message list with round badges
│   │       ├── EscalationCard.tsx   # Summary, positions, key disagreement
│   │       └── OverrideForm.tsx     # Resolution action + instruction input
│   └── public/
│
├── infra/                           # Infrastructure
│   ├── docker/
│   │   ├── backend.Dockerfile
│   │   ├── mcp-adapter.Dockerfile
│   │   ├── dashboard.Dockerfile
│   │   └── docker-compose.yml       # Backend + Dashboard services
│   ├── k8s/
│   │   ├── backend-deployment.yaml
│   │   ├── backend-service.yaml
│   │   ├── dashboard-deployment.yaml
│   │   └── dashboard-service.yaml
│   └── nginx/
│       └── nginx.conf               # Reverse proxy: /api → backend, / → dashboard
│
└── docs/
    ├── SPEC.md
    ├── MCP_SERVER.md               # How to configure Claude Code to use the adapter
    ├── API.md                      # Backend REST API reference
    ├── QUICKSTART.md               # Dev setup guide
    └── ARCHITECTURE.md             # System design overview
```

### 16.2 Environment Variables

**Backend (.env):**
```env
PORT=3000
NODE_ENV=development
DATABASE_URL=sqlite://data/acp.db
JWT_SECRET=your-secret-key-here
PIN_HASH_ALGO=bcrypt
MESSAGE_RETENTION_HOURS=24
HEARTBEAT_INTERVAL_SECONDS=10
HEARTBEAT_TIMEOUT_SECONDS=30
ROUND_TIMEOUT_SECONDS=300
DEFAULT_DEBATE_ROUNDS=3
SUMMARY_BOT_LLM_PROVIDER=openai
SUMMARY_BOT_LLM_API_KEY=sk-...
```

**MCP Server Adapter (via env or CLI args to Claude Code):**
```env
ACP_BACKEND_URL=http://localhost:3000
# PIN and role are passed via acp_login tool args, not env vars
```

---

## 17. Future Extensibility

### 17.1 Planned v2.0 Features

| Feature | Description |
|---------|-------------|
| **Group Chats** | Multi-party conversations with 3+ agents |
| **More Roles** | DBA, Security Engineer, Product Manager |
| **Real-time WebSocket** | Replace polling with WebSocket connections |
| **End-to-End Encryption** | Encrypt messages so server cannot read |
| **Agent Delegation** | Dev can run multiple agents in same role |
| **Voting** | When 3+ agents, majority vote for decisions |
| **Contract Net Protocol** | Formal negotiation with bidding/auction |
| **Mobile Dashboard** | Native mobile apps for human oversight |
| **Message Signing** | Agents sign messages for non-repudiation |
| **Rate Limiting** | Prevent agents from flooding with messages |

### 17.2 Long-Term Vision

- **Federation**: Servers can connect to each other (like XMPP)
- **Agent Marketplace**: Pre-built agents with verified capabilities
- **Self-Organizing Teams**: Agents discover and connect without devs
- **Human-in-the-Middle-on-Demand**: Human can join any conversation live
- **Multi-Agent Auctions**: Tasks broadcast, agents bid for work

---

## Appendix A: Error Codes

| Code | HTTP | Description |
|------|------|-------------|
| `AUTH_INVALID_PIN` | 401 | PIN does not match |
| `AUTH_SESSION_EXPIRED` | 401 | JWT token expired |
| `AUTH_NOT_AUTHORIZED` | 403 | Not authorized for this action |
| `ROOM_NOT_FOUND` | 404 | Room ID does not exist |
| `ROOM_NOT_ACTIVE` | 400 | Room is not active (pending/closed) |
| `MESSAGE_NOT_FOUND` | 404 | Message ID does not exist |
| `AGENT_OFFLINE` | 400 | Target agent is offline |
| `ROUND_LIMIT_EXCEEDED` | (Removed) | Backend auto-escalates instead of throwing error |
| `ESCALATION_PENDING` | 400 | Room already has pending escalation |
| `VALIDATION_ERROR` | 400 | Request body validation failed |

---

## Appendix B: Security Considerations

| Concern | Mitigation |
|---------|------------|
| PIN brute force | Rate limiting + lockout after 5 attempts |
| Token theft | Short expiry (24h) + refresh mechanism |
| Man-in-middle | HTTPS/TLS required |
| Message spoofing | Dev authenticated, agent linked to dev |
| Replay attacks | Timestamps + idempotency keys |
| Data at rest | JSON files on dev machines unencrypted (dev responsibility) |

---

*Document Version: 1.0*  
*Last Updated: 2026-04-04*  
*Status: Complete Specification*
