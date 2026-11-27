# Week 7 — AI agent and escalation

Implemented locally on 14 October 2026 on top of the completed week 6 project. The week 6 ZIP remains unchanged and available separately. This release preserves the original project databases and uploads; the selected database upgrades through revision `20261014_1500` at startup or with `alembic upgrade head`.

## Implemented behavior

- Validated reply classification: acknowledging, providing update, completion claim and unclear. Reason and timezone-aware expected completion extraction. Offline parsing covers relative durations, today/tomorrow, weekdays, ISO dates and explicit times in IST.
- Negation and uncertainty handling. Negated/resolved blockers and future completion statements do not become positive blocker/completion claims. Prompt-like instructions are treated as untrusted reply data and routed for human review.
- Optional OpenAI adapter with strict JSON schema, bounded output, asynchronous timeout and refusal/incomplete-response checks. Configured model defaults to the pre-existing `gpt-4o-mini`; offline mode remains selected. Its schema format follows [official Structured Outputs documentation](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=chat).
- Controlled generation: every follow-up is labelled Automated Task Assistant. Provider-generated text is constrained and validated; unsafe, failed or unavailable generation falls back to a deterministic template. Provider/fallback and prompt-version metadata are audited.
- Trusted policy code applies actions. AI cannot change deadlines, reassignment or completion status. Blocker marking requires an allowed policy, supported blocker evidence, sufficient confidence and no review flag. Provider analysis failures cannot mark blocked or trigger immediate model-suggested escalation.
- Reply deduplication through a unique `(task_id, message_id)` analysis record. One employee response resolves earlier sent follow-ups for the same deadline. Additional new responses can be analyzed separately. A response is processed before new overdue follow-ups or escalations.
- Response grace and expected-completion waiting. The actual deadline remains unchanged. Completed, cancelled or exempt tasks are excluded. Blocked tasks stop new follow-ups; pending sends are cancelled when an allowed blocker action is applied.
- Staged escalation: Team Lead notification after configured unanswered follow-ups and waiting interval; Admin notification only after the separate configured delay. A reply after lead escalation suppresses admin escalation even when reply analysis is disabled. Escalation occurrences are idempotent and audited.
- Durable policy, task-event and AI audit records. Task cards show blocker reason, expected completion and escalation tier. An authorized human can clear the blocker explicitly. Activity includes the review/audit panel; acknowledging review does not mutate the task.
- AI read/review/audit endpoints scoped to administrators and the relevant team lead. Existing alternate admin audit/escalation routes were also scoped. Workspace summary returns actual permitted task counts rather than invented fallback data.
- A shared action budget bounds generation/analysis work. Rate-deferred jobs do not count as failed attempts. The existing transactional outbox and job retry protections remain in use.

## Verification

| Check | Result |
|---|---|
| Combined backend suite | 50 tests passed, including the 33 prior regressions and 17 week 7 checks. |
| Offline evaluation | All 29 supplied cases passed intent/blocker and specified reason/ETA expectations. |
| Provider adapter failures | Stubbed provider errors, timeout, invalid booleans, missing timezones and unsafe generation all take conservative, auditable fallback paths. A model cannot override a negated blocker. |
| Policy and workflow | Blocker permission, unchanged deadlines/assignees/completion, unique reply analysis, grace/ETA waiting, staged escalation delay, response suppression and review permissions verified. |
| Browser | Human review acknowledgement saves while task remains pending; correct task discussion opens; response/admin timing settings persist; no page errors. |
| Frontend | TypeScript project check and Vite production build passed. Bundle-size advisory remains. |
| Migrations | Clean and copied legacy databases reach `20261014_1500`; Alembic reports no missing model operations. Original data files are untouched. |

The offline corpus is a small reproducible regression set, not general-language accuracy certification. OpenAI requests were tested through stubs; no API key was supplied and no live paid provider call was made. Confidence values are uncalibrated outputs. Live provider evaluation, load/security hardening, real production PostgreSQL/Redis checks, deployment, monitoring and owner UAT belong to week 8 and are not claimed complete here. Existing dependency deprecation and SQLite metadata-cycle notices remain in the passing tests.

## New API/configuration

- `GET /api/ai/analyses` — scoped analysis records and review state.
- `POST /api/ai/analyses/{id}/review` — human acknowledgement with audit; no task mutation.
- `POST /api/ai/query` — read-only summary of the caller's permitted tasks.
- Policy fields `response_grace_minutes` and `admin_escalation_delay_minutes` (1–10080).
- `AI_MODEL=mock|openai`, `OPENAI_CHAT_MODEL`, `OPENAI_API_KEY`, `AI_RESPONSE_TIMEOUT_SECONDS` and `RATE_LIMIT_AI_PER_MINUTE`.
