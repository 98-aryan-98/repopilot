import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { Octokit } from "octokit";

const hitlExecuteSchema = z.object({
  actionId: z.string().min(1),
  repoFullName: z.string().min(1),
  targetNumber: z.number().int(),
  toolName: z.enum(["post_pr_comment", "label_issue"]),
  payload: z.object({
    body: z.string(),
    labels: z.array(z.string()).optional(),
  }),
  decision: z.enum(["approve", "reject"]),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parseResult = hitlExecuteSchema.safeParse(body);

    if (!parseResult.success) {
      return NextResponse.json(
        { error: "Invalid HITL request body", details: parseResult.error.format() },
        { status: 400 }
      );
    }

    const { repoFullName, targetNumber, toolName, payload, decision } = parseResult.data;

    // Authenticate user via Supabase SSR server client
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (decision === "reject") {
      return NextResponse.json({ status: "rejected", message: "Action rejected by user." });
    }

    // Decision === 'approve': Execute GitHub write using GITHUB_TOKEN
    const githubToken = process.env.GITHUB_TOKEN;
    if (!githubToken) {
      return NextResponse.json(
        { error: "Server missing GITHUB_TOKEN environment variable." },
        { status: 500 }
      );
    }

    const [owner, repo] = repoFullName.split("/");
    if (!owner || !repo) {
      return NextResponse.json(
        { error: `Invalid repository full name: ${repoFullName}` },
        { status: 400 }
      );
    }

    const octokit = new Octokit({ auth: githubToken });
    let executedUrl = "";

    if (toolName === "post_pr_comment") {
      const res = await octokit.rest.issues.createComment({
        owner,
        repo,
        issue_number: targetNumber,
        body: payload.body,
      });
      executedUrl = res.data.html_url;
    } else if (toolName === "label_issue") {
      if (!payload.labels || payload.labels.length === 0) {
        return NextResponse.json({ error: "Labels are required for label_issue" }, { status: 400 });
      }
      await octokit.rest.issues.addLabels({
        owner,
        repo,
        issue_number: targetNumber,
        labels: payload.labels,
      });
      executedUrl = `https://github.com/${owner}/${repo}/issues/${targetNumber}`;
    }

    return NextResponse.json({
      status: "executed",
      url: executedUrl,
    });
  } catch (error: any) {
    console.error("Error in /api/hitl/execute:", error);
    return NextResponse.json(
      { error: "Failed to execute HITL action", message: error.message || String(error) },
      { status: 500 }
    );
  }
}
