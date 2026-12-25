"use client";

import React, { useState, useEffect } from "react";
import { Repository, CodeCitation, PendingHITLAction } from "@/types";
import { TopBar } from "@/components/workspace/TopBar";
import { ChatInterface } from "@/components/workspace/ChatInterface";
import { CodeInspector } from "@/components/workspace/CodeInspector";

export default function WorkspacePage() {
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState<string>("");
  const [citations, setCitations] = useState<CodeCitation[]>([]);
  const [selectedCitation, setSelectedCitation] = useState<CodeCitation | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingHITLAction | null>(null);
  const [user, setUser] = useState<any>(null);

  useEffect(() => {
    async function loadData() {
      try {
        const res = await fetch("/api/repos");
        if (res.ok) {
          const data = await res.json();
          if (data.repositories) {
            setRepositories(data.repositories);
            if (data.repositories.length > 0 && !selectedRepoId) {
              setSelectedRepoId(data.repositories[0].id);
            }
          }
          if (data.user) {
            setUser(data.user);
          }
        }
      } catch (err) {
        console.error("Failed to load repositories:", err);
      }
    }
    loadData();
  }, []);

  const handleIngestSuccess = (newRepo: Repository) => {
    setRepositories((prev) => [newRepo, ...prev]);
    setSelectedRepoId(newRepo.id);
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-zinc-950 text-zinc-100 font-sans selection:bg-indigo-500/30 selection:text-indigo-200">
      <TopBar
        repositories={repositories}
        selectedRepoId={selectedRepoId}
        setSelectedRepoId={setSelectedRepoId}
        onIngestSuccess={handleIngestSuccess}
        user={user}
      />
      <div className="flex flex-1 overflow-hidden relative">
        <div className="w-1/2 h-full flex flex-col border-r border-zinc-800">
          <ChatInterface
            citations={citations}
            setCitations={setCitations}
            selectedCitation={selectedCitation}
            setSelectedCitation={setSelectedCitation}
            pendingAction={pendingAction}
            setPendingAction={setPendingAction}
            repoId={selectedRepoId}
          />
        </div>
        <div className="w-1/2 h-full flex flex-col bg-zinc-950">
          <CodeInspector
            selectedCitation={selectedCitation}
            pendingAction={pendingAction}
            setPendingAction={setPendingAction}
          />
        </div>
      </div>
    </div>
  );
}


