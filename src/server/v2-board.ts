import type {
  CoordexPlan,
  CoordexPlanCoordination,
  CoordexPlanCoordinationKind,
  CoordexPlanCoordinationStatus,
  CoordexPlanFeature,
  CoordexPlanFeatureRunState,
  CoordexProjectBoard,
  DevelopmentLogEvent,
  DevelopmentMilestone,
  DevelopmentPhase,
  DevelopmentPlan,
  DevelopmentSubfunction
} from "../shared/types.js";
import { loadPlan, readTaskEvents } from "../lib/development-files.js";

const WAITING_GOAL = "All recorded plans are complete. Waiting for the next requirement.";

type LocatedMilestone = {
  phase: DevelopmentPhase;
  milestone: DevelopmentMilestone;
};

function findMilestone(plan: DevelopmentPlan, phaseId: string | null, milestoneId: string | null): LocatedMilestone | null {
  if (phaseId && milestoneId) {
    for (const phase of plan.phases) {
      if (phase.id !== phaseId) {
        continue;
      }
      const milestone = phase.milestones.find((entry) => entry.id === milestoneId);
      if (milestone) {
        return { phase, milestone };
      }
    }
  }

  for (const phase of plan.phases) {
    if (phase.status === "accepted" || phase.status === "archived") {
      continue;
    }
    const milestone = phase.milestones.find((entry) => entry.status !== "accepted" && entry.status !== "archived");
    if (milestone) {
      return { phase, milestone };
    }
  }

  return null;
}

function mapRunState(status: DevelopmentSubfunction["status"]): CoordexPlanFeatureRunState {
  if (status === "running" || status === "submitted") {
    return "running";
  }

  if (status === "blocked" || status === "rejected") {
    return "blocked";
  }

  return "idle";
}

function mapCoordinationKind(action: DevelopmentLogEvent["action"]): CoordexPlanCoordinationKind {
  switch (action) {
    case "start":
      return "dispatch";
    case "submit":
      return "result";
    case "accept":
    case "reject":
      return "decision";
    case "block":
      return "blocker";
    case "archive":
      return "decision";
  }
}

function mapCoordinationStatus(action: DevelopmentLogEvent["action"]): CoordexPlanCoordinationStatus {
  switch (action) {
    case "start":
      return "open";
    case "submit":
      return "answered";
    case "accept":
    case "archive":
      return "done";
    case "reject":
    case "block":
      return "blocked";
  }
}

function inferCoordinationTarget(event: DevelopmentLogEvent, feature: DevelopmentSubfunction, milestone: DevelopmentMilestone): string {
  switch (event.action) {
    case "start":
      return feature.owner_role;
    case "submit":
      return milestone.acceptance_owner || "supervisor";
    case "accept":
      return "human";
    case "reject":
      return feature.owner_role;
    case "block":
      return "human";
    case "archive":
      return "human";
  }
}

function formatOutput(event: DevelopmentLogEvent): string {
  const evidence = event.evidence.length ? `Evidence: ${event.evidence.join(", ")}` : "";
  return [event.note, evidence].filter(Boolean).join("\n");
}

function buildCoordinations(
  projectRoot: string,
  milestone: DevelopmentMilestone,
  feature: DevelopmentSubfunction
): CoordexPlanCoordination[] {
  return readTaskEvents(projectRoot, feature.id).map((event) => ({
    id: event.event_id,
    fromRole: event.actor,
    toRole: inferCoordinationTarget(event, feature, milestone),
    kind: mapCoordinationKind(event.action),
    summary: event.note,
    input: event.action === "start" ? feature.objective : "",
    expectedOutput: feature.done_when.join("\n"),
    output: formatOutput(event),
    status: mapCoordinationStatus(event.action),
    createdAt: event.ts,
    updatedAt: event.ts
  }));
}

function buildFeature(projectRoot: string, milestone: DevelopmentMilestone, feature: DevelopmentSubfunction): CoordexPlanFeature {
  return {
    id: feature.id,
    title: feature.title,
    description: feature.objective,
    ownerRole: feature.owner_role,
    done: feature.status === "accepted" || feature.status === "archived",
    runState: mapRunState(feature.status),
    coordinations: buildCoordinations(projectRoot, milestone, feature),
    updatedAt: feature.updated_at
  };
}

function buildGoal(phase: DevelopmentPhase, milestone: DevelopmentMilestone): string {
  const summary = milestone.summary.trim() || phase.summary.trim();
  if (summary) {
    return `${phase.title} / ${milestone.title}: ${summary}`;
  }
  return `${phase.title} / ${milestone.title}`;
}

function buildPlanView(projectRoot: string, phase: DevelopmentPhase, milestone: DevelopmentMilestone, archivedAt: string | null): CoordexPlan {
  return {
    id: milestone.id,
    goal: buildGoal(phase, milestone),
    features: milestone.subfunctions.map((feature) => buildFeature(projectRoot, milestone, feature)),
    createdAt: phase.updated_at,
    updatedAt: milestone.updated_at,
    archivedAt
  };
}

export function loadProjectBoard(projectRoot: string): CoordexProjectBoard {
  const plan = loadPlan(projectRoot);
  const active = findMilestone(plan, plan.project.current_phase_id, plan.project.current_milestone_id);
  const history = plan.phases
    .flatMap((phase) =>
      phase.milestones
        .filter(
          (milestone) =>
            (milestone.status === "accepted" || milestone.status === "archived") &&
            (!active || phase.id !== active.phase.id || milestone.id !== active.milestone.id)
        )
        .map((milestone) => buildPlanView(projectRoot, phase, milestone, milestone.updated_at))
    )
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

  if (!active) {
    return {
      version: 4,
      activePlan: {
        id: "waiting",
        goal: WAITING_GOAL,
        features: [],
        createdAt: plan.project.created_at,
        updatedAt: plan.project.updated_at,
        archivedAt: null
      },
      history
    };
  }

  return {
    version: 4,
    activePlan: buildPlanView(projectRoot, active.phase, active.milestone, null),
    history
  };
}

export function hasRunningFeature(board: CoordexProjectBoard): boolean {
  return board.activePlan.features.some((feature) => !feature.done && feature.runState === "running");
}
