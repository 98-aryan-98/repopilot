import { StateGraph, START, END, Annotation } from "@langchain/langgraph";
import { generateText, Output } from "ai";
import { google } from "@ai-sdk/google";
import { z } from "zod";
import { SupabaseClient } from "@supabase/supabase-js";
import { TaskIntent, CodeCitation, PendingHITLAction } from "@/types";
import { searchCodeChunks } from "@/lib/rag/search";

// Define LangGraph State Annotation
export const AgentStateAnnotation = Annotation.Root({
  messages: Annotation<Array<{ role: "user" | "assistant"; content: string }>>({
    reducer: (x, y) => x.concat(y),
    default: () => [],
  }),
  repoId: Annotation<string>({
    reducer: (_, y) => y,
    default: () => "",
  }),
  userId: Annotation<string>({
    reducer: (_, y) => y,
    default: () => "",
  }),
  supabase: Annotation<SupabaseClient>({
    reducer: (_, y) => y,
    default: () => null as unknown as SupabaseClient,
  }),
  queryText: Annotation<string>({
    reducer: (_, y) => y,
    default: () => "",
  }),
  intent: Annotation<TaskIntent | undefined>({
    reducer: (_, y) => y,
    default: () => undefined,
  }),
  targetNumber: Annotation<number | undefined>({
    reducer: (_, y) => y,
    default: () => undefined,
  }),
  citations: Annotation<CodeCitation[]>({
    reducer: (_, y) => y,
    default: () => [],
  }),
  pendingAction: Annotation<PendingHITLAction | undefined>({
    reducer: (_, y) => y,
    default: () => undefined,
  }),
  answer: Annotation<string>({
    reducer: (_, y) => y,
    default: () => "",
  }),
});

// Classification Schema
const classificationSchema = z.object({
  intent: z.enum(["code_qa", "issue_triage", "pr_review"]),
  targetNumber: z.number().optional().describe("PR or Issue number if explicitly mentioned in the prompt"),
});

// Node 1: Classify Intent
async function classifyIntentNode(state: typeof AgentStateAnnotation.State) {
  const lastMessage = state.messages[state.messages.length - 1]?.content || state.queryText || "";

  // Deterministic keyword fast-path fallback to prevent rate limits and classification failure
  const lowerMsg = lastMessage.toLowerCase();
  let fastIntent: TaskIntent | undefined = undefined;
  let targetNumber: number | undefined = undefined;

  const prMatch = lowerMsg.match(/\b(pr|pull request)\b.*?#?(\d+)/i) || lowerMsg.match(/#?(\d+).*?\b(pr|pull request)\b/i) || lowerMsg.match(/\b(pr|pull request)\b/i);
  const issueMatch = lowerMsg.match(/\b(issue|bug report|triage)\b.*?#?(\d+)/i) || lowerMsg.match(/#?(\d+).*?\b(issue|bug report|triage)\b/i) || lowerMsg.match(/\b(issue|bug report|triage)\b/i);
  const numMatch = lastMessage.match(/#(\d+)/);
  if (numMatch) {
    targetNumber = parseInt(numMatch[1], 10);
  }

  if (prMatch) {
    fastIntent = "pr_review";
  } else if (issueMatch) {
    fastIntent = "issue_triage";
  }

  try {
    const result = await generateText({
      model: google("gemini-3.5-flash-lite"),
      output: Output.object({ schema: classificationSchema }),
      prompt: `You are an expert AI assistant for analyzing software engineering requests on open source repositories like sindresorhus/p-limit (concurrency promise-returning function limiter).
Classify the user request into exactly one of these three intents:
- 'code_qa': For questions about codebase implementation, functions, API usage, types, or documentation (e.g., explaining index.js, index.d.ts, concurrency limits, queue behavior, README usage, or recipes).
- 'issue_triage': For requests to triage, label, categorize, or manage GitHub issues or bug reports (e.g., triaging issue #..., tagging bug reports or feature requests).
- 'pr_review': For requests to review, comment on, or inspect GitHub pull requests (e.g., reviewing PR #..., code review comments, diff inspections).

Also extract any target PR or issue number if explicitly mentioned in the prompt.

Request: "${lastMessage}"`,
    });

    const object = result.output;

    return {
      intent: object.intent,
      targetNumber: object.targetNumber !== undefined ? object.targetNumber : targetNumber,
    };
  } catch (err: any) {
    console.warn(`classifyIntentNode LLM error (using fast-path fallback): ${err?.message || err}`);
    return {
      intent: fastIntent || "code_qa",
      targetNumber,
    };
  }
}

// Node 2: Retrieve Context
async function retrieveContextNode(state: typeof AgentStateAnnotation.State) {
  const query = state.messages[state.messages.length - 1]?.content || state.queryText || "";
  const { supabase, repoId, userId } = state;

  if (!supabase || !repoId) {
    return { citations: [] };
  }

  try {
    const citations = await searchCodeChunks({
      supabase,
      repoId,
      userId,
      queryText: query,
      matchCount: 8,
    });
    return { citations };
  } catch (err) {
    console.error("Error retrieving code chunks in graph:", err);
    return { citations: [] };
  }
}

// Node 3: Draft Action or Answer
async function draftActionOrAnswerNode(state: typeof AgentStateAnnotation.State) {
  const { intent, targetNumber, citations } = state;
  const lastMessage = state.messages[state.messages.length - 1]?.content || state.queryText || "";

  let pendingAction: PendingHITLAction | undefined = undefined;

  if ((intent === "pr_review" || intent === "issue_triage") && targetNumber !== undefined) {
    const toolName = intent === "pr_review" ? "post_pr_comment" : "label_issue";
    const bodyText = intent === "pr_review"
      ? `Automated code review summary for PR #${targetNumber} based on codebase analysis.`
      : `Automated triage summary and label suggestion for Issue #${targetNumber}.`;

    pendingAction = {
      id: `hitl-${Date.now()}`,
      tool_name: toolName,
      repo_full_name: "repository/target", // Will be enriched or replaced by route
      target_number: targetNumber,
      proposed_payload: {
        body: bodyText,
        labels: intent === "issue_triage" ? ["triage-reviewed", "needs-review"] : undefined,
      },
      status: "pending_approval",
    };
  }

  // Prepare initial synthesized answer guidance or context
  const citationContext = citations
    .map((c) => `File: ${c.file_path} (Lines ${c.start_line}-${c.end_line})\n\`\`\`\n${c.snippet}\n\`\`\``)
    .join("\n\n");

  return {
    pendingAction,
    answer: `Analyzed query with intent '${intent}'. Found ${citations.length} citations.${citationContext ? "\n\nRelevant code snippets are attached." : ""}`,
  };
}

// Build Compiled Workflow Graph
export function createAgentGraph() {
  const workflow = new StateGraph(AgentStateAnnotation)
    .addNode("classifyIntent", classifyIntentNode)
    .addNode("retrieveContext", retrieveContextNode)
    .addNode("draftActionOrAnswer", draftActionOrAnswerNode)
    .addEdge(START, "classifyIntent")
    .addEdge("classifyIntent", "retrieveContext")
    .addEdge("retrieveContext", "draftActionOrAnswer")
    .addEdge("draftActionOrAnswer", END);

  return workflow.compile();
}
