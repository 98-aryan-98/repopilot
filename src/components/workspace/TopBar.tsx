"use client";

import React, { useState, useEffect } from "react";
import { Repository } from "@/types";
import { signInWithGitHub } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";

interface TopBarProps {
  repositories: Repository[];
  selectedRepoId: string;
  setSelectedRepoId: (id: string) => void;
  onIngestSuccess: (repo: Repository) => void;
  user: any;
}

export function TopBar({
  repositories,
  selectedRepoId,
  setSelectedRepoId,
  onIngestSuccess,
  user: initialUser,
}: TopBarProps) {
  const [repoUrl, setRepoUrl] = useState("");
  const [isIngesting, setIsIngesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [user, setUser] = useState<any>(initialUser);
  const router = useRouter();

  useEffect(() => {
    setUser(initialUser);
  }, [initialUser]);

  useEffect(() => {
    const supabase = createClient();

    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) {
        setUser(user);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      if (session?.user) {
        router.refresh();
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [router]);

  const handleIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoUrl.trim() || isIngesting) return;

    setIsIngesting(true);
    setError(null);

    try {
      const res = await fetch("/api/repos/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoUrl }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to ingest repository");
      }

      if (data.repository) {
        onIngestSuccess(data.repository);
        setRepoUrl("");
      }
    } catch (err: any) {
      setError(err.message || "Ingest failed");
    } finally {
      setIsIngesting(false);
    }
  };

  const handleSignIn = async () => {
    try {
      await signInWithGitHub();
    } catch (err: any) {
      setError(err.message || "Sign in failed");
    }
  };

  return (
    <header className="flex items-center justify-between px-6 py-3 border-b border-zinc-800 bg-zinc-900/90 backdrop-blur text-zinc-100">
      <div className="flex items-center space-x-6">
        <div className="flex items-center space-x-2.5">
          <span className="font-bold text-base tracking-tight bg-gradient-to-r from-indigo-400 via-cyan-400 to-emerald-400 bg-clip-text text-transparent">
            RepoPilot
          </span>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-800/80 text-zinc-400 border border-zinc-700 font-mono">
            v1.0 workspace
          </span>
        </div>

        {/* Repository Selector */}
        <div className="flex items-center space-x-2">
          <label className="text-xs text-zinc-400 font-medium">Repo:</label>
          <select
            value={selectedRepoId}
            onChange={(e) => setSelectedRepoId(e.target.value)}
            className="bg-zinc-950 border border-zinc-800 rounded-md px-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 transition-colors"
          >
            <option value="">Select a repository...</option>
            {repositories.map((repo) => (
              <option key={repo.id} value={repo.id}>
                {repo.full_name} ({repo.status})
              </option>
            ))}
          </select>
        </div>

        {/* Ingest Form */}
        <form onSubmit={handleIngest} className="flex items-center space-x-2">
          <input
            type="text"
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            placeholder="https://github.com/owner/repo"
            disabled={isIngesting}
            className="bg-zinc-950 border border-zinc-800 rounded-md px-3 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 w-64 focus:outline-none focus:ring-1 focus:ring-indigo-500 transition-colors"
          />
          <button
            type="submit"
            disabled={isIngesting || !repoUrl.trim()}
            className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white px-3 py-1.5 rounded-md text-xs font-medium transition-colors shadow-sm"
          >
            {isIngesting ? "Indexing..." : "Index Repo"}
          </button>
        </form>
        {error && <span className="text-xs text-red-400 font-mono">{error}</span>}
      </div>

      {/* Auth State / Sign In */}
      <div className="flex items-center space-x-4">
        {user ? (
          <div className="flex items-center space-x-3">
            <span className="text-xs text-zinc-300 font-medium">{user.email || user.id}</span>
            <form action="/auth/signout" method="POST">
              <button
                type="submit"
                className="text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-200 px-3 py-1.5 rounded-md border border-zinc-700 transition-colors shadow-sm"
              >
                Sign Out
              </button>
            </form>
          </div>
        ) : (
          <button
            onClick={handleSignIn}
            className="text-xs bg-indigo-600 hover:bg-indigo-500 text-white px-3 py-1.5 rounded-md font-medium transition-colors shadow-sm"
          >
            Sign In with GitHub
          </button>
        )}
      </div>
    </header>
  );
}

