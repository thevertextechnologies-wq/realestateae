# Vertex Estate CRM

CRM for Dubai real estate brokerages: WhatsApp inbox, leads, clients, listings, viewings, deals, tasks, team and reports.
Built with Next.js 16, Prisma 7 and PostgreSQL.

## What works, and what is still a test

| Part | State |
| --- | --- |
| Sign-in, team, leads, clients, listings, viewings, deals, tasks | Real, saved in the database |
| AI replies | Real, through OpenRouter |
| WhatsApp | **Test mode.** Nothing reaches a real phone. Use "Test: client writes" below a chat |
| AI calls | Not connected yet |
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

Never commit `.env.local`. On a host such as Vercel, add the same values as environment variables.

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
| `src/server/` | Sign-in, rules, database, AI |
| `prisma/` | Tables, migrations, seed |

## Decisions

- **WhatsApp**: every user will link their own number with a QR code (Baileys), without the Meta API. It is unofficial, and
  WhatsApp may block a number. So the AI only answers, there are no bulk messages, and we never write first without permission.
  It needs a server that is always on.
- **Privacy**: a linked phone delivers private chats too. The server must save only chats with CRM clients.
- **AI**: names, phone numbers and emails are removed before a message goes to OpenRouter, and only providers that do not
  keep the data are used. The free models are often busy and can take up to two minutes; when none answers in time, the chat is handed to a person.
  Set `OPENROUTER_MODEL` to use a paid one.
- **Calls**: ElevenLabs, without Vapi. After a missed WhatsApp call the client gets a link to talk to the AI in the browser.
- **Rules** (roles, permits, clashes) are checked in `src/server/actions.ts`. Checks in the browser are only for comfort.
