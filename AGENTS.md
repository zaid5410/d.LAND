<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# d.LAND house rules

- Before starting a ticket, check GitHub for an open or merged pull request, or a remote branch, for that ticket number. If one exists, stop and tell the owner instead of building it again.
- Read `ARCHITECTURE.md` and the ticket in `TICKETS.md` before writing code. Build one ticket per branch and pull request.
- Every ticket goes through the review loop in `TICKETS.md`: after building, run the `ticket-reviewer` agent (Sonnet) on the branch, post its findings on the pull request, and fix or answer each one until the verdict is Clean.
- Never review your own work in place of the reviewer, and never merge without a Clean verdict and the owner's go-ahead.
