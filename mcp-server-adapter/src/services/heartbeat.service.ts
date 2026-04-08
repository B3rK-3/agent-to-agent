import { APIClient } from "../backend/api.client.js";
import { TokenStore } from "../auth/token.store.js";

const DEFAULT_INTERVAL_MS = 10_000;

export class HeartbeatService {
  private apiClient: APIClient;
  private tokenStore: TokenStore;
  private intervalMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(apiClient: APIClient, tokenStore: TokenStore, intervalMs = DEFAULT_INTERVAL_MS) {
    this.apiClient = apiClient;
    this.tokenStore = tokenStore;
    this.intervalMs = intervalMs;
  }

  get isRunning(): boolean {
    return this.timer !== null;
  }

  start(): void {
    if (this.timer !== null) return;

    this.timer = setInterval(() => {
      this.tick().catch(() => {});
    }, this.intervalMs);

    console.error("[HeartbeatService] started with interval %dms", this.intervalMs);
  }

  stop(): void {
    if (this.timer === null) return;

    clearInterval(this.timer);
    this.timer = null;
    console.error("[HeartbeatService] stopped");
  }

  private async tick(): Promise<void> {
    if (!this.tokenStore.isAuthenticated()) return;

    try {
      const result = await this.apiClient.heartbeat("online");
      console.error("[HeartbeatService] ok — status=%s server_time=%s", result.status, result.server_time);
    } catch (err) {
      console.error(
        "[HeartbeatService] error: %s",
        err instanceof Error ? err.message : String(err),
      );
    }
  }
}
