export interface LoginResult {
  token: string;
  dev_id: string;
  agent_id: string;
  role: string;
  agent_name: string | null;
  expires_at: string;
}

export interface SendMessageResult {
  message_id: string;
  room_id: string;
  correlation_id: string;
  round: number;
  status: string;
  timestamp: string;
}

export interface Message {
  id: string;
  room_id: string;
  correlation_id: string;
  type: string;
  round: number;
  from_dev_id: string;
  from_role: string;
  to_dev_id: string;
  to_role: string;
  content: Record<string, unknown>;
  timestamp: string;
  delivered_at: string | null;
  read_at: string | null;
}

export interface Room {
  id: string;
  status: string;
  created_at: string;
  closed_at: string | null;
  participants: Array<{
    dev_id: string;
    role: string;
    agent_id: string | null;
    joined_at: string;
    status?: string;
    last_heartbeat?: string;
  }>;
}

export interface Escalation {
  id: string;
  room_id: string;
  correlation_id: string;
  triggered_by: string;
  target_dev_id: string;
  reason: string;
  summary: Record<string, unknown> | null;
  priority: string;
  status: string;
  resolution: Record<string, unknown> | null;
  created_at: string;
  resolved_at: string | null;
}

export interface DashboardOverview {
  agent_status: Array<{
    agent_id: string;
    role: string;
    name: string;
    status: string;
  }>;
  active_rooms: number;
  pending_escalations: number;
  total_messages_today: number;
}

export interface HistoryResult {
  messages: Message[];
  pagination: {
    total: number;
    limit: number;
    offset: number;
    has_more: boolean;
  };
}

export interface MessageFilters {
  room_id?: string;
  to_role?: string;
  since?: string;
  unread_only?: boolean;
  correlation_id?: string;
}

export interface EscalationFilters {
  status?: string;
  room_id?: string;
}

