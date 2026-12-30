# Fajr CRM

A shared WhatsApp inbox for the team, with a record of who read, sent and changed what.

Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, MongoDB (Mongoose) and the
[Evolution API](https://doc.evolution-api.com) for WhatsApp.

```bash
pnpm install
cp .env.example .env   # then fill it in
pnpm dev               # http://localhost:3000
pnpm test              # starts its own temporary MongoDB
pnpm lint
pnpm typecheck
pnpm build
```

## First start

1. Open `/setup` and create the first admin. It asks for the `SUPER_PASSWORD` from `.env` and closes once an admin exists.
2. In Settings, check that WhatsApp is connected, then choose "Import old messages".
3. In Team, add the people who answer messages.
4. After deploying to a public address, set `APP_URL` to it and choose "Turn on instant delivery" in Settings.
   Until then the CRM asks WhatsApp for new messages every few seconds while someone has it open.

## How messages travel

- **In:** Evolution calls `/api/webhooks/evolution`, or `src/service/whatsapp/sync.ts` pulls. Both end in `ingest.ts`,
  which stores each message once.
- **Out:** the message is saved with the sender's name first, then sent. A failed one keeps its reason and can be resent.
- **Read:** `readBy` on a message holds each teammate's first read. It counts only while the tab is visible and focused.
- **Live updates:** Pusher carries ids only. Browsers fetch the content with their own login.
- **Hidden numbers:** WhatsApp may give one person two addresses (`@lid` and phone). `conversations.ts` joins them.
- Group chats are left out.

## Structure

```
src/
  app/            routes, layouts, global styles
    (app)/        CRM pages inside the sidebar shell
    (auth)/       sign in and first setup
    api/          inbox, webhook and live update routes
  components/
    ui/           shadcn/ui components
    layout/       sidebar and header
    shared/       reused across features
  config/         site name, navigation
  features/       one folder per CRM module (see leads/)
  hooks/          shared hooks
  lib/            sessions, formatting and other utilities
  model/          Mongoose models; the CRM's own start with wa- and crm-
  service/        database connection, activity log, WhatsApp
  styles/         Apple color variables
```

Conventions are in [AGENTS.md](AGENTS.md).
