# Server (Backend) Guide — har file kya karti hai

Ye guide `server/` folder ki har file ko simple bhasha mein samjhati hai: file kya karti hai, kab chalti hai, aur kis file se judi hai.

---

## 1. Poori picture ek nazar mein

Server ek **Node.js + Express** API hai. Ye 4 cheezon se baat karta hai:

| Kisse | Kis liye |
|---|---|
| **MongoDB** | users, meetings, tasks, Jira links save karna; audio files bhi (GridFS mein) |
| **Groq (OpenAI-compatible API)** | audio → text (Whisper), aur text → summary/tasks (LLM) |
| **Jira Cloud** | ticket banana, assignee dhoondhna, status sync karna |
| **React client** | browser se aane wali saari requests |

### Ek meeting upload hone par kya hota hai

```
Browser: file upload
  │
  ▼
routes/meetingRoutes.js ── multer + storage/gridfs.js ──► file MongoDB (GridFS) mein save
  │
  ▼
controllers/meetingController.js ── Meeting record banata hai (status: "queued")
  │                                  └─ turant browser ko jawab (202)
  ▼
queues/meetingQueue.js ── background mein, ek waqt mein ek meeting
  │
  ▼
jobs/processMeeting.js
  ├─ services/transcription/transcribe.js   audio → text lines (speaker "Unknown")
  ├─ services/ai/identifySpeakers.js        har line kisne boli (andaaza)
  ├─ services/ai/analyzeMeeting.js          summary, decisions, tasks (owner ke saath)
  └─ Meeting + ActionItem MongoDB mein save (status: "completed")
  │
  ▼
User Action review mein task approve karta hai
  │
  ▼
controllers/jiraController.js ── services/jira/client.js ──► Jira ticket
```

### Folder structure

```
server/
├─ package.json          kaun se packages chahiye + start commands
├─ package-lock.json     un packages ke exact versions (lock)
├─ .env                  secrets aur settings (git mein nahi jaata)
└─ src/
   ├─ app.js             server ka entry point
   ├─ config/            database connection
   ├─ middleware/        login check
   ├─ routes/            URL → kaunsa function
   ├─ controllers/       har request ka asli kaam
   ├─ models/            MongoDB ke tables (collections) ka structure
   ├─ queues/            background processing ki line
   ├─ jobs/              ek meeting ko process karne ka poora kaam
   ├─ services/          bahar ki services se baat (AI, Jira, storage)
   └─ utils/             chhote helper functions
```

**Layers ka simple rule:** `routes` sirf batate hain *kaunsa URL kahan jaye*. `controllers` *kaam* karte hain. `models` *data ka shape* batate hain. `services` *bahar ki duniya* (AI, Jira, files) se baat karte hain.

---

## 2. Setup files

### `package.json`
Project ka "pehchaan patra".

- **`"type": "module"`** — code `import/export` syntax use karta hai (`require` nahi).
- **Scripts:**
  - `npm run dev` → `node --watch src/app.js` — file save karte hi server apne aap restart hota hai.
  - `npm start` → `node src/app.js` — normal start (production).
- **Dependencies** — neeche wali table dekho.

### `package-lock.json` — insaani bhasha mein

`package.json` kehta hai *"mujhe express version 4.21 ya usse naya (4.x) chahiye"*. `package-lock.json` likh deta hai *"is project mein exactly express **4.22.3** install hua tha"* — aur saath mein un sab packages ke bhi exact versions jinpe express khud depend karta hai.

**Kyun zaroori hai:** aaj aap `npm install` karo ya 6 mahine baad koi dost kare, dono ke computer par **bilkul same versions** aayenge. Isse "mere computer par chal raha tha" wali problem nahi aati.

**Kuch tathya:**
- Ye file **khud se edit nahi karte**. `npm install` / `npm uninstall` ise apne aap update karta hai.
- Isme **153 packages** hain — humne sirf 12 maange, baaki 141 un 12 ki zaroorat (dependencies ki dependencies) hain.
- `lockfileVersion: 3` — naye npm (v7+) ka format.
- Har package ke saath `integrity` (ek hash) hota hai, taaki download hua package badla hua na ho.
- Ise **git mein commit karna chahiye**.

**Humare 12 packages — maanga hua version vs. lock mein asli version:**

