import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

import type {
  ActiveState,
  DevelopmentActive,
  DevelopmentLogEvent,
  DevelopmentMilestone,
  DevelopmentPhase,
  DevelopmentPlan,
  DevelopmentSubfunction,
  LoggedAction,
  SubfunctionStatus
} from "../shared/types.js";

const PROJECT_DOCS_DIR = "docs/project";
const PLAN_FILE = "development-plan.json";
const ACTIVE_FILE = "development.active.json";
const LOG_FILE = "development.log.jsonl";

const isoNow = (): string => new Date().toISOString();

function docsPath(projectRoot: string, file: string): string {
  return resolve(projectRoot, PROJECT_DOCS_DIR, file);
}

export function planPath(projectRoot: string): string {
  return docsPath(projectRoot, PLAN_FILE);
}

export function activePath(projectRoot: string): string {
  return docsPath(projectRoot, ACTIVE_FILE);
}

export function logPath(projectRoot: string): string {
  return docsPath(projectRoot, LOG_FILE);
}

export function ensureDevelopmentFiles(projectRoot: string): void {
  mkdirSync(resolve(projectRoot, PROJECT_DOCS_DIR), { recursive: true });
  if (!existsSync(logPath(projectRoot))) {
    writeFileSync(logPath(projectRoot), "", "utf8");
  }
}

export function loadPlan(projectRoot: string): DevelopmentPlan {
  return JSON.parse(readFileSync(planPath(projectRoot), "utf8")) as DevelopmentPlan;
}

export function savePlan(projectRoot: string, plan: DevelopmentPlan): DevelopmentPlan {
  plan.project.updated_at = isoNow();
  writeFileSync(planPath(projectRoot), `${JSON.stringify(plan, null, 2)}\n`, "utf8");
  return plan;
}

export function loadActive(projectRoot: string): DevelopmentActive {
  return JSON.parse(readFileSync(activePath(projectRoot), "utf8")) as DevelopmentActive;
}

export function saveActive(projectRoot: string, active: DevelopmentActive): DevelopmentActive {
  active.updated_at = isoNow();
  writeFileSync(activePath(projectRoot), `${JSON.stringify(active, null, 2)}\n`, "utf8");
  return active;
}

export function appendEvent(
  projectRoot: string,
  event: Omit<DevelopmentLogEvent, "event_id" | "ts"> & Partial<Pick<DevelopmentLogEvent, "event_id" | "ts">>
): DevelopmentLogEvent {
  const next: DevelopmentLogEvent = {
    event_id: event.event_id ?? randomUUID(),
    ts: event.ts ?? isoNow(),
    task_id: event.task_id,
    actor: event.actor,
    action: event.action,
    evidence: event.evidence,
    note: event.note
  };
  appendFileSync(logPath(projectRoot), `${JSON.stringify(next)}\n`, "utf8");
  return next;
}

export function readTaskEvents(projectRoot: string, taskId: string): DevelopmentLogEvent[] {
  const path = logPath(projectRoot);
  if (!existsSync(path)) {
    return [];
  }

  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as DevelopmentLogEvent)
    .filter((event) => event.task_id === taskId);
}

export type LocatedSubfunction = {
  phase: DevelopmentPhase;
  milestone: DevelopmentMilestone;
  subfunction: DevelopmentSubfunction;
};

export function locateSubfunction(plan: DevelopmentPlan, taskId: string): LocatedSubfunction | null {
  for (const phase of plan.phases) {
    for (const milestone of phase.milestones) {
      const subfunction = milestone.subfunctions.find((entry) => entry.id === taskId);
      if (subfunction) {
        return { phase, milestone, subfunction };
      }
    }
  }
  return null;
}

export function requireSubfunction(plan: DevelopmentPlan, taskId: string): LocatedSubfunction {
  const located = locateSubfunction(plan, taskId);
  if (!located) {
    throw new Error(`Unknown subfunction: ${taskId}`);
  }
  return located;
}

function collectNextIdle(plan: DevelopmentPlan): LocatedSubfunction | null {
  for (const phase of plan.phases) {
    if (phase.status === "archived" || phase.status === "accepted") {
      continue;
    }
    for (const milestone of phase.milestones) {
      if (milestone.status === "archived" || milestone.status === "accepted") {
        continue;
      }
      const subfunction = milestone.subfunctions.find((entry) => entry.status === "idle");
      if (subfunction) {
        return { phase, milestone, subfunction };
      }
    }
  }
  return null;
}

