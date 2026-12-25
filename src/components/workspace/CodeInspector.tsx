"use client";

import React, { useState, useEffect } from "react";
import { CodeCitation, PendingHITLAction } from "@/types";

interface CodeInspectorProps {
  selectedCitation: CodeCitation | null;
  pendingAction: PendingHITLAction | null;
  setPendingAction: (action: PendingHITLAction | null) => void;
}

export function CodeInspector({ selectedCitation, pendingAction, setPendingAction }: CodeInspectorProps) {
  const [commentBody, setCommentBody] = useState("");
  const [isExecuting, setIsExecuting] = useState(false);
  const [executionResult, setExecutionResult] = useState<{ status: string; url?: string } | null>(null);

  useEffect(() => {
    if (pendingAction?.proposed_payload?.body) {
      setCommentBody(pendingAction.proposed_payload.body);
      setExecutionResult(null);
    }
  }, [pendingAction]);

  const handleExecute = async (decision: "approve" | "reject") => {
    if (!pendingAction) return;
    setIsExecuting(true);
    setExecutionResult(null);

    try {
      const res = await fetch("/api/hitl/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actionId: pendingAction.id,
          repoFullName: pendingAction.repo_full_name,
          targetNumber: pendingAction.target_number,
          toolName: pendingAction.tool_name,
          payload: {
            body: commentBody,
            labels: pendingAction.proposed_payload.labels,
          },
          decision,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to execute HITL action");

      const newStatus = decision === "approve" ? "executed" : "rejected";
      setExecutionResult({ status: newStatus, url: data.url });
      setPendingAction({
        ...pendingAction,
        status: newStatus,
        proposed_payload: { ...pendingAction.proposed_payload, body: commentBody },
      });
    } catch (err: any) {
      alert(`Error executing action: ${err.message}`);
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-950 text-slate-100 overflow-hidden">
      {/* HITL Action Banner if pending or executed/rejected */}
      {pendingAction && (
        <div className="border-b border-amber-500/30 bg-amber-500/10 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <span className="px-2 py-0.5 text-xs rounded bg-amber-500/20 text-amber-300 font-semibold border border-amber-500/40 uppercase">
                HITL Approval Required
              </span>
              <span className="text-xs text-slate-300 font-mono">
                {pendingAction.repo_full_name} #{pendingAction.target_number}
              </span>
            </div>
            <span
              className={`text-xs px-2 py-0.5 rounded font-mono uppercase ${
                (executionResult?.status || pendingAction.status) === "executed"
                  ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                  : (executionResult?.status || pendingAction.status) === "rejected"
                  ? "bg-rose-500/20 text-rose-400 border border-rose-500/30"
                  : "bg-amber-500/20 text-amber-300 border border-amber-500/30"
              }`}
            >
              {executionResult?.status || pendingAction.status}
            </span>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">Proposed Comment Payload ({pendingAction.tool_name}):</label>
            <textarea
              value={commentBody}
              onChange={(e) => setCommentBody(e.target.value)}
              disabled={isExecuting || pendingAction.status === "executed" || pendingAction.status === "rejected"}
              rows={4}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-xs text-slate-200 font-mono focus:outline-none focus:ring-1 focus:ring-amber-500"
            />
          </div>

          {((executionResult?.status || pendingAction.status) === "pending_approval") && (
            <div className="flex items-center space-x-2 pt-1">
              <button
                onClick={() => handleExecute("approve")}
                disabled={isExecuting}
                className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-2 rounded-lg text-xs font-medium transition-colors"
              >
                {isExecuting ? "Executing..." : "Approve & Post to GitHub"}
              </button>
              <button
                onClick={() => handleExecute("reject")}
                disabled={isExecuting}
                className="bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-2 rounded-lg text-xs font-medium border border-slate-700 transition-colors"
              >
                Reject
              </button>
            </div>
          )}

          {executionResult?.url && (
            <div className="text-xs text-emerald-400 pt-1">
              Successfully posted!{" "}
              <a href={executionResult.url} target="_blank" rel="noreferrer" className="underline hover:text-emerald-300 font-mono">
                View on GitHub →
              </a>
            </div>
          )}
        </div>
      )}

      {/* Code Citation Inspector */}
      <div className="px-4 py-3 border-b border-slate-800 bg-slate-900/50 flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-sm font-mono text-indigo-300">
            {selectedCitation ? selectedCitation.file_path : "No citation selected"}
          </h3>
          {selectedCitation && (
            <p className="text-xs text-slate-400 mt-0.5">
              Lines {selectedCitation.start_line} – {selectedCitation.end_line} • Score: {selectedCitation.score.toFixed(3)}
            </p>
          )}
        </div>
      </div>
      <div className="flex-1 overflow-auto p-4 bg-slate-950 font-mono text-xs">
        {selectedCitation ? (
          <pre className="text-slate-200 bg-slate-900/80 border border-slate-800 rounded-lg p-4 overflow-x-auto leading-relaxed">
            <code>{selectedCitation.snippet}</code>
          </pre>
        ) : (
          <div className="flex flex-col h-full items-center justify-center text-slate-500 text-center">
            <p className="text-sm font-medium">No code citation selected</p>
            <p className="text-xs text-slate-600 mt-1">Click any citation pill in chat to inspect source code snippet.</p>
          </div>
        )}
      </div>
    </div>
  );
}
