# Fajr CRM

Next.js (App Router), TypeScript, Tailwind CSS and shadcn/ui with an Apple system color theme.

```bash
pnpm install
pnpm dev        # http://localhost:3000
pnpm lint
pnpm typecheck
pnpm build
```

## Structure

```
src/
  app/            routes, layouts, global styles
    (app)/        CRM pages inside the sidebar shell
  components/
    ui/           shadcn/ui components
    layout/       sidebar and header
    shared/       reused across features
  config/         site name, navigation
  features/       one folder per CRM module (see leads/)
  hooks/          shared hooks
  lib/            utilities
  styles/         Apple color variables
```

Conventions are in [AGENTS.md](AGENTS.md).
