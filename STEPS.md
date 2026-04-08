# ACP Implementation Steps

Detailed implementation steps for the Agent Communication Protocol (ACP) per PLAN.md v1.1 — MCP-native architecture with per-agent adapters and shared Backend API.

---

## Phase 1: Project Scaffolding

### Step 1 — Initialize monorepo root
- [x] Create `package.json` at repo root with `workspaces: ["backend", "mcp-server-adapter", "dashboard"]`
- [x] Create root `tsconfig.base.json` with `composite: true`, `target: "ES2022"`, `module: "NodeNext"`
- [x] Create `.gitignore` (node_modules, dist, .env, __pycache__, *.pyc, .acp/)
- [x] Create root `.env.example` documenting all env vars for all three packages
- **PLAN ref:** §16.1 repo layout

### Step 2 — Initialize backend package
- [x] Create `backend/package.json` with deps: `express`, `jsonwebtoken`, `bcrypt`, `better-sqlite3`, `uuid`, `cors`, `helmet`, `dotenv`, `zod`, `@modelcontextprotocol/sdk` (for SSE), `ws` (for SSE)
- [x] Create `backend/tsconfig.json` extending root config, `outDir: "dist/"`, `rootDir: "src/"`
- [x] Create `backend/src/index.ts` — load env, init DB, mount routes, start HTTP server, init SSE manager
- [x] Create `backend/src/config/server.ts` — validate and parse all env vars
- **PLAN ref:** §16.1 backend/, §2.4 tech stack

### Step 3 — Initialize mcp-server-adapter package
- [x] Create `mcp-server-adapter/package.json` with deps: `@modelcontextprotocol/sdk`, `typescript`, `zod`, `dotenv`, `node-fetch` (or built-in fetch), `eventsource`
- [x] Create `mcp-server-adapter/tsconfig.json` extending root config
- [x] Create `mcp-server-adapter/src/index.ts` — main entry: read env, create `ACPMCPAdapter`, connect StdioServerTransport, start server
- [x] Create `mcp-server-adapter/src/config/adapter.ts` — backend URL from `ACP_BACKEND_URL` env
- **PLAN ref:** §12, §16.1 mcp-server-adapter/

### Step 4 — Initialize dashboard package
- [x] Create `dashboard/package.json` with React, React Router, Vite, Tailwind CSS, TypeScript
- [x] Create `dashboard/vite.config.ts` with proxy: `/api` → `http://localhost:3000`
- [x] Create `dashboard/src/App.tsx` with React Router skeleton
- [x] Create `dashboard/index.html`
- **PLAN ref:** §16.1 dashboard/, §9

### Step 5 — Create folder structure
- [x] Create all directories per §16.1 layout:
  - `backend/src/{config,routes,services,models,middleware,db/migrations,utils,sse}/`
  - `backend/tests/`
  - `mcp-server-adapter/src/{config,handlers,backend,tasks,auth,utils}/`
  - `mcp-server-adapter/tests/`
  - `dashboard/src/{pages,components}/`
  - `dashboard/public/`
  - `infra/{docker,k8s,nginx}/`
  - `docs/`
- **PLAN ref:** §16.1

---

## Phase 2: Backend — Database & Models

### Step 6 — Create database schema
- [x] Create `backend/src/db/schema.sql`:
  - `devs` (id, pin_hash, created_at, last_login)
  - `agents` (id, dev_id FK, role, name, status, last_heartbeat, created_at)
  - `rooms` (id, status, created_at, closed_at)
  - `room_participants` (room_id FK, dev_id FK, role, agent_id FK, joined_at, composite PK)
  - `messages` (id, room_id FK, correlation_id, type, round, from_dev_id FK, from_role, to_dev_id FK, to_role, content JSONB, timestamp, delivered_at, read_at)
  - `escalations` (id, room_id FK, correlation_id, triggered_by, target_dev_id FK, reason, summary JSONB, priority, status, resolution JSONB, created_at, resolved_at)
- [x] Create `backend/src/db/connection.ts` — init SQLite3 connection, run schema on startup
- [x] Create `backend/src/db/migrations/001_initial.sql` (versioned copy of schema)
- **PLAN ref:** §10.1, §16.1

