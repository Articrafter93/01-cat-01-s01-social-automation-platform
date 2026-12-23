# Security matrix

## In the code today

| Surface | Risk | Control |
|---|---|---|
| Pages and API | Access above the role | Server-side guards on every request. The guards and the UI read the same route-to-role map, and a session without a role gets nothing |
| Demo access | Open door to real data | Off by default, closed list of accounts, and off whenever the data comes from Supabase |
| Login return address | Open redirect | Only a protected page of the app is accepted, checked when the page is shown and again when the form is sent. Anything else goes to the dashboard |
| Demo data | One visitor reading or changing another's | Random id in an `httpOnly` cookie, one copy per visitor, 24-hour expiry |
| Source URLs | SSRF / private hosts | Optional allowlist. Private, loopback and reserved addresses are blocked, however they are written. A name is not resolved, so a public name that points to a private address passes: the demo never fetches the URL |
| Approvals | Forged reviewer | The reviewer comes from the session, never from the request body |
| Approvals | A decision on a text nobody read, because it changed after the page was opened | The page sends the revision of each draft it showed, and the API refuses the decision if one is no longer the current one |
| Draft edits | Text changed after it was reviewed | Only while the publication is a draft. A new text is a new revision and clears the earlier decision about its channel |
| Social publishing | Duplication | Per-channel idempotency key |
| API errors | Internal details leaking | Unexpected errors answer with a generic message |

## Accepted limits
- The content security policy allows inline scripts, because Next.js starts each page with them. The alternative is a nonce per request. The app never renders HTML written by a visitor, and scripts can only load from its own origin.

## Required before connecting n8n and real accounts

| Surface | Risk | Control |
|---|---|---|
| Webhooks from n8n | Forgery | HMAC signature, verified at the API |
| Source fetching | Slow or hostile hosts | Timeouts, size limits and a check of the resolved address |
| AI output | Invalid JSON | Schema validation and rejection of the payload |
| Integrations | Over-privilege | Minimal scopes per environment; credentials kept out of the app and the UI |
