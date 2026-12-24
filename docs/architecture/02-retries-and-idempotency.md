# Retries and idempotency

## Base rule
- A publish intent is not repeated if it keeps the same combination `normalizedUrl + canonicalDate + channel + accountId + approvedRevision`.
- The key leaves the task out on purpose. Two tasks about the same content are one publication per channel: on Supabase, a unique index refuses the second one and the API answers `409`.
- An edited draft is a new revision, so it has a new key. An attempt of the previous revision keeps its own, and a retry leaves it alone: it never publishes the old text.
- A draft can only be edited while its publication is a draft, which is before anything is sent. So no channel can go out twice because its text changed.
- The demo does not compare tasks with each other. A publication created there stops at approval and never reaches the publishing step, so two of them cannot go out twice.

## What runs today
- Manual retry from the UI, for a failed or partially published task, up to 3 times (`src/lib/retry-policy.ts`).
- Only the current draft of a channel that passed the editorial gate is a target. A published attempt never goes back to the queue.
- Every retry appends an entry to `execution_events`.
- An edit is not repeated either: the same text sent twice, after a lost answer, is one revision and one event.
- A save is not repeated either. If the network drops after Redis stored a change, the client sends it again and gets a refusal. Each write carries its own id, so the app sees that the stored copy is its own and does not apply the change twice, unless another action of the same visitor was stored in between (`src/server/repositories/persistence.ts`). A command that gets no answer in five seconds is not sent again: the visitor is told that the change may not have been saved.

## Designed for the n8n execution layer, not connected
- `retryable_error`: exponential retry from n8n.
- `fatal_error`: the task is frozen until human intervention.
- Circuit breaker: an external API with sustained failures switches to a degraded state, `publish-channel` does not try to publish on it, and `notify-ops` leaves the state visible.