| Package | package.json | Lock mein | Kaam |
|---|---|---|---|
| `express` | ^4.21.0 | 4.22.3 | Web server / API banane ka framework |
| `mongoose` | ^8.7.0 | 8.24.6 | MongoDB se baat karna, models banana, GridFS bhi isi se |
| `openai` | ^4.67.3 | 4.104.0 | Groq se baat (Groq OpenAI jaisa API deta hai) — transcription + LLM |
| `multer` | ^1.4.5-lts.1 | 1.4.5-lts.1 | File upload (multipart form) handle karna |
| `jsonwebtoken` | ^9.0.2 | 9.0.3 | Login token (JWT) banana aur check karna |
| `bcryptjs` | ^2.4.3 | 2.4.3 | Password ko hash karna (asli password kabhi save nahi hota) |
| `cookie-parser` | ^1.4.7 | 1.4.7 | Browser cookie se login token padhna |
| `cors` | ^2.8.5 | 2.8.6 | Sirf allowed website (React app) ko API call karne dena |
| `helmet` | ^8.0.0 | 8.3.0 | Security headers lagana |
| `express-rate-limit` | ^7.4.1 | 7.5.1 | Login par bahut zyada tries rokna (brute-force se bachav) |
| `morgan` | ^1.10.0 | 1.12.1 | Har request terminal mein log karna (`GET /api/meetings 200`) |
| `dotenv` | ^16.4.5 | 16.6.1 | `.env` file ki values `process.env` mein daalna |

> `^4.21.0` ka matlab: "4.21.0 ya usse naya, lekin 5.0 se pehle". Isliye lock mein 4.22.3 aaya.

### `.env` (secret file — git mein nahi jaati)

| Variable | Matlab |
|---|---|
| `PORT` | Server kis port par chale (default 5000) |
| `CLIENT_ORIGIN` | React app ka address (CORS ke liye) |
| `MONGODB_URI` | MongoDB ka address |
| `JWT_SECRET` | Login token sign karne ki secret key |
| `OPENAI_API_KEY` | Groq ki API key |
| `OPENAI_BASE_URL` | `https://api.groq.com/...` — OpenAI ki jagah Groq use karne ke liye |
| `OPENAI_MODEL` | Analysis wala LLM (abhi `openai/gpt-oss-120b`) |
| `OPENAI_TRANSCRIPTION_MODEL` | Audio → text model (abhi `whisper-large-v3-turbo`) |
| `JIRA_BASE_URL` | Aapki Jira site, jaise `https://xyz.atlassian.net` |
| `JIRA_EMAIL` / `JIRA_API_TOKEN` | Jira login (sab users isi ek account se kaam karte hain) |
| `JIRA_DEFAULT_PROJECT_KEY` | Default Jira project (jaise `KAN`) |
| `MAX_UPLOAD_MB` | Upload limit (25 MB — Groq free tier ki transcription limit) |

---

## 3. Entry point aur config

### `src/app.js` — server ka "main gate"
Server yahin se start hota hai. Upar se neeche:

1. **`dotenv/config`** — `.env` load.
2. **Security & basics:**
   - `helmet` — security headers.
   - `cors` — sirf `CLIENT_ORIGIN` (ya development mein koi bhi `localhost` port) ko allow, `credentials: true` taaki cookie aa sake.
   - `express.json` — JSON body padhna (max 2 MB).
   - `cookieParser` — cookie padhna.
   - `morgan` — request logs.
3. **Routes jodna:**
   - `/api/auth` → login/register (15 minute mein max 100 requests — rate limit)
   - `/api/health` → bas `{ ok: true }` — server zinda hai ya nahi check karne ke liye
   - `/api/meetings`, `/api/action-items`, `/api/jira`
   - `/api/analytics/overview` → sidha analytics controller (login zaroori)
4. **Error handler** — koi bhi error aaye to `{ error: "..." }` JSON bhejta hai. Multer (upload) error ho to 400, warna 500.
5. **Start:** pehle MongoDB connect → phir adhoori meetings dobara queue mein (`resumePendingMeetings`) → phir port par sunna shuru.

### `src/config/db.js`
Sirf MongoDB se connect karta hai. `MONGODB_URI` na ho to server start hi nahi hota (error deta hai).

### `src/middleware/auth.js` — "darbaan"
Har protected request se pehle chalta hai:
1. Token dhoondhta hai — pehle cookie (`token`) mein, phir `Authorization: Bearer ...` header mein.
2. Token na ho → **401 "Sign in to continue."**
3. Token galat/expire → **401 "Session expired."**
4. Sahi ho → `req.user` mein user ki id/email daal deta hai, aur request aage jaati hai.

Isi `req.user.id` se har controller sirf **usi user ka data** dikhata hai.

---

## 4. Routes — URL ka naksha

Routes sirf batate hain ki kaunsa URL kaunse controller function par jaye.

