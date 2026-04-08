import { EventSource, type EventSourceFetchInit } from "eventsource";
import type { WaitManager } from "../tasks/wait.manager.js";

export interface SSEClientDeps {
  baseUrl: string;
  getToken: () => string | null;
  getAgentId: () => string | null;
  waitManager: WaitManager;
  onResourceUpdated?: (uri: string) => void;
}

const MAX_RETRIES = 5;
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 30000;

export class SSEClient {
  private deps: SSEClientDeps;
  private es: EventSource | null = null;
  private retryCount = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;

  constructor(deps: SSEClientDeps) {
    this.deps = deps;
  }

  connect(): void {
    this.stopped = false;
    this.retryCount = 0;
    this.openConnection();
  }

  disconnect(): void {
    this.stopped = true;
    this.cancelRetry();
    this.closeEventSource();
  }

  isConnected(): boolean {
    return this.es !== null && this.es.readyState === EventSource.OPEN;
  }

  private openConnection(): void {
    const token = this.deps.getToken();
    const agentId = this.deps.getAgentId();
    if (!token || !agentId) {
      console.error("SSEClient: cannot connect — missing token or agentId");
      return;
    }

    this.closeEventSource();

    const url = `${this.deps.baseUrl}/api/agents/${agentId}/events`;
    const authToken = token;

    this.es = new EventSource(url, {
      fetch: (input: string | URL, init: EventSourceFetchInit) => {
        const headers = new Headers(init.headers as Record<string, string>);
        headers.set("Authorization", `Bearer ${authToken}`);
        return globalThis.fetch(input, {
          ...init,
          headers: Object.fromEntries(headers.entries()),
        });
      },
    });

    this.es.addEventListener("message", (event: MessageEvent) => {
      this.handleMessage(event);
    });

    this.es.addEventListener("room_updated", (event: MessageEvent) => {
      this.deps.onResourceUpdated?.("rooms://list");
      void event;
    });

    this.es.addEventListener("escalation", (event: MessageEvent) => {
      this.deps.onResourceUpdated?.("escalations://list");
      void event;
    });

    this.es.addEventListener("shutdown", (event: MessageEvent) => {
      console.error("SSEClient: server shutdown:", event.data);
      this.scheduleReconnect();
    });

    this.es.addEventListener("error", () => {
      this.handleConnectionError();
    });
  }

  private handleMessage(event: MessageEvent): void {
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(event.data as string) as Record<string, unknown>;
    } catch {
      console.error("SSEClient: failed to parse message data");
      return;
    }

    if (data.type === "connected") {
      this.retryCount = 0;
      return;
    }

    const fromRole = data.from_role as string | undefined;
    const message = data.message as object | undefined;
    if (fromRole !== undefined && message !== undefined) {
      this.deps.waitManager
        .onBackendMessage(fromRole, message)
        .catch((err: unknown) => {
          console.error("SSEClient: onBackendMessage error:", err);
        });
    }
  }

  private handleConnectionError(): void {
    if (this.stopped) return;

    if (this.es?.readyState === EventSource.CLOSED) {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;

    this.closeEventSource();

    if (this.retryCount >= MAX_RETRIES) {
      console.error(
        `SSEClient: max retries (${MAX_RETRIES}) reached — giving up`,
      );
      return;
    }

    const delay = Math.min(BASE_DELAY_MS * Math.pow(2, this.retryCount), MAX_DELAY_MS);
    const jitter = Math.random() * 1000;
    this.retryCount++;

    console.error(
      `SSEClient: reconnecting in ${Math.round(delay + jitter)}ms (attempt ${this.retryCount}/${MAX_RETRIES})`,
    );

    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.openConnection();
    }, delay + jitter);
  }

  private cancelRetry(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private closeEventSource(): void {
    if (this.es !== null) {
      this.es.close();
      this.es = null;
    }
  }
}
