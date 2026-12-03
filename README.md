# Autonomous Meeting Intelligence & Action Tracker

A React + Redux Toolkit and Node/Express application that turns meeting recordings and live calls into summaries, decisions and evidence-linked action items, then creates Jira Cloud issues after human approval.

> **Architecture:** React + Redux Toolkit → Express API (file upload + Nylas notetaker, GridFS storage, in-process jobs) → OpenAI transcription/LLM → MongoDB → Jira REST API → Jira sync → dashboard. External services need credentials and local services must be running. No third-party API key is bundled.

## Implemented modules

- **Authentication & workspace:** register/login, bcrypt password hashing, JWT in HTTP-only cookie, authenticated APIs, per-user data filters.
- **Meeting upload:** upload an audio or video recording. The file is streamed into MongoDB GridFS and queued for processing. No external storage account is needed.
- **Live notetaker (Nylas):** dispatch a Nylas Notetaker bot to a Zoom, Google Meet or Microsoft Teams meeting link, immediately or at a scheduled time. When the meeting ends the speaker-labelled transcript is delivered by webhook (with a polling fallback for localhost) and analysed automatically.
- **Processing jobs:** an in-process queue in the API runs one meeting at a time. Jobs still queued or running when the API stops are resumed on the next start. No Redis or separate worker is needed.
- **Transcription:** OpenAI audio transcription endpoint with timestamped segments. Video files are accepted, but transcription provider compatibility depends on media/container/size; convert unsupported video audio tracks to a supported audio file if the provider rejects it.
- **Speaker identification:** because speech-to-text yields no speaker names, an LLM step infers them from self-introductions, direct address and the flow of the conversation, accepting only names that appear in the meeting and leaving uncertain lines as `Unknown`.
- **AI analysis:** strict structured JSON schema for summary, decisions, action items, owners, deadlines, priority, timestamps, source-line IDs, speaker counts and approximate meeting-level sentiment/engagement. Every action item is verified against a real transcript line before it is kept. Without `OPENAI_API_KEY`, a conservative heuristic fallback is used for transcript-only input.
- **Evidence-linked workspace:** transcript lines, timestamps, decision summary, action timeline, review state and source evidence.
- **Action review:** edit, approve, reject and filter action items before ticket creation.
- **Jira:** server-side API token, connection validation, project lookup, create approved issue, preserve issue key/URL and sync status/assignee/priority on demand.
- **Dashboard & analytics:** recent meetings, processing states, review queue counts, Jira issue counts, speaker participation counts and task completion counts.
- **Reliability/security foundations:** backend-only secrets, Helmet, rate limiting on auth, HMAC-verified Nylas webhooks, resumable jobs, processing failure state with manual retry and per-user resource queries.

## Architecture

```text
React + React Router + Redux Toolkit
  ├─ authSlice: session and workspace user
  ├─ meetingSlice: meeting list, current meeting, processing status
  ├─ transcriptSlice: transcript lines/current evidence selection
  ├─ actionItemsSlice: review/edit/approve/reject state
  ├─ jiraSlice: connection, issues, sync state
  └─ uiSlice: selected evidence/action
          │ Axios + HTTP-only cookie
          ▼
Node.js + Express API ── MongoDB/Mongoose (+ GridFS media)
          │
          ├─ Upload (Multer → GridFS) ─┐
          ├─ Nylas notetaker + webhook ─┤→ in-process job queue
          │                             │   ├─ OpenAI speech-to-text
          │                             │   ├─ LLM speaker identification
          │                             │   └─ LLM structured extraction
          ├─ action review APIs
          ├─ Jira REST API → issue key/status mapping
          └─ Jira sync API → MongoDB → dashboard
```

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) and [`docs/API.md`](docs/API.md) for module mapping and endpoints.

## Prerequisites

- Node.js 20+ and npm
- MongoDB running locally or a MongoDB URI (also stores uploaded media in GridFS)
- OpenAI API key for LLM extraction and audio transcription (optional for the transcript-only heuristic demo)
- Jira Cloud site, account email and Jira API token for Jira integration
- Optional: a Nylas account and API key for the live-meeting notetaker

## Run locally (Windows PowerShell)

### 1. Configure the backend

```powershell
cd server
npm install
Copy-Item .env.example .env
```

Edit `server/.env`:

```dotenv
PORT=5000
CLIENT_ORIGIN=http://localhost:5173
MONGODB_URI=mongodb://127.0.0.1:27017/meeting_intelligence
JWT_SECRET=replace-with-a-long-random-secret
MAX_UPLOAD_MB=25

OPENAI_API_KEY=your_openai_api_key
OPENAI_MODEL=gpt-4o-mini
OPENAI_TRANSCRIPTION_MODEL=whisper-1

JIRA_BASE_URL=https://your-domain.atlassian.net
JIRA_EMAIL=your-atlassian-email
JIRA_API_TOKEN=your-jira-api-token
JIRA_DEFAULT_PROJECT_KEY=YOURPROJECT

# Optional: live-meeting notetaker
NYLAS_API_KEY=your-nylas-api-key
NYLAS_API_URI=https://api.us.nylas.com
NYLAS_WEBHOOK_SECRET=your-nylas-webhook-secret
NYLAS_NOTETAKER_NAME=Meeting Intelligence Notetaker
NYLAS_POLL_SECONDS=120
```

Start MongoDB, then start the API in terminal 1. Background processing runs inside the API process:

```powershell
npm run dev
```

### 2. Start the frontend

In terminal 2, from the project root:

```powershell
cd client
npm install
npm run dev
```

Open `http://localhost:5173`. Register a local account, upload a recording (or send a notetaker to a live meeting), review the evidence-linked tasks, approve an item, and create a Jira issue.

Optional frontend API override: copy `client/.env.example` to `client/.env` and set `VITE_API_URL=http://localhost:5000/api`.

## Uploading a meeting

1. Open **Upload meeting**.
2. Give the meeting a title and choose an audio or video file (up to `MAX_UPLOAD_MB`, default 25 MB).
3. Click **Upload & analyze**. The meeting is queued, transcribed and analysed in the background; the page updates as the status moves from `queued` → `processing` → `completed`.

## Live notetaker (Nylas) setup

The live-meeting feature is optional and only active when `NYLAS_API_KEY` is set.

1. Create a Nylas account and copy your **API key** into `NYLAS_API_KEY`. Use `https://api.eu.nylas.com` for `NYLAS_API_URI` if your Nylas region is the EU.
2. To receive results via webhook (recommended when the server is publicly reachable), create a Nylas webhook for the `notetaker.*` events pointing at `https://<your-host>/api/webhooks/nylas`, and put its signing secret in `NYLAS_WEBHOOK_SECRET`.
3. On localhost (where webhooks cannot reach the server), leave `NYLAS_POLL_SECONDS` set; the server polls Nylas for results instead.
4. In the app, open **Upload meeting → Send a notetaker to a live meeting**, paste a Zoom/Meet/Teams link and (optionally) a join time. Admit the bot when it asks to join. When the meeting ends, its transcript is analysed like any uploaded meeting.

## Jira setup

1. Create a Jira Cloud API token from Atlassian account security settings.
2. Set `JIRA_BASE_URL`, `JIRA_EMAIL`, and `JIRA_API_TOKEN` in **server/.env only**.
3. Restart the API, sign in, open **Settings**, and validate the connection with your project key.
4. Approve an action item in **Action review**, choose a project key and click **Create Jira issue**.
5. Use **Sync statuses** to fetch current status, assignee and priority.

Jira permissions, required custom fields, issue type names and available priority values vary by project. Jira API errors are returned in the UI; adjust the mapping in `server/src/controllers/jiraController.js` if your Jira configuration requires different fields.

## API overview

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`
- `POST /api/meetings/upload`, `GET /api/meetings`, `GET /api/meetings/:id`, `POST /api/meetings/:id/retry`
- `POST /api/meetings/nylas`, `POST /api/meetings/:id/nylas/sync`, `POST /api/meetings/:id/nylas/stop`
- `POST /api/webhooks/nylas` (Nylas event callback; GET for the challenge handshake)
- `GET /api/action-items`, `PATCH /api/action-items/:id`, `POST /api/action-items/:id/approve`, `POST /api/action-items/:id/reject`
- `GET /api/jira/status`, `POST /api/jira/connect`, `POST /api/jira/action-items/:id`, `GET /api/jira/issues`, `POST /api/jira/sync`
- `GET /api/analytics/overview`, `GET /api/health`

## Current boundaries

- Jira API-token authentication is used for a single configured Jira integration, not a full Atlassian OAuth consent flow.
- Status synchronization is on demand (**Sync statuses**); there is no push-based Jira webhook.
- Media transcription requires a working OpenAI API key and provider-supported media (the OpenAI transcription API accepts files up to 25 MB). Transcription is not run offline.
- Live-meeting results depend on the Nylas service; on localhost they arrive via polling rather than webhooks.
- Jobs run in the API process one at a time. Running several API instances would need a shared queue to avoid processing the same meeting twice.
- Sentiment and engagement are approximate model-generated indicators, not validated psychological assessments.
- This is a development scaffold, not a production deployment. Before public deployment add HTTPS, CSRF protections appropriate to the chosen cookie strategy, workspace roles/invitations, secure file storage/retention policies, tests, monitoring, and a managed secret store.
