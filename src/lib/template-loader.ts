import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { ProjectTemplate, RoleTemplate } from "../shared/types.js";

const libDir = dirname(fileURLToPath(import.meta.url));
const templatesRoot = resolve(libDir, "../../templates");
const DEFAULT_TEMPLATE_KEY = "game-development-v2";

function expectRecord(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Template field "${field}" must be an object.`);
  }
  return value as Record<string, unknown>;
}

function expectString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Template field "${field}" must be a non-empty string.`);
  }
  return value.trim();
}

function expectStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) {
    throw new Error(`Template field "${field}" must be an array of strings.`);
  }
  return value.map((entry, index) => expectString(entry, `${field}[${index}]`));
}

function parseRoleTemplate(value: unknown, templateKey: string, index: number): RoleTemplate {
  const source = expectRecord(value, `${templateKey}.roles[${index}]`);
  return {
    key: expectString(source.key, `${templateKey}.roles[${index}].key`),
    label: expectString(source.label, `${templateKey}.roles[${index}].label`),
    directoryName: expectString(source.directoryName, `${templateKey}.roles[${index}].directoryName`),
    description: expectString(source.description, `${templateKey}.roles[${index}].description`),
    defaultChatTitle: expectString(source.defaultChatTitle, `${templateKey}.roles[${index}].defaultChatTitle`),
    startupDocCandidates: expectStringArray(
      source.startupDocCandidates,
      `${templateKey}.roles[${index}].startupDocCandidates`
    )
  };
}

export type LoadedProjectTemplate = ProjectTemplate & {
  templateRoot: string;
};

function loadTemplate(templateRoot: string): LoadedProjectTemplate {
  const manifestPath = resolve(templateRoot, "manifest.json");
  const rawManifest = JSON.parse(readFileSync(manifestPath, "utf8")) as unknown;
  const source = expectRecord(rawManifest, manifestPath);
  const key = expectString(source.key, "key");
  return {
    key,
    label: expectString(source.label, `${key}.label`),
    description: expectString(source.description, `${key}.description`),
    directoryName: expectString(source.directoryName, `${key}.directoryName`),
    sharedStartupDocCandidates: expectStringArray(source.sharedStartupDocCandidates, `${key}.sharedStartupDocCandidates`),
    roles: Array.isArray(source.roles)
      ? source.roles.map((role, index) => parseRoleTemplate(role, key, index))
      : (() => {
          throw new Error(`Template field "${key}.roles" must be an array.`);
        })(),
    templateRoot
  };
}

export function listTemplates(): LoadedProjectTemplate[] {
  if (!existsSync(templatesRoot)) {
    throw new Error(`Templates root not found: ${templatesRoot}`);
  }

  return readdirSync(templatesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => loadTemplate(resolve(templatesRoot, entry.name)))
    .sort((left, right) => {
      if (left.key === DEFAULT_TEMPLATE_KEY) return -1;
      if (right.key === DEFAULT_TEMPLATE_KEY) return 1;
      return left.label.localeCompare(right.label);
    });
}

export function resolveTemplate(templateKey?: string): LoadedProjectTemplate {
  const templates = listTemplates();
  if (!templates.length) {
    throw new Error("No V2 templates are available.");
  }

  if (!templateKey) {
    return templates.find((template) => template.key === DEFAULT_TEMPLATE_KEY) ?? templates[0];
  }

  const template = templates.find((candidate) => candidate.key === templateKey);
  if (!template) {
    throw new Error(`Unknown V2 template: ${templateKey}`);
  }
  return template;
}

export type TemplateRenderVariables = Record<string, string>;

export function buildRenderVariables(input: { projectName: string; template: ProjectTemplate }): TemplateRenderVariables {
  return {
    PROJECT_NAME: input.projectName.trim() || "Unnamed project",
    PROJECT_TEMPLATE_KEY: input.template.key,
    PROJECT_TEMPLATE_LABEL: input.template.label,
    AGENTS_DIRECTORY_NAME: input.template.directoryName,
    NOW_ISO: new Date().toISOString(),
    CUSTOM_ROLE_NAME: "custom_role",
    CUSTOM_ROLE_PURPOSE: "Replace with the custom role purpose."
  };
}

export function renderTemplateText(content: string, variables: TemplateRenderVariables): string {
  return content.replace(/\{\{\s*([A-Z0-9_]+)\s*\}\}/g, (_match, token: string) => variables[token] ?? "");
}
