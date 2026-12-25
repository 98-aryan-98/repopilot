"use client";

import React, { useState } from "react";
import { CodeCitation, TaskIntent, PendingHITLAction } from "@/types";

interface ChatInterfaceProps {
  citations: CodeCitation[];
  setCitations: (c: CodeCitation[]) => void;
  selectedCitation: CodeCitation | null;
  setSelectedCitation: (c: CodeCitation | null) => void;
  pendingAction: PendingHITLAction | null;
  setPendingAction: (a: PendingHITLAction | null) => void;
  repoId: string;
}

export function ChatInterface({
  setCitations,
  selectedCitation,
  setSelectedCitation,
  setPendingAction,
  repoId,
}: ChatInterfaceProps) {
  const decodeBase64Header = (base64Str: string) => {
    try {
      const binString = atob(base64Str);
      const bytes = Uint8Array.from(binString, (m) => m.codePointAt(0)!);
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return null;
    }
  };
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [currentIntent, setCurrentIntent] = useState<TaskIntent | undefined>();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !repoId || isLoading) return;

    const userMsg = { id: Date.now().toString(), role: "user", content: input };
    setMessages((prev) => [...prev, userMsg]);
    const query = input;
    setInput("");
    setIsLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoId, message: query }),
      });

      if (!res.ok) throw new Error("API error");

      const intent = res.headers.get("X-Agent-Intent") as TaskIntent;
      const cHeader = res.headers.get("X-Agent-Citations");
      const pHeader = res.headers.get("X-Agent-Pending-Action");

      if (intent) setCurrentIntent(intent);
      let parsedCitations: CodeCitation[] = [];
      if (cHeader) {
        parsedCitations = decodeBase64Header(cHeader) || [];
        setCitations(parsedCitations);
        if (parsedCitations.length > 0 && !selectedCitation) setSelectedCitation(parsedCitations[0]);
      }
      if (pHeader) {
        const decoded = decodeBase64Header(pHeader);
        if (decoded?.id) setPendingAction(decoded);
      }

      const reader = res.body?.getReader();
      const decoder = new TextDecoder();
      let content = "";
      const id = (Date.now() + 1).toString();
      setMessages((prev) => [...prev, { id, role: "assistant", content: "", citations: parsedCitations }]);

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          content += decoder.decode(value, { stream: true });
          setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, content } : m)));
        }
      }
    } catch (err: any) {
      setMessages((prev) => [...prev, { id: Date.now().toString(), role: "assistant", content: `Error: ${err.message}` }]);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-950 text-slate-100 border-r border-slate-800">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-slate-900/50">
        <span className="font-semibold text-sm">Agentic Chat</span>
        {currentIntent && (
          <span className="px-2 py-0.5 text-xs rounded bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 uppercase">
            {currentIntent}
          </span>
        )}
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.map((m) => (
          <div key={m.id} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
            <div className={`max-w-[85%] rounded-lg px-4 py-3 text-sm ${m.role === "user" ? "bg-indigo-600 text-white" : "bg-slate-900 border border-slate-800 text-slate-200"}`}>
              <div className="whitespace-pre-wrap">{m.content}</div>
              {m.citations?.length > 0 && (
                <div className="mt-3 pt-3 border-t border-slate-800 flex flex-wrap gap-1.5">
                  {m.citations.map((c: CodeCitation, i: number) => (
                    <button key={i} onClick={() => setSelectedCitation(c)} className="text-xs px-2 py-1 rounded bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700 font-mono">
                      {c.file_path}:{c.start_line}-{c.end_line}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
        {isLoading && <div className="text-slate-400 text-sm">Thinking...</div>}
      </div>
      <form onSubmit={handleSubmit} className="p-4 border-t border-slate-800 bg-slate-900/50 flex space-x-2">
        <input type="text" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask Q&A, triage issue, review PR..." disabled={isLoading || !repoId} className="flex-1 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-100" />
        <button type="submit" disabled={isLoading || !repoId || !input.trim()} className="bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-lg text-sm font-medium">Send</button>
      </form>
    </div>
  );
}
