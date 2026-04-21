# Development Execution Manual

This document defines the simplified execution model for a Coordex-managed project when execution is driven by:

- one structured plan file
- one active-work pointer file
- one append-only event log

The goal is to keep recovery after startup, resume, or compaction as small as possible.

## File Index

### Draft specification files in this repo

These are design drafts with comments. They explain the intended runtime files.

| File | Format | Purpose |
| --- | --- | --- |
| [development-plan.jsonc](../architecture/development-plan.jsonc) | `jsonc` | Commented draft of the full project execution snapshot |
| [development-active.jsonc](../architecture/development-active.jsonc) | `jsonc` | Commented draft of the active-work pointer |
| [development-log.jsonc](../architecture/development-log.jsonc) | `jsonc` | Commented draft of the append-only event log |

### Intended runtime files inside a real project

These are the files a live project should actually use.

| File | Format | Purpose |
| --- | --- | --- |
| `docs/project/development-plan.json` | `json` | Full current execution snapshot |
| `docs/project/development.active.json` | `json` | Small active-work pointer, overwritten on change |
| `docs/project/development.log.jsonl` | `jsonl` | Append-only event log, one event per line |

## Format Notes

### `json`

Use for structured current state that is rewritten in place.

Good fit for:

- full plan tree
- current status snapshot
- stable ids and current pointers

### `jsonc`

Use only for commented draft or schema-explainer files.

Good fit for:

- examples
- reviewed drafts
- field explanations

Do not use `jsonc` as the final runtime format unless the reader explicitly supports comments.

### `jsonl`

Use for append-only logs.

Meaning:

- one JSON object per line
- append a new line for each durable event
- do not rewrite old lines during normal execution

Good fit for:

- starts
- submits
- accepts
- rejects
- blockers
- archive events

## Single Source Of Truth

The execution model uses three files with distinct responsibilities.

### 1. `development-plan.json`

This is the authoritative current execution structure.

It should contain:

- phases
- milestones
- subfunctions
- current status for each node
- stable ids
- owner roles
- objectives
- done conditions
- minimal refs

It should not contain:

- long chat transcripts
- verbose reasoning
- duplicated acceptance prose
- full evidence blobs

### 2. `development.active.json`

This is the high-frequency active-work pointer.

It should contain only:

- current phase id
- current milestone id
- current subfunction id
- current owner role
- current status
- current objective
- current done conditions
- current must-read refs

This file exists so a role can recover by reading one small file first.

### 3. `development.log.jsonl`

This is the append-only durable event log.

It should contain only status-changing or routing-significant events.

It should not contain:

- normal chat back-and-forth
- raw browser dumps
- repeated polling output
- large copied documents

## Read Order

When a role thread starts, resumes, or returns after compaction, the intended read order is:

1. Read `development.active.json`
2. If `owner_role` does not match your role, stop
3. If `owner_role` matches your role, read only `must_read`
4. If more structure is still needed, jump by id into `development-plan.json`
5. Only if historical reasoning is necessary, inspect `development.log.jsonl`

This is the default minimum-read rule.

## Execution Flow

### Step 1. Human starts a subfunction

The human selects a subfunction in Coordex and clicks execute.

Coordex then:

- sets that subfunction to `running` in `development-plan.json`
- overwrites `development.active.json`
- appends one `start` event to `development.log.jsonl`
- opens the owner role thread

### Step 2. Owner executes

The owner role reads:

- `development.active.json`
- the files listed in `must_read`

The owner role does not need to decide:

- who should be notified next
- how to update plan pointers
- how to rewrite plan structure

The owner focuses only on:

- the current subfunction objective
- bounded execution
- bounded evidence

### Step 3. Owner submits or blocks

When work is ready for review, the owner appends a `submit` event to `development.log.jsonl`.

When work cannot continue, the owner appends a `block` event.

After that, Coordex updates:

- subfunction status in `development-plan.json`
- active state in `development.active.json`

### Step 4. Supervisor reviews

When a subfunction is in `submitted`, the supervisor reviews:

- the current subfunction
- the new evidence in `development.log.jsonl`
- any bounded manual checks needed

The supervisor then appends exactly one of:

- `accept`
- `reject`

Coordex then updates the plan state and active pointer.

### Step 5. Coordex advances

After an accepted subfunction:

- if another subfunction in the same milestone is still unfinished, Coordex points to the next one
- if the milestone has no unfinished subfunctions, Coordex marks the milestone complete
- if the project has no current active subfunction, `development.active.json` becomes empty or `none`

## Status Rules

### Subfunction statuses

Allowed values:

- `idle`
- `running`
- `blocked`
- `submitted`
- `accepted`
- `rejected`
- `archived`

Recommended meaning:

- `idle`: defined but not started
- `running`: currently being executed by the owner
- `blocked`: owner cannot proceed
- `submitted`: owner says ready for review
- `accepted`: supervisor accepted
- `rejected`: supervisor rejected and requires another pass
- `archived`: moved out of active execution

## Event Rules

### When an event should be written

Write an event only when something durable changed.

Typical events:

- `start`
- `submit`
- `accept`
- `reject`
- `block`
- `unblock`
- `archive`

### When an event should not be written

Do not write an event for:

- ordinary explanation
- non-final thought process
- repeated status polling
- duplicate confirmations with no state change

## Writer Responsibility

### Coordex writes

Coordex should write:

- `start`
- active-pointer updates
- structural plan-state updates after accepted transitions
- optional `archive`

### Worker role writes

The current owner role should write:

- `submit`
- `block`

Examples:

- `engineer`
- `art_asset_producer`
- any future custom execution role

### Supervisor writes

The supervisor should write:

- `accept`
- `reject`

The supervisor does not need to rewrite broad plan prose each time. It should only decide whether the submitted subfunction passes or fails within the current scope.

## Why roles can be simpler now

Because Coordex owns the mechanical workflow:

- roles do not need to remember large coordination schemas in every turn
- roles do not need to decide who to notify next
- roles do not need to rewrite full current-plan text
- roles do not need to carry historical context in chat memory

Roles only need to know:

- what the current subfunction is
- whether they own it
- what evidence they must provide
- whether they are submitting, blocking, accepting, or rejecting

## Relationship To Older Files

This simplified model replaces the need for heavy dependence on:

- `.coordex/current-plan.md` as the main execution source
- `.coordex/project-board.json` as the long-term execution truth
- large role-to-role natural-language coordination chains

If this model is adopted, those older files should eventually become compatibility layers or be removed from the main workflow.
