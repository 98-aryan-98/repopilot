import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAgentGraph } from "@/lib/agents/graph";
import { streamText } from "ai";
import { google } from "@ai-sdk/google";
import { getCachedQuery, setCachedQuery } from "@/lib/cache/queryCache";
import { recordAgentTrace, getLangfuseClient } from "@/lib/observability/langfuse";

const chatRequestSchema = z.object({
  repoId: z.string().min(1, "Repository ID is required"),
  message: z.string().min(1, "Message is required"),
});

export async function POST(req: NextRequest) {
  const startTime = Date.now();
  try {
    const body = await req.json();
    const parseResult = chatRequestSchema.safeParse(body);

    if (!parseResult.success) {
      return NextResponse.json(
        { error: "Invalid request body", details: parseResult.error.format() },
        { status: 400 }
      );
    }

    const { repoId, message } = parseResult.data;

    // Authenticate user via Supabase SSR server client
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Check query cache first
    const cached = await getCachedQuery(supabase, repoId, user.id, message);
    if (cached) {
      const latencyMs = Date.now() - startTime;
      const citationsBase64 = Buffer.from(JSON.stringify(cached.citations)).toString("base64");
      const pendingActionBase64 = Buffer.from(JSON.stringify(cached.pendingAction || null)).toString("base64");

      // Record Langfuse trace for cache hit
      await recordAgentTrace({
        repoId,
        userId: user.id,
        query: message,
        intent: cached.intent,
        cacheHit: true,
        citationCount: cached.citations.length,
        latencyMs,
        responsePayload: cached,
      });

      return new Response(cached.answer, {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "X-Agent-Intent": cached.intent,
          "X-Agent-Citations": citationsBase64,
          "X-Agent-Pending-Action": pendingActionBase64,
          "X-Cache-Hit": "true",
        },
      });
    }

    // Fetch repository owner/name if needed for pending action
    const { data: repoData } = await supabase
      .from("repositories")
      .select("full_name")
      .eq("id", repoId)
      .single();

    const repoFullName = repoData?.full_name || "owner/repo";

    // Run LangGraph agent workflow
    const graph = createAgentGraph();
    const initialState = {
      messages: [{ role: "user" as const, content: message }],
      repoId,
      userId: user.id,
      supabase,
      queryText: message,
      citations: [],
    };

    const finalState = await graph.invoke(initialState);
    const { intent, citations, pendingAction, answer: agentAnswer } = finalState;

    if (pendingAction) {
      pendingAction.repo_full_name = repoFullName;
    }

    // Construct system prompt grounded with retrieved code citations
    const citationsContext = citations
      .map(
        (c, idx) =>
          `[Citation ${idx + 1}] File: ${c.file_path} (Lines ${c.start_line}-${c.end_line})\nScore: ${c.score}\n\`\`\`\n${c.snippet}\n\`\`\``
      )
      .join("\n\n");

    const systemPrompt = `You are RepoPilot, an expert AI coding agent. You assist developers with code Q&A, issue triage, and PR reviews.
You must ground your answers using the provided code citations and include exact file references (e.g. file_path:start_line-end_line).

Retrieved Code Citations:
${citationsContext || "No specific code chunks retrieved."}

Task Intent: ${intent || "code_qa"}
${pendingAction ? `Pending HITL Action Tool: ${pendingAction.tool_name} for target #${pendingAction.target_number}` : ""}
${agentAnswer ? `Graph Draft Answer Context: ${agentAnswer}` : ""}`;

    // Stream final grounded answer using streamText (@ai-sdk/google gemini-3.5-flash-lite)
    const result = streamText({
      model: google("gemini-3.5-flash-lite"),
      system: systemPrompt,
      prompt: message,
      onError: (err) => console.error("streamText error:", err),
      onFinish: async ({ text }) => {
        if (text && text.trim().length > 0) {
          const latencyMs = Date.now() - startTime;
          const responsePayload = {
            answer: text,
            intent: intent || "code_qa",
            citations,
            pendingAction,
          };

          await setCachedQuery(supabase, repoId, user.id, message, responsePayload, latencyMs);
          await recordAgentTrace({
            repoId,
            userId: user.id,
            query: message,
            intent: intent || "code_qa",
            cacheHit: false,
            citationCount: citations.length,
            latencyMs,
            responsePayload,
          });

          const lf = getLangfuseClient();
          if (lf) {
            await lf.flushAsync();
          }
        }
      },
    });

    // Create text stream response passing citations & pending_action via response headers with Base64 encoding
    const citationsBase64 = Buffer.from(JSON.stringify(citations)).toString("base64");
    const pendingActionBase64 = Buffer.from(JSON.stringify(pendingAction || null)).toString("base64");

    const responseStream = result.toTextStreamResponse({
      headers: {
        "X-Agent-Intent": intent || "code_qa",
        "X-Agent-Citations": citationsBase64,
        "X-Agent-Pending-Action": pendingActionBase64,
        "X-Cache-Hit": "false",
      },
    });

    return responseStream;
  } catch (error: any) {
    console.error("Error in /api/chat route:", error);
    return NextResponse.json(
      { error: "Internal Server Error", message: error.message || String(error) },
      { status: 500 }
    );
  }
}
