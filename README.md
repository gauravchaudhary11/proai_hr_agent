# PeoplePilot AI

HR teams spend hours checking who has not finished onboarding, documents, reviews or training, and then writing reminders. PeoplePilot checks the records itself, explains each issue, drafts a reminder and waits for HR to approve it. The approved reminder appears in the app and is sent by email.

This is the version for one company. The assessment demo is a separate project in `../proactive-hr-agent`.

## Run it on your computer

You need Node.js 20.19 or later and MongoDB running locally.

```bash
cd server
npm install
cp .env.example .env      # fill in JWT_SECRET, GEMINI_API_KEY and DEMO_PASSWORD
npm run seed              # loads synthetic demo data, including two old reminders (local demo database only)
npm run dev               # http://localhost:5080
```

In a second terminal: `cd client`, `npm install`, `npm run dev`, then open http://localhost:5175.

Demo users: `meera@hragent.example` (HR), `rohan@hragent.example` (employee) and `vikram@hragent.example` (employee who manages a team). The password is `DEMO_PASSWORD` in `server/.env`. Demo addresses never receive email.

Tests: `npm test` in `server`. They use separate databases, a fake Gemini client and a fake Brevo, so nothing is sent.

## Put it online

You create the accounts. Keys go only into the Render and GitHub settings, never into the code.

1. **MongoDB Atlas:** create a cluster and a database user. Copy the connection string and use `peoplepilot` as the database name: `mongodb+srv://USER:PASSWORD@HOST/peoplepilot?...`. Special characters in the password must be encoded, for example `@` becomes `%40`. In Network Access, add your own IP address too, because step 6 runs on your computer.
2. **Brevo:** verify a sender and create an API key. Use an address on the company's own domain and authenticate that domain. Brevo replaces free addresses such as gmail.com with its own sender address.
3. **GitHub:** push this folder as its own private repository. `.env` is ignored by git.
4. **Render:** choose New, Blueprint, and select the repository. `render.yaml` sets everything up. Render asks for `MONGODB_URI`, `GEMINI_API_KEY`, `BREVO_API_KEY` and `EMAIL_FROM`.
5. **Allow Render's addresses:** copy the outbound IP ranges from the service page in Render. Add them in Atlas (Network Access) and in Brevo (Security, Authorised IPs). Brevo can block unknown addresses.
6. **First HR user:** run this on your computer. It prints a private link where the person chooses a password.

   ```bash
   cd server
   MONGODB_URI="<Atlas connection string>" APP_URL="https://<your-app>.onrender.com" npm run create-admin -- "Full Name" name@company.com
   ```

7. **Daily scan:** in GitHub, open Settings, Secrets and variables, Actions. Add `APP_URL` and `CRON_SECRET` (copy it from the Render environment page). Then run "Daily scan" once from the Actions tab.

### Why it is built this way on Render's free plan

| Free plan limit | What the app does |
|---|---|
| SMTP ports 25, 465 and 587 are blocked | Email uses Brevo's HTTPS API |
| The server sleeps after 15 minutes without visitors, so its own timer can miss 9:00 | GitHub Actions wakes it and calls `POST /api/cron/scan` with a secret |
| Waking up takes about a minute | The first visitor waits. A paid plan removes this |
| Files on disk are lost at every restart | Everything is stored in MongoDB |

Source: https://render.com/docs/free

### Before using real employee data

- **Turn on billing for the Gemini API.** Google's terms for unpaid use allow it to use the content to improve its products and say not to submit personal information. This app sends first name, task title, status and deadline. Check the current terms: https://ai.google.dev/gemini-api/terms
- Get the company's approval, and tell employees what is stored and why.
- Turn on database backups. Check that your Atlas plan includes them.

## Accounts

- There is no public registration. HR adds a person, who receives a link to choose a password.
- Links work once. Invites last 7 days, password resets 1 hour. Only a hash of the link is stored.
- If an invite cannot be emailed, HR sees the link and can pass it on.
- Changing a password or deactivating a person ends all their sign-ins at once.
- If the only HR user is locked out, run `create-admin` again with the same email.

## Project structure

