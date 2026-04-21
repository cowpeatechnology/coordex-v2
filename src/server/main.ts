import cors from "cors";
import express from "express";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type {
  AuthSummary,
  BootstrapPayload,
  ChatDetail,
  CoordexEvent,
  CoordexProjectBoard,
  FeatureExecutionResponse,
  ProjectBundle,
  ProjectState
} from "../shared/types.js";
import { activePath, buildEmptyActive, ensureDevelopmentFiles, loadPlan, saveActive } from "../lib/development-files.js";
import { runSubfunctionCycle } from "../lib/execution.js";
import { assertReadySignal, buildRoleInitializationPrompt, extractAssistantTextForTurn, resolveStartupDocs } from "../lib/initialization.js";
import {
  createEmptyProjectState,
  loadProjectState,
  saveProjectState,
  upsertRoleBinding
} from "../lib/runtime-state.js";
import { listTemplates, resolveTemplate, buildRenderVariables, renderTemplateText } from "../lib/template-loader.js";
import {
  readCodexExecutionProfileForProject,
  writeCodexExecutionProfileForProject,
  writeDefaultProjectCodexConfig
} from "../lib/profile.js";
import { initializeProjectSkeleton } from "../lib/bootstrap.js";
import { buildRootChatInitializationPrompt, assertRootChatReadySignal } from "./agent-initialization.js";
import { StateStore } from "./store.js";
import { loadProjectBoard, hasRunningFeature } from "./v2-board.js";
import { CodexAppServerClient } from "../lib/codex-app-server.js";

const PORT = Number(process.env.COORDEX_PORT ?? 4319);
const app = express();
const store = new StateStore();
const codex = new CodexAppServerClient();
const sseClients = new Set<express.Response>();
const projectExecutions = new Map<string, string>();

app.use(cors());
app.use(express.json({ limit: "1mb" }));

const serverDir = dirname(fileURLToPath(import.meta.url));
const clientDistDir = resolve(serverDir, "../../client");