### Step 7 — Create data models
- [x] Create `backend/src/models/dev.model.ts` — `createDev(pin, role)`, `findByPin(pin)`, `findById(id)`, `updateLastLogin(id)`
- [x] Create `backend/src/models/agent.model.ts` — `registerAgent(devId, role, name, capabilities, preferences)`, `findByDevId(devId)`, `findById(id)`, `updateStatus(id, status)`, `updateHeartbeat(id)`, `deleteAgent(id)`, `findActiveByDevRole(devId, role)`
- [x] Create `backend/src/models/room.model.ts` — `createRoom(devId, devRole, participantDevId, participantRole)`, `findById(id)`, `addParticipant(roomId, devId, agentId)`, `updateStatus(roomId, status)`, `closeRoom(roomId, reason)`, `listRoomsForDev(devId)`
- [x] Create `backend/src/models/message.model.ts` — `createMessage(...)`, `findByRoom(roomId, filters)`, `findByCorrelationId(corrId)`, `markDelivered(msgId)`, `markRead(msgId)`, `countByCorrelationId(corrId)`, `getUnreadForDev(devId)`
- [x] Create `backend/src/models/escalation.model.ts` — `create(...)`, `findById(id)`, `findByDevId(devId, filters)`, `updateStatus(id, status)`, `addResolution(id, resolution)`, `findPendingForDev(devId)`
- **PLAN ref:** §10.1, §4.3

---

## Phase 3: Backend — Utilities & Middleware

### Step 8 — Create backend utility modules
- [x] Create `backend/src/utils/jwt.util.ts` — `generateToken(devId, role, expiresIn)`, `verifyToken(token)`, `refreshToken(token)` → returns new JWT
- [x] Create `backend/src/utils/validation.util.ts` — Zod schemas: `loginSchema`, `createRoomSchema`, `sendMessageSchema`, `escalateSchema`, `resolveEscalationSchema`
- [x] Create `backend/src/utils/logger.util.ts` — structured JSON logger (timestamp, level, code, message, details)
- **PLAN ref:** §3, §16.1

### Step 9 — Create backend middleware
- [x] Create `backend/src/middleware/auth.middleware.ts` — `authenticate(req)` extracts Bearer JWT, verifies, attaches `devId` and `role` to `req`. Returns 401 for invalid/expired.
- [x] Create `backend/src/middleware/validation.middleware.ts` — `validate(schema)` generic Zod middleware, returns 400 with details on failure
- [x] Create `backend/src/middleware/error.middleware.ts` — global error handler mapping domain errors to `{ code, message }` per Appendix A error codes
- **PLAN ref:** §3, Appendix A

---

## Phase 4: Backend — Services

### Step 10 — Create auth service
- [ ] Create `backend/src/services/auth.service.ts`:
  - `login(pin, role, ip, agentName?)` — verify PIN, check rate limit (5 attempts/15min, track by IP/PIN context), use `agentModel.findActiveByDevRole` to ensure role is not already active, register agent, generate JWT (24h), return `{ token, dev_id, agent_id, role, expires_at }`
  - `refresh(token)` — verify existing JWT, issue new JWT
  - `createDev(pin)` — insert dev record with given PIN, return `dev_id`
  - Rate limit storage: in-memory Map with TTL cleanup
- **PLAN ref:** §3.1-3.2, §11.5

### Step 11 — Create room service
- [x] Create `backend/src/services/room.service.ts`:
  - `createRoom(devId, devRole, participantDevId, participantRole)` — create room in `pending`, add both participants, return room
  - `joinRoom(roomId, devId, agentId)` — second participant joins, status → `active`
  - `getRoom(roomId)` — room with participants (including presence from agents table)
  - `closeRoom(roomId, reason)` — status → `closed`, set `closed_at`
  - `listRoomsForDev(devId)` — all rooms dev participates in with status
  - `getRoomPresence(roomId)` — online/offline/away for each participant via heartbeat timestamps
- **PLAN ref:** §5, §11.5

### Step 12 — Create message service
- [x] Create `backend/src/services/message.service.ts`:
  - `sendMessage(fromDevId, fromRole, toRole, type, content, correlationId?)` — resolve/create room by user relationship (`findTargetDevId`), validate room `active`/`pending`/`negotiating` (not closed), generate `correlation_id` if missing, increment round, check limit, store message, update room → `negotiating`, broadcast via SSE, return `{ message_id, room_id, correlation_id, round, status, timestamp }`
  - `getMessages(devId, filters)` — support generic filters (`room_id`, `to_role`, `since`, `unread_only`, `correlation_id`). Return messages array from model.
  - `getMessage(messageId, devId)` — single message retrieval, verifies dev's authority
  - `markRead(messageId, devId)` — set `read_at`, ensure dev is the recipient
  - `getUnreadForAgent(agentId)` — retrieves all unread messages for the given agent
  - Round enforcement: throws if `round > config.DEFAULT_DEBATE_ROUNDS` and type is not ESCALATE or ACCEPT.
