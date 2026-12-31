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

1. Open `/setup` and create the super admin. It asks for the `SUPER_PASSWORD` from `.env` and closes once a user exists.
   If there are only admins, one of them can take the role at `/super-admin` with the same key.
2. In Super admin, WhatsApp numbers, check that the phone is connected, then choose "Import old messages".
3. In Super admin, Users, add the people who answer messages.
4. After deploying to a public address, set `APP_URL` to it and choose "Turn on instant delivery" on each number.
   Until then the CRM asks WhatsApp for new messages every few seconds while someone has it open.

## Roles

| | Agent | Admin | Super admin |
|---|---|---|---|
| Answer chats, contacts, leads | own inboxes | yes | yes |
| Activity log | | yes | yes |
| Users, passwords, WhatsApp numbers | | | yes |

Someone who forgot their password gets a 6-digit code by email (`/forgot-password`, needs `GMAIL_USER` and
`GMAIL_APP_PASSWORD`). It works once, for 10 minutes and 5 tries. Without email, a super admin sets a new password.

## WhatsApp numbers

Each number is one Evolution instance and one document in `wa_sync`. Chats and messages carry its name in `instance`, so
the same customer on two numbers has two chats. `src/service/whatsapp/numbers.ts` lists numbers and hands out the client
for one (`clientFor`); it also adds the number from `.env` and moves data from before there were several.

- With `EVOLUTION_GLOBAL_KEY`, a super admin creates a number with a name and a QR code.
- Without it, create the instance in Evolution and copy its name and token.
- Tokens are stored encrypted. Removing a number keeps its chats readable.

## Inboxes

`/inbox` shows every chat; `/inbox/new-sales`, `/inbox/after-sales`, `/inbox/teacher-development` and `/inbox/unsorted`
show one part of it. The list is `inboxCategories` in `src/config/crm.ts`.

- A chat has one `category`. Teammates change it under "Inbox" in the contact details, and Activity records it.
- A super admin can give each WhatsApp number an inbox for its new chats, and move its unsorted chats there at once.
- Admins see every inbox. Agents see the ones a super admin picked for them in Users; "Not sorted" is one of them.
  Agents from before this existed have nothing stored in `inboxes` and see everything until someone picks.
- The server enforces this. `findConversation` guards single chats and `visibleChats` (`src/lib/inbox-access.ts`) guards
  lists and counts, so new queries on chats need one of the two.
- A chat assigned to someone who can no longer open it becomes unassigned.

## Leads

Leads are kept in the ERP, not here. `src/service/erp.ts` calls its `/api/crm/leads` routes with a shared key: set
`ERP_API_URL` and `ERP_API_KEY` here, and the same key as `CRM_API_KEY` in the ERP. The key stays on the server.

- Sources, statuses and the people in charge come from the ERP, so a new source there shows up here by itself.
- A number that is already a lead is not added twice: the ERP notes on that lead that they applied again.
- The teammate is matched to an ERP account by email, and becomes "added by" there.
- A lead added from a chat also gets the stage "New" on that chat. The stages under "Chats by stage" are the CRM's own.

## How messages travel

- **People:** `src/service/whatsapp/profiles.ts` keeps names and photos current. It takes what the server already knows from
  its contact list (twice a day), and asks WhatsApp for the remaining photos slowly, as WhatsApp restricts numbers that ask
  about many people. Photo links expire, so browsers load photos through `/api/inbox/conversations/[id]/photo`.
- **New chats:** `/inbox?new=<number>` opens the form with a number filled in; any page can link to it.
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