### `routes/authRoutes.js` → `/api/auth`
| Method + URL | Function | Login chahiye? |
|---|---|---|
| `POST /register` | naya account | Nahi |
| `POST /login` | login | Nahi |
| `GET /me` | main kaun hoon | Haan |
| `POST /logout` | logout | Haan |

### `routes/meetingRoutes.js` → `/api/meetings`
Isme **upload ki setting** bhi hai:
- `multer` ko `gridfsStorage()` diya hai — file seedha MongoDB mein jaati hai.
- Size limit: `MAX_UPLOAD_MB` (default 25 MB).
- Sirf `audio/*` ya `video/*` files allowed — baaki par error "Only audio/video files are accepted."

| Method + URL | Function |
|---|---|
| `POST /upload` | file upload + meeting banana |
| `GET /` | meri meetings ki list |
| `GET /:id` | ek meeting + uske tasks |
| `POST /:id/retry` | failed meeting dobara process karna (UI mein button abhi nahi hai) |

### `routes/actionRoutes.js` → `/api/action-items`
| Method + URL | Function |
|---|---|
| `GET /` | tasks ki list (filter: `?state=pending`, `?meetingId=...`) |
| `PATCH /:id` | task edit (title, owner, deadline, priority...) |
| `POST /:id/approve` | approve |
| `POST /:id/reject` | reject |

### `routes/jiraRoutes.js` → `/api/jira`
| Method + URL | Function |
|---|---|
| `GET /status` | Jira connected hai? kaunsa project? |
| `POST /connect` | project key check karke save (Settings page) |
| `GET /issues` | bane hue Jira tickets ki list |
| `POST /sync` | Jira se latest status/assignee laana |
| `POST /action-items/:id` | ek task ka Jira ticket banana |

Saare routes par login (`auth`) zaroori hai.

---

## 5. Controllers — asli kaam

### `controllers/authController.js`
- **`register`** — email + password (kam se kam 8 characters) check; same email pehle se ho to 409 error; password ko **bcrypt (12 rounds)** se hash karke save; har user ko ek random `workspaceId`.
- **`login`** — email se user dhoondh kar password hash se match; galat ho to "Invalid email or password." (ye nahi batata ki email galat hai ya password — security ke liye).
- **`issue` (andar ka helper)** — 7 din ka JWT token banata hai aur **HTTP-only cookie** mein rakhta hai (JavaScript ise padh nahi sakti — XSS se bachav). Production mein `secure` cookie (sirf HTTPS).
- **`me`** — token se user ki id/email lauta deta hai.
- **`logout`** — cookie mita deta hai.

### `controllers/meetingController.js`
- **`upload`** — file aa chuki hoti hai (multer ne GridFS mein daal di). Ye:
  1. `Meeting` record banata hai — title, `sourceType` (audio/video), file ki id (`storageKey`), size, status `queued`.
  2. Meeting ko queue mein daalta hai.
  3. **Turant** 202 jawab deta hai — processing ka intezaar nahi karta.
- **`listMeetings`** — user ki latest 100 meetings (`storageKey` chhupa kar).
- **`getMeeting`** — ek meeting + uske saare tasks.
- **`retryMeeting`** — status wapas `queued` karke dobara queue mein.

### `controllers/actionController.js`
- **`listActions`** — user ke tasks (max 500), meeting ka title saath mein (`populate`).
- **`updateAction`** — sirf allowed fields badalne deta hai: title, description, owner, deadline, priority, reviewState. Priority/state galat ho to 400.
- **`approveAction` / `rejectAction`** — sirf `reviewState` badalte hain.

Har query mein `userId: req.user.id` hai — koi doosre ka task nahi badal sakta.

### `controllers/jiraController.js`
- **`status`** — user ka saved Jira project, warna `.env` wala default.
- **`connect`** (Settings → "Validate & save"):
  1. Project key ko uppercase karta hai.
  2. Jira se poochta hai ki ye project hai ya nahi. Na ho → "Jira project XYZ was not found or is not accessible."
  3. Ho to **us user ke liye** save (har user ka apna project).
- **`findAssignee`** (andar ka helper) — task ke owner ko Jira user se milata hai:
  - Sirf us project ke **assignable**, **active**, asli (atlassian) users mein dhoondhta hai.
  - Pehle **poora naam** match; nahi to **first name** — lekin sirf tab jab ek hi user match ho.
  - Kuch na mile, ya do log same naam ke hon → `null` → ticket **Unassigned**.
