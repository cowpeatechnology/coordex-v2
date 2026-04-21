import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, resolve } from "node:path";

import { initializeProjectSkeleton } from "./lib/bootstrap.js";
import { CodexAppServerClient } from "./lib/codex-app-server.js";
import {
  applyPlan,
  buildEmptyActive,
  ensureDevelopmentFiles,
  loadPlan,
  saveActive
} from "./lib/development-files.js";
import { assertReadySignal, buildRoleInitializationPrompt, extractAssistantTextForTurn, resolveStartupDocs } from "./lib/initialization.js";
import { writeDefaultProjectCodexConfig } from "./lib/profile.js";
import { createEmptyProjectState, loadProjectState, saveProjectState, upsertRoleBinding } from "./lib/runtime-state.js";
import { resolveTemplate } from "./lib/template-loader.js";
import { runSubfunctionCycle } from "./lib/execution.js";

function parseArgs(argv: string[]): { command: string; flags: Map<string, string> } {
  const [command = "help", ...rest] = argv;
  const flags = new Map<string, string>();

  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (!token.startsWith("--")) {
      continue;
    }
    flags.set(token.slice(2), rest[index + 1] ?? "");
    index += 1;
  }

  return { command, flags };
}

function requireFlag(flags: Map<string, string>, key: string): string {
  const value = flags.get(key)?.trim();
  if (!value) {
    throw new Error(`Missing required flag --${key}`);
  }
  return value;
}

function ensureGitRepo(projectRoot: string): void {
  if (existsSync(resolve(projectRoot, ".git"))) {
    return;
  }
  execFileSync("git", ["init"], { cwd: projectRoot, stdio: "ignore" });
}

async function initProject(projectRoot: string, projectName: string, templateKey?: string): Promise<void> {
  const template = resolveTemplate(templateKey);
  ensureGitRepo(projectRoot);
  writeDefaultProjectCodexConfig(projectRoot);
  initializeProjectSkeleton(projectRoot, projectName, template);
  ensureDevelopmentFiles(projectRoot);

  const state = createEmptyProjectState(projectRoot, projectName, template.key);

  for (const role of template.roles) {
    const codex = new CodexAppServerClient();
    const cwd = resolve(projectRoot, template.directoryName, role.directoryName);
    try {
      const { threadId } = await codex.createThread(cwd, role.defaultChatTitle);
      const startupDocs = resolveStartupDocs({
        projectRoot,
        projectTemplate: template,
        roleTemplate: role
      });
      const prompt = buildRoleInitializationPrompt({
        projectName,
        projectRoot,
        roleName: role.key,
        rolePurpose: role.description,
        startupDocs
      });
      const turn = await codex.sendMessage(threadId, cwd, prompt);
      const thread = await codex.waitForTurnCompletion(threadId, turn.turnId);
      const assistantText = extractAssistantTextForTurn(thread, turn.turnId);
      assertReadySignal(assistantText);

      upsertRoleBinding(state, {
        roleName: role.key,
        cwd,
        title: role.defaultChatTitle,
        threadId
      });
    } finally {
      codex.close();
    }
  }

  saveProjectState(projectRoot, state);
  const plan = loadPlan(projectRoot);
  saveActive(projectRoot, buildEmptyActive(plan.project.id));
  console.log(`Initialized ${projectName} at ${projectRoot} with template ${template.key}.`);
}

function applyPlanFile(projectRoot: string, planFile: string): void {
  ensureDevelopmentFiles(projectRoot);
  const plan = JSON.parse(readFileSync(planFile, "utf8"));
  applyPlan(projectRoot, plan);
  console.log(`Applied plan from ${planFile}.`);
}

async function runTask(projectRoot: string, taskId: string): Promise<void> {
  const state = loadProjectState(projectRoot);
  if (!state) {
    throw new Error("Project state not found. Run init-project first.");
  }

  const codex = new CodexAppServerClient();
  try {
    const result = await runSubfunctionCycle({
      projectRoot,
      state,
      codex,
      taskId
    });

    console.log(JSON.stringify({
      taskId,
      workerEvent: result.workerEvent,
      supervisorEvent: result.supervisorEvent,
      current: result.plan.project.current_subfunction_id
    }, null, 2));
  } finally {
    codex.close();
  }
}

function printStatus(projectRoot: string): void {
  const plan = loadPlan(projectRoot);
  console.log(JSON.stringify(plan.project, null, 2));
  for (const phase of plan.phases) {
    console.log(`${phase.id} ${phase.status}`);
    for (const milestone of phase.milestones) {
      console.log(`  ${milestone.id} ${milestone.status}`);
      for (const subfunction of milestone.subfunctions) {
        console.log(`    ${subfunction.id} ${subfunction.owner_role} ${subfunction.status}`);
      }
    }
  }
}

async function main(): Promise<void> {
  const { command, flags } = parseArgs(process.argv.slice(2));

  switch (command) {
    case "init-project": {
      const projectRoot = resolve(requireFlag(flags, "project-root"));
      const projectName = flags.get("project-name")?.trim() || basename(projectRoot);
      const templateKey = flags.get("template-key")?.trim() || undefined;
      await initProject(projectRoot, projectName, templateKey);
      return;
    }
    case "apply-plan": {
      const projectRoot = resolve(requireFlag(flags, "project-root"));
      const planFile = resolve(requireFlag(flags, "plan-file"));
      applyPlanFile(projectRoot, planFile);
      return;
    }
    case "run-subfunction": {
      const projectRoot = resolve(requireFlag(flags, "project-root"));
      const taskId = requireFlag(flags, "task-id");
      await runTask(projectRoot, taskId);
      return;
    }
    case "status": {
      const projectRoot = resolve(requireFlag(flags, "project-root"));
      printStatus(projectRoot);
      return;
    }
    default:
      console.log([
        "Coordex V2 CLI",
        "",
        "Commands:",
        "  init-project --project-root <path> [--project-name <name>] [--template-key game-development-v2]",
        "  apply-plan --project-root <path> --plan-file <file>",
        "  run-subfunction --project-root <path> --task-id <subfunction-id>",
        "  status --project-root <path>"
      ].join("\n"));
    }
}

await main();