- **PLAN ref:** §6, §7.2, §11.5

### Step 13 — Create presence service
- [x] Create `backend/src/services/presence.service.ts`:
  - `heartbeat(agentId, status?, _round?)` — update `last_heartbeat` and `status` in agents table, returns `{ agent_id, status, server_time }`
  - `getPresence(roomId)` — query participants' `last_heartbeat`, compute state: `online` (<30s), `away` (30s-5min), `offline` (>5min)
  - `markOffline(agentId)` — set status to `offline`
  - `isOnline(agentId)` — return boolean if heartbeat within 30s
  - `startPresenceCleanup(intervalMs?)` and `stopPresenceCleanup()` — periodic interval traversing agents and marking them `offline` if last_heartbeat > 30s ago
- **PLAN ref:** §13, §11.5

### Step 14 — Create escalation service
- [x] Create `backend/src/services/escalation.service.ts`:
  - `createEscalation(roomId, triggeredByDevId, reason, priority?)` — get room's correlation_id and correct target using participants, create escalation record, set room status → `escalated`, invoke summary bot async via `summarizeEscalation` then `updateSummary`, return escalation
  - `getEscalations(devId, filters?)` — list escalations for dev (as target or triggerer), filter by `status`, `room_id`
  - `getEscalation(id)` — full escalation with all messages from the room
  - `resolveEscalation(id, resolvedByDevId, action, instruction?, notes?)` — record resolution, set status to `resolved`, if `action === "close_room"` call `closeRoom` else `updateStatus("active")`, then return the updated escalation
  - Trigger conditions: `round_limit` (3 rounds done), `timeout` (5min no response), `manual`, `rejection_loop` (same proposal rejected 2x), `conflict` (incompatible requirements)
- **PLAN ref:** §8, §11.5

### Step 15 — Create summary service
- [x] Create `backend/src/services/summary.service.ts`:
  - `summarizeEscalation(roomId, correlationId, messages)` — build prompt per §15.2 template (frontend position, backend position, key disagreement, proposals exchanged, sentiment), call LLM API (OpenAI or configurable), parse structured summary per §15.3 schema
  - `buildSummaryPrompt(roomId, messages)` — format messages chronologically, extract role from each `from_role` field
  - Fallback: if LLM call fails, return `{ summary_text: "Summary unavailable", ... }` with null fields
  - Config: `SUMMARY_BOT_LLM_PROVIDER` env var selects provider
- **PLAN ref:** §15, §8.3

### Step 16 — Create SSE manager
- [x] Create `backend/src/sse/sse.manager.ts`:
  - `SSEConnectionManager` class — Map of `agentId → SSE response objects`
  - `register(agentId, res)` — add agent's SSE response to active connections
  - `unregister(agentId)` — remove on disconnect
  - `sendEvent(agentId, eventType, data)` — write SSE-formatted event (`data: {...}\n\n`) to the agent's connection
  - `broadcastToRoom(roomId, eventType, data)` — send event to all participants' SSE connections
- [x] Wire into message service: when new message stored, call `sseManager.broadcastToRoom(roomId, 'message', { message, room_id })`
- **PLAN ref:** §11.5, §2.3

---

## Phase 5: Backend — Routes

### Step 17 — Create auth routes
- [x] Create `backend/src/routes/auth.routes.ts`:
  - `POST /auth/login` — `{ pin, role, agent_name?, capabilities?, preferences? }` → call `authService.login()` → return `{ token, dev_id, agent_id, role, expires_at }`
  - `POST /auth/refresh` — Header `Authorization: Bearer <token>` → call `authService.refresh()` → return new JWT
  - Apply rate limiting middleware (5 attempts / 15min per IP)
- **PLAN ref:** §3, §11.5

### Step 18 — Create room routes
- [x] Create `backend/src/routes/rooms.routes.ts`:
  - `GET /rooms` — auth required → list rooms for current dev
  - `GET /rooms/:id` — auth required → room details + presence
  - `POST /rooms/:id/close` — auth required, `{ reason }` → close room
  - Note: rooms are auto-created by the message service on first `POST /messages`
- **PLAN ref:** §5, §11.5

### Step 19 — Create message routes
- [x] Create `backend/src/routes/messages.routes.ts`:
  - `POST /messages` — auth required, `{ to_role, type, content, correlation_id? }` → call messageService (auto-creates room by role pair) → return `{ message_id, room_id, correlation_id, round, status, timestamp }`
  - `GET /messages` — auth required, query params `to_role?`, `since?`, `unread_only?`, `correlation_id?` → return messages array + pagination
  - `GET /messages/:msgId` — auth required → single message
