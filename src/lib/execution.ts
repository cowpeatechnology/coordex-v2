import type {
  DevelopmentActive,
  DevelopmentPlan,
  ProjectState,
  RoleEventAction,
  RoleEventEnvelope
} from "../shared/types.js";
import { ROLE_EVENT_PROTOCOL } from "../shared/types.js";
import type { CodexAppServerClient } from "./codex-app-server.js";
import {
  advanceAfterAcceptance,
  appendEvent,
  buildEmptyActive,
  buildSupervisorReviewActive,
  buildWorkerActive,
  loadPlan,
  requireSubfunction,
  resetAfterTerminal,
  saveActive,
  savePlan,
  setSubfunctionStatus,
  type LocatedSubfunction
} from "./development-files.js";
import { parseRoleEventFromText, extractAssistantTextForTurn } from "./role-events.js";

function buildWorkerExecutionPrompt(projectRoot: string, plan: DevelopmentPlan, located: LocatedSubfunction): string {
  const refs = located.subfunction.refs.length ? located.subfunction.refs.map((entry) => `- ${entry}`).join("\n") : "- None";
  const doneWhen = located.subfunction.done_when.length
    ? located.subfunction.done_when.map((entry) => `- ${entry}`).join("\n")
    : "- Return bounded evidence for the scoped work.";

  return [
    "[Coordex V2 Worker Execution]",
    "",
    `Project root: ${projectRoot}`,
    `Task id: ${located.subfunction.id}`,
    `Task title: ${located.subfunction.title}`,
    `Owner role: ${located.subfunction.owner_role}`,
    "",
    "Read docs/project/development.active.json first. Then read only the listed references if needed.",
    "",
    "Objective:",
    located.subfunction.objective,
    "",
    "Done when:",
    doneWhen,
    "",
    "Must-read references:",
    refs,
    "",
    "Execution limits:",
    "- Stop as soon as the objective and done_when checks are satisfied.",
    "- Do not widen scope.",
    "- Do not install extra dependencies, run optional builds, or do extra polish unless done_when explicitly requires it.",
    "",
    "Reply with exactly one JSON object, no markdown fences, no prose before or after it.",
    `Use protocol_version "${ROLE_EVENT_PROTOCOL}".`,
    "Allowed actions in this role are only submit or block.",
    "",
    "{",
    `  "protocol_version": "${ROLE_EVENT_PROTOCOL}",`,
    `  "task_id": "${located.subfunction.id}",`,
    '  "action": "submit",',
    '  "evidence": [],',
    '  "note": "one concise sentence"',
    "}"
  ].join("\n");
}

function buildSupervisorReviewPrompt(
  projectRoot: string,
  plan: DevelopmentPlan,
  located: LocatedSubfunction,
  workerEvent: RoleEventEnvelope
): string {
  const doneWhen = located.subfunction.done_when.length
    ? located.subfunction.done_when.map((entry) => `- ${entry}`).join("\n")
    : "- Apply the scoped acceptance rule.";
  const evidence = workerEvent.evidence.length ? workerEvent.evidence.map((entry) => `- ${entry}`).join("\n") : "- None";

  return [
    "[Coordex V2 Supervisor Review]",
    "",
    `Project root: ${projectRoot}`,
    `Task id: ${located.subfunction.id}`,
    `Task title: ${located.subfunction.title}`,
    "",
    "Review the submitted subfunction and emit exactly one accept or reject event.",
    "Do not rewrite the broad plan. Do not implement worker-owned scope in this thread.",
    "",
    "Original objective:",
    located.subfunction.objective,
    "",
    "Done when:",
    doneWhen,
    "",
    "Submitted evidence:",
    evidence,
    "",
    `Worker note: ${workerEvent.note || "None."}`,
    "",
    "Reply with exactly one JSON object, no markdown fences, no prose before or after it.",
    `Use protocol_version "${ROLE_EVENT_PROTOCOL}".`,
    "Allowed actions in this role are only accept or reject.",
    "",
    "{",
    `  "protocol_version": "${ROLE_EVENT_PROTOCOL}",`,
    `  "task_id": "${located.subfunction.id}",`,
    '  "action": "accept",',
    '  "evidence": [],',
    '  "note": "one concise sentence"',
    "}"
  ].join("\n");
}

function validateAction(expected: RoleEventAction[], actual: RoleEventAction, roleName: string): void {
  if (!expected.includes(actual)) {
    throw new Error(`Unexpected action "${actual}" from ${roleName}. Expected one of: ${expected.join(", ")}.`);
  }
}