- **`createIssue`** (Action review → "Create Jira issue"):
  1. Task approved hona chahiye, aur pehle se ticket nahi bana hona chahiye (warna 409).
  2. Project: request se → user ka saved → `.env` default.
  3. Description banata hai: task detail, Owner, Deadline, Priority, Meeting naam, timestamp, aur transcript ki **evidence line**.
  4. Assignee dhoondhta hai (upar wala helper). Deadline `YYYY-MM-DD` format mein ho to Jira due date bhi set.
  5. Jira mein ticket banata hai, `JiraIssue` record banata hai, aur task mein ticket key/link/status/assignee save karta hai.
- **`sync`** — user ke har ticket ka latest status, assignee, priority Jira se laata hai aur DB update karta hai. Jira board page khulte hi ye apne aap chalta hai.
- **`listIssues`** — saare tickets, task ke title ke saath.

### `controllers/analyticsController.js`
Analytics page aur Dashboard ke liye ek hi call (`/api/analytics/overview`):
- **`stats`** — kul meetings, pending tasks, approved tasks, Jira tickets, aur completed tickets (status mein "done/closed/resolved").
- **`meetings`** — latest 10 meetings (Dashboard ki "Recent meetings").
- **`byMeeting`** — har meeting + uske tasks + har task ka Jira ticket (Analytics ka "Tasks by meeting" aur dropdown).

---

## 6. Models — database ka structure

MongoDB mein har model ek **collection** (table jaisa) hai.

### `models/User.js` → `users`
`name`, `email` (unique, lowercase), `passwordHash` (asli password nahi), `workspaceId`.

### `models/Meeting.js` → `meetings`
| Field | Matlab |
|---|---|
| `userId` | kiski meeting |
| `title` | naam |
| `sourceType` | `audio` / `video` (`transcript` purane data ke liye) |
| `originalName`, `mimeType`, `fileSize` | upload hui file ki jaankari |
| `storageKey` | GridFS mein file ki id |
| `transcript` | poora text |
| `transcriptLines` | line-wise: `id`, `speaker`, `text`, `timestamp`, `startSeconds` |
| `summary`, `decisions` | AI ka nikala hua |
| `speakers` | har speaker ke words |
| `processingStatus` | `uploaded` → `queued` → `processing` → `completed` / `failed` |
| `processingError` | fail hone ki wajah |
| `analytics` | mood (sentiment) aur engagement — mota andaaza |

### `models/ActionItem.js` → `actionitems`
Ek task. `meetingId`, `title`, `description`, `owner`, `deadline`, `priority` (Low/Medium/High/Highest), `timestamp` + `sourceLineId` + `sourceText` (transcript ki kaunsi line se nikla — **evidence**), `reviewState` (pending/approved/rejected), aur Jira ke fields: `jiraIssueKey`, `jiraUrl`, `jiraStatus`, `jiraAssignee`.

### `models/JiraIssue.js` → `jiraissues`
Task ↔ Jira ticket ka link. Ek task ka sirf ek ticket (`actionItemId` unique). `issueKey` (KAN-13), `url`, `status`, `assignee`, `priority`, `lastSyncedAt`.

### `models/JiraIntegration.js` → `jiraintegrations`
Har user ki Jira setting (har user ka ek record): `baseUrl`, `defaultProjectKey`, `connected`, `lastSyncAt`.

> Audio files in collections mein nahi, balki GridFS ke `media.files` + `media.chunks` collections mein hoti hain (dekho `services/storage/gridfs.js`).

---

## 7. Background processing

### `queues/meetingQueue.js` — "line mein lagao"
- **`enqueueMeeting(id)`** — meeting ko ek line (promise chain) mein jodta hai. **Ek waqt mein sirf ek** meeting process hoti hai, taaki Groq ki rate limit na toote. Kaam ho jaaye to "Meeting processed", fail ho to "Meeting job failed" log.
- **`resumePendingMeetings()`** — server start par chalta hai. Jo meetings `queued` ya `processing` mein atki thi (server beech mein band hua tha), unhe dobara line mein lagata hai.

Ye line memory mein hai — na Redis chahiye, na alag worker. (Sirf ek server instance ke liye theek hai.)

### `jobs/processMeeting.js` — ek meeting ka poora kaam
1. Status → `processing`.
2. **Text banana:**
   - File hai (`storageKey`) → `transcribeMedia` se audio → lines. Saari lines "Unknown" hon → `identifySpeakers` se naam lagao.
   - (Purane data ke liye: pehle se `transcriptLines` ya likha hua transcript ho to wahi use.)
