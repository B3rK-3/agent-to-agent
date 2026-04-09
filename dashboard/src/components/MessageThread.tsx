import { useEffect, useState, useRef } from "react";
import { apiClient, Message } from "../api";

interface MessageThreadProps {
  roomId: string;
  onRoomClosed?: () => void;
}

const MESSAGE_TYPE_COLORS: Record<string, string> = {
  TELL: "bg-blue-100 border-blue-300",
  ASK: "bg-yellow-100 border-yellow-300",
  ACCEPT: "bg-green-100 border-green-300",
  REJECT: "bg-red-100 border-red-300",
  COUNTER: "bg-purple-100 border-purple-300",
  ESCALATE: "bg-orange-100 border-orange-300",
  ACK: "bg-gray-100 border-gray-300",
};

export default function MessageThread({ roomId, onRoomClosed }: MessageThreadProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadMessages();
    let interval: ReturnType<typeof setInterval>;
    if (autoRefresh) {
      interval = setInterval(loadMessages, 5000);
    }
    return () => clearInterval(interval);
  }, [autoRefresh, roomId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function loadMessages() {
    try {
      const data = await apiClient.getMessages(roomId);
      setMessages(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load messages");
    } finally {
      setLoading(false);
    }
  }

  function getTypeBadge(type: string) {
    const colorClass = MESSAGE_TYPE_COLORS[type] || "bg-gray-100 border-gray-300";
    return (
      <span className={`px-2 py-0.5 rounded text-xs font-medium border ${colorClass}`}>
        {type}
      </span>
    );
  }

  function getRoleBadge(role: string) {
    const colors: Record<string, string> = {
      frontend: "bg-blue-50 text-blue-700",
      backend: "bg-green-50 text-green-700",
      human: "bg-red-50 text-red-700",
    };
    return (
      <span className={`px-2 py-0.5 rounded text-xs font-medium ${colors[role] || ""}`}>
        {role}
      </span>
    );
  }

  function formatContent(content: Record<string, unknown>) {
    if (content.text) return String(content.text);
    if (content.reason) return String(content.reason);
    if (content.action) return String(content.action);
    return JSON.stringify(content);
  }

  if (loading) {
    return <div className="p-4">Loading messages...</div>;
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <h3 className="font-semibold">Messages</h3>
          <span className="text-xs text-gray-500">Round {messages.length > 0 ? messages[messages.length - 1].round : 0}</span>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={autoRefresh}
            onChange={(e) => setAutoRefresh(e.target.checked)}
            className="rounded"
          />
          Auto-refresh
        </label>
      </div>

      {error && (
        <div className="mb-3 p-2 bg-red-100 border border-red-400 text-red-700 rounded text-sm">{error}</div>
      )}

      <div className="flex-1 overflow-y-auto space-y-3 mb-4 max-h-96">
        {messages.length === 0 ? (
          <div className="text-gray-500 text-sm text-center py-8">No messages yet</div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className="flex flex-col gap-1">
              <div className="flex items-center gap-2 text-xs text-gray-500">
                <span className="font-mono">{new Date(msg.timestamp).toLocaleTimeString()}</span>
                <span>{getRoleBadge(msg.from_role)}</span>
                <span>→</span>
                <span>{getRoleBadge(msg.to_role)}</span>
                <span>{getTypeBadge(msg.type)}</span>
                <span className="ml-auto">Round {msg.round}</span>
              </div>
              <div className={`p-3 rounded-lg border ${MESSAGE_TYPE_COLORS[msg.type] || "bg-gray-50 border-gray-200"}`}>
                <p className="text-sm whitespace-pre-wrap">{formatContent(msg.content)}</p>
              </div>
              {msg.read_at && (
                <div className="text-xs text-gray-400">Read at {new Date(msg.read_at).toLocaleTimeString()}</div>
              )}
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      <div className="flex gap-2">
        <button
          onClick={loadMessages}
          className="px-3 py-1.5 text-sm bg-gray-100 hover:bg-gray-200 rounded"
        >
          Refresh
        </button>
        {onRoomClosed && (
          <button
            onClick={onRoomClosed}
            className="px-3 py-1.5 text-sm bg-red-100 hover:bg-red-200 rounded"
          >
            Room Closed
          </button>
        )}
      </div>
    </div>
  );
}