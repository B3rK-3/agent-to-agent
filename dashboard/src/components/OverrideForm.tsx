import { useState } from "react";
import { apiClient, Escalation } from "../api";

interface OverrideFormProps {
  escalation: Escalation;
  onSuccess?: (escalation: Escalation) => void;
  onError?: (error: Error) => void;
}

const ACTION_OPTIONS = [
  { value: "override", label: "Override" },
  { value: "dismiss", label: "Dismiss" },
  { value: "send_message", label: "Send Message" },
  { value: "close_room", label: "Close Room" },
];

export default function OverrideForm({ escalation, onSuccess, onError }: OverrideFormProps) {
  const [action, setAction] = useState("");
  const [instruction, setInstruction] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (!action) {
      setError("Please select an action");
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(false);

    try {
      const resolved = await apiClient.resolveEscalation(
        escalation.id,
        action,
        instruction || undefined,
        notes || undefined
      );
      setSuccess(true);
      setAction("");
      setInstruction("");
      setNotes("");
      onSuccess?.(resolved);
    } catch (err) {
      const error = err instanceof Error ? err : new Error("Failed to resolve escalation");
      setError(error.message);
      onError?.(error);
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label htmlFor="action" className="block text-sm font-medium text-gray-700 mb-1">
          Action
        </label>
        <select
          id="action"
          value={action}
          onChange={(e) => setAction(e.target.value)}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm"
          disabled={loading}
        >
          <option value="">Select an action...</option>
          {ACTION_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="instruction" className="block text-sm font-medium text-gray-700 mb-1">
          Instruction <span className="text-gray-400">(optional)</span>
        </label>
        <textarea
          id="instruction"
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          rows={3}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm resize-none"
          placeholder="Enter instruction for the agent..."
          disabled={loading}
        />
      </div>

      <div>
        <label htmlFor="notes" className="block text-sm font-medium text-gray-700 mb-1">
          Notes <span className="text-gray-400">(optional)</span>
        </label>
        <textarea
          id="notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm resize-none"
          placeholder="Add notes about this resolution..."
          disabled={loading}
        />
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg">
          <p className="text-sm text-red-700">{error}</p>
        </div>
      )}

      {success && (
        <div className="p-3 bg-green-50 border border-green-200 rounded-lg">
          <p className="text-sm text-green-700">Escalation resolved successfully</p>
        </div>
      )}

      <button
        type="submit"
        disabled={loading || !action}
        className="w-full px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-sm font-medium transition-colors"
      >
        {loading ? "Resolving..." : "Resolve Escalation"}
      </button>
    </form>
  );
}
