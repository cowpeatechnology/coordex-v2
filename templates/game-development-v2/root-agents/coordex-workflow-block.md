## Coordex Workflow

<!-- COORDEX:PROJECT-WORKFLOW:START -->
This block is maintained by Coordex from the `{{PROJECT_TEMPLATE_KEY}}` template. Keep project-specific identity facts elsewhere in the root file; keep repeatable coordination rules here or in the referenced durable docs.

- Template: `{{PROJECT_TEMPLATE_LABEL}}`
- Durable role threads live under `{{AGENTS_DIRECTORY_NAME}}/<role>/`.
- Coordex owns execution mechanics, state transitions, and role routing.
- Normal subfunctions should be owned by worker roles such as `engineer`, `art_asset_producer`, or another custom worker role.
- `supervisor` is the default acceptance owner, not the default implementation owner.
- The full execution snapshot lives in `docs/project/development-plan.json`.
- The current active-work pointer lives in `docs/project/development.active.json`.
- The append-only event log lives in `docs/project/development.log.jsonl`.
- Roles should recover by reading `development.active.json` first, then only the referenced files needed for the current subfunction.

### Default Roles

- `supervisor`: acceptance owner and review role.
- `engineer`: technical execution role.
- `art_asset_producer`: visual execution role.

### Required Durable Docs

- `docs/project/development-plan.json`
- `docs/project/development.active.json`
- `docs/project/development.log.jsonl`
- `docs/process/development-execution-manual.md`
- `docs/process/minimal-role-rules.md`
- `docs/process/development-event-protocol.md`
- `docs/process/dedicated-browser-workflow.md`
- `docs/process/browser-runtime-workflow.md`
- `docs/process/engineering-standards.md`

### Template-Specific Expectations

- This template assumes a browser-playable game project with visible role threads and minimal execution-state files.
- For engine, platform, framework, editor, build, or runtime questions, read official documentation first and freeze the external contract before implementation or acceptance.
- Prefer existing documented engine, framework, platform, editor, or runtime capabilities before custom workaround code or speculative glue.
- Browser validation is only valid when attached to the dedicated Chrome instance at `http://127.0.0.1:9333`.
- Keep changing execution state in `development-plan.json`, `development.active.json`, and `development.log.jsonl` instead of bloating the root `AGENTS.md`.
<!-- COORDEX:PROJECT-WORKFLOW:END -->
