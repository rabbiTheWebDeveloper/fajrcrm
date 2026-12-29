<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Project conventions

- `src/app`: routes only. Pages stay thin and compose feature components.
- `src/features/<name>`: one folder per CRM module (`types.ts`, `queries.ts`, `components/`; add `actions.ts` for mutations). Copy `leads` as the pattern. Features do not import from each other.
- `src/components/ui`: shadcn/ui, added with `pnpm dlx shadcn@latest add <name>`. `layout` is the app shell, `shared` is reused across features.
- `src/config`: site name and navigation.
- Colors: use tokens such as `bg-card` and `text-muted-foreground`, never raw hex. Tokens map to Apple system colors in `src/app/globals.css`.
- Server Components by default; add `"use client"` only for interactivity. Wrap uncached data in `<Suspense>`.
- Before UI work, pick a skill with `npx ui-skills start` (for example `npx ui-skills get emilkowalski/apple-design`).
