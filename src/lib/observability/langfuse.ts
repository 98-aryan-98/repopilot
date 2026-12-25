import { Langfuse } from "langfuse";

let langfuseClient: Langfuse | null = null;

export function getLangfuseClient(): Langfuse | null {
  if (langfuseClient) {
    return langfuseClient;
  }

  const secretKey = process.env.LANGFUSE_SECRET_KEY;
  const publicKey = process.env.LANGFUSE_PUBLIC_KEY;
  const baseUrl = process.env.LANGFUSE_BASE_URL || "https://cloud.langfuse.com";

  if (!secretKey) {
    // Gracefully no-op if LANGFUSE_SECRET_KEY is missing in .env.local
    return null;
  }

  try {
    langfuseClient = new Langfuse({
      secretKey,
      publicKey: publicKey || "",
      baseUrl,
    });
    return langfuseClient;
  } catch (err) {
    console.error("Failed to initialize Langfuse client:", err);
    return null;
  }
}

export interface RecordTraceOptions {
  repoId: string;
  userId: string;
  query: string;
  intent: string;
  cacheHit: boolean;
  citationCount: number;
  latencyMs: number;
  responsePayload?: any;
}

export async function recordAgentTrace({
  repoId,
  userId,
  query,
  intent,
  cacheHit,
  citationCount,
  latencyMs,
  responsePayload,
}: RecordTraceOptions): Promise<void> {
  const lf = getLangfuseClient();
  if (!lf) {
    return;
  }

  try {
    const trace = lf.trace({
      name: "repopilot_chat_request",
      userId,
      metadata: {
        repoId,
        cacheHit,
        intent,
        citationCount,
      },
      input: { query },
      output: responsePayload,
    });

    trace.generation({
      name: "agent_workflow_execution",
      model: "gemini-3.5-flash-lite",
      input: query,
      output: responsePayload?.answer || "",
      metadata: {
        latencyMs,
        cacheHit,
      },
    });

    await lf.flushAsync();
  } catch (err) {
    console.error("Error recording Langfuse trace:", err);
  }
}
