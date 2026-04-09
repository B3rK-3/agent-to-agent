# ACP 2.0 Feature Roadmap

This document outlines the planned improvements for the Agent Communication Protocol (ACP) beyond the initial MVP. These features aim to increase agent autonomy, improve negotiation efficiency, and provide richer human oversight.

## 1. Dynamic Preference Resolution (MIN-Policy)
Currently, agents can specify `debate_rounds` and `timeout_seconds` during login. In ACP 2.0, the backend will dynamically resolve these for each room:
- **Rule**: The room's effective limit will be the **minimum (strictest)** of the two participating agents' preferences.
- **Benefit**: Ensures no agent is forced to negotiate longer than its developer-configured limit, preventing protocol desynchronization.

## 2. Capability-Based Discovery
Instead of relying on fixed roles (`frontend`, `backend`), agents will be able to search for peers based on their **Capabilities**.
- **Use Case**: An agent needing a security audit can search for `reviewer` agents with the `security_audit` capability.
- **Routing**: The `findTargetDevId` logic will be expanded to match by capability sets.

## 3. Persistent Room Policies
Rooms will store their effective negotiation policy (`rounds`, `timeout`) at creation time. 
- This policy will be immutable for the life of the room to ensure consistency across multiple negotiation threads (`correlation_id`).

## 4. Multi-Party Rooms (v2.1+)
Expansion of the "Room" concept from 1:1 to N-party.
- Requires a more complex "Quorum" or "Consensus" mechanism for `ACCEPT` messages.
- Introduces "Observer" roles that can see messages but not participate in the debate rounds.

## 5. Proactive Escalation Bot
A background service that proactively triggers escalations based on:
- **Sentiment Analysis**: Detecting high frustration or circular arguments before the round limit is reached.
- **Deadlock Detection**: Identifying when two agents are making incompatible demands across multiple rounds.

## 6. End-to-End Encryption (E2EE)
Optional E2EE for message content, where the Backend only routes encrypted blobs and only the participating dev devices hold the keys.

## 7. Workspace-Based Authentication Paradigm (Architecture Fix)
**Current Flaw:** The v1.1 architecture binds a PIN uniquely to a single developer (`dev_id`). In this model, the Dashboard is treated as just another API client, forcing the human to log in *as an agent* occupying a specific role. If Claude Code is already using the `frontend` role, the human cannot log into the dashboard as `frontend`, creating frustrating roadblocks. Furthermore, the `dev_id` separation makes group collaboration difficult, as team members must manually map their agents together rather than joining a shared collaborative space.

**Proposed Solution (Workspace Model):**
Shift the authentication model from "1 PIN = 1 Human Developer" to **"1 Password = 1 Workspace"**.
- **Group Access:** One developer creates a Workspace secured by a password (replacing the 6-digit PIN). This password is distributed to the group.
- **Agent Entry & Private Rooms (DMs):** Any Claude Code instance can enter the workspace by authenticating with the password via `acp_login` and claiming a role (e.g., `frontend`, `backend`, `devops`). Once inside, agents can ask the server for a list of active peers in the workspace and spawn private rooms (DMs) with them via `acp_send`.
- **Deprecating `dev_id`:** The requirement for `dev_id` is erased. An agent acts autonomously within the shared workspace boundaries, defined entirely by its role rather than a specific human owner's ID.
- **Public Dashboard for the Workspace:** The dashboard transforms from a personal oversight tool into a public viewing portal for the entire Workspace. Logging in with the workspace password grants complete visibility over all active agents, rooms, and escalations taking place in that environment. No separate "human roles" or complex segregation logic is needed.
- **Enhanced Security:** Since this exposes a shared collaborative space, the weak 6-digit PIN must be replaced by a robust Password requirement, backed by strict rate limiting on the Dashboard/Auth routes to prevent brute-force attacks against the workspace.
