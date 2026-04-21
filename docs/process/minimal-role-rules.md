# Minimal Role Rules

This document defines the simplified role responsibilities for the structured execution model.

The key design choice is:

- Coordex owns the workflow mechanics
- roles own only their scoped work and durable event outputs

Roles should no longer need to remember a large amount of process structure in chat memory.

## Shared Rule For All Roles

When notified, a role should:

1. read `development.active.json`
2. check whether `owner_role` matches itself
3. if not, stop
4. if yes, read only the listed `must_read` files
5. act only inside the current subfunction objective

All roles must avoid:

- widening scope
- choosing the next role on their own
- rewriting plan structure on their own
- replaying large historical context by default

## Human

The human is responsible for:

- choosing when to start a subfunction
- deciding whether to ask for a new milestone
- making product or scope decisions when needed

The human is not required to:

- manually rewrite machine state files
- manually route every internal message between roles

## Coordex

Coordex is responsible for workflow mechanics.

Coordex should:

- read `development-plan.json`
- overwrite `development.active.json`
- append workflow-controlled events such as `start`
- update status after submit, accept, reject, or block events
- point to the next executable subfunction

Coordex should not:

- invent evidence
- invent acceptance conclusions
- invent blocked reasons

## Worker Role

Worker role means the current execution owner, for example:

- `engineer`
- `art_asset_producer`
- any future project-specific execution role

The worker role is responsible for:

- reading the current active subfunction
- doing the scoped work
- appending one `submit` event when ready
- appending one `block` event if stuck

The worker role does not need to:

- decide what subfunction comes next
- decide who should be activated next
- write acceptance conclusions
- maintain broad coordination prose

## Supervisor

The supervisor is responsible for:

- plan-level ownership
- review and acceptance
- rejection with concise reason when necessary

The supervisor should:

- read the current active subfunction
- inspect bounded evidence from `development.log.jsonl`
- run any required bounded review or test
- append one `accept` or `reject` event

The supervisor does not need to:

- restate the whole project plan in chat
- re-author the execution structure every cycle
- write worker-style implementation updates

## Event Responsibility Matrix

| Action | Normal writer |
| --- | --- |
| `start` | `coordex` |
| `submit` | current worker role |
| `block` | current worker role |
| `unblock` | `coordex` or current worker role, depending on implementation |
| `accept` | `supervisor` |
| `reject` | `supervisor` |
| `archive` | `coordex` |

## Recovery Rule

After startup, resume, or compaction:

- roles should not try to reconstruct state from old chat
- roles should trust `development.active.json` first
- if deeper structure is needed, they should jump into `development-plan.json` by id
- if historical reason is needed, they should inspect only the matching events in `development.log.jsonl`

## Practical Simplification

Under this model, the role guides can become much smaller.

Roles mainly need to remember:

- your role identity
- your scope boundary
- read active file first
- act only when you are the current owner
- write the correct durable event when your responsibility changes state

Everything else should be handled by Coordex or by the structured files themselves.
