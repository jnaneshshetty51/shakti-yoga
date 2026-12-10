"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LuLifeBuoy, LuSend } from "react-icons/lu";
import Link from "next/link";
import { PageHeader, PageLoading, Card, Button, Badge, ErrorState } from "@/components/ui";

interface Message {
    id: string;
    senderRole: string;
    body: string;
    createdAt: string;
}

interface Conversation {
    id: string;
    subject: string | null;
    status: "OPEN" | "CLOSED";
    messages: Message[];
}

export default function SupportPage() {
    const [conversation, setConversation] = useState<Conversation | null | undefined>(undefined);
    const [subject, setSubject] = useState("");
    const [draft, setDraft] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const bottomRef = useRef<HTMLDivElement>(null);

    const load = useCallback(async () => {
        try {
            const res = await fetch("/api/support", { cache: "no-store" });
            if (!res.ok) throw new Error(String(res.status));
            const data = await res.json();
            setConversation(data.conversation ?? null);
            setLoadError(null);
        } catch {
            setLoadError("Could not load your support conversation.");
        }
    }, []);

    useEffect(() => { load(); }, [load]);
    useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [conversation?.messages.length]);

    const startConversation = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!draft.trim()) return;
        setBusy(true);
        setError(null);
        try {
            const res = await fetch("/api/support", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ subject: subject.trim() || null, message: draft.trim() }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Could not start conversation");
            setConversation(data.conversation);
            setDraft(""); setSubject("");
        } catch (e2) {
            setError(e2 instanceof Error ? e2.message : "Could not start conversation");
        } finally {
            setBusy(false);
        }
    };

    const reply = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!draft.trim() || !conversation) return;
        setBusy(true);
        setError(null);
        try {
            const res = await fetch(`/api/support/${conversation.id}/messages`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ message: draft.trim() }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Could not send message");
            setConversation(data.conversation);
            setDraft("");
        } catch (e2) {
            setError(e2 instanceof Error ? e2.message : "Could not send message");
        } finally {
            setBusy(false);
        }
    };

    const closeConversation = async () => {
        if (!conversation) return;
        setBusy(true);
        setError(null);
        try {
            const res = await fetch(`/api/support/${conversation.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ status: "CLOSED" }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Could not resolve conversation");
            setConversation(data.conversation);
        } catch (e2) {
            setError(e2 instanceof Error ? e2.message : "Could not resolve conversation");
        } finally {
            setBusy(false);
        }
    };

    if (conversation === undefined && loadError) return <ErrorState message={loadError} onRetry={load} />;
    if (conversation === undefined) return <PageLoading title="Support" />;

    const isOpen = conversation?.status === "OPEN";

    return (
        <div className="max-w-2xl">
            <PageHeader title="Support" subtitle="Ask us anything — a real person from the Shakti team will reply here.">
                <Link href="/dashboard/faq" className="rounded-full border border-primary/30 px-4 py-2 text-sm font-semibold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Search FAQs</Link>
            </PageHeader>

            {error && <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">{error}</div>}

            {conversation && (
                <Card padded className="mb-4">
                    <div className="flex items-center justify-between gap-3 mb-3">
                        <span className="font-semibold text-gray-800 min-w-0 truncate">{conversation.subject || "Your conversation"}</span>
                        <div className="flex items-center gap-2.5 shrink-0">
                            <Badge tone={isOpen ? "blue" : "gray"}>{isOpen ? "Open" : "Closed"}</Badge>
                            {isOpen && (
                                <button
                                    onClick={closeConversation}
                                    disabled={busy}
                                    className="text-xs font-semibold text-gray-400 hover:text-gray-700 underline transition-colors disabled:opacity-50"
                                >
                                    Mark resolved
                                </button>
                            )}
                        </div>
                    </div>
                    <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                        {conversation.messages.map((m) => (
                            <div key={m.id} className={`flex ${m.senderRole === "member" ? "justify-end" : "justify-start"}`}>
                                <div className={`max-w-[80%] rounded-2xl px-4 py-2 text-sm ${
                                    m.senderRole === "member" ? "bg-primary text-white" : "bg-gray-100 text-gray-700"
                                }`}>
                                    {m.body}
                                </div>
                            </div>
                        ))}
                        <div ref={bottomRef} />
                    </div>
                </Card>
            )}

            {!conversation || !isOpen ? (
                <Card padded>
                    {conversation && !isOpen && (
                        <p className="text-sm text-gray-500 mb-3">
                            That conversation is closed. Start a new one below.
                        </p>
                    )}
                    <form onSubmit={startConversation} className="space-y-3">
                        <input
                            placeholder="Subject (optional)"
                            value={subject}
                            onChange={(e) => setSubject(e.target.value)}
                            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                        />
                        <textarea
                            required
                            placeholder="How can we help?"
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            rows={4}
                            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                        />
                        <Button type="submit" disabled={busy} icon={LuLifeBuoy}>
                            {busy ? "Sending…" : "Start conversation"}
                        </Button>
                    </form>
                </Card>
            ) : (
                <form onSubmit={reply} className="flex gap-2">
                    <input
                        placeholder="Type a message…"
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        className="flex-1 px-3 py-2 border border-gray-200 rounded-full text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                    />
                    <Button type="submit" disabled={busy || !draft.trim()} icon={LuSend} aria-label="Send message" />
                </form>
            )}
        </div>
    );
}
