import { config } from "../config/server.js";
import { logger } from "../utils/logger.util.js";

export interface SummaryResult {
  summary_text: string;
  frontend_position: string | null;
  backend_position: string | null;
  key_disagreement: string | null;
  proposals_exchanged: number;
  sentiment: string | null;
}

export async function summarizeEscalation(
  roomId: string,
  correlationId: string,
  messages: { from_role: string; type: string; content: string }[],
): Promise<SummaryResult | null> {
  const prompt = buildSummaryPrompt(roomId, messages);

  try {
    if (config.SUMMARY_BOT_LLM_PROVIDER === "openai" && config.SUMMARY_BOT_LLM_API_KEY) {
      return await callOpenAI(prompt);
    }
    return buildFallbackSummary(messages);
  } catch (err) {
    logger.warn("Summary generation failed, using fallback", "SUMMARY_FALLBACK", {
      error: String(err),
    });
    return buildFallbackSummary(messages);
  }
}

function buildSummaryPrompt(
  roomId: string,
  messages: { from_role: string; type: string; content: string }[],
): string {
  const formatted = messages
    .map((m) => `[${m.from_role}] (${m.type}): ${m.content}`)
    .join("\n");

  return `You are analyzing a negotiation between two AI agents that failed to reach agreement and was escalated to a human.

Room ID: ${roomId}

Message History:
${formatted}

Please provide a structured summary with:
1. Frontend agent's position
2. Backend agent's position
3. Key disagreement point
4. Number of proposals exchanged
5. Overall sentiment (positive/neutral/negative)

Respond in JSON format:
{
  "summary_text": "Brief overall summary",
  "frontend_position": "What the frontend agent wanted",
  "backend_position": "What the backend agent wanted",
  "key_disagreement": "The main point of contention",
  "proposals_exchanged": 0,
  "sentiment": "neutral"
}`;
}

async function callOpenAI(prompt: string): Promise<SummaryResult> {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.SUMMARY_BOT_LLM_API_KEY}`,
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: "You are a negotiation analysis assistant. Respond only with valid JSON." },
        { role: "user", content: prompt },
      ],
      temperature: 0.3,
      response_format: { type: "json_object" },
    }),
  });

  if (!response.ok) {
    throw new Error(`OpenAI API error: ${response.status}`);
  }

  const data = (await response.json()) as {
    choices: { message: { content: string } }[];
  };

  const parsed = JSON.parse(data.choices[0].message.content);
  return {
    summary_text: parsed.summary_text ?? "Summary unavailable",
    frontend_position: parsed.frontend_position ?? null,
    backend_position: parsed.backend_position ?? null,
    key_disagreement: parsed.key_disagreement ?? null,
    proposals_exchanged: parsed.proposals_exchanged ?? 0,
    sentiment: parsed.sentiment ?? null,
  };
}

function buildFallbackSummary(
  messages: { from_role: string; type: string; content: string }[],
): SummaryResult {
  const proposals = messages.filter(
    (m) => m.type === "TELL" || m.type === "COUNTER" || m.type === "ASK",
  ).length;

  return {
    summary_text: "Summary unavailable — LLM service not configured",
    frontend_position: null,
    backend_position: null,
    key_disagreement: null,
    proposals_exchanged: proposals,
    sentiment: null,
  };
}
