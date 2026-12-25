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
| WhatsApp | **Test mode.** Nothing reaches a real phone. Use "Test: client writes" and "Test: missed call" below a chat |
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
| `OPENROUTER_MODEL` | Only to use another model |

`DIRECT_URL` and the `SEED_` values are only for your computer: run `npm run db:deploy` there after an update with new tables.
Actions may run for 200 seconds, because free models are slow. The WhatsApp connection itself will need its own server that is always on.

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
| `src/server/ai-log.ts` | The AI log |
| `prisma/` | Tables, migrations, seed |

## Decisions

- **WhatsApp**: every user will link their own number with a QR code (Baileys), without the Meta API. It is unofficial, and
  WhatsApp may block a number. So the AI only answers, there are no bulk messages, and we never write first without permission.
  It needs a server that is always on.
- **Privacy**: a linked phone delivers private chats too. The server must save only chats with CRM clients.
- **AI**: names, phone numbers and emails are removed before a message goes to OpenRouter, and only providers that do not
  keep the data are used. Voice messages go to ElevenLabs as they are. The agent only knows published listings and the facts
  under AI assistant. It cannot send a price that is in no source, save a budget the client did not name, or book a viewing:
  it makes a task for the agent. Free models are slow (20 seconds to 2 minutes) and allow few messages a day; when none
  answers, the chat goes to a person.
- **Calls stay in WhatsApp**: without the Meta API nobody but a person can pick up a WhatsApp call. So after a missed call the
  AI sends a voice message, listens to the client's voice message and answers with its voice.
- **Languages**: 14 languages that are common in Dubai. Urdu and Pashto are hard to tell apart from others by sound, so the
  language in the client's profile helps.
- **Rules** (roles, permits, clashes) are checked in `src/server/actions.ts`. Checks in the browser are only for comfort.
