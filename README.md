# Vertex Estate CRM

CRM for Dubai real estate brokerages: WhatsApp inbox, leads, clients, listings, viewings, deals, tasks, team and reports.
Built with Next.js 16, Prisma 7 and PostgreSQL.

## What works, and what is still a test

| Part | State |
| --- | --- |
| Sign-in, team, leads, clients, listings, viewings, deals, tasks | Real, saved in the database |
| AI agent: answers, saves leads, asks for viewings, calls a person | Real, through free OpenRouter models |
| AI voice: hears and sends voice messages | Real, through free ElevenLabs voices |
| AI log: every step of every answer | Real, kept for 90 days |
| WhatsApp | Real: each user links their own phone with a QR code. Needs the WhatsApp server (below). Without a phone there is a test mode |
| Missed WhatsApp calls | Real: the AI sends a voice message |
| AI follow-ups: pipelines of messages, voice messages and tasks | Real. By itself only while the WhatsApp server runs |
| AI memory: what it learned about a client, per chat | Real, kept in the database |
| Team chat, boards (like Trello) and tickets | Real |
| AI that talks live in WhatsApp calls (English) | Real: picks up when the agent does not, and calls clients. Needs the WhatsApp server, the ElevenLabs key and "Live calls" in Settings. New: try it with your own second number first |
| Attendance with the place, offices and branches | Real: people check in on their phone, within the circle around an office |
| Listing photos | Not connected yet |

## Start

```bash
npm install
cp .env.example .env.local   # fill in the values
npm run db:deploy            # creates the tables
npm run db:seed              # creates the company and its owner
npm run dev                  # http://localhost:3000
```

Sign in with the `SEED_OWNER_EMAIL` and `SEED_OWNER_PASSWORD` from `.env.local`. The seed never changes an account that
already exists. New team members get a first password from the owner and must change it when they sign in.

Never commit `.env.local`.

## Vercel

Add these under Settings, Environment Variables. The values are in your own `.env.local`.

| Name | Needed |
| --- | --- |
| `DATABASE_URL` | Yes, the pooled address |
| `OPENROUTER_API_KEY` | Yes, for the AI |
| `ELEVENLABS_API_KEY` | Yes, for voice messages |
| `ELEVENLABS_TEXT` | `off` keeps the ElevenLabs credits for voice. Otherwise its agent writes the answer when the free models are busy: seconds instead of minutes, about 60 credits each |
| `OPENROUTER_MODEL` | Only to use another model |
| `GROQ_API_KEY` | Recommended: a free, fast AI service that is asked first. OpenRouter's free models allow 50 requests a day and are often busy |

`DIRECT_URL` and the `SEED_` values are only for your computer: run `npm run db:deploy` there after an update with new tables.
Actions may run for 200 seconds, because free models are slow. Do not add `WHATSAPP_SECRET` to Vercel.

## WhatsApp server

Vercel cannot keep a phone connected, so this runs on a computer that is always on. It uses the same database as the CRM and
accepts no connections from outside.

```bash
npm run whatsapp
```

On Windows, double-click `start-whatsapp.cmd` instead: it also starts again after a problem.

It needs `DATABASE_URL`, `WHATSAPP_SECRET`, `OPENROUTER_API_KEY` and `ELEVENLABS_API_KEY` in `.env.local`. Then each user opens
Settings in the CRM, presses "Link my phone", chooses which chats come in, and scans the code in WhatsApp under Linked devices. Only one server can run at a
time. When it is off, nothing arrives and nothing is sent; what clients wrote meanwhile comes in when it starts again.

This also holds for the CRM on Vercel: the QR code always comes from this server, so it only shows while the server runs. What
happened is in `whatsapp-server.log`, without names, numbers or messages.

So that nobody has to start it:

- **On the office computer**: double-click `autostart-whatsapp.cmd` once. It then starts with Windows. The computer must stay on.
- **In the cloud**: Railway, Render or a VPS can run the `Dockerfile` from this repository day and night, without a port. Set the
  four values above there; `WHATSAPP_SECRET` must be the same everywhere. Vercel cannot do this: its functions end after a while.

A second server waits until the first one stops, so moving from one to the other needs no care.

It asks the database for work every 2 seconds, so a free Neon database does not get to sleep. Check its monthly hours before
you leave the server on day and night.

## AI follow-ups

Under "AI follow-ups" each pipeline has a start (new lead, client went quiet, after a viewing, by hand), steps with waiting times,
sending hours and its own instructions for the AI. Managers make pipelines for the team, agents for themselves. New ones are off.

