import { useEffect, useState } from "react";
import { apiClient, Room } from "../api";
import MessageThread from "../components/MessageThread";

export default function Rooms() {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedRoom, setExpandedRoom] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newRoomDevId, setNewRoomDevId] = useState("");
  const [newRoomRole, setNewRoomRole] = useState("frontend");

  useEffect(() => {
    loadRooms();
    const interval = setInterval(loadRooms, 10000);
    return () => clearInterval(interval);
  }, []);

  async function loadRooms() {
    try {
      const data = await apiClient.listRooms();
      setRooms(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load rooms");
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiClient.createRoom(newRoomDevId, newRoomRole);
      setShowCreateForm(false);
      setNewRoomDevId("");
      setNewRoomRole("frontend");
      loadRooms();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create room");
    }
  }

  async function handleCloseRoom(roomId: string, reason: string) {
    try {
      await apiClient.closeRoom(roomId, reason);
      loadRooms();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to close room");
    }
  }

  function getStatusBadge(status: string) {
    const colors: Record<string, string> = {
      pending: "bg-yellow-100 text-yellow-800",
      active: "bg-green-100 text-green-800",
      negotiating: "bg-blue-100 text-blue-800",
      escalated: "bg-red-100 text-red-800",
      closed: "bg-gray-100 text-gray-800",
    };
    return (
      <span className={`px-2 py-1 rounded-full text-xs font-medium ${colors[status] || "bg-gray-100"}`}>
        {status}
      </span>
    );
  }

  function getPresenceIndicator(joinedAt: string) {
    const now = Date.now();
    const joined = new Date(joinedAt).getTime();
    const isRecent = now - joined < 30000;
    return (
      <span className={`w-2 h-2 rounded-full ${isRecent ? "bg-green-500" : "bg-gray-400"}`} />
    );
  }

  if (loading) {
    return <div className="p-4">Loading rooms...</div>;
  }

  return (
    <div className="p-4">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold">Rooms</h1>
        <button
          onClick={() => setShowCreateForm(!showCreateForm)}
          className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700"
        >
          {showCreateForm ? "Cancel" : "Create Room"}
        </button>
      </div>

      {error && (
        <div className="mb-4 p-3 bg-red-100 border border-red-400 text-red-700 rounded">{error}</div>
      )}

      {showCreateForm && (
        <form onSubmit={handleCreateRoom} className="mb-6 p-4 bg-gray-50 rounded-lg border">
          <div className="mb-3">
            <label className="block text-sm font-medium mb-1">Participant Dev ID</label>
            <input
              type="text"
              value={newRoomDevId}
              onChange={(e) => setNewRoomDevId(e.target.value)}
              className="w-full px-3 py-2 border rounded"
              required
            />
          </div>
          <div className="mb-3">
            <label className="block text-sm font-medium mb-1">Participant Role</label>
            <select
              value={newRoomRole}
              onChange={(e) => setNewRoomRole(e.target.value)}
              className="w-full px-3 py-2 border rounded"
            >
              <option value="frontend">Frontend</option>
              <option value="backend">Backend</option>
            </select>
          </div>
          <button type="submit" className="px-4 py-2 bg-green-600 text-white rounded hover:bg-green-700">
            Create
          </button>
        </form>
      )}

      {rooms.length === 0 ? (
        <div className="text-gray-500">No rooms yet</div>
      ) : (
        <div className="space-y-3">
          {rooms.map((room) => (
            <div key={room.id} className="border rounded-lg p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="font-mono text-sm">Room {room.id.slice(0, 8)}</span>
                  {getStatusBadge(room.status)}
                </div>
                <div className="flex items-center gap-2">
                  {room.participants.map((p) => (
                    <div key={p.dev_id} className="flex items-center gap-1 text-sm">
                      {getPresenceIndicator(p.joined_at)}
                      <span>{p.role}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-3 text-sm text-gray-600">
                Created: {new Date(room.created_at).toLocaleString()}
                {room.closed_at && ` — Closed: ${new Date(room.closed_at).toLocaleString()}`}
              </div>

              <div className="mt-3 flex gap-2">
                <button
                  onClick={() => setExpandedRoom(expandedRoom === room.id ? null : room.id)}
                  className="px-3 py-1 text-sm bg-gray-100 hover:bg-gray-200 rounded"
                >
                  {expandedRoom === room.id ? "Hide Messages" : "Show Messages"}
                </button>
                {room.status !== "closed" && (
                  <button
                    onClick={() => handleCloseRoom(room.id, "User closed")}
                    className="px-3 py-1 text-sm bg-red-100 hover:bg-red-200 rounded"
                  >
                    Close Room
                  </button>
                )}
              </div>

              {expandedRoom === room.id && (
                <div className="mt-4 p-3 bg-gray-50 rounded">
                  <MessageThread roomId={room.id} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}