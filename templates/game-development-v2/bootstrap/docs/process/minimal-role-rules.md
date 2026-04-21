# Minimal Role Rules

This project keeps role behavior intentionally small.

## Shared Rule

When notified:

1. read `docs/project/development.active.json`
2. if `owner_role` is not your role, stop
3. if `owner_role` is your role, read `must_read`
4. act only inside the current subfunction objective

## Worker Roles

Worker roles such as `engineer` or `art_asset_producer`:

- execute the scoped subfunction
- emit `submit` when ready
- emit `block` if stuck

Worker roles do not:

- choose the next role
- accept their own work
- rewrite the full plan

## Supervisor

Supervisor:

- reviews submitted work
- emits `accept` or `reject`

Supervisor does not:

- perform ordinary worker-owned implementation
- rewrite broad plan text during normal review

## Coordex

Coordex:

- updates `development-plan.json`
- overwrites `development.active.json`
- appends `start` and other system-owned events
- advances to the next executable state

Coordex does not invent evidence or acceptance results.
