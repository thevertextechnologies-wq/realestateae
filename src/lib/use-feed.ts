"use client";
import { useEffect, useState } from "react";
import { request } from "./store";
import type { Comment } from "./types";

/** What people wrote in a room, or under a card or ticket, refreshed every few seconds. `version` changes when there is news. */
export function useFeed(kind: "room" | "card" | "ticket", id: string, version: unknown) {
  const [items, setItems] = useState<Comment[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let gone = false;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      try { const fresh = await request<{ items: Comment[] }>(`feed/${kind}/${id}`); if (!gone) { setItems(fresh.items); setError(""); } }
      catch (e) { if (!gone) setError(e instanceof Error ? e.message : ""); }
    };
    void load();
    const every = setInterval(load, 4000);
    return () => { gone = true; clearInterval(every); };
  }, [kind, id, version]);
  return { items, error };
}
