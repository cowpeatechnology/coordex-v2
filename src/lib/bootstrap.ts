import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";

import type { LoadedProjectTemplate, TemplateRenderVariables } from "./template-loader.js";
import { buildRenderVariables, renderTemplateText } from "./template-loader.js";

const ROOT_WORKFLOW_BLOCK_START = "<!-- COORDEX:PROJECT-WORKFLOW:START -->";
const ROOT_WORKFLOW_BLOCK_END = "<!-- COORDEX:PROJECT-WORKFLOW:END -->";

function ensureParentDir(path: string): void {
  mkdirSync(dirname(path), { recursive: true });
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function writeIfMissing(path: string, content: string): void {
  if (existsSync(path)) {
    return;
  }
  ensureParentDir(path);
  writeFileSync(path, `${content.trimEnd()}\n`, "utf8");
}

function renderFile(path: string, variables: TemplateRenderVariables): string {
  return renderTemplateText(readFileSync(path, "utf8"), variables);
}

function copyTreeIfMissing(sourceRoot: string, destinationRoot: string, variables: TemplateRenderVariables): void {
  const entries = readdirSync(sourceRoot, { withFileTypes: true });
  for (const entry of entries) {
    const sourcePath = resolve(sourceRoot, entry.name);
    const destinationPath = resolve(destinationRoot, relative(sourceRoot, sourcePath));
    if (entry.isDirectory()) {
      copyTreeIfMissing(sourcePath, destinationPath, variables);
      continue;
    }
    if (!entry.isFile() || existsSync(destinationPath)) {
      continue;
    }
    ensureParentDir(destinationPath);
    writeFileSync(destinationPath, `${renderFile(sourcePath, variables).trimEnd()}\n`, "utf8");
  }
}

function ensureRootAgentsFile(projectRoot: string, template: LoadedProjectTemplate, variables: TemplateRenderVariables): void {
  const agentsPath = resolve(projectRoot, "AGENTS.md");
  const basePath = resolve(template.templateRoot, "root-agents/AGENTS.base.md");
  const blockPath = resolve(template.templateRoot, "root-agents/coordex-workflow-block.md");

  if (!existsSync(agentsPath)) {
    writeIfMissing(agentsPath, renderFile(basePath, variables));
  }

  const currentContent = readFileSync(agentsPath, "utf8");
  const blockContent = renderFile(blockPath, variables).trimEnd();
  const blockHeading = blockContent.split(/\r?\n/, 1)[0] ?? "## Coordex Workflow";
  const fullSectionPattern = new RegExp(
    `${escapeRegex(blockHeading)}[\\s\\S]*?${escapeRegex(ROOT_WORKFLOW_BLOCK_END)}\\n?`,
    "m"
  );
  const markerPattern = new RegExp(
    `${escapeRegex(ROOT_WORKFLOW_BLOCK_START)}[\\s\\S]*?${escapeRegex(ROOT_WORKFLOW_BLOCK_END)}\\n?`,
    "m"
  );

  const nextContent = fullSectionPattern.test(currentContent)
    ? currentContent.replace(fullSectionPattern, blockContent)
    : markerPattern.test(currentContent)
      ? currentContent.replace(markerPattern, blockContent)
      : `${currentContent.trimEnd()}${currentContent.trim().length ? "\n\n" : ""}${blockContent}\n`;

  if (nextContent !== currentContent) {
    writeFileSync(agentsPath, nextContent.endsWith("\n") ? nextContent : `${nextContent}\n`, "utf8");
  }
}

function ensureAgentFiles(projectRoot: string, template: LoadedProjectTemplate, variables: TemplateRenderVariables): void {
  const agentsRoot = resolve(projectRoot, template.directoryName);
  mkdirSync(agentsRoot, { recursive: true });

  const sharedAgentsPath = resolve(template.templateRoot, `agent-files/${template.directoryName}/AGENTS.md`);
  writeIfMissing(resolve(agentsRoot, "AGENTS.md"), renderFile(sharedAgentsPath, variables));

  for (const role of template.roles) {
    const roleDir = resolve(agentsRoot, role.directoryName);
    mkdirSync(roleDir, { recursive: true });
    const roleTemplatePath = resolve(template.templateRoot, `agent-files/${template.directoryName}/${role.directoryName}/AGENTS.md`);
    writeIfMissing(resolve(roleDir, "AGENTS.md"), renderFile(roleTemplatePath, variables));
  }
}

export function initializeProjectSkeleton(projectRoot: string, projectName: string, template: LoadedProjectTemplate): void {
  const variables = buildRenderVariables({
    projectName,
    template
  });

  copyTreeIfMissing(resolve(template.templateRoot, "bootstrap"), projectRoot, variables);
  ensureRootAgentsFile(projectRoot, template, variables);
  ensureAgentFiles(projectRoot, template, variables);
}