function normalizeRoleName(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function sendEvent(event: CoordexEvent): void {
  const body = `data: ${JSON.stringify(event)}\n\n`;
  for (const client of sseClients) {
    client.write(body);
  }
}

function sendBoardEvent(projectId: string, board: CoordexProjectBoard): void {
  sendEvent({
    type: "project.board",
    payload: {
      projectId,
      board
    }
  });
}

function ensureGitRepo(projectRoot: string): void {
  if (existsSync(resolve(projectRoot, ".git"))) {
    return;
  }

  execFileSync("git", ["init"], {
    cwd: projectRoot,
    stdio: "ignore"
  });
}

function ensureProjectRuntime(projectRoot: string, projectName: string, templateKey?: string): ProjectState {
  const template = resolveTemplate(templateKey);
  ensureGitRepo(projectRoot);
  if (!existsSync(resolve(projectRoot, ".codex/config.toml"))) {
    writeDefaultProjectCodexConfig(projectRoot);
  }
  initializeProjectSkeleton(projectRoot, projectName, template);
  ensureDevelopmentFiles(projectRoot);

  const state = loadProjectState(projectRoot) ?? createEmptyProjectState(projectRoot, projectName, template.key);
  saveProjectState(projectRoot, state);

  if (!existsSync(activePath(projectRoot))) {
    const plan = loadPlan(projectRoot);
    saveActive(projectRoot, buildEmptyActive(plan.project.id));
  }
  return state;
}

function customRoleTemplatePath(templateKey?: string): string {
  const template = resolveTemplate(templateKey);
  return resolve(template.templateRoot, `agent-files/${template.directoryName}/_custom/AGENTS.md`);
}

function normalizeRoleDirectoryName(value: string): string {
  return value
    .trim()
    .replace(/[\\/:"*?<>|]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/^\.+$/, "")
    .replace(/^-+/, "")
    .replace(/-+$/, "");
}

function ensureCustomRoleInstructions(projectRoot: string, templateKey: string, roleName: string, rolePurpose: string, roleDirectoryName: string): void {
  const template = resolveTemplate(templateKey);
  const roleAgentsPath = resolve(projectRoot, template.directoryName, roleDirectoryName, "AGENTS.md");
  if (existsSync(roleAgentsPath)) {
    return;
  }
  mkdirSync(resolve(projectRoot, template.directoryName, roleDirectoryName), { recursive: true });

  const content = renderTemplateText(readFileSync(customRoleTemplatePath(templateKey), "utf8"), {
    ...buildRenderVariables({
      projectName: store.listProjects().find((entry) => entry.rootPath === projectRoot)?.name ?? "Unnamed project",
      template
    }),
    CUSTOM_ROLE_NAME: roleName,
    CUSTOM_ROLE_PURPOSE: rolePurpose || "Custom worker role."
  });
  writeFileSync(roleAgentsPath, `${content.trimEnd()}\n`, "utf8");
}

function syncBoundRoleChats(projectId: string): void {
  const project = store.getProject(projectId);
  if (!project) {
    return;
  }

  const state = loadProjectState(project.rootPath);
  if (!state) {
    return;
  }

  for (const binding of Object.values(state.roles)) {
    store.ensureChat(project.id, {
      threadId: binding.threadId,
      title: binding.title,
      source: "coordex",
      kind: "agent",
      launchState: "active",
      cwd: binding.cwd,
      roleName: binding.roleName,
      roleDirectory: `Agents/${binding.roleName}`
    });
  }
}

async function getProjectBundle(projectId: string): Promise<ProjectBundle> {
  const project = store.getProject(projectId);
  if (!project) {
    throw new Error(`Unknown project: ${projectId}`);
  }

  const threads = await codex.listThreadsForProject(project.rootPath);
  store.syncChatsForProject(
    projectId,
    threads.map((thread) => ({
      threadId: thread.id,
      title: thread.name ?? thread.preview ?? "Untitled chat",
      cwd: thread.cwd,
      updatedAt: thread.updatedAt
    }))
  );
  syncBoundRoleChats(projectId);

  return {
    project,
    chats: store.getChatsForProject(projectId)
  };
}

async function getChatDetail(chatId: string): Promise<ChatDetail> {
  const chat = store.getChat(chatId);
  if (!chat) {
    throw new Error(`Unknown chat: ${chatId}`);
  }

  const project = store.getProject(chat.projectId);
  if (!project) {
    throw new Error(`Unknown project for chat: ${chatId}`);
  }

  const thread = await codex.readThread(chat.threadId);
  const launchState = thread.turns.length > 0 || chat.kind === "chat" ? "active" : "pending";
  const nextChat = store.updateChatLaunchState(chat.id, launchState) ?? chat;

  return {
    project,
    chat: nextChat,
    thread,
    executionProfile: readCodexExecutionProfileForProject(project.rootPath),
    tokenUsage: codex.getThreadTokenUsage(thread.id),
    liveState: codex.getReconciledLiveState(thread)
  };
}

async function readAuth(): Promise<AuthSummary> {
  try {
    return await codex.getAuthSummary();
  } catch {
    return {
      status: "unknown",
      mode: null,
      email: null,
      planType: null,
      requiresOpenaiAuth: true
    };
  }
}

codex.on("notification", async (notification: { method: string; params?: Record<string, unknown> }) => {
  sendEvent({
    type: "codex.notification",
    payload: {
      method: notification.method,
      params: notification.params ?? {}
    }
  });

  if (notification.method === "account/updated" || notification.method === "account/login/completed") {
    sendEvent({
      type: "auth.summary",
      payload: await readAuth()
    });
  }
});

app.get("/api/bootstrap", async (_req, res) => {
  const snapshot = store.getSnapshot();
  const payload: BootstrapPayload = {
    auth: await readAuth(),
    templates: listTemplates(),
    projects: store.listProjects(),
    selection: snapshot.selection
  };
  res.json(payload);
});

app.post("/api/selection", async (req, res) => {
  const projectId = typeof req.body?.projectId === "string" ? req.body.projectId : null;
  const chatId = typeof req.body?.chatId === "string" ? req.body.chatId : null;

  store.setSelection(projectId, chatId);
  sendEvent({
    type: "state.selection",
    payload: { projectId, chatId }
  });

  res.json({ ok: true });
});

app.post("/api/auth/chatgpt/start", async (_req, res) => {
  try {
    res.json(await codex.startChatgptLogin());
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

app.post("/api/projects", async (req, res) => {
  try {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const rootPath = typeof req.body?.rootPath === "string" ? req.body.rootPath.trim() : "";
    if (!name || !rootPath) {
      res.status(400).json({ error: "Both name and rootPath are required." });
      return;
    }

    const project = store.createProject(name, rootPath);
    ensureProjectRuntime(project.rootPath, project.name);
    const bundle = await getProjectBundle(project.id);
    res.status(201).json(bundle);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

app.patch("/api/projects/:projectId", async (req, res) => {
  try {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const rootPath = typeof req.body?.rootPath === "string" ? req.body.rootPath.trim() : "";
    if (!name || !rootPath) {
      res.status(400).json({ error: "Both name and rootPath are required." });
      return;
    }

    const project = store.updateProject(req.params.projectId, { name, rootPath });
    ensureProjectRuntime(project.rootPath, project.name);
    const bundle = await getProjectBundle(project.id);
    sendEvent({
      type: "state.selection",
      payload: store.getSnapshot().selection
    });
    res.json(bundle);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

app.delete("/api/projects/:projectId", async (req, res) => {
  try {
    store.deleteProject(req.params.projectId);
    sendEvent({
      type: "state.selection",
      payload: store.getSnapshot().selection
    });
    res.status(204).end();
  } catch (error) {
    res.status(404).json({
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

app.get("/api/projects/:projectId", async (req, res) => {
  try {
    res.json(await getProjectBundle(req.params.projectId));
  } catch (error) {
    res.status(404).json({
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

app.get("/api/projects/:projectId/board", async (req, res) => {
  try {
    const project = store.getProject(req.params.projectId);
    if (!project) {
      res.status(404).json({ error: "Unknown project." });
      return;
    }
    res.json(loadProjectBoard(project.rootPath));
  } catch (error) {
    res.status(404).json({
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

app.put("/api/projects/:projectId/execution-profile", async (req, res) => {
  try {
    const project = store.getProject(req.params.projectId);
    if (!project) {
      res.status(404).json({ error: "Unknown project." });
      return;
    }

    const model = typeof req.body?.model === "string" ? req.body.model.trim() : "";
    const reasoningEffort = typeof req.body?.reasoningEffort === "string" ? req.body.reasoningEffort.trim() : "";
    if (!model || !reasoningEffort) {
      res.status(400).json({ error: "Both model and reasoningEffort are required." });
      return;
    }

    res.json({
      executionProfile: writeCodexExecutionProfileForProject(project.rootPath, {
        model,
        reasoningEffort
      })
    });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

app.post("/api/projects/:projectId/chats", async (req, res) => {
  let createdThreadId: string | null = null;

  try {
    const project = store.getProject(req.params.projectId);
    if (!project) {
      res.status(404).json({ error: "Unknown project." });
      return;
    }

    const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
    const chatTitle = title || "New chat";
    const thread = await codex.createThread(project.rootPath, chatTitle);
    createdThreadId = thread.threadId;
    const turn = await codex.sendMessage(thread.threadId, project.rootPath, buildRootChatInitializationPrompt({
      projectName: project.name,
      chatTitle
    }));
    const initializedThread = await codex.waitForTurnCompletion(thread.threadId, turn.turnId);
    const assistantText = extractAssistantTextForTurn(initializedThread, turn.turnId);
    assertRootChatReadySignal(assistantText);

    const chat = store.registerChat(project.id, {
      threadId: thread.threadId,
      title: chatTitle,
      source: "coordex",
      kind: "chat",
      launchState: "active",
      cwd: project.rootPath,
      roleName: null,
      roleDirectory: null
    });

    res.status(201).json(await getChatDetail(chat.id));
  } catch (error) {
    if (createdThreadId) {
      try {
        await codex.archiveThread(createdThreadId);
      } catch {
        // Preserve the original error.
      }
    }
    res.status(400).json({
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

app.post("/api/projects/:projectId/agents", async (req, res) => {
  let createdThreadId: string | null = null;

  try {
    const project = store.getProject(req.params.projectId);
    if (!project) {
      res.status(404).json({ error: "Unknown project." });
      return;
    }

    const templateKey = typeof req.body?.projectTemplateKey === "string" ? req.body.projectTemplateKey.trim() : undefined;
    const template = resolveTemplate(templateKey);
    ensureProjectRuntime(project.rootPath, project.name, template.key);

    const roleTemplateKey = typeof req.body?.templateKey === "string" ? req.body.templateKey.trim() : "";
    const explicitRoleName = typeof req.body?.roleName === "string" ? req.body.roleName.trim() : "";
    const explicitRolePurpose = typeof req.body?.rolePurpose === "string" ? req.body.rolePurpose.trim() : "";

    const roleTemplate = template.roles.find((entry) => entry.key === roleTemplateKey) ?? null;
    const roleName = roleTemplate?.label ?? explicitRoleName;
    if (!roleName) {
      res.status(400).json({ error: "Role name is required." });
      return;
    }

    const roleDirectoryName = roleTemplate?.directoryName ?? normalizeRoleDirectoryName(roleName);
    if (!roleDirectoryName) {
      res.status(400).json({ error: "Role name could not be converted into a safe directory name." });
      return;
    }

    if (!roleTemplate) {
      ensureCustomRoleInstructions(project.rootPath, template.key, roleName, explicitRolePurpose, roleDirectoryName);
    }

    const roleKey = roleTemplate?.key ?? roleDirectoryName;
    const cwd = resolve(project.rootPath, template.directoryName, roleDirectoryName);
    const chatTitle = roleTemplate?.defaultChatTitle ?? roleName;
    const roleState = loadProjectState(project.rootPath) ?? createEmptyProjectState(project.rootPath, project.name, template.key);
    const existingBinding = roleState.roles[roleKey];
    if (existingBinding) {
      const chat = store.ensureChat(project.id, {
        threadId: existingBinding.threadId,
        title: existingBinding.title,
        source: "coordex",
        kind: "agent",
        launchState: "active",
        cwd: existingBinding.cwd,
        roleName: existingBinding.roleName,
        roleDirectory: `${template.directoryName}/${roleDirectoryName}`
      });
      res.json(await getChatDetail(chat.id));
      return;
    }

    const { threadId } = await codex.createThread(cwd, chatTitle);
    createdThreadId = threadId;
    const startupDocs = resolveStartupDocs({
      projectRoot: project.rootPath,
      projectTemplate: template,
      roleTemplate: roleTemplate ?? {
        key: roleKey,
        label: roleName,
        directoryName: roleDirectoryName,
        description: explicitRolePurpose || "Custom worker role.",
        defaultChatTitle: chatTitle,
        startupDocCandidates: [
          "docs/project/development.active.json",
          "docs/process/development-event-protocol.md"
        ]
      }
    });
    const prompt = buildRoleInitializationPrompt({
      projectName: project.name,
      projectRoot: project.rootPath,
      roleName,
      rolePurpose: roleTemplate?.description ?? (explicitRolePurpose || "Custom worker role."),
      startupDocs
    });
    const turn = await codex.sendMessage(threadId, cwd, prompt);
    const thread = await codex.waitForTurnCompletion(threadId, turn.turnId);
    const assistantText = extractAssistantTextForTurn(thread, turn.turnId);
    assertReadySignal(assistantText);

    upsertRoleBinding(roleState, {
      roleName: roleKey,
      cwd,
      title: chatTitle,
      threadId
    });
    saveProjectState(project.rootPath, roleState);

    const chat = store.registerChat(project.id, {
      threadId,
      title: chatTitle,
      source: "coordex",
      kind: "agent",
      launchState: "active",
      cwd,
      roleName: roleKey,
      roleDirectory: `${template.directoryName}/${roleDirectoryName}`
    });
    res.status(201).json(await getChatDetail(chat.id));
  } catch (error) {
    if (createdThreadId) {
      try {
        await codex.archiveThread(createdThreadId);
      } catch {
        // Preserve the original error.
      }
    }
    res.status(400).json({
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

app.get("/api/chats/:chatId", async (req, res) => {
  try {
    res.json(await getChatDetail(req.params.chatId));
  } catch (error) {
    res.status(404).json({
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

app.post("/api/chats/:chatId/messages", async (req, res) => {
  try {
    const chat = store.getChat(req.params.chatId);
    if (!chat) {
      res.status(404).json({ error: "Unknown chat." });
      return;
    }

    const project = store.getProject(chat.projectId);
    if (!project) {
      res.status(404).json({ error: "Unknown project." });
      return;
    }

    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!text) {
      res.status(400).json({ error: "Message text is required." });
      return;
    }

    store.setSelection(project.id, chat.id);
    const turn = await codex.sendMessage(chat.threadId, chat.cwd, text);
    store.updateChatLaunchState(chat.id, "active");
    res.status(202).json(turn);
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

app.post("/api/chats/:chatId/compact", async (req, res) => {
  try {
    const chat = store.getChat(req.params.chatId);
    if (!chat) {
      res.status(404).json({ error: "Unknown chat." });
      return;
    }

    const detail = await getChatDetail(chat.id);
    const latestTurn = detail.thread.turns.at(-1) ?? null;
    if (detail.liveState.runningTurnId || latestTurn?.status === "inProgress") {
      res.status(409).json({ error: "Cannot compact a thread while a turn is still running." });
      return;
    }

    await codex.compactThread(chat.threadId, chat.cwd);
    res.json(await getChatDetail(chat.id));
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

app.post("/api/projects/:projectId/features/:featureId/execute", async (req, res) => {
  try {
    const project = store.getProject(req.params.projectId);
    if (!project) {
      res.status(404).json({ error: "Unknown project." });
      return;
    }

    const board = loadProjectBoard(project.rootPath);
    const feature = board.activePlan.features.find((entry) => entry.id === req.params.featureId);
    if (!feature) {
      res.status(404).json({ error: `Unknown active subfunction "${req.params.featureId}".` });
      return;
    }

    if (feature.done) {
      res.status(400).json({ error: "This subfunction is already completed." });
      return;
    }

    if (feature.runState === "blocked") {
      res.status(400).json({ error: "This subfunction is blocked and needs operator attention." });
      return;
    }

    if (projectExecutions.has(project.id) || hasRunningFeature(board)) {
      res.status(400).json({ error: "A different subfunction is already running for this project." });
      return;
    }

    const targetChat =
      store
        .getChatsForProject(project.id)
        .find((chat) => chat.kind === "agent" && normalizeRoleName(chat.roleName) === normalizeRoleName(feature.ownerRole)) ?? null;
    if (!targetChat) {
      res.status(400).json({ error: `No active agent thread exists for role "${feature.ownerRole}".` });
      return;
    }

    const state = loadProjectState(project.rootPath);
    if (!state) {
      res.status(400).json({ error: "Project runtime state is missing. Re-register the project or recreate the agent threads." });
      return;
    }

    projectExecutions.set(project.id, feature.id);
    store.setSelection(project.id, targetChat.id);
    sendEvent({
      type: "state.selection",
      payload: {
        projectId: project.id,
        chatId: targetChat.id
      }
    });

    void runSubfunctionCycle({
      projectRoot: project.rootPath,
      state,
      codex,
      taskId: feature.id,
      onPlanChanged: () => {
        sendBoardEvent(project.id, loadProjectBoard(project.rootPath));
      },
      onActiveChanged: () => {
        sendBoardEvent(project.id, loadProjectBoard(project.rootPath));
      },
      onRoleFocus: (roleName) => {
        const nextChat =
          store
            .getChatsForProject(project.id)
            .find((chat) => chat.kind === "agent" && normalizeRoleName(chat.roleName) === normalizeRoleName(roleName)) ?? null;
        if (!nextChat) {
          return;
        }

        store.setSelection(project.id, nextChat.id);
        sendEvent({
          type: "state.selection",
          payload: {
            projectId: project.id,
            chatId: nextChat.id
          }
        });
      }
    })
      .catch((error) => {
        sendEvent({
          type: "codex.notification",
          payload: {
            method: "coordex/v2-execution-error",
            params: {
              projectId: project.id,
              featureId: feature.id,
              error: error instanceof Error ? error.message : String(error)
            }
          }
        });
      })
      .finally(() => {
        projectExecutions.delete(project.id);
        sendBoardEvent(project.id, loadProjectBoard(project.rootPath));
      });

    const payload: FeatureExecutionResponse = {
      board: loadProjectBoard(project.rootPath),
      chat: targetChat,
      turnId: "running"
    };
    res.status(202).json(payload);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

app.get("/events", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();
  res.write(`data: ${JSON.stringify({ type: "state.selection", payload: store.getSnapshot().selection })}\n\n`);

  sseClients.add(res);

  const heartbeat = setInterval(() => {
    res.write(": keepalive\n\n");
  }, 15_000);

  req.on("close", () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
});

if (existsSync(clientDistDir)) {
  app.use(express.static(clientDistDir));
  app.get(/^(?!\/api|\/events).*/, (_req, res) => {
    res.sendFile(resolve(clientDistDir, "index.html"));
  });
}

app.listen(PORT, () => {
  console.log(`Coordex V2 server listening on http://localhost:${PORT}`);
});
