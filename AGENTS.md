<!-- gitnexus:start -->
# GitNexus — Code Intelligence

This project is indexed by GitNexus as **agent-agent-vscode** (725 symbols, 1078 relationships, 28 execution flows). Use the GitNexus MCP tools to understand code, assess impact, and navigate safely.

> If any GitNexus tool warns the index is stale, run `npx gitnexus analyze` in terminal first.

## Always Do

- **MUST run impact analysis before editing any symbol.** Before modifying a function, class, or method, run `gitnexus_impact({target: "symbolName", direction: "upstream"})` and report the blast radius (direct callers, affected processes, risk level) to the user.
- **MUST run `gitnexus_detect_changes()` before committing** to verify your changes only affect expected symbols and execution flows.
- **MUST warn the user** if impact analysis returns HIGH or CRITICAL risk before proceeding with edits.
- When exploring unfamiliar code, use `gitnexus_query({query: "concept"})` to find execution flows instead of grepping. It returns process-grouped results ranked by relevance.
- When you need full context on a specific symbol — callers, callees, which execution flows it participates in — use `gitnexus_context({name: "symbolName"})`.

## When Debugging

1. `gitnexus_query({query: "<error or symptom>"})` — find execution flows related to the issue
2. `gitnexus_context({name: "<suspect function>"})` — see all callers, callees, and process participation
3. `READ gitnexus://repo/agent-agent-vscode/process/{processName}` — trace the full execution flow step by step
4. For regressions: `gitnexus_detect_changes({scope: "compare", base_ref: "main"})` — see what your branch changed

## When Refactoring

- **Renaming**: MUST use `gitnexus_rename({symbol_name: "old", new_name: "new", dry_run: true})` first. Review the preview — graph edits are safe, text_search edits need manual review. Then run with `dry_run: false`.
- **Extracting/Splitting**: MUST run `gitnexus_context({name: "target"})` to see all incoming/outgoing refs, then `gitnexus_impact({target: "target", direction: "upstream"})` to find all external callers before moving code.
- After any refactor: run `gitnexus_detect_changes({scope: "all"})` to verify only expected files changed.

## Never Do

- NEVER edit a function, class, or method without first running `gitnexus_impact` on it.
- NEVER ignore HIGH or CRITICAL risk warnings from impact analysis.
- NEVER rename symbols with find-and-replace — use `gitnexus_rename` which understands the call graph.
- NEVER commit changes without running `gitnexus_detect_changes()` to check affected scope.

## Tools Quick Reference

| Tool | When to use | Command |
|------|-------------|---------|
| `query` | Find code by concept | `gitnexus_query({query: "auth validation"})` |
| `context` | 360-degree view of one symbol | `gitnexus_context({name: "validateUser"})` |
| `impact` | Blast radius before editing | `gitnexus_impact({target: "X", direction: "upstream"})` |
| `detect_changes` | Pre-commit scope check | `gitnexus_detect_changes({scope: "staged"})` |
| `rename` | Safe multi-file rename | `gitnexus_rename({symbol_name: "old", new_name: "new", dry_run: true})` |
| `cypher` | Custom graph queries | `gitnexus_cypher({query: "MATCH ..."})` |

## Impact Risk Levels

| Depth | Meaning | Action |
|-------|---------|--------|
| d=1 | WILL BREAK — direct callers/importers | MUST update these |
| d=2 | LIKELY AFFECTED — indirect deps | Should test |
| d=3 | MAY NEED TESTING — transitive | Test if critical path |

## Resources

| Resource | Use for |
|----------|---------|
| `gitnexus://repo/agent-agent-vscode/context` | Codebase overview, check index freshness |
| `gitnexus://repo/agent-agent-vscode/clusters` | All functional areas |
| `gitnexus://repo/agent-agent-vscode/processes` | All execution flows |
| `gitnexus://repo/agent-agent-vscode/process/{name}` | Step-by-step execution trace |

## Self-Check Before Finishing

Before completing any code modification task, verify:
1. `gitnexus_impact` was run for all modified symbols
2. No HIGH/CRITICAL risk warnings were ignored
3. `gitnexus_detect_changes()` confirms changes match expected scope
4. All d=1 (WILL BREAK) dependents were updated

## Keeping the Index Fresh

After committing code changes, the GitNexus index becomes stale. Re-run analyze to update it:

```bash
npx gitnexus analyze
```

If the index previously included embeddings, preserve them by adding `--embeddings`:

