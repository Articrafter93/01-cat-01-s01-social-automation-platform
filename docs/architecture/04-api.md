# API contract

JSON over HTTPS. Every route needs a session, and the role is checked on the server. A higher role can do what a lower one can: editor, approver, admin.

| Method and path | Minimum role | Body | Success |
|---|---|---|---|
| `GET /api/publications` | editor | none | `200`, list with drafts, approvals and attempts |
| `POST /api/publications` | editor | `sourceUrl`, `sourceType`, `brand`, `locale`, `tone`, `useAiImage`, `requestedChannels`, optional `editorialNotes` | `201`, the new task |
| `GET /api/publications/{id}` | editor | none | `200`, task with source, drafts, approvals, attempts and events |
| `PATCH /api/publications/{id}/drafts/{channel}` | editor | `headline`, `body`, `revision` | `200`, the draft. Only while the publication is a draft, and only if the draft is still at that `revision`. A new text raises the revision, clears the decision about that channel and is recorded as an event, without the text. The same text again changes nothing. With Supabase, `501` |
| `POST /api/publications/{id}/request-approval` | editor | optional `note` | `200`, the task |
| `POST /api/publications/{id}/approve` | approver | optional `note` (a blank one is ignored), `channel`, `revisions` | `200`, the task. Without `channel`, it approves what is still waiting: a channel approved before keeps its reviewer. With `revisions`, such as `{ "linkedin": 2 }`, the demo refuses it if one of those drafts is no longer at that revision |
| `POST /api/publications/{id}/reject` | approver | optional `note` (a blank one is ignored), `channel`, `revisions` | `200`, the task. `revisions` works as in the approval |
| `POST /api/publications/{id}/retry` | approver | none | `200`, the task |
| `GET /api/executions` | approver | none | `200`, every event, newest first |
| `GET /api/settings/integrations` | admin | none | `200`, simulated connections |
| `GET /api/settings/prompts` | admin | none | `200`, content templates |
| `PATCH /api/settings/prompts/{id}` | admin | `status`, `template`, `locale`, `version`, all optional | `200`, the template. A new text raises the version. In the demo, any change is recorded as an event, without the text. With `version`, the text is refused if the template is no longer at that one |

Success is `{ "data": ... }`. An error is `{ "error": "message", "details": ... }`, with `details` only in a `422`.

| Status | Meaning |
|---|---|
| `400` | The body is not valid JSON, or the source address is not allowed |
| `401` | No session, or the demo session was not found |
| `403` | The role is not enough |
| `404` | It does not exist in this visitor's copy |
| `409` | The status does not allow the action, the channel has no review waiting, the draft or the template changed in the meantime, there is nothing to retry, the demo limit was reached, or too many changes overlapped |
| `422` | A field is missing or out of range; `details.fieldErrors` says which |
| `429` | Too many requests from the same network |
| `500` | Unexpected. The caller gets a generic message and the error goes to error tracking |
| `501` | Editing a draft with Supabase connected, which this version does not do yet |

The field rules live in `src/lib/schemas.ts`. `tests/api/route-authorization.test.ts` calls the real handlers for each route and role, and checks these shapes.