- **PLAN ref:** §6, §11.5

### Step 20 — Create agent routes
- [x] Create `backend/src/routes/agents.routes.ts`:
  - `POST /agents/:id/heartbeat` — auth required, `{ status?, round? }` → call presenceService → return `{ agent_id, status, server_time }`
  - `DELETE /agents/:id` — auth required → deregister agent (mark offline)
- **PLAN ref:** §13, §11.5

### Step 21 — Create escalation routes
- [x] Create `backend/src/routes/escalations.routes.ts`:
  - `GET /escalations` — auth required, query params `status`, `room_id` → return escalations list
  - `GET /escalations/:id` — auth required → full escalation details + related messages
  - `POST /escalations/:id/resolve` — auth required, `{ action, instruction?, notes? }` → call escalationService → return updated escalation
- **PLAN ref:** §8, §11.5

### Step 22 — Create events (SSE) route
- [x] Create `backend/src/routes/events.routes.ts`:
  - `GET /agents/:id/events` — auth required, upgrades to SSE stream. Validates `agent_id` matches token. Registers connection in SSEConnectionManager. Streams events until client disconnects.
  - Event types emitted: `message` ({ from_role, to_role, message }), `room_updated` ({ room_id, status }), `escalation` ({ escalation_id, room_id })
- **PLAN ref:** §11.5, §2.3

### Step 23 — Create dashboard routes
- [x] Create `backend/src/routes/dashboard.routes.ts`:
  - `GET /dashboard` — auth required → `{ agent_status, active_rooms, pending_escalations, total_messages_today }`
  - `GET /dashboard/history` — auth required, query params `q`, `room_id`, `from`, `to`, `limit`, `offset` → paginated message history search
- **PLAN ref:** §9.3, §11.5

### Step 24 — Wire up backend Express app
- [ ] In `backend/src/index.ts`:
  - Apply middleware: `cors`, `helmet`, `express.json()`, error middleware
  - Mount routes under `/api` prefix
  - Start SSE manager cleanup job (every 10s, clean stale connections)
  - Start presence cleanup job (every 10s, mark stale agents offline)
  - Start HTTP server on configured PORT
- **PLAN ref:** §2.4, §16.2

---

## Phase 6: Backend — Tests

### Step 25 — Create backend auth tests
- [ ] Create `backend/tests/auth.test.ts`:
  - Test login with valid PIN → 200 + JWT returned
  - Test login with invalid PIN → 401
  - Test rate limiting → 429 after 6 attempts
  - Test token refresh → new JWT returned, old still valid until refresh completes
  - Test expired token → 401
  - Test duplicate role registration → 409 `AUTH_ROLE_ALREADY_ACTIVE`
- **PLAN ref:** §3.1-3.2, Appendix A

### Step 26 — Create backend room tests
- [x] Create `backend/tests/rooms.test.ts`:
  - Test create room → 201, status `negotiating` (auto-created via message send), two participants
  - Test get room with presence → participants include online status
  - Test close room → status `closed`
  - Test create room with same-role active agent → 409
- **PLAN ref:** §5

### Step 27 — Create backend message tests
- [x] Create `backend/tests/messages.test.ts`:
  - Test send ASK → message created, round 1, correlation_id assigned
  - Test send COUNTER (round 2) → round incremented
  - Test send ACCEPT → negotiation can conclude
  - Test send ESCALATE → escalation record created
  - Test round limit exceeded (4th message) → 400 `ROUND_LIMIT_EXCEEDED`
  - Test get unread messages → filtered correctly
  - Test mark as read → read_at timestamp set
  - Test SSE event emitted on new message → verify SSE manager called
- **PLAN ref:** §6, §7.2

---

## Phase 7: MCP Server Adapter — Core

