import { Octokit } from "octokit";
import { embedMany } from "ai";
import { google } from "@ai-sdk/google";
import { SupabaseClient } from "@supabase/supabase-js";
import { Repository } from "@/types";

const ALLOWED_EXTENSIONS = [".ts", ".tsx", ".js", ".py", ".cpp", ".md", ".sql"];

export interface IngestOptions {
  supabase: SupabaseClient;
  userId: string;
  repoUrl: string;
}

export interface CodeChunkInput {
  file_path: string;
  start_line: number;
  end_line: number;
  content: string;
}

export function parseGitHubUrl(urlOrSlug: string): { owner: string; name: string } {
  let cleaned = urlOrSlug.trim();
  cleaned = cleaned.replace(/^https?:\/\/github\.com\//i, "");
  cleaned = cleaned.replace(/\.git$/i, "");
  cleaned = cleaned.replace(/\/+$/, "");
  const parts = cleaned.split("/");
  if (parts.length < 2 || !parts[0] || !parts[1]) {
    throw new Error(`Invalid GitHub repository URL or slug: "${urlOrSlug}"`);
  }
  return { owner: parts[0], name: parts[1] };
}

export function isAllowedFile(filePath: string): boolean {
  const lower = filePath.toLowerCase();

  // Exclude unwanted directories and lockfiles
  if (
    lower.includes("node_modules/") ||
    lower.includes(".next/") ||
    lower.includes("dist/") ||
    lower.includes(".git/") ||
    lower.endsWith("package-lock.json") ||
    lower.endsWith("yarn.lock") ||
    lower.endsWith("pnpm-lock.yaml")
  ) {
    return false;
  }

  return ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function chunkFileContent(
  filePath: string,
  content: string,
  chunkSize = 80,
  overlap = 15
): CodeChunkInput[] {
  const lines = content.split("\n");
  if (lines.length === 0 || (lines.length === 1 && lines[0].trim() === "")) {
    return [];
  }

  const chunks: CodeChunkInput[] = [];
  const stride = chunkSize - overlap;

  for (let start = 0; start < lines.length; start += stride) {
    const end = Math.min(start + chunkSize, lines.length);
    const chunkLines = lines.slice(start, end);
    const chunkContent = chunkLines.join("\n");

    chunks.push({
      file_path: filePath,
      start_line: start + 1,
      end_line: end,
      content: chunkContent,
    });

    if (end === lines.length) {
      break;
    }
  }

  return chunks;
}


export async function ingestRepository({
  supabase,
  userId,
  repoUrl,
}: IngestOptions): Promise<Repository> {
  const { owner, name } = parseGitHubUrl(repoUrl);
  const fullName = `${owner}/${name}`;

  const octokit = new Octokit({
    auth: process.env.GITHUB_TOKEN || undefined,
  });

  // 1. Fetch repo metadata
  const { data: repoData } = await octokit.rest.repos.get({
    owner,
    repo: name,
  });

  const defaultBranch = repoData.default_branch || "main";

  // 2. Create or update repository record to 'indexing'
  let repoId: string;
  const { data: existingRepo } = await supabase
    .from("repositories")
    .select("*")
    .eq("user_id", userId)
    .eq("full_name", fullName)
    .maybeSingle();

  if (existingRepo) {
    repoId = existingRepo.id;
    await supabase.from("code_chunks").delete().eq("repo_id", repoId);
    await supabase
      .from("repositories")
      .update({
        status: "indexing",
        chunk_count: 0,
        default_branch: defaultBranch,
      })
      .eq("id", repoId);
  } else {
    const { data: newRepo, error: createError } = await supabase
      .from("repositories")
      .insert({
        user_id: userId,
        owner,
        name,
        full_name: fullName,
        default_branch: defaultBranch,
        status: "indexing",
        chunk_count: 0,
      })
      .select()
      .single();

    if (createError || !newRepo) {
      throw new Error(`Failed to create repository record: ${createError?.message}`);
    }
    repoId = newRepo.id;
  }

  try {
    // 3. Ensure existing chunks are deleted for idempotent re-indexing
    await supabase.from("code_chunks").delete().eq("repo_id", repoId);

    // 4. Fetch file tree recursively from GitHub
    const { data: treeData } = await octokit.rest.git.getTree({
      owner,
      repo: name,
      tree_sha: defaultBranch,
      recursive: "true",
    });

    const blobItems = (treeData.tree || []).filter(
      (item) => item.type === "blob" && item.path && isAllowedFile(item.path)
    ).slice(0, 120); // Cap ingestion at 120 files per repository

    const allChunks: CodeChunkInput[] = [];

    // 4. Fetch content & create line-numbered chunks
    for (const item of blobItems) {
      if (!item.path || !item.sha) continue;
      try {
        const { data: blobData } = await octokit.rest.git.getBlob({
          owner,
          repo: name,
          file_sha: item.sha,
        });

        let content = "";
        if (blobData.encoding === "base64") {
          content = Buffer.from(blobData.content, "base64").toString("utf-8");
        } else {
          content = blobData.content;
        }

        const chunks = chunkFileContent(item.path, content);
        allChunks.push(...chunks);
      } catch (fetchErr) {
        console.warn(`Failed to fetch file content for ${item.path}:`, fetchErr);
      }
    }

    // 5. Batch embed chunk contents using Gemini text-embedding-004
    const EMBED_BATCH_SIZE = 50;
    const chunkEmbeddings: number[][] = [];

    for (let i = 0; i < allChunks.length; i += EMBED_BATCH_SIZE) {
      const batch = allChunks.slice(i, i + EMBED_BATCH_SIZE);
      const values = batch.map((c) => c.content);

      const { embeddings } = await embedMany({
        model: google.textEmbeddingModel("gemini-embedding-001"),
        values,
        providerOptions: {
          google: {
            outputDimensionality: 768,
          },
        },
      });

      chunkEmbeddings.push(...embeddings);
    }

    // 6. Insert chunks into code_chunks
    const dbRows = allChunks.map((chunk, idx) => ({
      repo_id: repoId,
      user_id: userId,
      file_path: chunk.file_path,
      start_line: chunk.start_line,
      end_line: chunk.end_line,
      content: chunk.content,
      embedding: chunkEmbeddings[idx],
    }));

    const INSERT_BATCH_SIZE = 100;
    for (let i = 0; i < dbRows.length; i += INSERT_BATCH_SIZE) {
      const batch = dbRows.slice(i, i + INSERT_BATCH_SIZE);
      const { error: insertError } = await supabase
        .from("code_chunks")
        .insert(batch);

      if (insertError) {
        throw new Error(`Failed to insert code chunks: ${insertError.message}`);
      }
    }

    // 7. Update repository status to 'ready'
    const { data: updatedRepo, error: updateError } = await supabase
      .from("repositories")
      .update({
        status: "ready",
        chunk_count: allChunks.length,
      })
      .eq("id", repoId)
      .select()
      .single();

    if (updateError || !updatedRepo) {
      throw new Error(`Failed to update repo status: ${updateError?.message}`);
    }

    return updatedRepo as Repository;
  } catch (err) {
    await supabase
      .from("repositories")
      .update({ status: "failed" })
      .eq("id", repoId);
    throw err;
  }
}

