# Documentation Guidelines

## `DESIGN.md`

The shared frontend design system document. Record interface design standards
and shared component specifications here so pages and components use consistent
visual styles and interaction patterns.

## `LESSON.md`

Record problems encountered and lessons learned. Each entry must include:

- Date and time
- Title
- Scope
- Problem description
- Root cause
- Fix
- Preventive measures

## `docs/architecture/adr/*.md`

Record technical architecture decisions as Markdown files in this directory.
Each decision record must include:

- Date and time
- Title
- Scope
- Decision outcome
- Reasons
- Rejected alternatives

## `docs/reference/*.md`

Store reference documentation as Markdown files in this directory, including
API documentation and permission definitions.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