### Step 28 — Create MCP server skeleton (StdioServerTransport)
- [x] Create `mcp-server-adapter/src/server.ts`:
  - `createMCPServer(backendUrl: string)` → returns `Server` instance from `@modelcontextprotocol/sdk`
  - Advertise capabilities: `{ tools: {}, resources: { subscribe: true }, tasks: { list: {}, cancel: {}, requests: { tools: { call: {} } } } }` — this is critical: it declares `acp_wait` can be task-augmented
  - Implement `server.setRequestHandler(ListToolsRequestSchema, ...)` — return all ACP tool definitions (acp_login, acp_list_rooms, acp_send, acp_wait, acp_get_messages, acp_heartbeat, acp_escalate, acp_list_escalations, acp_get_escalation, acp_resolve_escalation, acp_close_room, acp_get_dashboard)
  - Implement `server.setRequestHandler(ListResourcesRequestSchema, ...)` — return all ACP resource definitions
  - Implement `server.setRequestHandler(CallToolRequestSchema, ...)` — dispatch to tool handlers by name
  - Implement `server.setRequestHandler(ListTasksRequestSchema, ...)` — return active tasks from task store
  - Implement `server.setRequestHandler(GetTaskRequestSchema, ...)` — return task by ID
  - Implement `server.setRequestHandler(CancelTaskRequestSchema, ...)` — cancel task by ID
  - Implement `server.setRequestHandler(GetTaskResultRequestSchema, ...)` — return task result
- **PLAN ref:** §11.1, §12.1

### Step 29 — Create backend API client
- [ ] Create `mcp-server-adapter/src/backend/api.client.ts`:
  - `APIClient` class with `baseUrl`, `token`, `agentId`
  - `login(pin, role, agentName, capabilities?, preferences?)` → POST `/auth/login` → store token + agentId → return result
  - `listRooms(status?)` → GET `/rooms`
  - `getRoom(roomId)` → GET `/rooms/:id`
  - `sendMessage(to, type, content, correlationId?)` → POST `/messages` (Backend auto-creates room by role pair)
  - `getMessages(filters)` → GET `/messages` (query: `to_role?`, `since?`, `unread_only?`, `correlation_id?`)
  - `heartbeat(status?, round?)` → POST `/agents/:id/heartbeat`
  - `escalate(to, reason, summaryRequested?)` → POST `/messages` with type ESCALATE
  - `listEscalations(filters?)` → GET `/escalations`
  - `getEscalation(id)` → GET `/escalations/:id`
  - `resolveEscalation(id, action, instruction?, notes?)` → POST `/escalations/:id/resolve`
  - `closeRoom(to, reason)` → POST `/rooms/:id/close` (room resolved internally by to role)
  - `getDashboard()` → GET `/dashboard`
  - All methods auto-inject `Authorization: Bearer <token>`
  - All methods throw on non-OK response with mapped error
- **PLAN ref:** §12.3, §11.5

### Step 30 — Create token store
- [x] Create `mcp-server-adapter/src/auth/token.store.ts`:
  - Store: `{ token, expiresAt, agentId, devId }`
  - `setToken(token, expiresAt, agentId, devId)` — called after successful `acp_login`
  - `getToken()` — return current token
  - `isExpiringSoon()` — return true if expires within 5 minutes
  - `refresh()` — call API `POST /auth/refresh`, update stored token + expiry
  - `clear()` — called on logout/disconnect
- **PLAN ref:** §3.5, §12.3

---

## Phase 8: MCP Server Adapter — Task Manager

### Step 31 — Create task store
- [x] Create `mcp-server-adapter/src/tasks/task.store.ts`:
  - `TaskState` interface: `{ id, status: 'working'|'completed'|'failed'|'cancelled', targetRole: string | null, type: 'send'|'wait', result?, createdAt, ttl }`
  - `TaskStore` class: Map of `taskId → TaskState`
  - `create(taskId, targetRole, type, ttl)` → set status `working`
  - `complete(taskId, result)` → set status `completed`, store result
  - `fail(taskId, error)` → set status `failed`, store error
  - `cancel(taskId)` → set status `cancelled`
  - `get(taskId)` → return task state
  - `list()` → return all tasks (for `tasks/list`)
  - `cleanup()` → remove tasks older than their TTL + 60s buffer
- **PLAN ref:** §12.2, §12.4

### Step 32 — Create wait manager (acp_wait and acp_send task orchestration)
- [x] Create `mcp-server-adapter/src/tasks/wait.manager.ts`:
  - `WaitManager` class — orchestrates `acp_send(expect_response=true)` and `acp_wait` task lifecycle
  - `startWait(taskId: string, targetRole: string | null, type: 'send'|'wait', timeoutSeconds: number)`:
    - Register task in task store as `working` with `targetRole`
    - Start local timer: if `timeoutSeconds * 1000` passes without SSE event, complete task with empty messages array
  - `onBackendMessage(fromRole: string, message: object)`:
    - Find all `working` tasks where `targetRole === fromRole` (or `targetRole === null` for any role)
    - Fetch messages via API: `GET /messages?to_role=<fromRole>&unread_only=true`
    - Complete matching tasks with the messages
  - `onTimeout(taskId: string)`:
    - Complete task with empty `{ messages: [] }` — agent should loop back and call again
  - `cancelWait(taskId: string)` → cancel the task in store