3. **`analyzeMeeting`** se summary, decisions, speakers, analytics, tasks.
4. Meeting save, status → `completed`.
5. Is meeting ke **purane tasks delete**, naye tasks `pending` state mein insert (retry par duplicate nahi bante).
6. Kahin bhi error → status `failed` + `processingError` mein wajah.

---

## 8. Services — bahar ki duniya se baat

### `services/storage/gridfs.js` — files MongoDB mein
GridFS badi files ko chhote tukdon (chunks) mein MongoDB mein rakhta hai. Bucket ka naam `media`. Koi alag storage account / card nahi chahiye.
- **`gridfsStorage()`** — multer ke liye "storage engine". Upload hoti file ko seedha GridFS mein stream karta hai aur `file.key` (file id) + `file.size` deta hai. Upload beech mein fail ho to adhoori file delete (`_removeFile`).
- **`getFileBuffer(id)`** — poori file memory mein padhna (transcription ke liye).
- **`deleteFile(id)`** — file delete.

### `services/transcription/transcribe.js` — audio → text
1. GridFS se file padhta hai.
2. Groq Whisper ko bhejta hai (`verbose_json` + segment timestamps). File ka naam isliye bhejte hain taaki extension se format pata chale (.wav, .mp3...).
3. Har segment ko ek line banata hai: `line_1`, `line_2`... `speaker: "Unknown"` (Whisper naam nahi batata), `timestamp` (00:00:08 jaisa), `startSeconds`.

### `services/ai/identifySpeakers.js` — kaun bola?
- Saari lines LLM ko deta hai; LLM intro ("This is Aayushi", "Rahul here"), naam lekar poocha gaya sawaal/jawab, aur baatcheet ki baari se har line ka speaker guess karta hai.
- `temperature: 0` aur **strict JSON schema** — jawab hamesha `{ lines: [{id, speaker}] }` format mein.
- **Suraksha:** sirf wahi naam maana jaata hai jo transcript mein bola gaya ho; pakka na ho to "Unknown". Ye step fail ho jaye to lines waise hi laut jaati hain — meeting ruki nahi.

### `services/ai/analyzeMeeting.js` — meeting se kaam ki baatein
- **AI mode** (key ho to): LLM ko transcript + lines bhejta hai, strict JSON schema ke saath. Wapas aata hai: `summary`, `decisions[]`, `actionItems[]` (title, description, owner, deadline, priority, timestamp, sourceLineId, sourceText), `speakers[]`, `analytics`.
  - Prompt ke niyam: koi naam/date/quote mat banao; owner wo jiska naam liya gaya ya jisne vaada kiya (agar speaker pata ho); "I/we" + Unknown speaker → owner khali.
  - **Verification:** har task ki `sourceLineId`/`sourceText` asli transcript line se milai jaati hai. Na mile → task hata diya (AI ka "jhooth" bahar).
- **Fallback mode** (key na ho): simple word matching — "will / need to / finish / fix..." wali lines task, "decided / agreed" wali lines decision; "by Friday" jaisi deadline regex se.
- **`speakerStats`** — har speaker ke kul words ginta hai.

### `services/jira/client.js` — Jira se baat
- **`jiraConfig()`** — `.env` se Jira URL + email + token; na ho to error. Login ke liye `Basic` auth header (email:token base64).
- **`jiraRequest(path, options)`** — Jira REST API ko call; error ho to "Jira API 404: ..." jaisa error, warna JSON.

---

## 9. Utils

### `utils/transcript.js`
- **`parseTranscript(text)`** — likhe hue transcript (`[00:01:05] Rahul: I will...`) ko lines mein todta hai: timestamp, speaker, text alag. (Ab mostly purane/fallback raste mein use hota hai.)
- **`formatTime(seconds)`** — `65` → `"00:01:05"`.

---

## 10. Jaldi dhoondho — "ye kaam kahan hota hai?"

| Kaam | File |
|---|---|
| Upload limit / allowed file type badalna | `routes/meetingRoutes.js` |
| Files kahan save hoti hain | `services/storage/gridfs.js` |
| AI ko kya bola jaata hai (task/owner ke niyam) | `services/ai/analyzeMeeting.js` |
| Speaker naam kaise guess hote hain | `services/ai/identifySpeakers.js` |
| Kisko Jira mein assign karna hai | `controllers/jiraController.js` → `findAssignee` |
| Jira ticket ka description | `controllers/jiraController.js` → `createIssue` |
| Analytics / Dashboard ka data | `controllers/analyticsController.js` |
| Login token kitne din chalega | `controllers/authController.js` (7 din) |
| Ek waqt mein kitni meetings process hon | `queues/meetingQueue.js` |
