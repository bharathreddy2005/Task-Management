# Week 6 repair and verification report

Updated 14 October 2026 from the supplied project ZIP. The plan's week 1–6 feature and reliability gaps were repaired in this copy. This report supersedes the earlier audit for the modified code; it does not claim formal product approval, production deployment or week 7–8 acceptance.

## Changes

| Area | Repair |
|---|---|
| Authentication | New password hashing avoids the bundled Passlib/bcrypt failure; legacy bcrypt verification remains supported. Public registration cannot create administrators; self-update cannot change roles or teams. Added trusted administrator bootstrap and authenticated account creation. |
| Task and team permissions | Task/events/discussion access is scoped to creator, assignee, administrator or the designated team lead. Discussions no longer allow unauthorized self-joining. Team lead management is limited to the lead's team. Team channels synchronize with real team membership. |
| Files | Removed public static uploads. Uploads require conversation membership, record provenance, bound the read size and validate allowed extensions/content. Downloads require an active authenticated member through a bearer token or HttpOnly cookie. Legacy files remain available only through a permitted containing conversation. |
| Database | Added a frozen baseline migration, upgrade repairs and historical reference cleanup. Startup can migrate the selected database, with explicit one-time migration instructions for multiple instances. SQLite enforces foreign keys. Fixed migration package shadowing and escaped URL interpolation. |
| Real-time | WebSocket message sending and acknowledgements; REST fallback keeps the same idempotency key. Added reconnect/backoff, heartbeats, state catch-up, live presence and visible persisted read receipts. Membership is checked again during live events/delivery. Receipt-history refresh preserves receipts arriving during a fetch. |
| Redis | Added a reconnecting pub/sub consumer, origin IDs to prevent local echo, and local delivery of other instances' events. Presence is tracked per instance; disconnecting one instance does not clear another instance's presence. |
| Task links and cards | Every new task gets a dedicated discussion. Converted messages retain source and task links. Source chat does not automatically grant access to unrelated assignees. Added Open Chat from Task, task cards in the message stream, room-specific Planner filtering and controlled conversion suggestions. |
| Automation | Deadline-based occurrence keys prevent midnight duplicates. Delivery rechecks active rules, exemptions, blocked/finished/cancelled/rejected state and deadline changes. Task pause/resume and admin rule controls are available in the UI. Scheduler runs are coordinated through database locks. |
| Recovery | Durable transactional event outbox; publication after commit. Per-job savepoints isolate database failures. Exponential retry backoff, bounded attempts and retained failure details. Paused occurrences can resume using the same unique row. |
| Notifications | Conversation unread counts come from persisted messages/receipts. Removed duplicate message/task toast generation, and durable notification events include saved IDs. Meeting invitations and deadline reminders have distinct types. |
| Documentation | Added local setup, migration/worker configuration, permissions, API/WebSocket contract and acceptance boundaries. Added missing backend runtime/test dependencies. |

The original backend database files are included unchanged. The application migrates the one selected by `DATABASE_URL` on upgrade; back it up first. An isolated copy of the supplied `iryax_chat.db` was migrated and checked during verification.

## Verification evidence

| Check | Result |
|---|---|
| Backend regression suite | 31 checks passed together; the two subsequently added database-failure/retry-exhaustion checks also passed. Total: 33 distinct passing checks. Bundled dependency versions took precedence in the final run. |
| Authentication | New passwords and existing bcrypt passwords verify; wrong passwords fail. Privileged public registration and self-promotion are rejected. |
| Permissions/files | Outsider task/event/discussion access is rejected; team audience changes are synchronized; public/outsider attachment access and spoofed image content are rejected; cookie login/logout works for file access. |
| Task conversion | Source conversation ID and source message task link persist; dedicated discussion ID is returned; repeat conversion returns the same task. |
| Due-soon and stop rules | One occurrence across UTC midnight; a changed deadline gets a distinct occurrence; old pending occurrence is cancelled. Blocked, exempt, completed, cancelled, rejected and disabled/no-policy cases send no queued messages. |
| Scheduler recovery | Concurrent ticks and repeat/restart tick create one message. Publish failure leaves committed outbox entries without duplicating the message. Provider retries/backoff, actual database-flush rollback and bounded failure status are verified. |
| WebSocket | Actual local server tests passed for message acknowledgement/delivery, typing, persisted receipts and revocation of an already-connected member. |
| Redis | Shared Redis emulator verified delivery between separate service instances without echo and preservation of presence when only one instance disconnects. |
| Browser | Headless Chrome with two logged-in accounts passed task-to-chat navigation, WebSocket delivery, visible read receipt, forced-disconnect catch-up, pause/resume controls, and saving admin rules. No page errors were recorded. |
| Frontend | TypeScript project check passed; Vite production build passed. Vite retains a bundle-size advisory warning. |
| Clean database | Full migration chain reaches revision `20261014_1400`; Alembic detects no missing model upgrades; foreign-key check reports no violations. |
| Supplied database copy | Same 4 employees, 12 conversations, 67 messages and 4 tasks before/after upgrade. Legacy dangling notification/audit pointers were repaired without deleting historical rows. Final foreign-key check reports no violations; Alembic detects no schema drift. |

Tests report dependency deprecation notices and SQLite metadata-cycle warnings during test table teardown/schema comparison; checks pass. Those warnings are not evidence of a tested live PostgreSQL deployment.

## Practical limits

Live PostgreSQL and live Redis services were not available in this environment. PostgreSQL configuration, migrations and transaction advisory locking are implemented, but a real PostgreSQL upgrade/concurrency test is still needed on the deployment environment. Redis was tested with a compatible emulator, not a deployed service. No load test, production deployment, formal UX/API approval, AI accuracy evaluation or UAT was performed.

Conversion suggestions intentionally support a documented set of date/assignee/priority patterns and require user review. Week 7 response understanding and escalation quality and week 8 production acceptance remain separate milestones. Redis fallback supports local single-process operation; use a live Redis service for multiple API instances.
