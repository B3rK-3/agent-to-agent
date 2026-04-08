# Agent-to-Agent Collaboration in VS Code

## Summary

A system where multiple AI agents running within VS Code can discover, negotiate with, and delegate tasks to each other in real time — enabling a team of specialized agents (e.g., architect, implementer, reviewer) to collaboratively build software by splitting work, sharing context, and resolving conflicts without human intermediary.

## Prior Art

### Anthropic's Model Context Protocol (MCP)
MCP (https://modelcontextprotocol.io) standardizes how LLMs connect to external tools and data sources. It defines a client-server model where a host application manages connections to resources and prompts. MCP's `arn藻` extension points are conceptually close to agent capabilities, but MCP does not address peer-to-peer agent negotiation or task delegation between equals.

### Microsoft AutoGen
AutoGen (https://microsoft.github.io/autogen) enables multiple agents to converse and delegate tasks to one another via a shared group chat manager. Agents can be assigned roles and can request sub-tasks from other agents. AutoGen's group chat mechanism is the most directly relevant prior art — it proves that role-based task delegation between LLMs is feasible. However, AutoGen operates primarily in Jupyter notebooks and Python scripts, not as a VS Code-native experience.

### CrewAI
CrewAI structures agents into "crews" with defined roles (researcher, coder, reviewer) that pass tasks along a pipeline. It demonstrates hierarchical task decomposition where specialized agents handle different stages. CrewAI operates outside VS Code as a Python library.

### GitHub Copilot Chat
GitHub Copilot Chat runs as a VS Code extension with a single local LLM agent. Copilot Workspace (now Cursor) takes this further by running an agent backend that handles multi-step tasks. Neither exposes a public API for external agents to register capabilities or request work from each other.

### VS Code Multi-Extension Architectures
VS Code supports multiple extensions coexisting in the same extension host. Extensions can communicate via:
- `vscode.extensions.onDidChange` — to discover other installed extensions
- `vscode.workspace.onDidChangeTextDocument` — file-based coordination
- Custom IPC via `vscode.env` APIs — undocumented and fragile
- Shared workspace state via `Memento` storage

No existing mechanism allows one extension to invoke another extension's LLM agent or delegate a task to it.

### Real-Time Coordination Infrastructure
Multi-agent coordination in production systems typically uses:
- **gRPC streaming** — efficient binary RPC with bidirectional streaming, used by enterprise agent frameworks
- **WebSocket pub/sub** — flexible message routing with rooms and topics (Socket.io, Cloudflare Durable Objects)
- **Redis Streams** — durable, ordered message log with consumer groups for fan-out
- **Server-Sent Events (SSE)** — simple one-way push from server to clients

## Key Findings

1. **The hardest problem is not running multiple agents — it's making them agree on a shared goal and divide work reliably.** AutoGen's group chat works because a human (or coordinator) assigns roles upfront. Without a coordinator, agents tend to duplicate work or conflict. A mechanism for agents to negotiate task boundaries before starting work is essential.

2. **Agent capability advertisement must be machine-readable and discoverable at runtime.** A frontend agent saying "I can build React components" is natural language and ambiguous. A machine-readable capability manifest (e.g., `"produces: TypeScript React components"`, `"accepts: Figma JSON"`, `"runtime: browser"`) enables other agents to make routing decisions programmatically rather than through expensive LLM-mediated negotiation.

3. **Task handoff is the failure point.** When Agent A completes a subtask and hands it to Agent B, B must have enough context to continue without re-doing A's work. This requires a structured task state protocol (not just "here's a file, good luck"). The task protocol should include: task ID, status, artifacts produced, assumptions made, and next steps.

4. **VS Code extensions cannot run long-lived agent processes natively.** The extension host is a single JavaScript process designed for event-driven UI integration, not CPU-intensive LLM inference. A VS Code-native multi-agent system requires splitting agents into separate processes (CLI-side) with a thin VS Code extension as the UI and coordination surface. This is how Cursor, Copilot Workspace, and Roo Code operate.

5. **Conflict resolution between agents requires a shared decision protocol.** When two agents produce conflicting outputs (e.g., two agents both modify the same function), a resolution protocol is needed. Options include: last-write-wins (fragile), human arbitration (slow), or a voting/consensus mechanism (complex). The simplest workable approach is a dependency graph where agents claim files before editing, preventing concurrent edits to the same resource.

6. **Trust and capability verification are unsolved.** In a multi-agent system, how does Agent A know Agent B can actually do what it claims? Credentialed capability manifests (e.g., "verified: passed benchmark X") or test-based verification (Agent B must pass a probe task before claiming a capability) are possible approaches, but add friction.

## Pros / Cons

**Pros:**
- Enables true parallel development where specialized agents work simultaneously on different parts of a codebase
- Removes the human from the coordination loop for routine multi-step tasks (e.g., "write tests for this module" → "refactor based on test feedback" → "update docs")
- A team of agents with distinct roles (architect, implementer, reviewer, tester) mirrors real software team structures naturally
- Capability-based routing means work automatically routes to the right agent without manual assignment
- VS Code as the host means agents can leverage full IDE context (file tree, terminals, git, debugger)
- Proven patterns exist in AutoGen and CrewAI; the innovation is packaging this for the VS Code developer workflow

**Cons:**
- Agent reliability compounds in pipelines — one bad agent can cascade failures through its teammates
- Concurrent file access conflicts are non-trivial to resolve without a claiming/locking protocol
- VS Code extension host is not designed for multiple long-running agent processes — requires separate CLI processes
- No established standard for agent-to-agent task handoff protocols
- Security: multiple agents with file system access, terminal execution, and API calls, with no sandboxing between them
- LLM agents are non-deterministic — the same team of agents may produce different results on rerun

## How It Could Work

```
[VS Code — Team Agent UI]
        |
   [Coordination Server]
   /      |       \      \
[Architect [Implementer [Reviewer [Tester
 Agent]     Agent]      Agent]  Agent]
```

### Architecture

1. **Agent Process Model**
   Each agent runs as a separate CLI process (Python/TypeScript) spawned by the VS Code extension. The extension maintains a registry of running agents, their assigned roles, and their current task state.

2. **Capability Registry**
   On startup, each agent registers its capabilities with the coordination server:
   ```
   {
     "id": "agent-frontend-001",
     "role": "frontend",
     "produces": ["TypeScript React components", "CSS stylesheets"],
     "accepts": ["Figma JSON", "API schema JSON"],
     "tools": ["createFile", "editFile", "runCommand"],
     "status": "idle"
   }
   ```

3. **Task Decomposition Protocol**
   - A human (or orchestrator agent) posts a high-level goal to the coordination server
   - The orchestrator decomposes the goal into subtasks, each tagged with required capabilities
   - The coordination server routes each subtask to a suitable agent based on capability matching
   - Agents claim subtasks atomically to prevent double-assignment

4. **Task State Protocol**
   Each subtask carries a structured state object:
   ```
   {
     "id": "task-123",
     "status": "in_progress", // queued | in_progress | completed | blocked | failed
     "assigned_to": "agent-frontend-001",
     "goal": "Create UserProfile component",
     "artifacts": ["src/components/UserProfile.tsx"],
     "context": { "apiSchema": "...", "designTokens": "..." },
     "depends_on": ["task-122"],
     "assumptions": ["API returns user ID in response"]
   }
   ```

5. **Conflict Prevention**
   - Agents must claim a file before editing it
   - Claims are registered with the coordination server and expire after a timeout (configurable, default 5 minutes)
   - If two agents claim the same file, the coordination server arbitrates based on role priority or first-claim-wins

6. **Context Sharing**
   Agents share artifacts via the coordination server's artifact store:
   - Agent A writes output → registers artifact with ID → publishes artifact ID to dependent tasks
   - Agent B reads artifact → incorporates into context → continues work
   - No direct agent-to-agent communication; all routing through coordination server for auditability

7. **Review Flow**
   - Implementer completes a feature → publishes to `review.requested` topic
   - Reviewer agent picks up review task → examines artifacts and diff
   - Reviewer publishes feedback to `review.feedback` → Implementer addresses feedback
   - Cycle repeats until Reviewer approves

8. **Coordination Server**
   - WebSocket-based pub/sub for real-time event distribution
   - REST API for task CRUD operations
   - SQLite or Redis for task state persistence
   - Simple role-based auth: agents authenticate with a shared team key
   - Runs locally on a configurable port (default 7890) — no cloud dependency for local development

### Stack Sketch

- **Coordination Server**: Node.js + Socket.io + SQLite (or Redis for multi-machine teams)
- **Agent Runtime**: Python via subprocess (AutoGen/LangChain) or TypeScript (built-in LLM API via VS Code's `languageModel` API)
- **VS Code Extension**: TypeScript, provides UI for agent registry, task board, log viewer, and team key entry
- **Agent SDK**: Lightweight TypeScript library agents import to register capabilities, claim tasks, and publish artifacts

## Verdict

**A compelling vision that is significantly harder in practice than the theory suggests.**

The core insight — multiple specialized agents dividing work autonomously within VS Code — is genuinely valuable and mirrors how human software teams operate. AutoGen and CrewAI prove the delegation pattern works at small scale. The missing piece is making this VS Code-native, with shared IDE context, real-time coordination, and a UX that doesn't require a CS PhD to operate.

The main risks:
1. **LLM unreliability compounds** in multi-agent pipelines — errors cascade and recovery is non-trivial
2. **File access conflicts** require a robust claiming/locking protocol that adds complexity
3. **VS Code extension host limitations** force agents into separate processes, complicating the architecture
4. **No established task handoff protocol** means designing a novel inter-agent communication format
5. **Security implications** of multiple agents with filesystem and execution access need careful consideration

**Verdict: Worth prototyping as a research project. The coordination server + capability registry + structured task protocol core is the right foundation. Start with two agents (implementer + reviewer) with a single shared task board, prove the handoff works reliably, then expand. Do not attempt a full team of 5+ agents on day one — failure modes multiply with each additional agent.**
