<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## RepoPilot — Agent Engineering & Architecture Rules

### Core Stack

- **Framework:** Next.js (App Router, read `node_modules/next/dist/docs/` for current async `cookies()`, `headers()`, and route conventions), TypeScript (`strict: true`), Tailwind CSS, shadcn/ui.
- **Database & Auth:** Supabase (`@supabase/ssr`), PostgreSQL with `pgvector` and Row-Level Security (RLS).
- **AI Orchestration:** Vercel AI SDK (`ai`, `@ai-sdk/google`, `@ai-sdk/openai`), `@langchain/langgraph`, `zod` for all structured outputs.
- **MCP Server:** Standalone TypeScript server in `mcp-server/` using `@modelcontextprotocol/sdk` and `zod`.
- **Observability:** Langfuse (`langfuse`) for trace/latency logging + Postgres `query_cache` table.

### Folder Boundaries

- `src/types/index.ts` — Single source of truth for all shared domain, RAG, LangGraph, and MCP types.
- `src/lib/supabase/` — `client.ts` (browser) and `server.ts` (SSR async cookies). Never expose `SUPABASE_SERVICE_ROLE_KEY` in client components.
- `src/lib/rag/` — GitHub Octokit ingestion, line-numbered code chunking, embeddings, and Hybrid Search RPC wrappers.
- `src/lib/agents/` — LangGraph.js state machines, nodes, and Zod schemas.
- `mcp-server/` — Standalone TypeScript MCP server exposing GitHub PR/Issue tools.
- `evals/` — 50-case golden dataset JSON and automated evaluation runner script.

### Mandatory Coding & Verification Rules

1. Always check `node_modules/next/dist/docs/` before writing Next.js server components, route handlers, or auth cookie helpers so async request APIs are handled properly.
2. Always import shared interfaces from `@/types`. Do not duplicate types across files.
3. Validate every API route request body and every LLM structured output with `zod`.
4. Every RAG answer MUST include verifiable `{ file_path, start_line, end_line }` citations.
5. Any write action (e.g., posting a GitHub PR comment) MUST pass through a Human-in-the-Loop (HITL) approval state before execution.
6. **Verification:** Run `npx tsc --noEmit` after every multi-file change and fix all TypeScript errors before completing a task.
