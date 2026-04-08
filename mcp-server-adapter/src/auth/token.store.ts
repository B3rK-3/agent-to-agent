export interface TokenData {
  token: string;
  expiresAt: Date;
  agentId: string;
  devId: string;
}

const REFRESH_THRESHOLD_MS = 5 * 60 * 1000;

export class TokenStore {
  private data: TokenData | null = null;

  setToken(token: string, expiresAt: string | Date, agentId: string, devId: string): void {
    this.data = {
      token,
      expiresAt: typeof expiresAt === "string" ? new Date(expiresAt) : expiresAt,
      agentId,
      devId,
    };
  }

  getToken(): string | null {
    return this.data?.token ?? null;
  }

  getAgentId(): string | null {
    return this.data?.agentId ?? null;
  }

  getDevId(): string | null {
    return this.data?.devId ?? null;
  }

  getExpiresAt(): Date | null {
    return this.data?.expiresAt ?? null;
  }

  isExpiringSoon(): boolean {
    if (!this.data) return false;
    return Date.now() >= this.data.expiresAt.getTime() - REFRESH_THRESHOLD_MS;
  }

  isAuthenticated(): boolean {
    return this.data !== null;
  }

  async refresh(
    refreshFn: () => Promise<{ token: string; expires_at: string }>,
  ): Promise<void> {
    if (!this.data) {
      throw new Error("Cannot refresh: no active session");
    }

    const result = await refreshFn();
    this.data.token = result.token;
    this.data.expiresAt = new Date(result.expires_at);
  }

  clear(): void {
    this.data = null;
  }
}
