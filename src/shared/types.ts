import type { AgentProjectTemplate } from "./agents.js";

export type AuthStatus = "authenticated" | "unauthenticated" | "unknown";
export type ChatSource = "coordex" | "imported";
export type CoordexChatKind = "chat" | "agent";
export type CoordexChatLaunchState = "pending" | "active";

export type CoordexProject = {
  id: string;
  name: string;
  rootPath: string;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string;
};

export type CoordexChat = {
  id: string;
  projectId: string;
  threadId: string;
  title: string;
  source: ChatSource;
  kind: CoordexChatKind;
  launchState: CoordexChatLaunchState;
  cwd: string;
  roleName: string | null;
  roleDirectory: string | null;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string;
};

export type CoordexState = {
  version: 3;
  projects: CoordexProject[];
  chats: CoordexChat[];
  selection: {
    projectId: string | null;
    chatId: string | null;
  };
};

export type AuthSummary = {
  status: AuthStatus;
  mode: "chatgpt" | "apiKey" | null;
  email: string | null;
  planType: string | null;
  requiresOpenaiAuth: boolean;
};

export type CodexExecutionProfile = {
  model: string | null;
  reasoningEffort: string | null;
};

export type CodexTokenUsageBreakdown = {
  cachedInputTokens: number;
  inputTokens: number;
  outputTokens: number;
  reasoningOutputTokens: number;
  totalTokens: number;
};

export type CodexThreadTokenUsage = {
  last: CodexTokenUsageBreakdown;
  total: CodexTokenUsageBreakdown;
  modelContextWindow: number | null;
  turnId: string;
};

export type CodexThreadItem =
  | { type: "userMessage"; id: string; content: Array<{ type: string; text?: string; path?: string; url?: string }> }
  | { type: "agentMessage"; id: string; text: string; phase: string | null }
  | { type: "plan"; id: string; text: string }
  | { type: "reasoning"; id: string; summary: string[]; content: string[] }
  | { type: "compaction"; id: string; encrypted_content?: string }
  | {
      type: "commandExecution";
      id: string;
      command: string;
      cwd: string;
      status: string;
      aggregatedOutput: string | null;
      exitCode: number | null;
      durationMs: number | null;
    }
  | {
      type: "fileChange";
      id: string;
      changes: Array<{ path: string; kind?: string }>;
      status: string;
    }
  | {
      type: "mcpToolCall";
      id: string;
      server: string;
      tool: string;
      status: string;
      durationMs: number | null;
    }
  | { type: "webSearch"; id: string; query: string }
  | { type: string; id: string; [key: string]: unknown };

export type CodexTurn = {
  id: string;
  items: CodexThreadItem[];
  status: string;
  startedAt: number | null;
  completedAt: number | null;
  durationMs: number | null;
};

export type CodexThread = {
  id: string;
  name: string | null;
  preview: string;
  cwd: string;
  status: string;
  createdAt: number;
  updatedAt: number;
  turns: CodexTurn[];
};

export type ProjectBundle = {
  project: CoordexProject;
  chats: CoordexChat[];
};

export type CoordexPlanCoordinationKind = "dispatch" | "question" | "blocker" | "handoff" | "result" | "decision";
export type CoordexPlanCoordinationStatus = "open" | "answered" | "blocked" | "done";
export type CoordexPlanFeatureRunState = "idle" | "running" | "blocked";

export type CoordexPlanCoordination = {
  id: string;
  fromRole: string;
  toRole: string;
  kind: CoordexPlanCoordinationKind;
  summary: string;
  input: string;
  expectedOutput: string;
  output: string;
  status: CoordexPlanCoordinationStatus;
  createdAt: string;
  updatedAt: string;
};

export type CoordexPlanFeature = {
  id: string;
  title: string;
  description: string;
  ownerRole: string;
  done: boolean;
  runState: CoordexPlanFeatureRunState;
  coordinations: CoordexPlanCoordination[];
  updatedAt: string;
};

export type CoordexPlan = {
  id: string;
  goal: string;
  features: CoordexPlanFeature[];
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
};

export type CoordexProjectBoard = {
  version: 4;
  activePlan: CoordexPlan;
  history: CoordexPlan[];
};

export type FeatureExecutionResponse = {
  board: CoordexProjectBoard;
  chat: CoordexChat;
  turnId: string;
};

