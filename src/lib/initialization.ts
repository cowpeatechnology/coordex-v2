import { existsSync as fileExists } from "node:fs";
import { resolve } from "node:path";

import type { CodexThread, ProjectTemplate, RoleTemplate } from "../shared/types.js";
import { READY_FOR_ASSIGNMENT_V2 } from "../shared/types.js";

const MAX_STARTUP_DOCS = 8;

export function resolveStartupDocs(input: {
  projectRoot: string;
  projectTemplate: ProjectTemplate;
  roleTemplate: RoleTemplate;
}): string[] {
  const ordered = [
    ...input.projectTemplate.sharedStartupDocCandidates,
    ...input.roleTemplate.startupDocCandidates
  ];
  const seen = new Set<string>();
  const docs: string[] = [];

  for (const candidate of ordered) {
    const normalized = candidate.trim().replace(/^\.?\//, "");
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    if (fileExists(resolve(input.projectRoot, normalized))) {
      docs.push(normalized);
    }
    if (docs.length >= MAX_STARTUP_DOCS) {
      break;
    }
  }

  return docs;
}

export function buildRoleInitializationPrompt(input: {
  projectName: string;
  projectRoot: string;
  roleName: string;
  rolePurpose: string;
  startupDocs: string[];
}): string {
  const startupDocLines =
    input.startupDocs.length > 0
      ? ["Read only these startup files if they exist:", ...input.startupDocs.map((path, index) => `${index + 1}. ${path}`)].join("\n")
      : "No startup files were resolved. Rely on the loaded AGENTS instruction chain.";

  return [
    "[Coordex V2 Role Initialization]",
    "",
    `Project: ${input.projectName}`,
    `Project root: ${input.projectRoot}`,
    `Role: ${input.roleName}`,
    `Purpose: ${input.rolePurpose}`,
    "",
    "This message exists only to initialize the durable role thread.",
    "Treat the AGENTS instruction chain already loaded for this thread as primary.",
    "Do not implement work yet. Do not browse the web. Do not run long-lived commands.",
    startupDocLines,
    "",
    "Reply in plain text with exactly these four parts:",
    "1. Role: one short sentence",
    "2. Inputs: two or three short bullets",
    "3. Rule: one short line describing your current execution discipline",
    "4. Ready: write the ready token on its own line",
    READY_FOR_ASSIGNMENT_V2
  ].join("\n");
}

export function extractAssistantTextForTurn(thread: CodexThread, turnId: string): string {
  const turn = thread.turns.find((entry) => entry.id === turnId);
  if (!turn) {
    throw new Error(`Turn ${turnId} was not found after initialization.`);
  }

  if (turn.status !== "completed") {
    throw new Error(`Initialization turn finished with status "${turn.status}".`);
  }

  const assistantText = turn.items
    .filter((item): item is Extract<typeof item, { type: "agentMessage"; text: string }> => item.type === "agentMessage")
    .map((item) => item.text.trim())
    .filter(Boolean)
    .join("\n\n")
    .trim();

  if (!assistantText) {
    throw new Error("Initialization completed without an assistant reply.");
  }

  return assistantText;
}

export function assertReadySignal(text: string): void {
  if (!text.includes(READY_FOR_ASSIGNMENT_V2)) {
    throw new Error(`Initialization reply did not include the ready signal "${READY_FOR_ASSIGNMENT_V2}".`);
  }
}
