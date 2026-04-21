# Development Event Protocol

Use this exact JSON shape for durable role outputs in the V2 workflow.

## Protocol Name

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

When asked to reply in protocol form:

- output exactly one JSON object
- do not use markdown fences
- do not add prose before or after the JSON

## Example

```json
{
  "protocol_version": "coordex-development-event.v1",
  "task_id": "sf-001",
  "action": "submit",
  "evidence": [
    "file:src/main.ts",
    "command:npm run build"
  ],
  "note": "Scoped implementation is ready for supervisor review."
}
```
