import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { ingestRepository } from "@/lib/rag/ingest";

const ingestSchema = z.object({
  repoUrl: z.string().url("A valid GitHub repository URL is required"),
});

export async function POST(request: Request) {
  try {
    const supabase = await createClient();

    // 1. Authenticate user
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // 2. Validate request body
    const json = await request.json();
    const parsed = ingestSchema.safeParse(json);

    if (!parsed.success) {
      const errorMessage = parsed.error.issues?.[0]?.message || "Invalid request payload";
      return NextResponse.json(
        { error: errorMessage },
        { status: 400 }
      );
    }

    const { repoUrl } = parsed.data;

    // 3. Run repository ingestion pipeline
    const repository = await ingestRepository({
      supabase,
      userId: user.id,
      repoUrl,
    });

    return NextResponse.json({ success: true, repository });
  } catch (err: any) {
    console.error("Ingestion API error:", err);
    return NextResponse.json(
      { error: err.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}
