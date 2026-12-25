export interface Repository {
    id: string;
    user_id: string;
    owner: string;
    name: string;
    full_name: string;
    default_branch: string;
    status: "indexing" | "ready" | "failed";
    chunk_count: number;
    created_at: string;
}

export interface CodeCitation {
    file_path: string;
    start_line: number;
    end_line: number;
    snippet: string;
    score: number;
}

export type TaskIntent = "code_qa" | "issue_triage" | "pr_review";

export interface PendingHITLAction {
    id: string;
    tool_name: "post_pr_comment" | "label_issue";
    repo_full_name: string;
    target_number: number; // PR or Issue number
    proposed_payload: {
        body: string;
        labels?: string[];
    };
    status: "pending_approval" | "approved" | "rejected" | "executed";
}

export interface AgentResponse {
    answer: string;
    intent: TaskIntent;
    citations: CodeCitation[];
    pending_action?: PendingHITLAction;
    cache_hit: boolean;
    latency_ms: number;
}