```bash
npx gitnexus analyze --embeddings
```

To check whether embeddings exist, inspect `.gitnexus/meta.json` — the `stats.embeddings` field shows the count (0 means no embeddings). **Running analyze without `--embeddings` will delete any previously generated embeddings.**

> Claude Code users: A PostToolUse hook handles this automatically after `git commit` and `git merge`.

## CLI

| Task | Read this skill file |
|------|---------------------|
| Understand architecture / "How does X work?" | `.claude/skills/gitnexus/gitnexus-exploring/SKILL.md` |
| Blast radius / "What breaks if I change X?" | `.claude/skills/gitnexus/gitnexus-impact-analysis/SKILL.md` |
| Trace bugs / "Why is X failing?" | `.claude/skills/gitnexus/gitnexus-debugging/SKILL.md` |
| Rename / extract / split / refactor | `.claude/skills/gitnexus/gitnexus-refactoring/SKILL.md` |
| Tools, resources, schema reference | `.claude/skills/gitnexus/gitnexus-guide/SKILL.md` |
| Index, status, clean, wiki CLI commands | `.claude/skills/gitnexus/gitnexus-cli/SKILL.md` |

<!-- gitnexus:end -->

---

# ACP Developer Guide

## Workspace Structure

| Directory | Role |
|-----------|------|
| `backend/` | Express API server (REST + SSE), SQLite persistence |
| `mcp-server-adapter/` | Per-agent MCP server: stdio ↔ REST/SSE bridge |
| `dashboard/` | React admin UI: Vite + Tailwind + React Router |

## Startup

```bash
# 1. Install dependencies
npm install

# 2. Build all workspaces (required before dev)
npm run build

# 3. Start backend (backend/dist/ must exist — run build first)
npm run dev:backend

# 4. In separate terminals, start adapter and/or dashboard
npm run dev:adapter
npm run dev:dashboard

# 5. After any code changes, rebuild affected workspace
npm run build --workspace=backend
npm run build --workspace=mcp-server-adapter
npm run build --workspace=dashboard

# 6. Keep GitNexus index fresh (after every response: if any file was edited)
npx gitnexus analyze
```

## Developer Commands

| Command | What it does |
|---------|-------------|
| `npm run build` | Build all 3 workspaces |
| `npm run dev:backend` | `tsc --watch` + `node --watch dist/index.js` (concurrent) |
| `npm run dev:adapter` | `tsc --watch` for MCP adapter |
| `npm run dev:dashboard` | Vite dev server with `/api` proxy to backend |
| `npm run lint` | `tsc --noEmit` on all workspaces |
| `npm run test` | `node --test dist/tests/*.test.js` on each workspace |

## Backend

- API base: `http://localhost:3000/api`
- Health check: `GET /api/health`
- Database: SQLite at `data/acp.db` (created on startup)
- Auth: JWT Bearer token on all `/api/*` routes except `/api/health` and `/api/auth/*`
- `backend/dist/` is committed — `npm run build` updates it in place

## MCP Adapter

- **NOTE**: `src/index.ts` is a stub — full implementation is Phase 7+ per `STEPS.md`
- Connects via stdio to MCP client host (Claude Code, etc.)
- Requires `ACP_BACKEND_URL` env var (default: `http://localhost:3000`)
- Compiles to `mcp-server-adapter/dist/`

## Dashboard

- Dev: `http://localhost:5173` (Vite default)
- Vite proxy forwards `/api` → `http://localhost:3000` (see `vite.config.ts`)
- Production build: `tsc -b && vite build` (typecheck runs first)

## Environment Variables

See `.env.example` for all vars. Copy to `.env` for local development.

Key vars:
- `PORT=3000` — backend server port
- `DATABASE_URL=sqlite://data/acp.db` — SQLite data path
- `JWT_SECRET=...` — JWT signing secret
- `ACP_BACKEND_URL=http://localhost:3000` — adapter → backend
- `VITE_API_BASE_URL=http://localhost:3000/api` — dashboard → backend

## Implementation Status

Per `STEPS.md`:
- Phases 1–6: Scaffold, DB schema, models, middleware, utils — **DONE**
- Phase 7 (MCP Adapter core): **NOT STARTED** — `src/index.ts` is a stub
- Phase 8+ (Services, Routes): **NOT STARTED** — only skeleton files exist

Many backend files referenced in PLAN.md are TODO per STEPS.md. Check `STEPS.md` for the full implementation checklist before modifying or relying on any service/route handler.
