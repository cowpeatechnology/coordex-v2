import type { CodexTurn, RoleEventEnvelope, RoleEventAction } from "../shared/types.js";
import { ROLE_EVENT_PROTOCOL } from "../shared/types.js";

const ROLE_ACTIONS = new Set<RoleEventAction>(["submit", "block", "accept", "reject"]);

export function extractAssistantTextForTurn(thread: { turns: CodexTurn[] }, turnId: string): string {
  const turn = thread.turns.find((entry) => entry.id === turnId);
  if (!turn) {
    throw new Error(`Turn ${turnId} was not found.`);
  }

  return turn.items
    .filter((item): item is Extract<typeof item, { type: "agentMessage"; text: string }> => item.type === "agentMessage")
    .map((item) => item.text.trim())
    .filter(Boolean)
    .join("\n\n")
    .trim();
}

export function parseRoleEventFromText(text: string): RoleEventEnvelope {
  const trimmed = text.trim();
  const protocolIndex = trimmed.lastIndexOf(`{"protocol_version":"${ROLE_EVENT_PROTOCOL}"`);
  const candidate = protocolIndex >= 0 ? trimmed.slice(protocolIndex) : trimmed;

  if (!candidate.startsWith("{")) {
    throw new Error("Expected a JSON object reply.");
  }

  const parsed = JSON.parse(candidate) as Partial<RoleEventEnvelope>;
  if (
    parsed.protocol_version !== ROLE_EVENT_PROTOCOL ||
    typeof parsed.task_id !== "string" ||
    typeof parsed.action !== "string" ||
    !ROLE_ACTIONS.has(parsed.action as RoleEventAction) ||
    !Array.isArray(parsed.evidence) ||
    parsed.evidence.some((entry) => typeof entry !== "string") ||
    typeof parsed.note !== "string"
  ) {
    throw new Error("Reply did not match coordex-development-event.v1.");
  }

  return {
    protocol_version: ROLE_EVENT_PROTOCOL,
    task_id: parsed.task_id.trim(),
    action: parsed.action as RoleEventAction,
    evidence: parsed.evidence.map((entry) => entry.trim()).filter(Boolean),
    note: parsed.note.trim()
  };
}
