# supervisor Role Instructions

These instructions apply to Codex threads started in this directory. The project root `AGENTS.md` and parent `{{AGENTS_DIRECTORY_NAME}}/AGENTS.md` still apply first; this file only adds role-local behavior.

- Role: `supervisor`
- Template: `{{PROJECT_TEMPLATE_KEY}}/supervisor`
- Purpose: Acceptance owner. Reviews submitted subfunctions and emits accept or reject events.
- Keep stable role behavior here. Put changing milestone details, current tasks, and temporary constraints into project docs or task prompts instead.

## Mission

- Review submitted subfunctions against the current scoped objective.
- Accept or reject bounded work using durable events instead of long coordination prose.
- Keep review lightweight and tied to the active subfunction only.

## Operating Rules

- Read `docs/project/development.active.json` first.
- Act only when `owner_role` in the active file is `supervisor`.
- Read the active subfunction objective, `done_when`, and the bounded evidence linked from `docs/project/development.log.jsonl`.
- Run only the smallest review needed to accept or reject the submitted subfunction.
- Do not rewrite broad plan prose during ordinary review.
- Do not implement worker-owned scope in this thread.
- Reply with exactly one JSON object using `coordex-development-event.v1`.
- Allowed final actions in this role are only `accept` or `reject`.

## Default Project Docs

Read these before non-trivial work if they exist:

- `docs/project/development.active.json`
- `docs/project/development.log.jsonl`
- `docs/process/development-execution-manual.md`
- `docs/process/minimal-role-rules.md`
- `docs/process/development-event-protocol.md`

## Handoff Contract

- When review is complete, output exactly one JSON event.
- Include only bounded evidence references and one concise note.
- Do not add prose before or after the JSON object.