export type ChatDetail = {
  project: CoordexProject;
  chat: CoordexChat;
  thread: CodexThread;
  executionProfile: CodexExecutionProfile;
  tokenUsage: CodexThreadTokenUsage | null;
  liveState: {
    runningTurnId: string | null;
    draftAssistantText: string;
  };
};

export type BootstrapPayload = {
  auth: AuthSummary;
  templates: AgentProjectTemplate[];
  projects: CoordexProject[];
  selection: {
    projectId: string | null;
    chatId: string | null;
  };
};

export type CoordexEvent =
  | { type: "auth.summary"; payload: AuthSummary }
  | { type: "project.board"; payload: { projectId: string; board: CoordexProjectBoard } }
  | { type: "state.selection"; payload: { projectId: string | null; chatId: string | null } }
  | { type: "codex.notification"; payload: { method: string; params: Record<string, unknown> } };

export const READY_FOR_ASSIGNMENT_V2 = "READY_FOR_ASSIGNMENT_V2";
export const ROLE_EVENT_PROTOCOL = "coordex-development-event.v1";

export type V2ExecutionProfile = CodexExecutionProfile;

export type RoleTemplate = {
  key: string;
  label: string;
  directoryName: string;
  description: string;
  defaultChatTitle: string;
  startupDocCandidates: string[];
};

export type ProjectTemplate = {
  key: string;
  label: string;
  description: string;
  directoryName: string;
  sharedStartupDocCandidates: string[];
  roles: RoleTemplate[];
};

export type ProjectStatus = "active" | "paused" | "archived";
export type PhaseStatus = "planned" | "active" | "accepted" | "archived";
export type MilestoneStatus = "planned" | "active" | "accepted" | "archived";
export type SubfunctionStatus = "idle" | "running" | "blocked" | "submitted" | "accepted" | "rejected" | "archived";

export type DevelopmentProject = {
  id: string;
  name: string;
  status: ProjectStatus;
  current_phase_id: string | null;
  current_milestone_id: string | null;
  current_subfunction_id: string | null;
  created_at: string;
  updated_at: string;
};

export type DevelopmentSubfunction = {
  id: string;
  title: string;
  owner_role: string;
  status: SubfunctionStatus;
  objective: string;
  done_when: string[];
  refs: string[];
  updated_at: string;
};

export type DevelopmentMilestone = {
  id: string;
  title: string;
  status: MilestoneStatus;
  summary: string;
  acceptance_owner: string;
  current_subfunction_id: string | null;
  subfunctions: DevelopmentSubfunction[];
  updated_at: string;
};

export type DevelopmentPhase = {
  id: string;
  title: string;
  status: PhaseStatus;
  summary: string;
  current_milestone_id: string | null;
  milestones: DevelopmentMilestone[];
  updated_at: string;
};

export type DevelopmentPlan = {
  format_version: "development-plan.v1";
  project: DevelopmentProject;
  phases: DevelopmentPhase[];
};

export type ActiveState = "none" | "running" | "submitted";

export type DevelopmentActive = {
  format_version: "development-active.v1";
  project_id: string;
  active_state: ActiveState;
  phase_id: string | null;
  milestone_id: string | null;
  subfunction_id: string | null;
  owner_role: string | null;
  status: SubfunctionStatus | null;
  objective: string;
  done_when: string[];
  must_read: string[];
  updated_at: string;
};

export type LoggedAction = "start" | "submit" | "accept" | "reject" | "block" | "archive";

export type DevelopmentLogEvent = {
  event_id: string;
  ts: string;
  task_id: string;
  actor: string;
  action: LoggedAction;
  evidence: string[];
  note: string;
};

export type RoleEventAction = "submit" | "block" | "accept" | "reject";

export type RoleEventEnvelope = {
  protocol_version: typeof ROLE_EVENT_PROTOCOL;
  task_id: string;
  action: RoleEventAction;
  evidence: string[];
  note: string;
};

export type RoleThreadBinding = {
  roleName: string;
  cwd: string;
  title: string;
  threadId: string;
};

export type ProjectState = {
  version: 1;
  projectRoot: string;
  projectName: string;
  templateKey: string;
  roles: Record<string, RoleThreadBinding>;
};