export async function runSubfunctionCycle(input: {
  projectRoot: string;
  state: ProjectState;
  codex: CodexAppServerClient;
  taskId: string;
  onPlanChanged?: (plan: DevelopmentPlan) => void;
  onActiveChanged?: (active: DevelopmentActive) => void;
  onRoleFocus?: (roleName: string) => void;
}): Promise<{
  workerEvent: RoleEventEnvelope;
  supervisorEvent: RoleEventEnvelope | null;
  plan: DevelopmentPlan;
}> {
  const plan = loadPlan(input.projectRoot);
  const located = requireSubfunction(plan, input.taskId);

  if (located.subfunction.owner_role === "supervisor") {
    throw new Error("V2 execution model does not start supervisor-owned implementation subfunctions.");
  }

  const workerBinding = input.state.roles[located.subfunction.owner_role];
  const supervisorBinding = input.state.roles.supervisor;
  if (!workerBinding) {
    throw new Error(`No thread binding exists for worker role "${located.subfunction.owner_role}".`);
  }
  if (!supervisorBinding) {
    throw new Error("No supervisor thread binding exists.");
  }

  setSubfunctionStatus(located.subfunction, "running");
  savePlan(input.projectRoot, plan);
  input.onPlanChanged?.(plan);
  const workerActive = buildWorkerActive(plan, located);
  saveActive(input.projectRoot, workerActive);
  input.onActiveChanged?.(workerActive);
  input.onRoleFocus?.(workerBinding.roleName);
  appendEvent(input.projectRoot, {
    task_id: located.subfunction.id,
    actor: "coordex",
    action: "start",
    evidence: [`thread:${workerBinding.threadId}`],
    note: `Started subfunction ${located.subfunction.id}.`
  });

  const workerTurn = await input.codex.sendMessage(
    workerBinding.threadId,
    workerBinding.cwd,
    buildWorkerExecutionPrompt(input.projectRoot, plan, located)
  );
  const workerThread = await input.codex.waitForTurnCompletion(workerBinding.threadId, workerTurn.turnId, {
    timeoutMs: 600_000
  });
  const workerText = extractAssistantTextForTurn(workerThread, workerTurn.turnId);
  const workerEvent = parseRoleEventFromText(workerText);
  validateAction(["submit", "block"], workerEvent.action, workerBinding.roleName);
  appendEvent(input.projectRoot, {
    task_id: workerEvent.task_id,
    actor: workerBinding.roleName,
    action: workerEvent.action,
    evidence: workerEvent.evidence,
    note: workerEvent.note
  });

  if (workerEvent.action === "block") {
    setSubfunctionStatus(located.subfunction, "blocked");
    savePlan(input.projectRoot, plan);
    input.onPlanChanged?.(plan);
    resetAfterTerminal(plan);
    savePlan(input.projectRoot, plan);
    input.onPlanChanged?.(plan);
    const emptyActive = buildEmptyActive(plan.project.id);
    saveActive(input.projectRoot, emptyActive);
    input.onActiveChanged?.(emptyActive);
    return {
      workerEvent,
      supervisorEvent: null,
      plan
    };
  }

  setSubfunctionStatus(located.subfunction, "submitted");
  savePlan(input.projectRoot, plan);
  input.onPlanChanged?.(plan);
  const reviewActive = buildSupervisorReviewActive(plan, located);
  saveActive(input.projectRoot, reviewActive);
  input.onActiveChanged?.(reviewActive);
  input.onRoleFocus?.(supervisorBinding.roleName);

  const supervisorTurn = await input.codex.sendMessage(
    supervisorBinding.threadId,
    supervisorBinding.cwd,
    buildSupervisorReviewPrompt(input.projectRoot, plan, located, workerEvent)
  );
  const supervisorThread = await input.codex.waitForTurnCompletion(supervisorBinding.threadId, supervisorTurn.turnId, {
    timeoutMs: 300_000
  });
  const supervisorText = extractAssistantTextForTurn(supervisorThread, supervisorTurn.turnId);
  const supervisorEvent = parseRoleEventFromText(supervisorText);
  validateAction(["accept", "reject"], supervisorEvent.action, supervisorBinding.roleName);
  appendEvent(input.projectRoot, {
    task_id: supervisorEvent.task_id,
    actor: supervisorBinding.roleName,
    action: supervisorEvent.action,
    evidence: supervisorEvent.evidence,
    note: supervisorEvent.note
  });

  if (supervisorEvent.action === "accept") {
    advanceAfterAcceptance(plan, located.subfunction.id);
    savePlan(input.projectRoot, plan);
    input.onPlanChanged?.(plan);
    const emptyActive = buildEmptyActive(plan.project.id);
    saveActive(input.projectRoot, emptyActive);
    input.onActiveChanged?.(emptyActive);
  } else {
    setSubfunctionStatus(located.subfunction, "rejected");
    savePlan(input.projectRoot, plan);
    input.onPlanChanged?.(plan);
    const emptyActive = buildEmptyActive(plan.project.id);
    saveActive(input.projectRoot, emptyActive);
    input.onActiveChanged?.(emptyActive);
  }

  return {
    workerEvent,
    supervisorEvent,
    plan
  };
}
