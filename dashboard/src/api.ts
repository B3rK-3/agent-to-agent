const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "/api";

interface LoginResponse {
  token: string;
  dev_id: string;
  agent_id: string;
  role: string;
  expires_at: string;
}

interface Room {
  id: string;
  status: string;
  created_at: string;
  closed_at?: string;
  participants: Array<{
    dev_id: string;
    role: string;
    agent_id?: string;
    joined_at: string;
  }>;
}

interface Message {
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
  delivered_at?: string;
  read_at?: string;
}

interface Escalation {
  id: string;
  room_id: string;
  correlation_id: string;
  triggered_by: string;
  target_dev_id: string;
  reason: string;
  summary: {
    summary_text?: string;
    frontend_position?: string;
    backend_position?: string;
    key_disagreement?: string;
    proposals_exchanged?: number;
    sentiment?: string;
  } | null;
  priority: string;
  status: string;
  resolution: Record<string, unknown> | null;
  created_at: string;
  resolved_at?: string;
}

interface DashboardStats {
  agent_status: Record<string, unknown>;
  active_rooms: number;
  pending_escalations: number;
  total_messages_today: number;
}

interface MessageFilters {
  to_role?: string;
  since?: string;
  unread_only?: boolean;
  correlation_id?: string;
}

class ApiClient {
  private baseURL: string;
  private token: string | null = null;

  constructor(baseURL: string = API_BASE_URL) {
    this.baseURL = baseURL;
    this.token = localStorage.getItem("acp_token");
  }

  private async request<T>(
    path: string,
    options: RequestInit = {}
  ): Promise<T> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(options.headers as Record<string, string>),
    };

    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }

    const response = await fetch(`${this.baseURL}${path}`, {
      ...options,
      headers,
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ message: "Request failed" }));
      throw new Error(error.message || `HTTP ${response.status}`);
    }

    return response.json();
  }

  async login(
    pin: string,
    role: string,
    agentName?: string,
    capabilities?: Record<string, unknown>,
    preferences?: Record<string, unknown>
  ): Promise<LoginResponse> {
    const result = await this.request<LoginResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ pin, role, agent_name: agentName, capabilities, preferences }),
    });
    this.token = result.token;
    localStorage.setItem("acp_token", result.token);
    return result;
  }

  async listRooms(status?: string): Promise<Room[]> {
    const params = status ? `?status=${status}` : "";
    return this.request<Room[]>(`/rooms${params}`);
  }

  async getRoom(id: string): Promise<Room> {
    return this.request<Room>(`/rooms/${id}`);
  }

  async createRoom(
    participantDevId: string,
    participantRole: string
  ): Promise<Room> {
    return this.request<Room>("/rooms", {
      method: "POST",
      body: JSON.stringify({ participant_dev_id: participantDevId, participant_role: participantRole }),
    });
  }

  async closeRoom(roomId: string, reason: string): Promise<Room> {
    return this.request<Room>(`/rooms/${roomId}/close`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  }

  async getMessages(roomId: string, filters?: MessageFilters): Promise<Message[]> {
    const params = new URLSearchParams();
    if (filters?.to_role) params.append("to_role", filters.to_role);
    if (filters?.since) params.append("since", filters.since);
    if (filters?.unread_only) params.append("unread_only", "true");
    if (filters?.correlation_id) params.append("correlation_id", filters.correlation_id);
    const query = params.toString() ? `?${params.toString()}` : "";
    return this.request<Message[]>(`/messages?room_id=${roomId}${query}`);
  }

  async listEscalations(filters?: {
    status?: string;
    room_id?: string;
  }): Promise<Escalation[]> {
    const params = new URLSearchParams();
    if (filters?.status) params.append("status", filters.status);
    if (filters?.room_id) params.append("room_id", filters.room_id);
    const query = params.toString() ? `?${params.toString()}` : "";
    return this.request<Escalation[]>(`/escalations${query}`);
  }

  async getEscalation(id: string): Promise<Escalation & { messages: Message[] }> {
    return this.request<Escalation & { messages: Message[] }>(`/escalations/${id}`);
  }

  async resolveEscalation(
    id: string,
    action: string,
    instruction?: string,
    notes?: string
  ): Promise<Escalation> {
    return this.request<Escalation>(`/escalations/${id}/resolve`, {
      method: "POST",
      body: JSON.stringify({ action, instruction, notes }),
    });
  }

  async getDashboard(): Promise<DashboardStats> {
    return this.request<DashboardStats>("/dashboard");
  }

  setToken(token: string) {
    this.token = token;
    localStorage.setItem("acp_token", token);
  }

  clearToken() {
    this.token = null;
    localStorage.removeItem("acp_token");
  }

  getToken(): string | null {
    return this.token;
  }
}

export const apiClient = new ApiClient();
export { ApiClient };
export type { LoginResponse, Room, Message, Escalation, DashboardStats, MessageFilters };
