# Development Event Protocol

This document defines the minimal durable event envelope for the V2 execution model.

## Protocol

- `protocol_version: "coordex-development-event.v1"`

## Required Keys

- `protocol_version`
- `task_id`
- `action`
- `evidence`
- `note`

## Allowed Actions

Worker roles:

- `submit`
- `block`

Supervisor:

- `accept`
- `reject`

## Output Rule

When a role is asked to return a durable result:

- output exactly one JSON object
- do not add prose before or after the JSON
- do not use markdown fences

## Example

```json
{
  "protocol_version": "coordex-development-event.v1",
  "task_id": "sf-bootstrap-runtime",
  "action": "submit",
  "evidence": [
    "file:src/main.ts",
    "file:package.json"
  ],
  "note": "Scoped bootstrap implementation is ready for review."
}
```
