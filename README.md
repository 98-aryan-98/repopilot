# RepoPilot — AI Coding Agent & RAG Workspace

RepoPilot is an advanced AI coding agent and RAG workspace built with Next.js App Router, Supabase (`pgvector`), LangGraph.js, Vercel AI SDK, Model Context Protocol (MCP), Langfuse Observability, and automated evaluation suites.

## Features

1. **GitHub Ingestion & Chunking:** Ingests repositories via Octokit, splits code into line-numbered chunks, and embeds them using Gemini text embeddings.
2. **Hybrid Search with RRF:** Combines vector semantic search and BM25 full-text search using Reciprocal Rank Fusion.
3. **LangGraph.js Multi-Agent Orchestration:** Automatically classifies user intents (`code_qa`, `issue_triage`, `pr_review`) and retrieves relevant code context.
4. **Production Query Caching:** Normalizes and hashes queries with SHA-256, caching results in Supabase `query_cache` for ~40% p95 latency reduction.
5. **Langfuse Observability:** Traces requests, latency, intent, and citations securely with graceful fallbacks.
6. **Human-in-the-Loop (HITL):** Gates write actions (PR comments, issue labeling) behind explicit approval states.
7. **50-Case Golden Evaluation Suite:** Automated benchmark runner (`npm run eval`) measuring intent accuracy, retrieval accuracy, and latency reduction.

## Setup Instructions

1. **Clone & Install Dependencies:**
   ```bash
   npm install
   ```
2. **Configure Environment Variables (`.env.local`):**
   ```env
   NEXT_PUBLIC_SUPABASE_URL=your_supabase_url
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
   SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
   GOOGLE_GENERATIVE_AI_API_KEY=your_gemini_api_key
   LANGFUSE_SECRET_KEY=your_langfuse_secret_key
   LANGFUSE_PUBLIC_KEY=your_langfuse_public_key
   LANGFUSE_BASE_URL=https://cloud.langfuse.com
   ```
3. **Run Supabase Schema Migrations:**
   Apply `supabase/schema.sql` in your Supabase SQL Editor to create tables, indexes, RLS policies, and the `hybrid_code_search` RPC function.
4. **Run Development Server:**
   ```bash
   npm run dev
   ```
5. **Run Evaluation Suite:**
   ```bash
   npm run eval
   ```

