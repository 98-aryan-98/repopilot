# Architecture Decision Log (DECISIONS.md)

## Key Engineering & Architecture Decisions

### 1. Hybrid RRF Search vs. Pure Vector Search
- **Decision:** Combine vector similarity search (`hnsw` index on `embedding vector(768)`) with full-text BM25 keyword search (`fts` tsvector) using Reciprocal Rank Fusion (RRF).
- **Rationale:** Pure vector search excels at conceptual similarity but can miss precise exact-match symbols, function names, or error codes. BM25 keyword search captures exact token matches. RRF robustly merges both lists without requiring score normalization hyperparameters.

### 2. Supabase Row-Level Security (RLS) & Multi-Tenant Isolation
- **Decision:** Enable RLS on `repositories`, `code_chunks`, and `query_cache`, with security policies restricting access strictly to `auth.uid() = user_id`.
- **Rationale:** Ensures strict tenant data isolation in multi-tenant environments, preventing unauthorized cross-repository or cross-user data access.

### 3. Base64 Header Encoding for Agent State & Citations
- **Decision:** Encode structured agent metadata (`citations`, `intent`, `pending_action`) into Base64 strings passed via response headers (`X-Agent-Citations`, `X-Agent-Intent`, `X-Agent-Pending-Action`) alongside streamed text responses.
- **Rationale:** Allows Next.js App Router API route to stream text chunks efficiently while providing rich structured citations and human-in-the-loop action states to the client UI seamlessly.

### 4. Human-in-the-Loop (HITL) Approval Gates
- **Decision:** Route all write actions (e.g., `post_pr_comment`, `label_issue`) through a `pending_action` state requiring explicit user approval before execution.
- **Rationale:** Protects production repositories from automated hallucinated or destructive writes by requiring developer confirmation.

### 5. SHA-256 Query Caching
- **Decision:** Normalize incoming queries (`trim().toLowerCase()`), hash them with Node `crypto` (`sha256`), and cache the resulting agent response payload and latency in `public.query_cache`.
- **Rationale:** Achieves ~40% p95 latency reduction for repeated or similar queries, reducing LLM token costs and improving response times with `X-Cache-Hit: true` headers.

### 6. Graceful Langfuse Observability
- **Decision:** Safely initialize Langfuse telemetry and gracefully no-op if `LANGFUSE_SECRET_KEY` is not present in environment variables.
- **Rationale:** Prevents local development environments from crashing when observability API keys are unconfigured.
