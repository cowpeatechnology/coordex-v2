# Development Execution Manual

This project uses the V2 execution model.

## Runtime Files

- `docs/project/development-plan.json`
  - full execution snapshot
- `docs/project/development.active.json`
  - small active-work pointer
- `docs/project/development.log.jsonl`
  - append-only durable event log

## Read Order

After startup, resume, or compaction:

1. read `docs/project/development.active.json`
2. if `owner_role` is not your role, stop
3. if `owner_role` is your role, read only `must_read`
4. only if needed, jump into `docs/project/development-plan.json` by id
5. inspect `docs/project/development.log.jsonl` only when bounded historical evidence is required

## Execution Flow

1. Human chooses a subfunction and starts it through Coordex.
2. Coordex updates:
   - `development-plan.json`
   - `development.active.json`
   - `development.log.jsonl` with a `start` event
3. The current owner executes the subfunction.
4. The current owner emits exactly one event:
   - `submit`
   - or `block`
5. If submitted, Coordex switches the active owner to `supervisor`.
6. Supervisor reviews bounded evidence and emits exactly one event:
   - `accept`
   - or `reject`
7. Coordex updates the plan, clears or advances the active pointer, and appends the new durable state.

## Status Rules

Allowed subfunction status values:

- `idle`
- `running`
- `blocked`
- `submitted`
- `accepted`
- `rejected`
- `archived`

## Responsibility Split

- Coordex owns workflow mechanics and state-file updates.
- Worker roles own execution plus `submit` or `block`.
- Supervisor owns review plus `accept` or `reject`.
- Roles do not decide the next owner or rewrite broad plan structure.