- **PLAN ref:** §12.4, §11.2 tools `acp_send` and `acp_wait`

### Step 33 — Wire SSE client to Backend
- [ ] Create `mcp-server-adapter/src/backend/sse.client.ts`:
  - `SSEClient` class — connects to Backend `GET /agents/:id/events`
  - On `message` event: parse `{ from_role, message }` → call `waitManager.onBackendMessage(from_role, message)`
  - On `room_updated` event: trigger MCP `notifications/resources/updated` for `rooms://list`
  - On `escalation` event: trigger MCP `notifications/resources/updated` for `escalations://list`
  - Auto-reconnect with exponential backoff on disconnect (max 5 retries)
  - Start SSE connection after successful `acp_login`, stop on disconnect
- **PLAN ref:** §12.3, §2.3, §11.5

### Step 33b — Implement background heartbeat loop
- [ ] In `mcp-server-adapter/src/index.ts` or a new worker service:
  - [ ] Start a `setInterval` (every 10s) that calls `acp_heartbeat` tool or direct API heartbeat
  - [ ] Only runs while authenticated (JWT present)
  - [ ] Logs errors quietly to prevent stdio noise
- **PLAN ref:** §13.1, §11.5

---

## Phase 9: MCP Server Adapter — Tools & Handlers

### Step 34 — Create tools handler (dispatch)
- [ ] Create `mcp-server-adapter/src/handlers/tools.handler.ts`:
  - `handleToolCall(name, arguments, taskToken?)` — switch on tool name, call appropriate method
  - For each tool, map arguments → API call → format response
  - Special handling for `acp_send`: if `taskToken` present (task-augmented call with `expect_response: true`), call `waitManager.startWait(taskId, targetRole, 'send', timeoutSeconds)` and return task metadata
  - Special handling for `acp_wait`: call `waitManager.startWait(taskId, targetRole, 'wait', timeoutSeconds)` and return task metadata
  - Error mapping: API errors → MCP error codes (`-32603` for backend errors, `-32602` for validation)
- **PLAN ref:** §11.2 tools, §12.4

### Step 35 — Create resources handler
- [ ] Create `mcp-server-adapter/src/handlers/resources.handler.ts`:
  - `handleListResources()` → return all ACP resource URIs with descriptions
  - `handleReadResource(uri)` → parse URI (e.g. `rooms://list`, `escalations://abc123`), call appropriate API method, return resource contents
  - `handleSubscribe(uri)` → subscribe to resource change notifications from Backend via SSE (`escalations://list` subscribes to new escalation events)
- **PLAN ref:** §11.3

