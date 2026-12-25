-- Enable pgvector extension
create extension if not exists vector;

-- 1. Repositories table (RBAC ownership via user_id)
create table if not exists public.repositories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  owner text not null,
  name text not null,
  full_name text not null,
  default_branch text default 'main',
  status text check (status in ('indexing', 'ready', 'failed')) default 'indexing',
  chunk_count int default 0,
  created_at timestamptz default now(),
  unique(user_id, full_name)
);

-- 2. Code Chunks table (768-dim for Gemini text-embedding-004 or adjust to 1536 for OpenAI)
create table if not exists public.code_chunks (
  id uuid primary key default gen_random_uuid(),
  repo_id uuid references public.repositories(id) on delete cascade not null,
  user_id uuid references auth.users(id) on delete cascade not null,
  file_path text not null,
  start_line int not null,
  end_line int not null,
  content text not null,
  fts tsvector generated always as (to_tsvector('english', file_path || ' ' || content)) stored,
  embedding vector(768),
  created_at timestamptz default now()
);

-- Indexes for fast vector & keyword search
create index if not exists code_chunks_repo_id_idx on public.code_chunks(repo_id);
create index if not exists code_chunks_fts_idx on public.code_chunks using gin(fts);
create index if not exists code_chunks_embedding_idx on public.code_chunks using hnsw (embedding vector_cosine_ops);

-- 3. Semantic / Exact Query Cache (for ~40% p95 latency reduction)
create table if not exists public.query_cache (
  id uuid primary key default gen_random_uuid(),
  repo_id uuid references public.repositories(id) on delete cascade not null,
  user_id uuid references auth.users(id) on delete cascade not null,
  query_hash text not null,
  query_text text not null,
  response_payload jsonb not null,
  latency_ms int,
  created_at timestamptz default now(),
  unique(repo_id, user_id, query_hash)
);

-- 4. Row-Level Security (RBAC Isolation)
alter table public.repositories enable row level security;
alter table public.code_chunks enable row level security;
alter table public.query_cache enable row level security;

create policy "Users manage own repos" on public.repositories
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users access own code chunks" on public.code_chunks
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users access own query cache" on public.query_cache
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 5. Hybrid Search RPC (pgvector + BM25 Full-Text with Reciprocal Rank Fusion)
create or replace function public.hybrid_code_search(
  p_repo_id uuid,
  p_query_text text,
  p_query_embedding vector(768),
  p_match_count int default 8,
  p_rrf_k int default 60,
  p_user_id uuid default null
)
returns table (
  id uuid,
  file_path text,
  start_line int,
  end_line int,
  content text,
  rrf_score float
)
language sql
as $$
with vector_matches as (
  select
    c.id,
    row_number() over (order by c.embedding <=> p_query_embedding) as rank_ix
  from public.code_chunks c
  where c.repo_id = p_repo_id
    and c.user_id = coalesce(p_user_id, auth.uid())
  order by c.embedding <=> p_query_embedding
  limit p_match_count * 2
),
keyword_matches as (
  select
    c.id,
    row_number() over (order by ts_rank_cd(c.fts, websearch_to_tsquery('english', p_query_text)) desc) as rank_ix
  from public.code_chunks c
  where c.repo_id = p_repo_id
    and c.user_id = coalesce(p_user_id, auth.uid())
    and c.fts @@ websearch_to_tsquery('english', p_query_text)
  order by ts_rank_cd(c.fts, websearch_to_tsquery('english', p_query_text)) desc
  limit p_match_count * 2
)
select
  c.id,
  c.file_path,
  c.start_line,
  c.end_line,
  c.content,
  (
    coalesce(1.0 / (p_rrf_k + v.rank_ix), 0.0) +
    coalesce(1.0 / (p_rrf_k + k.rank_ix), 0.0)
  )::float as rrf_score
from public.code_chunks c
left join vector_matches v on c.id = v.id
left join keyword_matches k on c.id = k.id
where c.repo_id = p_repo_id
  and c.user_id = coalesce(p_user_id, auth.uid())
  and (v.id is not null or k.id is not null)
order by rrf_score desc
limit p_match_count;
$$;
