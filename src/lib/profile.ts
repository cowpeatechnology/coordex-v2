import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import type { CodexExecutionProfile, V2ExecutionProfile } from "../shared/types.js";

const EMPTY_PROFILE: V2ExecutionProfile = {
  model: null,
  reasoningEffort: null
};

function parseQuotedTomlValue(content: string, key: string): string | null {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = content.match(new RegExp(`^\\s*${escapedKey}\\s*=\\s*["']([^"']+)["']\\s*$`, "m"));
  return match?.[1]?.trim() || null;
}

function upsertRootQuotedTomlValue(content: string, key: string, value: string): string {
  const lines = content.split(/\r?\n/);
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const keyPattern = new RegExp(`^\\s*${escapedKey}\\s*=\\s*["']([^"']*)["']\\s*$`);
  const nextLine = `${key} = "${value}"`;

  let firstTableIndex = -1;
  for (let index = 0; index < lines.length; index += 1) {
    if (/^\s*\[/.test(lines[index])) {
      firstTableIndex = index;
      break;
    }
  }

  const rootEndIndex = firstTableIndex >= 0 ? firstTableIndex : lines.length;
  for (let index = 0; index < rootEndIndex; index += 1) {
    if (keyPattern.test(lines[index])) {
      lines[index] = nextLine;
      return lines.join("\n");
    }
  }

  const insertIndex = firstTableIndex >= 0 ? firstTableIndex : lines.length;
  const prefix = lines.slice(0, insertIndex);
  const suffix = lines.slice(insertIndex);
  const normalizedPrefix =
    prefix.length > 0 && prefix[prefix.length - 1]?.trim() ? [...prefix, "", nextLine] : [...prefix, nextLine];

  return [...normalizedPrefix, ...suffix].join("\n");
}

export function readExecutionProfileForCwd(cwd: string): V2ExecutionProfile {
  let current = resolve(cwd);

  while (true) {
    const candidate = resolve(current, ".codex/config.toml");
    if (existsSync(candidate)) {
      const content = readFileSync(candidate, "utf8");
      return {
        model: parseQuotedTomlValue(content, "model"),
        reasoningEffort: parseQuotedTomlValue(content, "model_reasoning_effort")
      };
    }

    const parent = dirname(current);
    if (parent === current) {
      return EMPTY_PROFILE;
    }
    current = parent;
  }
}

export function readCodexExecutionProfileFromConfigPath(configPath: string | null): CodexExecutionProfile {
  if (!configPath || !existsSync(configPath)) {
    return EMPTY_PROFILE;
  }

  const content = readFileSync(configPath, "utf8");
  return {
    model: parseQuotedTomlValue(content, "model"),
    reasoningEffort: parseQuotedTomlValue(content, "model_reasoning_effort")
  };
}

export function readCodexExecutionProfileForProject(projectRoot: string): CodexExecutionProfile {
  return readCodexExecutionProfileFromConfigPath(resolve(projectRoot, ".codex/config.toml"));
}

export function readCodexExecutionProfileForCwd(cwd: string): CodexExecutionProfile {
  return readExecutionProfileForCwd(cwd);
}

export function writeCodexExecutionProfileForProject(
  projectRoot: string,
  profile: { model: string; reasoningEffort: string }
): CodexExecutionProfile {
  const codexDir = resolve(projectRoot, ".codex");
  const configPath = resolve(codexDir, "config.toml");
  const current = existsSync(configPath) ? readFileSync(configPath, "utf8") : "";

  const withModel = upsertRootQuotedTomlValue(current, "model", profile.model);
  const withReasoning = upsertRootQuotedTomlValue(withModel, "model_reasoning_effort", profile.reasoningEffort);

  mkdirSync(codexDir, { recursive: true });
  writeFileSync(configPath, withReasoning.endsWith("\n") ? withReasoning : `${withReasoning}\n`, "utf8");
  return readCodexExecutionProfileFromConfigPath(configPath);
}

export function writeDefaultProjectCodexConfig(projectRoot: string): void {
  writeCodexExecutionProfileForProject(projectRoot, {
    model: "gpt-5.4",
    reasoningEffort: "xhigh"
  });
}