Instructions (system prompts) can be changed at any time in three places: the company's under AI assistant, each person's under
Settings, and each pipeline's own. They add to the fixed safety rules in `src/server/agent.ts` and cannot switch them off.

A follow-up needs the client's permission, stops when the client answers, and never starts again for someone who wrote "stop".
One number sends at most 20 a day, at least 3 minutes apart (`src/lib/pipeline.ts`, `src/server/follow-up.ts`).

## Tests

The API tests **empty the database they run on**, so they only accept a local one:

```bash
TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/crm_test npm test
```

## Structure

| Path | What it is |
| --- | --- |
| `src/app/(portal)/` | One small route file per screen |
| `src/app/api/` | API routes; every change goes through `actions/[name]` |
| `src/features/` | The screens |
| `src/components/` | App shell, UI kit, section colours (`sections.ts`), app tour (`tour.tsx`) |
| `src/lib/config.ts` | Roles, who may open what, labels |
| `src/lib/store.ts` | Browser side: loads the state and calls the API |
| `src/server/` | Sign-in, rules, database |
| `src/server/agent.ts` | The AI agent: its rules and tools |
| `src/server/ai.ts`, `voice.ts` | OpenRouter and ElevenLabs |
| `src/server/answer.ts` | What happens after a message, voice message or missed call |
| `src/server/workspace.ts` | Team chat, boards and tickets |
| `src/server/attendance.ts` | Offices, check-in and check-out |
| `src/server/follow-up.ts` | Runs the pipelines |
| `src/server/ai-log.ts` | The AI log |
| `whatsapp/server.ts`, `src/server/whatsapp/` | The WhatsApp server |
| `prisma/` | Tables, migrations, seed |

## Decisions

- **WhatsApp**: every user links their own number with a QR code (Baileys), without the Meta API. It is unofficial, and
  WhatsApp may block a number. So the AI only answers, there are no bulk messages, and we never write first without permission.
- **Privacy**: a linked phone delivers private chats too. When linking, the user chooses: only chats with CRM clients (from anyone
  else only the number and name are kept, for "New numbers"), or all chats, for a business number. Then everyone from the last 90
  days becomes a client with up to 50 old messages, and in old chats the AI only suggests. Groups are always ignored.
- **Chats belong to one user**: nobody else can read them, not even the owner or a manager. That also covers calls, voice messages and
  the AI log. Only after someone is deactivated can the owner read their client chats.
- **Every number has its own chats**: the inbox shows only the number that is linked now. After unlinking it is empty; clients, leads
  and calls stay. Linking the same number again brings its chats back, and nothing ever goes out from another number.
- **Attendance**: the place is saved only when someone checks in or out, never in between. Away from every office a reason is needed,
  and managers see the distance. Only managers see the team. A phone can be made to lie about its place, so this is no proof.
- **Inside the company**: only the people in a team chat can read it. Tickets are for the writer, the worker and managers.
  Boards and tasks are for the whole team, so no private client details belong there.
- **Security**: the login of a linked phone is encrypted (AES-256-GCM) with `WHATSAPP_SECRET`, which is not in the database.
  Messages themselves are stored as text. The browser may only talk to the CRM itself, and no other site can embed it.
- **AI**: names, phone numbers and emails are removed before a message goes to OpenRouter, Groq or ElevenLabs, and on OpenRouter only providers that do not
  keep the data are used. Voice messages go to ElevenLabs as they are. The agent only knows published listings and the facts
  under AI assistant. It cannot send a price that is in no source, save a budget the client did not name, or book a viewing:
  it makes a task for the agent. Free models are often busy; when nothing
  answers, the chat goes to a person until the client writes again.
- **Live calls** use `baileys-voip` for the sound and an ElevenLabs agent that hears, thinks and speaks. They are off until a user turns
  them on. The AI picks up only for CRM clients in chats where it answers by itself, says that it is an AI and that the talk is
  written down, and speaks English. By itself it calls only from 9:00 to 18:00, and only clients who agreed or wrote first.
  The talk is saved in the CRM and deleted at ElevenLabs. Every minute costs ElevenLabs credits, and the free plan has few.
  When a live call is not possible, the AI answers a missed call with a voice message.
- **Messages do not mention the AI**, but it never claims to be a human: a client who asks gets an answer from the agent.
- **Languages**: 14 languages that are common in Dubai. Urdu and Pashto are hard to tell apart from others by sound, so the
  language in the client's profile helps.
- **Rules** (roles, permits, clashes) are checked in `src/server/actions.ts`. Checks in the browser are only for comfort.