export function setPlanPointers(plan: DevelopmentPlan, located: LocatedSubfunction | null): void {
  plan.project.current_phase_id = located?.phase.id ?? null;
  plan.project.current_milestone_id = located?.milestone.id ?? null;
  plan.project.current_subfunction_id = located?.subfunction.id ?? null;
  for (const phase of plan.phases) {
    phase.current_milestone_id = located && phase.id === located.phase.id ? located.milestone.id : null;
    for (const milestone of phase.milestones) {
      milestone.current_subfunction_id =
        located && phase.id === located.phase.id && milestone.id === located.milestone.id ? located.subfunction.id : null;
    }
  }
}

export function buildWorkerActive(
  plan: DevelopmentPlan,
  located: LocatedSubfunction
): DevelopmentActive {
  return {
    format_version: "development-active.v1",
    project_id: plan.project.id,
    active_state: "running",
    phase_id: located.phase.id,
    milestone_id: located.milestone.id,
    subfunction_id: located.subfunction.id,
    owner_role: located.subfunction.owner_role,
    status: located.subfunction.status,
    objective: located.subfunction.objective,
    done_when: located.subfunction.done_when,
    must_read: located.subfunction.refs,
    updated_at: isoNow()
  };
}

export function buildSupervisorReviewActive(plan: DevelopmentPlan, located: LocatedSubfunction): DevelopmentActive {
  return {
    format_version: "development-active.v1",
    project_id: plan.project.id,
    active_state: "submitted",
    phase_id: located.phase.id,
    milestone_id: located.milestone.id,
    subfunction_id: located.subfunction.id,
    owner_role: "supervisor",
    status: located.subfunction.status,
    objective: `Review submitted subfunction ${located.subfunction.id} and emit accept or reject.`,
    done_when: ["Emit exactly one accept or reject event JSON object."],
    must_read: [...located.subfunction.refs, "docs/project/development.log.jsonl"],
    updated_at: isoNow()
  };
}

export function buildEmptyActive(projectId: string): DevelopmentActive {
  return {
    format_version: "development-active.v1",
    project_id: projectId,
    active_state: "none",
    phase_id: null,
    milestone_id: null,
    subfunction_id: null,
    owner_role: null,
    status: null,
    objective: "",
    done_when: [],
    must_read: [],
    updated_at: isoNow()
  };
}

export function setSubfunctionStatus(subfunction: DevelopmentSubfunction, status: SubfunctionStatus): void {
  subfunction.status = status;
  subfunction.updated_at = isoNow();
}

function refreshMilestoneStatus(milestone: DevelopmentMilestone): void {
  if (milestone.subfunctions.length > 0 && milestone.subfunctions.every((entry) => entry.status === "accepted")) {
    milestone.status = "accepted";
  } else if (milestone.subfunctions.some((entry) => entry.status === "running" || entry.status === "submitted")) {
    milestone.status = "active";
  } else if (milestone.status !== "archived") {
    milestone.status = "planned";
  }
  milestone.updated_at = isoNow();
}

function refreshPhaseStatus(phase: DevelopmentPhase): void {
  if (phase.milestones.length > 0 && phase.milestones.every((entry) => entry.status === "accepted")) {
    phase.status = "accepted";
  } else if (phase.milestones.some((entry) => entry.status === "active")) {
    phase.status = "active";
  } else if (phase.status !== "archived") {
    phase.status = "planned";
  }
  phase.updated_at = isoNow();
}

export function advanceAfterAcceptance(plan: DevelopmentPlan, taskId: string): LocatedSubfunction | null {
  const located = requireSubfunction(plan, taskId);
  setSubfunctionStatus(located.subfunction, "accepted");
  refreshMilestoneStatus(located.milestone);
  refreshPhaseStatus(located.phase);

  const next = collectNextIdle(plan);
  setPlanPointers(plan, next);
  return next;
}

export function resetAfterTerminal(plan: DevelopmentPlan): LocatedSubfunction | null {
  const next = collectNextIdle(plan);
  setPlanPointers(plan, next);
  return next;
}

export function applyPlan(projectRoot: string, plan: DevelopmentPlan): DevelopmentPlan {
  const current =
    plan.project.current_subfunction_id ? locateSubfunction(plan, plan.project.current_subfunction_id) : collectNextIdle(plan);
  setPlanPointers(plan, current);
  ensureDevelopmentFiles(projectRoot);
  savePlan(projectRoot, plan);
  saveActive(projectRoot, buildEmptyActive(plan.project.id));
  return plan;
}
