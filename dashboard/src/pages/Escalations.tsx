import { useEffect, useState } from "react";
import { apiClient, Escalation } from "../api";
import EscalationCard from "../components/EscalationCard";
import OverrideForm from "../components/OverrideForm";

export default function Escalations() {
  const [escalations, setEscalations] = useState<Escalation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [selectedEscalation, setSelectedEscalation] = useState<string | null>(null);

  useEffect(() => {
    loadEscalations();
    const interval = setInterval(loadEscalations, 10000);
    return () => clearInterval(interval);
  }, []);

  async function loadEscalations() {
    try {
      const filters = statusFilter !== "all" ? { status: statusFilter } : undefined;
      const data = await apiClient.listEscalations(filters);
      setEscalations(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load escalations");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadEscalations();
  }, [statusFilter]);

  async function handleResolve(id: string, action: string) {
    try {
      await apiClient.resolveEscalation(id, action);
      loadEscalations();
      setSelectedEscalation(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${action} escalation`);
    }
  }

  async function handleCloseRoom(roomId: string) {
    try {
      await apiClient.closeRoom(roomId, "Escalation resolved - room closed");
      loadEscalations();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to close room");
    }
  }

  function getPriorityBadge(priority: string) {
    const colors: Record<string, string> = {
      high: "bg-red-100 text-red-800",
      medium: "bg-yellow-100 text-yellow-800",
      low: "bg-blue-100 text-blue-800",
    };
    return (
      <span className={`px-2 py-1 rounded-full text-xs font-medium ${colors[priority] || "bg-gray-100"}`}>
        {priority}
      </span>
    );
  }

  function getStatusBadge(status: string) {
    const colors: Record<string, string> = {
      pending: "bg-yellow-100 text-yellow-800",
      resolved: "bg-green-100 text-green-800",
      dismissed: "bg-gray-100 text-gray-800",
    };
    return (
      <span className={`px-2 py-1 rounded-full text-xs font-medium ${colors[status] || "bg-gray-100"}`}>
        {status}
      </span>
    );
  }

  if (loading) {
    return <div className="p-4">Loading escalations...</div>;
  }

  return (
    <div className="p-4">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold">Escalations</h1>
        <div className="flex items-center gap-2">
          <label className="text-sm font-medium">Filter:</label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 border rounded"
          >
            <option value="all">All</option>
            <option value="pending">Pending</option>
            <option value="resolved">Resolved</option>
            <option value="dismissed">Dismissed</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="mb-4 p-3 bg-red-100 border border-red-400 text-red-700 rounded">{error}</div>
      )}

      {escalations.length === 0 ? (
        <div className="text-gray-500">No escalations found</div>
      ) : (
        <div className="space-y-3">
          {escalations.map((escalation) => (
            <div
              key={escalation.id}
              className={`border rounded-lg p-4 cursor-pointer transition-colors ${
                selectedEscalation === escalation.id ? "ring-2 ring-blue-500 bg-blue-50" : "hover:bg-gray-50"
              }`}
              onClick={() => setSelectedEscalation(selectedEscalation === escalation.id ? null : escalation.id)}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="font-mono text-sm">Escalation {escalation.id.slice(0, 8)}</span>
                  {getPriorityBadge(escalation.priority)}
                  {getStatusBadge(escalation.status)}
                </div>
                <div className="text-sm text-gray-500">
                  {new Date(escalation.created_at).toLocaleString()}
                </div>
              </div>

              <div className="mt-2 text-sm">
                <span className="font-medium">Reason:</span> {escalation.reason}
              </div>

              <div className="mt-1 text-sm text-gray-600">
                <span className="font-medium">Room:</span> {escalation.room_id.slice(0, 8)} —{" "}
                <span className="font-medium">Triggered by:</span> {escalation.triggered_by}
              </div>

              {selectedEscalation === escalation.id && (
                <div className="mt-4 p-4 bg-white rounded border space-y-4">
                  <EscalationCard escalation={escalation} />

                  {escalation.status === "pending" && (
                    <div className="border-t pt-4">
                      <h4 className="text-sm font-medium mb-3">Take Action</h4>
                      <OverrideForm
                        escalation={escalation}
                        onSuccess={(resolved) => {
                          loadEscalations();
                          setSelectedEscalation(null);
                        }}
                      />
                    </div>
                  )}

                  {escalation.status !== "pending" && escalation.resolution && (
                    <div className="text-sm text-gray-600">
                      <span className="font-medium">Resolution:</span> {JSON.stringify(escalation.resolution)}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
