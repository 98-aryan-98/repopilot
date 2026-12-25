import { SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "crypto";
import { CodeCitation, PendingHITLAction, TaskIntent } from "@/types";

export interface CachedAgentResponse {
  answer: string;
  intent: TaskIntent;
  citations: CodeCitation[];
  pendingAction?: PendingHITLAction;
  cache_hit: boolean;
  latency_ms: number;
}

export function normalizeQuery(query: string): string {
  return query.trim().toLowerCase();
}

export function hashQuery(normalizedQuery: string): string {
  return createHash("sha256").update(normalizedQuery).digest("hex");
}

export async function getCachedQuery(
  supabase: SupabaseClient,
  repoId: string,
  userId: string,
  queryText: string
): Promise<CachedAgentResponse | null> {
  try {
    const normalized = normalizeQuery(queryText);
    const queryHash = hashQuery(normalized);

    const { data, error } = await supabase
      .from("query_cache")
      .select("response_payload, latency_ms")
      .eq("repo_id", repoId)
      .eq("user_id", userId)
      .eq("query_hash", queryHash)
      .single();

    if (error || !data) {
      return null;
    }

    const payload = data.response_payload as any;
    return {
      answer: payload.answer || "",
      intent: payload.intent || "code_qa",
      citations: payload.citations || [],
      pendingAction: payload.pendingAction,
      cache_hit: true,
      latency_ms: data.latency_ms || 0,
    };
  } catch (err) {
    console.error("Error fetching query cache:", err);
    return null;
  }
}

export async function setCachedQuery(
  supabase: SupabaseClient,
  repoId: string,
  userId: string,
  queryText: string,
  responsePayload: {
    answer: string;
    intent?: TaskIntent;
    citations?: CodeCitation[];
    pendingAction?: PendingHITLAction;
  },
  latencyMs: number
): Promise<void> {
  try {
    const normalized = normalizeQuery(queryText);
    const queryHash = hashQuery(normalized);

    await supabase.from("query_cache").upsert(
      {
        repo_id: repoId,
        user_id: userId,
        query_hash: queryHash,
        query_text: queryText,
        response_payload: responsePayload,
        latency_ms: latencyMs,
      },
      { onConflict: "repo_id,user_id,query_hash" }
    );
  } catch (err) {
    console.error("Error setting query cache:", err);
  }
}
