import { useState } from "react";
import { Escalation } from "../api";

interface EscalationCardProps {
  escalation: Escalation;
  onClick?: (escalation: Escalation) => void;
}

const SENTIMENT_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
  positive: { label: "Positive", color: "text-green-700", bg: "bg-green-100" },
  neutral: { label: "Neutral", color: "text-yellow-700", bg: "bg-yellow-100" },
  negative: { label: "Negative", color: "text-red-700", bg: "bg-red-100" },
  default: { label: "Unknown", color: "text-gray-700", bg: "bg-gray-100" },
};

export default function EscalationCard({ escalation, onClick }: EscalationCardProps) {
  const [expanded, setExpanded] = useState(false);

  const { summary } = escalation;
  const sentimentKey = summary?.sentiment?.toLowerCase() || "default";
  const sentiment = SENTIMENT_CONFIG[sentimentKey] || SENTIMENT_CONFIG.default;

  function handleClick() {
    setExpanded(!expanded);
    onClick?.(escalation);
  }

  function getPriorityColor(priority: string) {
    switch (priority.toLowerCase()) {
      case "high":
        return "border-l-red-500";
      case "medium":
        return "border-l-yellow-500";
      case "low":
        return "border-l-green-500";
      default:
        return "border-l-gray-300";
    }
  }

  return (
    <div
      className={`border border-gray-200 rounded-lg overflow-hidden bg-white border-l-4 ${getPriorityColor(escalation.priority)}`}
    >
      <button
        onClick={handleClick}
        className="w-full p-4 text-left hover:bg-gray-50 transition-colors"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <span className="text-xs font-mono text-gray-500">{escalation.id.slice(0, 8)}</span>
              <span className={`px-2 py-0.5 rounded text-xs font-medium ${sentiment.bg} ${sentiment.color}`}>
                {sentiment.label}
              </span>
              <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                escalation.status === "pending" ? "bg-orange-100 text-orange-700" : "bg-gray-100 text-gray-700"
              }`}>
                {escalation.status}
              </span>
            </div>
            <p className="text-sm text-gray-900 line-clamp-2">
              {summary?.summary_text || escalation.reason}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <span className="text-xs text-gray-500">
              {new Date(escalation.created_at).toLocaleDateString()}
            </span>
            <svg
              className={`w-4 h-4 text-gray-400 transition-transform ${expanded ? "rotate-180" : ""}`}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </div>
        </div>
      </button>

      {expanded && (
        <div className="px-4 pb-4 border-t border-gray-100">
          <div className="pt-3 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 bg-blue-50 rounded-lg">
                <span className="text-xs font-medium text-blue-600 block mb-1">Frontend Position</span>
                <p className="text-sm text-blue-900">{summary?.frontend_position || "—"}</p>
              </div>
              <div className="p-3 bg-green-50 rounded-lg">
                <span className="text-xs font-medium text-green-600 block mb-1">Backend Position</span>
                <p className="text-sm text-green-900">{summary?.backend_position || "—"}</p>
              </div>
            </div>

            {summary?.key_disagreement && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg">
                <span className="text-xs font-medium text-red-600 block mb-1">Key Disagreement</span>
                <p className="text-sm text-red-900">{summary.key_disagreement}</p>
              </div>
            )}

            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-500">
                Proposals exchanged: <span className="font-medium text-gray-900">{summary?.proposals_exchanged ?? 0}</span>
              </span>
              <span className="text-gray-500">
                Triggered by: <span className="font-medium text-gray-900">{escalation.triggered_by}</span>
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