```
server/
  src/
    index.js          connects MongoDB, starts the scheduler and the server
    app.js            Express app: which route file handles which URL
    config.js         environment variables
    constants.js      roles, detection rules, assumptions
    routes/           URL + validation -> controller (one file per resource)
    controllers/      reads the request, calls a model or service, sends the response
    services/         the main logic: detection, scan, Gemini, approval, accounts, email, CSV, scheduler
    models/           one Mongoose schema per file
    middleware/       auth, validation, rate limits, upload, errors
    prompts/          the instructions given to Gemini
    utils/            dates, AppError, checkDraft
    scripts/          first HR user, seed data, Gemini check
  test/               automated tests
render.yaml           hosting setup
.github/workflows/    daily scan
client/
  src/
    pages/            Login, SetPassword, Dashboard, CommandCenter, Tasks, Employees, History, Notifications, Account
    components/       recommendation card, result cards, plan preview, activity timeline, shared UI
    lib/              API calls, hooks, formatting
```

Example request: `POST /api/recommendations/:id/approve` -> `recommendationRoutes.js` -> `recommendationController.js` -> `recommendationService.js` -> `Recommendation.js` and `Notification.js`.

## How it works

```
Seed data or CSV -> MongoDB tasks
                       |
  Run AI Scan / node-cron
                       |
  1. Detect    detectionService.js        fixed rules, no AI: issue, priority, days overdue
  2. Dedupe    scanService.js             skip tasks with an open or recent recommendation
  3. Write     geminiService.js           Gemini returns JSON: reason, action, reminder
  4. Check     geminiService, checkDraft  Zod checks structure, checkDraft() checks name, deadline and timing
                       |
  5. Decide    HR reviews, edits, approves or dismisses
  6. Act       recommendationService.js   creates the notification and email, updates status, writes history
                       |
             Employee reads it, HR sees "Read"
```

**Rules decide what is true. Gemini decides how to say it. HR decides what happens.**

### AI Command Center

HR types an instruction, for example "show overdue tasks in Sales".

```
Command -> geminiService.js    Gemini picks a function from a fixed list (function calling)
        -> commandFunctions.js Zod checks the arguments, then the function reads MongoDB
        -> commandService.js   shows the records, or a preview of the changes (status "waiting")
        -> HR confirms         commandActions.js checks every record again, then makes the change
```

| Function | What it does |
|---|---|
| `get_employee_details` | Read everything stored about one employee: profile, tasks, reminders, replies, team |
| `get_meeting_brief` | List what to discuss with one employee. Gemini only suggests questions |
| `get_insights` | Compare departments and kinds of work, and count read and answered reminders |
| `find_tasks`, `find_deadline_conflicts`, `get_action_plan` | Read records |
| `prepare_employee_reminders`, `prepare_manager_reminders`, `prepare_escalations`, `prepare_reschedule` | Prepare a preview. They change nothing |
| `ask_user`, `not_supported` | Unclear or unsupported commands |

- The function that makes the change is never offered to Gemini. Only the Confirm button reaches it.
- A plan runs once, because `waiting` to `executing` is an atomic update. A preview expires after 30 minutes.
- Only onboarding and training tasks can move. High priority tasks keep their deadline.
- Deadlines clash when one person has two or more open tasks due within 7 days of each other in the next 14 days. An overdue task counts as due today.
- Meeting brief: the points come from the database, and the questions are labelled as AI. A question about private life, or with a number that is not in the records, is not shown. If Gemini is not available, the card shows standard questions and says so. The text of a reply is never sent to Gemini.
- Escalation: an overdue task whose last reminder got no reply for 3 days can go to the manager. The dashboard shows how many are ready. Nothing is sent until HR confirms, and a reply that arrives after the preview stops it. The manager's message does not say whether the employee opened the reminder.
- Every number in the insights is counted by the server. A task completed after a reminder does not prove that the reminder was the reason, and the card says so.
- Employee details come only from the database. Gemini does not receive the email address or the text of a reply.
- Manager reminders need a manager on the employee's record. Set it on the Employees page.
- The activity timeline shows events that the server sends while it works. It does not show the model's reasoning.
- If Gemini is not available, the suggested commands, "Show complete details of <name>", "Prepare me for a meeting with <name>" and the buttons on the insights card still run. The timeline says that Gemini was not used.

### Detection rules (`server/src/constants.js`)

