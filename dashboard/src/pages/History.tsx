import { useEffect, useState } from "react";
import MessageThread from "../components/MessageThread";

interface HistoryResult {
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

interface HistoryResponse {
  results: HistoryResult[];
  total: number;
  limit: number;
  offset: number;
}

export default function History() {
  const [results, setResults] = useState<HistoryResult[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedResult, setExpandedResult] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [roomId, setRoomId] = useState("");

  const [limit, setLimit] = useState(20);
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    loadHistory();
  }, [limit, offset]);

  async function loadHistory() {
    setLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams();
      if (searchQuery) params.append("q", searchQuery);
      if (roomId) params.append("room_id", roomId);
      if (dateFrom) params.append("from", dateFrom);
      if (dateTo) params.append("to", dateTo);
      params.append("limit", String(limit));
      params.append("offset", String(offset));

      const token = localStorage.getItem("acp_token");
      const response = await fetch(`/api/dashboard/history?${params.toString()}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to load history: ${response.statusText}`);
      }

      const data: HistoryResponse = await response.json();
      setResults(data.results);
      setTotal(data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load history");
    } finally {
      setLoading(false);
    }
  }

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    setOffset(0);
    loadHistory();
  }

  function handleReset() {
    setSearchQuery("");
    setRoomId("");
    setDateFrom("");
    setDateTo("");
    setOffset(0);
    loadHistory();
  }

  function handlePageChange(newOffset: number) {
    setOffset(newOffset);
  }

  function getTypeBadge(type: string) {
    const colors: Record<string, string> = {
      TELL: "bg-blue-100 text-blue-800",
      ASK: "bg-yellow-100 text-yellow-800",
      ACCEPT: "bg-green-100 text-green-800",
      REJECT: "bg-red-100 text-red-800",
      COUNTER: "bg-purple-100 text-purple-800",
      ESCALATE: "bg-orange-100 text-orange-800",
      ACK: "bg-gray-100 text-gray-800",
    };
    return (
      <span className={`px-2 py-0.5 rounded text-xs font-medium ${colors[type] || "bg-gray-100 text-gray-800"}`}>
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

  function formatContent(content: Record<string, unknown>): string {
    if (content.text) return String(content.text);
    if (content.reason) return String(content.reason);
    if (content.action) return String(content.action);
    return JSON.stringify(content);
  }

  function getContentPreview(content: Record<string, unknown>): string {
    const text = formatContent(content);
    return text.length > 100 ? text.substring(0, 100) + "..." : text;
  }

  const totalPages = Math.ceil(total / limit);
  const currentPage = Math.floor(offset / limit) + 1;

  return (
    <div className="p-4">
      <div className="mb-4">
        <h1 className="text-2xl font-bold mb-4">Message History</h1>

        <form onSubmit={handleSearch} className="space-y-3">
          <div className="flex gap-3">
            <div className="flex-1">
              <input
                type="text"
                placeholder="Search messages..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full px-3 py-2 border rounded"
              />
            </div>
            <div className="w-40">
              <input
                type="text"
                placeholder="Room ID"
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                className="w-full px-3 py-2 border rounded"
              />
            </div>
          </div>

          <div className="flex gap-3 items-end">
            <div>
              <label className="block text-sm font-medium mb-1">From</label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="px-3 py-2 border rounded"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">To</label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="px-3 py-2 border rounded"
              />
            </div>
            <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700">
              Search
            </button>
            <button type="button" onClick={handleReset} className="px-4 py-2 bg-gray-100 hover:bg-gray-200 rounded">
              Reset
            </button>
          </div>
        </form>
      </div>

      {error && (
        <div className="mb-4 p-3 bg-red-100 border border-red-400 text-red-700 rounded">{error}</div>
      )}

      {loading ? (
        <div className="p-4">Loading history...</div>
      ) : results.length === 0 ? (
        <div className="text-gray-500">No messages found</div>
      ) : (
        <>
          <div className="mb-2 text-sm text-gray-600">
            Showing {offset + 1}-{Math.min(offset + limit, total)} of {total} results
          </div>

          <div className="space-y-3">
            {results.map((result) => (
              <div key={result.id} className="border rounded-lg p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm">Room {result.room_id.slice(0, 8)}</span>
                    <span className="text-xs text-gray-500">{new Date(result.timestamp).toLocaleString()}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span>{getRoleBadge(result.from_role)}</span>
                    <span>→</span>
                    <span>{getRoleBadge(result.to_role)}</span>
                    {getTypeBadge(result.type)}
                  </div>
                </div>

                <div className="mt-2 text-sm text-gray-700">{getContentPreview(result.content)}</div>

                <div className="mt-3 flex gap-2">
                  <button
                    onClick={() => setExpandedResult(expandedResult === result.id ? null : result.id)}
                    className="px-3 py-1 text-sm bg-gray-100 hover:bg-gray-200 rounded"
                  >
                    {expandedResult === result.id ? "Hide Messages" : "Show Full Thread"}
                  </button>
                </div>

                {expandedResult === result.id && (
                  <div className="mt-4 p-3 bg-gray-50 rounded">
                    <MessageThread roomId={result.room_id} />
                  </div>
                )}
              </div>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-center gap-2">
              <button
                onClick={() => handlePageChange(0)}
                disabled={offset === 0}
                className="px-3 py-1 text-sm bg-gray-100 hover:bg-gray-200 rounded disabled:opacity-50"
              >
                First
              </button>
              <button
                onClick={() => handlePageChange(offset - limit)}
                disabled={offset === 0}
                className="px-3 py-1 text-sm bg-gray-100 hover:bg-gray-200 rounded disabled:opacity-50"
              >
                Previous
              </button>
              <span className="px-3 py-1 text-sm">
                Page {currentPage} of {totalPages}
              </span>
              <button
                onClick={() => handlePageChange(offset + limit)}
                disabled={offset + limit >= total}
                className="px-3 py-1 text-sm bg-gray-100 hover:bg-gray-200 rounded disabled:opacity-50"
              >
                Next
              </button>
              <button
                onClick={() => handlePageChange((totalPages - 1) * limit)}
                disabled={offset + limit >= total}
                className="px-3 py-1 text-sm bg-gray-100 hover:bg-gray-200 rounded disabled:opacity-50"
              >
                Last
              </button>
            </div>
          )}

          <div className="mt-4 flex items-center justify-center gap-3">
            <label className="text-sm">Results per page:</label>
            <select
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value));
                setOffset(0);
              }}
              className="px-2 py-1 border rounded"
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
        </>
      )}
    </div>
  );
}