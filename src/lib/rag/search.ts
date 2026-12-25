import { SupabaseClient } from "@supabase/supabase-js";
import { embed } from "ai";
import { google } from "@ai-sdk/google";
import { CodeCitation } from "@/types";

export interface SearchOptions {
  supabase: SupabaseClient;
  repoId: string;
  userId?: string;
  queryText: string;
  matchCount?: number;
  rrfK?: number;
}

interface HybridSearchResult {
  id: string;
  file_path: string;
  start_line: number;
  end_line: number;
  content: string;
  rrf_score: number;
}

export async function searchCodeChunks({
  supabase,
  repoId,
  userId,
  queryText,
  matchCount = 8,
  rrfK = 60,
}: SearchOptions): Promise<CodeCitation[]> {
  // 1. Generate query embedding using Gemini gemini-embedding-001
  const { embedding } = await embed({
    model: google.textEmbeddingModel("gemini-embedding-001"),
    value: queryText,
    providerOptions: {
      google: {
        outputDimensionality: 768,
      },
    },
  });

  // 2. Call Supabase RPC function hybrid_code_search
  const rpcParams: any = {
    p_repo_id: repoId,
    p_query_text: queryText,
    p_query_embedding: embedding,
    p_match_count: matchCount,
    p_rrf_k: rrfK,
  };
  if (userId) {
    rpcParams.p_user_id = userId;
  }

  const { data, error } = await supabase.rpc("hybrid_code_search", rpcParams);

  if (error) {
    throw new Error(`Hybrid code search RPC failed: ${error.message}`);
  }

  if (!data || !Array.isArray(data)) {
    return [];
  }

  // 3. Return formatted CodeCitation array
  return (data as HybridSearchResult[]).map((row) => ({
    file_path: row.file_path,
    start_line: Number(row.start_line),
    end_line: Number(row.end_line),
    snippet: row.content,
    score: Number(row.rrf_score),
  }));
}
