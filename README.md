# Coordex V2

Coordex V2 is a standalone local coordination console for Codex.

It keeps the visible chat-oriented operator experience from Coordex V1 while switching the execution model to the V2 development files:

- `docs/project/development-plan.json`
- `docs/project/development.active.json`
- `docs/project/development.log.jsonl`

Current scope:

- initialize a project with the V2 game-development template
- create durable role threads
- display project threads and V2 execution state in the web UI
- execute a worker-owned subfunction
- collect worker and reviewer events
- update active state and plan state from durable V2 files

Default local dev endpoints:

- web UI: `http://localhost:4174`
- local API: `http://localhost:4319`
