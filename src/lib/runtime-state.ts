import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import type { ProjectState, RoleThreadBinding } from "../shared/types.js";

const STATE_DIR = ".coordex-v2";
const STATE_FILE = "state.json";

function statePath(projectRoot: string): string {
  return resolve(projectRoot, STATE_DIR, STATE_FILE);
}

export function loadProjectState(projectRoot: string): ProjectState | null {
  const path = statePath(projectRoot);
  if (!existsSync(path)) {
    return null;
  }

  return JSON.parse(readFileSync(path, "utf8")) as ProjectState;
}

export function saveProjectState(projectRoot: string, state: ProjectState): ProjectState {
  const path = statePath(projectRoot);
  mkdirSync(resolve(projectRoot, STATE_DIR), { recursive: true });
  writeFileSync(path, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  return state;
}

export function createEmptyProjectState(projectRoot: string, projectName: string, templateKey: string): ProjectState {
  return {
    version: 1,
    projectRoot,
    projectName,
    templateKey,
    roles: {}
  };
}

export function upsertRoleBinding(state: ProjectState, binding: RoleThreadBinding): ProjectState {
  state.roles[binding.roleName] = binding;
  return state;
}
