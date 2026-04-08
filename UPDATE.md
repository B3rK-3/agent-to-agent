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