### Step 36 — Create tasks handler
- [ ] Create `mcp-server-adapter/src/handlers/tasks.handler.ts`:
  - `handleListTasks()` → return all tasks from task store
  - `handleGetTask(taskId)` → return task state
  - `handleCancelTask(taskId)` → call `waitManager.cancelWait(taskId)`
  - `handleGetTaskResult(taskId)` → return task result or block until result available (for tasks still `working` — return immediately since we're not blocking)
- **PLAN ref:** §11.1, §12.4

---

## Phase 10: MCP Server Adapter — System Prompt & Docs

### Step 37 — Create CLAUDE.md for autonomous agent
- [ ] Create `mcp-server-adapter/CLAUDE.md` (or `SYSTEM_PROMPT.md`):
  - Instructions for Claude Code explaining ACP and how to use the tools
  - Autonomous loop: call `acp_wait()` to wait for incoming messages; when ready to send, call `acp_send(to='role', type, content)` with `expect_response=true` to wait for a reply, or `expect_response=false` to send without waiting
  - Message format: always use `type` (TELL/ASK/ACCEPT/REJECT/COUNTER/ESCALATE/ACK) and `content: { text, action?, payload?, reason? }`
  - Use `to='backend'`, `to='frontend'`, etc. — rooms are auto-created by the adapter
  - Round rules: 3 rounds max, must ACCEPT/REJECT/ESCALATE by round 3
  - Escalation: if no resolution after 3 rounds, call `acp_escalate(to='role', reason)` with reason
  - On receiving ESCALATE: do not respond further; wait for human resolution via `acp_resolve_escalation`
- **PLAN ref:** §2.4, §7, §12.5

---

## Phase 11: MCP Server Adapter — Tests

### Step 38 — Create adapter unit tests
- [ ] Create `mcp-server-adapter/tests/tools.test.ts`:
  - Test `acp_login` → success stores token
  - Test `acp_send` (expect_response=false) → calls API POST `/messages`, returns message_id
  - Test `acp_send` (expect_response=true) → returns task metadata
  - Test `acp_wait` → returns task metadata
  - Test `acp_get_messages` → returns filtered messages
- [ ] Create `mcp-server-adapter/tests/tasks.test.ts`:
  - Test task store: create → working, complete → completed, cancel → cancelled
  - Test wait manager: startWait creates task with targetRole, timeout completes with empty, message completes with messages
  - Test task lifecycle: list → returns all, get → returns one, cancel → marks cancelled
- [ ] Create `mcp-server-adapter/tests/integration.test.ts`:
  - Mock Backend API + SSE
  - Test full flow: login → send message → wait → receive → respond
- **PLAN ref:** §12

---

## Phase 12: Dashboard

### Step 39 — Create dashboard API client
- [ ] Create `dashboard/src/api.ts`:
  - `apiClient` class with `baseURL`, `token`
  - Methods: `login(pin, role)`, `listRooms()`, `getRoom(id)`, `getMessages(roomId, filters)`, `createRoom(participantDevId, participantRole)`, `closeRoom(roomId, reason)`, `listEscalations()`, `getEscalation(id)`, `resolveEscalation(id, action, instruction?, notes?)`, `getDashboard()`
  - Auto-inject `Authorization: Bearer <token>` on all requests
  - Store token in `localStorage` after login
- **PLAN ref:** §9, §11.5

### Step 40 — Create Login page
- [ ] Create `dashboard/src/pages/Login.tsx`:
  - PIN input (6-digit numeric), Role select, Agent name input
  - Submit → `api.login()` → store token → redirect to `/rooms`
  - Error display: invalid PIN, lockout, role already active
- **PLAN ref:** §3.1, §3.3

### Step 41 — Create Rooms page
- [ ] Create `dashboard/src/pages/Rooms.tsx`:
  - List rooms with status badges, participant info, presence indicators
  - Create new room form: target dev_id + role
  - Click room → expand MessageThread component
  - Auto-refresh: poll every 10s for updates
- **PLAN ref:** §5, §9.1

### Step 42 — Create MessageThread component
- [ ] Create `dashboard/src/components/MessageThread.tsx`:
  - Chronological messages with type badges (TELL/ASK/ACCEPT/REJECT/COUNTER/ESCALATE)
  - Round number displayed per message
  - From/to role badges
  - Auto-scroll to latest, auto-refresh every 5s
- **PLAN ref:** §6, §9.1

### Step 43 — Create Escalations page
- [ ] Create `dashboard/src/pages/Escalations.tsx`:
  - List pending escalations with priority + reason badges
  - Click escalation → show EscalationCard with summary, positions, disagreement
  - Resolution action buttons: Override, Dismiss, Send Message, Close Room
- **PLAN ref:** §8, §9.1

### Step 44 — Create EscalationCard and OverrideForm components
- [ ] Create `dashboard/src/components/EscalationCard.tsx` — summary text, frontend/backend positions, key disagreement, proposals exchanged count, sentiment indicator
- [ ] Create `dashboard/src/components/OverrideForm.tsx` — action select, instruction textarea, notes textarea, submit → `api.resolveEscalation()`
- **PLAN ref:** §8.3-8.4, §9.4

### Step 45 — Create History page
- [ ] Create `dashboard/src/pages/History.tsx`:
  - Search bar + date range filters
  - Paginated results list
  - Click result → full MessageThread view
- **PLAN ref:** §9.1, §11.6

---

## Phase 13: Infrastructure

### Step 46 — Create Docker setup
- [ ] Create `infra/docker/backend.Dockerfile` — build from `backend/`, install deps, compile TS, run `node dist/index.js`
- [ ] Create `infra/docker/mcp-adapter.Dockerfile` — build from `mcp-server-adapter/`, compile TS, set as CMD entry
- [ ] Create `infra/docker/dashboard.Dockerfile` — build React app, serve with nginx
- [ ] Create `infra/docker/docker-compose.yml`:
  - `backend` service: port 3000, mounts `data` volume for SQLite3
  - `dashboard` service: port 80, proxy to backend
  - Networks and volumes
- **PLAN ref:** §2.4, §16.1

### Step 47 — Create Kubernetes manifests
- [ ] Create `infra/k8s/backend-deployment.yaml` — 2 replicas, env vars from ConfigMap, resource limits
- [ ] Create `infra/k8s/backend-service.yaml` — ClusterIP service
- [ ] Create `infra/k8s/dashboard-deployment.yaml` — 2 replicas
- [ ] Create `infra/k8s/dashboard-service.yaml` — LoadBalancer or NodePort
- [ ] Create `infra/k8s/configmap.yaml` — Backend env vars (non-secrets)
- **PLAN ref:** §16.1

### Step 48 — Create Nginx config
- [ ] Create `infra/nginx/nginx.conf`:
  - `server { listen 80; location / { root /usr/share/nginx/html; } location /api { proxy_pass http://backend:3000; } }`
  - Health check endpoint `/api/health`
- **PLAN ref:** §16.1

---

## Phase 14: Integration & End-to-End Test

### Step 49 — Backend smoke test
- [ ] Start Backend via docker-compose
- [ ] Create two test devs via direct DB insert (PIN hashes)
- [ ] Test: `POST /auth/login` → JWT
- [ ] Test: `POST /messages` with `{ to_role: 'backend', type: 'ASK', content: {...} }` → room auto-created, message stored
- [ ] Test: SSE stream at `GET /agents/:id/events` → receives message event
- **PLAN ref:** §2.3

### Step 50 — MCP adapter smoke test
- [ ] Start Backend
- [ ] Build MCP adapter: `npm run build` → `dist/`
- [ ] Create a mock MCP client (or use MCP Inspector) to connect to adapter via stdio
- [ ] Send `initialize` → receive capabilities
- [ ] Send `tools/list` → receive all ACP tool definitions
- [ ] Send `tools/call` for `acp_login` → JWT returned
- [ ] Send `tools/call` for `acp_send(to='backend', type='ASK', content={...})` → message stored, room auto-created
- [ ] Verify Backend DB: message record exists
- **PLAN ref:** §12

### Step 51 — Autonomous loop integration test
- [ ] Start Backend
- [ ] Spawn two MCP adapters (simulating two Claude Code instances: frontend + backend dev)
- [ ] Run autonomous loop in each adapter (can be test scripts that call tools in sequence):
  1. Both call `acp_login`
  2. Frontend sends `ASK` schema change request via `acp_send(to='backend', type='ASK', ...)`
  3. Backend receives via `acp_wait()` task completing
  4. Backend sends `COUNTER` response via `acp_send(to='frontend', type='COUNTER', ...)`
  5. Frontend receives counter via `acp_wait()`
  6. Frontend sends `ACCEPT`
  7. Backend receives ACCEPT, negotiation closes via `acp_close_room(to='frontend', reason='agreed')`
  8. Verify: room status = `closed`, messages persisted correctly
- **PLAN ref:** §2.3, §1.4 Use Case 1

### Step 52 — Escalation integration test
- [ ] Run autonomous loop that reaches round 3 without agreement
- [ ] Verify: `ESCALATE` message triggers escalation creation
- [ ] Verify: Backend calls summary service (or returns summary)
- [ ] Verify: Dashboard can `GET /escalations` and see pending escalation
- [ ] Verify: `POST /escalations/:id/resolve` with action `override` works
- [ ] Verify: Frontend receives resolution (task completes with override instruction)
- **PLAN ref:** §1.4 Use Case 2, §8

---

## Phase 15: Documentation

### Step 53 — Create MCP_SERVER.md
- [ ] Document how to configure Claude Code to use the MCP adapter:
  ```json
  // In Claude Code's MCP settings (e.g., ~/.claude/settings.json)
  {
    "mcpServers": {
      "acp": {
        "command": "node",
        "args": ["/path/to/mcp-server-adapter/dist/index.js"],
        "env": { "ACP_BACKEND_URL": "http://localhost:3000" }
      }
    }
  }
  ```
- [ ] Explain the tools and when to use each one
- [ ] Explain the autonomous loop pattern
- [ ] Troubleshooting: connection refused, auth failures, etc.
- **PLAN ref:** §12, §16.1

### Step 54 — Create API.md
- [ ] Full Backend REST API reference with example requests/responses for all endpoints
- [ ] SSE event format documentation
- [ ] Error codes reference
- **PLAN ref:** §11.5

### Step 55 — Create QUICKSTART.md
- [ ] Prerequisites: Node.js 20+ (SQLite3 included or via better-sqlite3)
- [ ] Step-by-step: clone repo → install deps → start Backend → configure Claude Code → test with two agents
- [ ] Minimal working example: two terminals, two Claude Code instances negotiating a schema change
- **PLAN ref:** §16.1 docs/