| Task type | Becomes an issue |
|---|---|
| Onboarding, document | 3 days before the deadline, or overdue |
| Performance review | 14 days before the deadline, or overdue |
| Training | Overdue |

Priority is high at 7 or more days overdue, medium if overdue or due within 2 days, otherwise low.

### How duplicates are prevented

1. A unique index (`openKey`) allows one open recommendation per task.
2. After approval the task is left alone for 3 days, after dismissal for 7 days. If it is still open later, the next reminder is marked as a follow-up.
3. Approval is an atomic `pending` to `approved` update, so a double click cannot send twice.
4. A unique index allows one notification per recommendation.

### Safety

- The Gemini key stays on the server. Only first name and task details are sent to Gemini.
- Gemini has no access to the database and cannot change any record. In the Command Center it can only choose a function from a fixed list.
- Drafts with the wrong name, deadline or timing, a placeholder or a link are not used.
- If Gemini fails, issues still appear with a clear message and no invented text. The next scan retries.
- An employee can reply to a reminder with "I have done this" or "I need help". HR confirms or answers, and only HR can complete the task. While a reply waits for HR, the agent prepares no new reminder for that task.
- If the deadline passes while a card waits, the old AI draft cannot be sent. The next scan writes a new one.
- A task that was completed or rescheduled cannot receive a reminder, even from an open screen.
- If the server stops in the middle of an approval, the next scan creates the missing notification and email.
- Ten wrong passwords lock one email for 15 minutes.
- HR and employee access is checked on the server for every request.

## API

All routes start with `/api`. HR only unless noted.

| Method and path | Purpose |
|---|---|
| `POST /auth/login`, `GET /auth/me` | Sign in, current user (everyone) |
| `POST /auth/forgot-password`, `/set-password`, `/change-password` | Passwords (everyone) |
| `POST /cron/scan` | Scheduled scan, needs `CRON_SECRET` |
| `GET /employees`, `POST /employees`, `PATCH /employees/:id`, `POST /employees/:id/invite` | Employees and invites |
| `POST /scan` | Run a scan |
| `GET /dashboard` | Totals, last scan, time estimate |
| `GET /recommendations`, `GET /recommendations/handled` | Action cards, past decisions |
| `PATCH /recommendations/:id` | Save an edited reminder |
| `POST /recommendations/:id/approve`, `/dismiss` | HR decision |
| `POST /recommendations/:id/email` | Send a failed email again |
| `GET /tasks`, `POST /tasks`, `PATCH /tasks/:id` | List, add, change status or deadline |
| `POST /tasks/import` | CSV upload, up to 500 rows and 1 MB |
| `GET /commands`, `POST /commands` | Recent commands, run a command (progress is streamed) |
| `POST /commands/:id/confirm`, `/cancel` | Run or drop a prepared plan |
| `GET /replies`, `POST /replies/:id/confirm`, `/answer` | Employee replies and HR's answer |
| `POST /notifications/:id/reply` | Reply to an own reminder (everyone) |
| `GET /history` | Activity log |
| `GET /notifications`, `POST /notifications/:id/read` | Own notifications (everyone) |

CSV columns: `employee_code, employee_name, department, task_title, task_type, due_date, status`, and optionally `employee_email`. Uploading the same task again updates it.

## Time saved estimate

3 minutes per issue found and 5 minutes per reminder sent. **These are assumptions, not measurements.** A pilot should replace them with HR's own timings. Better success measures: days a task stays overdue, share of tasks finished within 3 days of a reminder, and share of drafts approved without edits.

## Limitations

- Built for one company. Every HR user sees all employees.
- "Email sent" means Brevo accepted the email. The app does not track delivery or bounces.
- If Brevo does not answer in time, the email is marked as failed although it may have been sent. Sending it again can then create a second copy.
- Employees cannot mark a task as done. HR updates the status.
- Tasks come from the form or CSV. There is no live HRMS connection.
- The scan lock works inside one server process, so run one server. Unique database indexes still prevent duplicate reminders.
- One scan writes at most 20 drafts. The next scan writes the rest.
- The fact check covers name, deadline, overdue status, placeholders and links. HR still has to read the wording.
- "3 days before" uses calendar days and ignores weekends and holidays.
