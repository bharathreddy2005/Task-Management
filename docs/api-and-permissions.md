# Application contract through week 6

## Architecture and user flows

React/Vite talks to FastAPI over same-origin REST and authenticated WebSocket routes. PostgreSQL is the configured production source of truth; SQLite supports local development. Redis pub/sub forwards events between backend instances and tracks per-instance presence with expiry. The scheduler stores task events, followups, messages, notifications and outbox events in database transactions.

```text
Sign in → employee directory / channels → direct or team conversation
Conversation → persisted messages → typing / presence / read state
Task → Open Chat → dedicated task discussion
Chat message → Convert to task → review suggested fields → create → linked task card
Task deadline → due-soon / overdue scan → authorized followup → persisted event → notification
Administrator → Profile → choose rule / reminder window / follow-up limits → Save rules
```

The conversion suggestion parser supports explicit `@username`, today/tomorrow/`YYYY-MM-DD`, `at/by HH:mm` or `am/pm`, and urgency keywords. Dates without a time suggest 5 PM IST and show a review note. Users confirm the suggested title, assignee, deadline and priority. This is deterministic extraction, not a claim of general AI response understanding.

## Permissions

| Action | Access |
|---|---|
| Public registration | Ordinary employee; no privileged role/team assignment |
| Create privileged employee, change roles or employee teams | Administrator |
| Edit own profile | Own name/email/avatar; role/team fields require administrator |
| Create/assign/convert tasks | Administrator; conversion also requires source conversation membership |
| View task/events or open discussion | Creator, assignee, administrator, or the lead of the task's team |
| Modify task | Creator/assignee or administrator; assignment/priority changes remain administrator-only |
| Pause/resume reminders | Authorized human task editor |
| Chat messages/read state/files | Current active conversation member; checked on REST and live socket events |
| Team channel audience | Team members and designated lead, synchronized on team membership changes |
| Group channel audience | Explicit member list and creator; no default grant to all employees |
| Manage team | Administrator or that team's designated lead |
| Edit/delete group channel | Administrator or its creator |
| Edit team membership | Team management API; channel member list cannot bypass the team |
| Policy writes | Administrator; validated limits and one active rule |
| AI followup/activity inspection | Administrator or scoped team lead |

Task discussions do not let unauthorized employees join themselves. Converted tasks retain `source_conversation_id`, the source message's `task_id` and a dedicated discussion identified by `Conversation.task_id`. No conversion grants an unrelated assignee access to the source chat. Dedicated task discussion membership follows creator, assignee and team lead when assignment changes.

## REST

OpenAPI is served at `/docs`. The principal routes are:

| Route | Purpose |
|---|---|
| `POST /api/auth/login`, `POST /api/auth/logout` | JWT login and attachment-session cookie lifecycle |
| `POST /api/auth/register`, `POST /api/employees` | Public employee registration / authorized account creation |
| `GET/POST /api/conversations` | List/create conversations |
| `GET/POST /api/conversations/{id}/messages` | History / send with optional idempotency key |
| `POST /api/conversations/{id}/read` | Persist receipts for received messages and clear related notification unread state |
| `POST /api/messages/{id}/read` | Read a specific message |
| `GET /api/conversations/unread-counts` | Counts derived from persisted messages and receipts |
| `POST /api/attachments/upload` | Multipart `file` and `conversation_id`; validates membership, size and supported content type |
| `GET /api/attachments/{filename}` | Authenticated member download via bearer token or HttpOnly attachment cookie |
| `GET/POST /api/tasks`, `GET/PATCH/DELETE /api/tasks/{id}` | Task operations |
| `POST /api/tasks/{id}/discussion` | Get/create an authorized dedicated task chat |
| `POST /api/tasks/preview-from-message` | Suggested fields for a member's source message |
| `POST /api/tasks/convert-from-message` | Reviewed conversion; source message ID in body; repeat conversion returns the existing linked task |
| `GET /api/tasks/{id}/events` | Authorized task history |
| `GET/POST /api/ai/policies`, `PUT /api/ai/policies/{id}` | Rule selection/configuration, including `is_active` |
| `GET /api/ai/followups`, `GET /api/ai/activity` | Scoped followup and audit inspection |
| `GET /api/notifications`, `POST /api/notifications/{id}/read` | Employee notification records |

The route names above are the implemented API contract. Conversion uses the task router rather than the example `/api/messages/{id}/convert-to-task` path in the plan.

## WebSocket

`/ws/chat/{conversation_id}?token=<jwt>` is authenticated and membership checked. `/ws/notifications?token=<jwt>` carries employee events across all views. Invalid/inactive login closes with 4001; missing/revoked conversation access closes with 4003. Transient closes reconnect with capped exponential backoff and reload history, rooms, tasks, notifications and presence.

```json
{"event":"message.send","request_id":"client-uuid","data":{"content":"Hello","idempotency_key":"client-uuid"}}
```

Sending returns `message.ack` with the persisted message and the same `request_id`, or `message.error`. The same idempotency key is retained if the frontend falls back to REST after a lost acknowledgement. Messaging has a per-employee WebSocket rate limit in addition to the REST limiter.

Server events include `message.new`, `message.updated`, `message.read`, `typing.start`, `typing.stop`, `presence.update`, `task.created`, `task.updated`, `notification.new`, `connection.ready` and `connection.resync`. A read event carries either `message_id` or `message_ids`, plus `employee_id` and `read_at`. Message history includes `read_by` and `task_id`. Automated messages carry `is_ai_message=true` and are shown as Task Assistant.

## Acceptance boundaries

This contract and the implemented screens are reviewable artifacts, not fabricated approval records. Formal UX/API approval and production UAT must be supplied by the project owner. Week 7 implementation and local evaluation are documented in `week-7-changes.md`. Live provider evaluation and week 8 deployment/load testing remain separate acceptance checks.

## Week 7 additions

`GET /api/ai/analyses` returns scoped reply analyses, `POST /api/ai/analyses/{id}/review` records acknowledgement without changing a task, and `POST /api/ai/query` returns actual permitted task counts. Response grace and delayed admin escalation are configured through `response_grace_minutes` and `admin_escalation_delay_minutes`. Reply analysis runs before overdue/escalation decisions. Answered follow-ups do not count toward the unanswered escalation threshold. See the week 7 report for provider, fallback and human-review controls.
