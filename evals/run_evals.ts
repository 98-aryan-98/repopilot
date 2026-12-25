import fs from "fs";
import path from "path";
import { z } from "zod";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createAgentGraph } from "@/lib/agents/graph";
import { getCachedQuery, setCachedQuery } from "@/lib/cache/queryCache";

const testCaseSchema = z.object({
  id: z.string(),
  query: z.string(),
  expected_intent: z.enum(["code_qa", "issue_triage", "pr_review"]),
  expected_file_keyword: z.string(),
});

const datasetSchema = z.array(testCaseSchema);

type TestCase = z.infer<typeof testCaseSchema>;

function calcP95(arr: number[]): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.ceil(0.95 * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(idx, sorted.length - 1))];
}

async function runEvals() {
  console.log("🚀 Starting RepoPilot 50-Case Golden Evaluation Suite...");
  const datasetPath = path.join(process.cwd(), "evals", "golden_dataset.json");
  const rawData = JSON.parse(fs.readFileSync(datasetPath, "utf-8"));
  const parseResult = datasetSchema.safeParse(rawData);

  if (!parseResult.success) {
    console.error("❌ Invalid dataset schema:", parseResult.error.format());
    process.exit(1);
  }

  const dataset: TestCase[] = parseResult.data;
  console.log(`📦 Loaded ${dataset.length} valid test cases.`);

  let repoIdArg = "";
  for (const arg of process.argv) {
    if (arg.startsWith("--repo-id=")) repoIdArg = arg.split("=")[1];
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const supabase = createSupabaseClient(supabaseUrl, supabaseKey);

  let targetRepoId = repoIdArg;
  let targetUserId = "";

  if (!targetRepoId) {
    const { data: repos } = await supabase.from("repositories").select("id, user_id").limit(1);
    if (repos && repos.length > 0) {
      targetRepoId = repos[0].id;
      targetUserId = repos[0].user_id;
    } else {
      targetRepoId = "00000000-0000-0000-0000-000000000000";
      targetUserId = "00000000-0000-0000-0000-000000000000";
    }
  } else {
    const { data: r } = await supabase.from("repositories").select("user_id").eq("id", targetRepoId).single();
    targetUserId = r?.user_id || "00000000-0000-0000-0000-000000000000";
  }

  const results: any[] = [];
  const uncachedTimes: number[] = [];
  const cachedTimes: number[] = [];
  let intentMatches = 0;
  let citationMatches = 0;
  const graph = createAgentGraph();

  for (let i = 0; i < dataset.length; i++) {
    const tc = dataset[i];
    process.stdout.write(`[${i + 1}/${dataset.length}] Case ${tc.id}... `);

    const t0 = Date.now();
    let intent = "code_qa";
    let citations: any[] = [];
    let answer = "";

    try {
      const state = await graph.invoke({
        messages: [{ role: "user" as const, content: tc.query }],
        repoId: targetRepoId,
        userId: targetUserId,
        supabase,
        queryText: tc.query,
        citations: [],
      });
      intent = state.intent || "code_qa";
      citations = state.citations || [];
      answer = state.answer || "";
    } catch (e: any) {
      console.warn(` Err: ${e.message}`);
    }

    const uncachedMs = Date.now() - t0;
    uncachedTimes.push(uncachedMs);

    await setCachedQuery(supabase, targetRepoId, targetUserId, tc.query, { answer, intent: intent as any, citations }, uncachedMs);

    const t1 = Date.now();
    const cached = await getCachedQuery(supabase, targetRepoId, targetUserId, tc.query);
    const cachedMs = Date.now() - t1;
    cachedTimes.push(cachedMs);

    if (intent === tc.expected_intent) intentMatches++;
    if (citations.some((c: any) => c.file_path.toLowerCase().includes(tc.expected_file_keyword)) || answer.toLowerCase().includes(tc.expected_file_keyword)) {
      citationMatches++;
    }

    results.push({
      id: tc.id,
      query: tc.query,
      expected_intent: tc.expected_intent,
      actual_intent: intent,
      uncached_latency_ms: uncachedMs,
      cached_latency_ms: cachedMs,
      cache_hit: cached !== null,
    });

    console.log(`[Uncached: ${uncachedMs}ms, Cached: ${cachedMs}ms]`);
    await new Promise((r) => setTimeout(r, 300));
  }

  const p95Unc = calcP95(uncachedTimes);
  const p95Cac = calcP95(cachedTimes);
  const reduction = p95Unc > 0 ? ((p95Unc - p95Cac) / p95Unc) * 100 : 0;

  const report = {
    total: dataset.length,
    intent_accuracy: (intentMatches / dataset.length) * 100,
    retrieval_accuracy: (citationMatches / dataset.length) * 100,
    p95_uncached_ms: p95Unc,
    p95_cached_ms: p95Cac,
    latency_reduction_pct: Number(reduction.toFixed(2)),
    timestamp: new Date().toISOString(),
    results,
  };

  fs.writeFileSync(path.join(process.cwd(), "evals", "latest_report.json"), JSON.stringify(report, null, 2));

  console.log("\n=================================");
  console.log("📊 EVALUATION SUMMARY REPORT");
  console.log("=================================");
  console.log(`Intent Accuracy    : ${report.intent_accuracy}%`);
  console.log(`Retrieval Accuracy : ${report.retrieval_accuracy}%`);
  console.log(`P95 Uncached       : ${report.p95_uncached_ms} ms`);
  console.log(`P95 Cached         : ${report.p95_cached_ms} ms`);
  console.log(`Latency Reduction  : ${report.latency_reduction_pct}%`);
  console.log("=================================\n");
}

runEvals().catch(console.error);