export interface HistoryFilters {
  q?: string;
  room_id?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export class APIError extends Error {
  code: string;
  statusCode: number;

  constructor(code: string, message: string, statusCode: number) {
    super(message);
    this.name = "APIError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class APIClient {
  private baseUrl: string;
  private _token: string | null = null;
  private _agentId: string | null = null;
  private _devId: string | null = null;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  get token(): string | null {
    return this._token;
  }

  get agentId(): string | null {
    return this._agentId;
  }

  get devId(): string | null {
    return this._devId;
  }

  get isAuthenticated(): boolean {
    return this._token !== null;
  }

  async login(
    pin: string,
    role: string,
    agentName?: string,
    capabilities?: string[],
    preferences?: Record<string, unknown>,
  ): Promise<LoginResult> {
    const body: Record<string, unknown> = { pin, role };
    if (agentName !== undefined) body.agent_name = agentName;
    if (capabilities !== undefined) body.capabilities = capabilities;
    if (preferences !== undefined) body.preferences = preferences;

    const result = await this.request<LoginResult>("POST", "/api/auth/login", body);

    this._token = result.token;
    this._agentId = result.agent_id;
    this._devId = result.dev_id;

    return result;
  }

  async refresh(): Promise<{ token: string; expires_at: string }> {
    const result = await this.request<{ token: string; expires_at: string }>(
      "POST",
      "/api/auth/refresh",
    );
    this._token = result.token;
    return result;
  }

  async listRooms(): Promise<Room[]> {
    return this.request<Room[]>("GET", "/api/rooms");
  }

  async getRoom(roomId: string): Promise<Room> {
    return this.request<Room>("GET", `/api/rooms/${roomId}`);
  }

  async closeRoom(roomId: string, reason?: string): Promise<Room> {
    return this.request<Room>("POST", `/api/rooms/${roomId}/close`, {
      reason: reason ?? "Closed by agent",
    });
  }

  async sendMessage(
    toRole: string,
    type: string,
    content: Record<string, unknown>,
    correlationId?: string,
  ): Promise<SendMessageResult> {
    const body: Record<string, unknown> = {
      to_role: toRole,
      type,
      content,
    };
    if (correlationId !== undefined) body.correlation_id = correlationId;

    return this.request<SendMessageResult>("POST", "/api/messages", body);
  }

  async getMessages(filters?: MessageFilters): Promise<{ messages: Message[] }> {
    const params = new URLSearchParams();
    if (filters?.room_id) params.set("room_id", filters.room_id);
    if (filters?.to_role) params.set("to_role", filters.to_role);
    if (filters?.since) params.set("since", filters.since);
    if (filters?.unread_only) params.set("unread_only", "true");
    if (filters?.correlation_id) params.set("correlation_id", filters.correlation_id);

    const qs = params.toString();
    const path = qs ? `/api/messages?${qs}` : "/api/messages";
    return this.request<{ messages: Message[] }>("GET", path);
  }

  async getMessage(messageId: string): Promise<Message> {
    return this.request<Message>("GET", `/api/messages/${messageId}`);
  }

  async heartbeat(
    status?: string,
    round?: number,
  ): Promise<{ agent_id: string; status: string; server_time: string }> {
    const body: Record<string, unknown> = {};
    if (status !== undefined) body.status = status;
    if (round !== undefined) body.round = round;

    return this.request<{ agent_id: string; status: string; server_time: string }>(
      "POST",
      `/api/agents/${this._agentId}/heartbeat`,
      body,
    );
  }

  async escalate(
    toRole: string,
    reason: string,
  ): Promise<SendMessageResult> {
    return this.sendMessage(toRole, "ESCALATE", {
      text: `Escalation: ${reason}`,
      reason,
    });
  }

  async listEscalations(filters?: EscalationFilters): Promise<{ escalations: Escalation[] }> {
    const params = new URLSearchParams();
    if (filters?.status) params.set("status", filters.status);
    if (filters?.room_id) params.set("room_id", filters.room_id);

    const qs = params.toString();
    const path = qs ? `/api/escalations?${qs}` : "/api/escalations";
    return this.request<{ escalations: Escalation[] }>("GET", path);
  }

  async getEscalation(id: string): Promise<Escalation> {
    return this.request<Escalation>("GET", `/api/escalations/${id}`);
  }

  async resolveEscalation(
    id: string,
    action: string,
    instruction?: string,
    notes?: string,
  ): Promise<Escalation> {
    const body: Record<string, unknown> = { action };
    if (instruction !== undefined) body.instruction = instruction;
    if (notes !== undefined) body.notes = notes;

    return this.request<Escalation>("POST", `/api/escalations/${id}/resolve`, body);
  }

  async getDashboard(): Promise<DashboardOverview> {
    return this.request<DashboardOverview>("GET", "/api/dashboard");
  }

  async getHistory(filters?: HistoryFilters): Promise<HistoryResult> {
    const params = new URLSearchParams();
    if (filters?.q) params.set("q", filters.q);
    if (filters?.room_id) params.set("room_id", filters.room_id);
    if (filters?.from) params.set("from", filters.from);
    if (filters?.to) params.set("to", filters.to);
    if (filters?.limit !== undefined) params.set("limit", String(filters.limit));
    if (filters?.offset !== undefined) params.set("offset", String(filters.offset));

    const qs = params.toString();
    const path = qs ? `/api/dashboard/history?${qs}` : "/api/dashboard/history";
    return this.request<HistoryResult>("GET", path);
  }

  clearAuth(): void {
    this._token = null;
    this._agentId = null;
    this._devId = null;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: Record<string, unknown>,
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };

    if (this._token && !path.startsWith("/api/auth/login")) {
      headers["Authorization"] = `Bearer ${this._token}`;
    }

    const init: RequestInit = {
      method,
      headers,
    };

    if (body !== undefined && method !== "GET") {
      init.body = JSON.stringify(body);
    }

    let response: Response;
    try {
      response = await fetch(url, init);
    } catch (err) {
      throw new APIError(
        "CONNECTION_ERROR",
        `Failed to connect to backend at ${this.baseUrl}: ${err instanceof Error ? err.message : String(err)}`,
        0,
      );
    }

    if (!response.ok) {
      let code = "UNKNOWN_ERROR";
      let message = `Request failed with status ${response.status}`;

      try {
        const errorBody = (await response.json()) as { code?: string; message?: string };
        if (errorBody.code) code = errorBody.code;
        if (errorBody.message) message = errorBody.message;
      } catch {
        // response body was not JSON, use default message
      }

      throw new APIError(code, message, response.status);
    }

    return (await response.json()) as T;
  }
}
