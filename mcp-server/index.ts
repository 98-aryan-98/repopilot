import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { Octokit } from "octokit";

const githubToken = process.env.GITHUB_TOKEN;
const octokit = new Octokit({ auth: githubToken });

const server = new Server(
  {
    name: "repopilot-mcp-server",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "get_pr_diff",
        description: "Fetches pull request metadata and changed file diffs for a given owner, repo, and pull_number.",
        inputSchema: {
          type: "object",
          properties: {
            owner: { type: "string", description: "Repository owner" },
            repo: { type: "string", description: "Repository name" },
            pull_number: { type: "number", description: "Pull request number" },
          },
          required: ["owner", "repo", "pull_number"],
        },
      },
      {
        name: "list_issues",
        description: "Lists open issues or pull requests for a given owner, repo, and state.",
        inputSchema: {
          type: "object",
          properties: {
            owner: { type: "string", description: "Repository owner" },
            repo: { type: "string", description: "Repository name" },
            state: { type: "string", enum: ["open", "closed", "all"], description: "Issue state" },
          },
          required: ["owner", "repo"],
        },
      },
      {
        name: "post_pr_comment",
        description: "Posts a review or issue comment on a pull request or issue.",
        inputSchema: {
          type: "object",
          properties: {
            owner: { type: "string", description: "Repository owner" },
            repo: { type: "string", description: "Repository name" },
            issue_number: { type: "number", description: "PR or issue number" },
            body: { type: "string", description: "Markdown comment body" },
          },
          required: ["owner", "repo", "issue_number", "body"],
        },
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    if (name === "get_pr_diff") {
      const schema = z.object({
        owner: z.string(),
        repo: z.string(),
        pull_number: z.number(),
      });
      const parsed = schema.parse(args);

      const pr = await octokit.rest.pulls.get({
        owner: parsed.owner,
        repo: parsed.repo,
        pull_number: parsed.pull_number,
      });

      const files = await octokit.rest.pulls.listFiles({
        owner: parsed.owner,
        repo: parsed.repo,
        pull_number: parsed.pull_number,
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                title: pr.data.title,
                state: pr.data.state,
                user: pr.data.user?.login,
                diff_url: pr.data.diff_url,
                changed_files: files.data.map((f) => ({
                  filename: f.filename,
                  status: f.status,
                  additions: f.additions,
                  deletions: f.deletions,
                  patch: f.patch,
                })),
              },
              null,
              2
            ),
          },
        ],
      };
    }

    if (name === "list_issues") {
      const schema = z.object({
        owner: z.string(),
        repo: z.string(),
        state: z.enum(["open", "closed", "all"]).optional().default("open"),
      });
      const parsed = schema.parse(args);

      const issues = await octokit.rest.issues.listForRepo({
        owner: parsed.owner,
        repo: parsed.repo,
        state: parsed.state,
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              issues.data.map((i) => ({
                number: i.number,
                title: i.title,
                state: i.state,
                user: i.user?.login,
                created_at: i.created_at,
                html_url: i.html_url,
              })),
              null,
              2
            ),
          },
        ],
      };
    }

    if (name === "post_pr_comment") {
      const schema = z.object({
        owner: z.string(),
        repo: z.string(),
        issue_number: z.number(),
        body: z.string(),
      });
      const parsed = schema.parse(args);

      const res = await octokit.rest.issues.createComment({
        owner: parsed.owner,
        repo: parsed.repo,
        issue_number: parsed.issue_number,
        body: parsed.body,
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                status: "success",
                comment_url: res.data.html_url,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    throw new Error(`Unknown tool: ${name}`);
  } catch (error: any) {
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({ error: error.message || String(error) }),
        },
      ],
      isError: true,
    };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("RepoPilot MCP Server running on stdio");
}

main().catch((err) => {
  console.error("Fatal error in MCP server:", err);
  process.exit(1);
});
