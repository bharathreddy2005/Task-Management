# Iryax TMS — completed through week 7

This package contains the repaired week 1–6 implementation plus the week 7 AI reply analysis, controlled follow-ups, staged escalation and review/audit UI. See `docs/week-7-changes.md` for week 7 behavior and verification, `docs/week-6-changes.md` for the prior repair, and `docs/api-and-permissions.md` for the application contract. Week 8 deployment/UAT is a separate milestone.

## Run locally

Use Python 3.12 and a Node version supported by the supplied Vite/TypeScript dependencies.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `.env` before starting. The example selects PostgreSQL; supply your database URL and a strong `SECRET_KEY`. For local SQLite development use `DATABASE_URL=sqlite+aiosqlite:///iryax_chat.db`. Existing bcrypt passwords continue to work. New accounts use PBKDF2-SHA256.

Back up an existing database before upgrading. From `backend`:

```powershell
python -m alembic upgrade head
python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Automatic migrations are enabled by default for a simple local launch. For multiple production API instances, run migrations once as a deployment step, then set `AUTO_MIGRATE=false` before starting them. The original databases included in this package are preserved; migrations run on the selected `DATABASE_URL` rather than on both files automatically.

For a new database, create the first administrator from the trusted local terminal after migrating:

```powershell
python bootstrap_admin.py --username admin --name "Workspace Admin" --email admin@example.com
```

The command prompts for a password. Public registration can create ordinary employees only. Administrators create privileged employees through authenticated `POST /api/employees`. Demo seeding is off by default; use `SEED_DEMO_DATA=true` only for a disposable demo database.

Start the frontend in another terminal:

```powershell
cd frontend
npm ci
npm run dev
```

Open the HTTPS address printed by Vite. The development proxy defaults to `http://127.0.0.1:8000`; set `API_PROXY_TARGET` to use a different backend. Same-origin API/WebSocket routing is required for the attachment cookie to work with image previews and downloads. Set `SECURE_COOKIES=true` behind HTTPS in deployment. Log in again after upgrading to establish the attachment cookie.

## Automation

Administrators edit follow-up rules under **Profile → Task follow-up rules**. Only one rule can be active. Disabling reminders disables due-soon and overdue sends, including queued jobs. Task cards on **Tasks / Planner** have **Open Chat**, **Pause reminders** and **Resume reminders** actions. Completing, cancelling, blocking or rejecting a task also stops its pending sends.

The scheduler can run inside FastAPI or as a separate process:

```powershell
# Set SCHEDULER_ENABLED=false on API instances when using the separate worker.
python worker.py
```

Redis must be available for event delivery across multiple instances. With Redis disabled/unavailable, the app falls back to one-process delivery; use one API process in that mode. PostgreSQL scheduler runs share an advisory transaction lock; local SQLite runs serialize writers. Pending events and messages are committed together. The outbox publishes after commit and retries on the next tick. Events may replay after a publisher crash; message IDs, notification IDs and receipt sets are used for deduplication, and reconnect reloads persisted state.

`FOLLOWUP_MAX_ATTEMPTS` defaults to 5. Delivery failures use exponential backoff from 60 seconds up to an hour. Exhausted jobs retain `failed` status, attempt count and last error in `/api/ai/followups` for administrator review. The worker does not silently retry exhausted jobs forever.

## Week 7 AI and escalation

Offline mode remains the default (`AI_MODEL=mock`). It classifies replies, extracts reasons and expected completion times in IST, recognizes negated blockers, and flags completion claims/uncertain text for human review. A confidence score is a rule/model output, not a calibrated accuracy guarantee.

Administrators and Team Leads use **Activity → Task Assistant review and audit** to inspect analyses, acknowledge review and open the relevant task discussion. **Mark reviewed** records acknowledgement only. It never completes a task or changes a deadline. An authorized person can clear a reported blocker from a task card.

**Profile → Task follow-up rules** now includes response grace time and the delay between Team Lead and Admin escalation. An employee response is analyzed before overdue/escalation decisions. A valid expected completion time pauses follow-ups without moving the actual deadline. Admin escalation is delayed and stops if an employee replies after lead escalation. Disabled rules and completed/cancelled/exempt tasks stop automated actions.

For optional OpenAI mode, set `AI_MODEL=openai`, `OPENAI_CHAT_MODEL` and `OPENAI_API_KEY` in the server environment. Never put the key in frontend code. Provider output is schema validated; timeouts, refusal/incomplete responses and invalid results fall back to offline behavior with audit metadata. Analysis fallback requires human review and cannot mark a task blocked. No live provider call was made during verification.

Run the reproducible offline evaluation from `backend`:

```powershell
python evaluate_ai.py
```

The included corpus has 29 cases and is intentionally an offline regression check, not a live OpenAI benchmark. AI actions share the configured `RATE_LIMIT_AI_PER_MINUTE` budget across generation and analysis; excess jobs wait without exhausting their retry attempts.

## Tests and build

```powershell
cd backend
pip install -r requirements-dev.txt
python -m pytest tests -q

cd ../frontend
npm run build
```

Tests use a separate temporary database. The packaged `.db` files are never selected by the test fixtures. Production PostgreSQL/Redis deployment, load tests, AI evaluation and UAT remain environment-specific checks; see the verification document for what was actually tested here.
