import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const projectRoot = dirname(dirname(dirname(scriptPath)));

const readStdin = async () => {
  let data = "";
  for await (const chunk of process.stdin) {
    data += chunk;
  }
  return data.trim();
};

const readJson = (path) => {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
};

const normalize = (value) => value.replace(/\\/g, "/");

const detectRoleKey = (cwd) => {
  const relativeCwd = normalize(relative(projectRoot, cwd));
  const segments = relativeCwd.split("/").filter(Boolean);
  const agentsIndex = segments.indexOf("Agents");
  if (agentsIndex === -1) return "";
  return segments[agentsIndex + 1] ?? "";
};

const main = async () => {
  const stdin = await readStdin();
  let payload = {};
  if (stdin) {
    try {
      payload = JSON.parse(stdin);
    } catch {
      payload = {};
    }
  }

  const sessionCwd = typeof payload.cwd === "string" && payload.cwd ? resolve(payload.cwd) : projectRoot;
  const roleKey = detectRoleKey(sessionCwd);
  const active = readJson(resolve(projectRoot, "docs/project/development.active.json"));

  const parts = [];
  if (roleKey) parts.push(`Role: ${roleKey}.`);
  parts.push("Read docs/project/development.active.json first.");

  if (active && typeof active === "object") {
    const ownerRole = typeof active.owner_role === "string" ? active.owner_role : "";
    const taskId = typeof active.subfunction_id === "string" ? active.subfunction_id : "";
    const objective = typeof active.objective === "string" ? active.objective : "";
    const mustRead = Array.isArray(active.must_read) ? active.must_read.filter((item) => typeof item === "string") : [];

    if (taskId) parts.push(`Current active task: ${taskId}.`);
    if (objective) parts.push(`Current objective: ${objective}.`);
    if (ownerRole) parts.push(`Current active owner: ${ownerRole}.`);
    if (mustRead.length) parts.push(`Must-read files: ${mustRead.join(", ")}.`);
  } else {
    parts.push("There is no active task yet.");
  }

  parts.push("If owner_role does not match your role, stop and wait.");
  parts.push("Do not reconstruct state from old chat history by default.");
  parts.push("Use docs/process/development-event-protocol.md for durable result output.");
  parts.push("If browser validation is required, the only valid browser context is the dedicated Chrome instance at http://127.0.0.1:9333.");

  const additionalContext = parts.join(" ").replace(/\s+/g, " ").trim();
  if (!additionalContext) return;

  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: additionalContext.slice(0, 1400)
      }
    })
  );
};

await main();
