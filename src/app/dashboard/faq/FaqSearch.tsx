"use client";

import { useState } from "react";
import Link from "next/link";
import { LuArrowUpRight, LuChevronDown, LuLifeBuoy, LuSearch } from "react-icons/lu";
import { FAQ_GROUPS, searchClientFaqs, type ClientFaq, type FaqGroup } from "@/lib/client-faq";

function Answers({ items }: { items: ClientFaq[] }) {
    return <div className="space-y-2">{items.map(item => (
        <details key={item.id} id={item.id} className="group scroll-mt-24 rounded-2xl border border-gray-200 bg-white open:border-primary/30">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 rounded-2xl px-4 py-3.5 text-sm font-semibold text-gray-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:px-5 [&::-webkit-details-marker]:hidden">
                <span>{item.question}</span>
                <LuChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-primary transition-transform group-open:rotate-180 motion-reduce:transition-none" />
            </summary>
            <div className="border-t border-gray-100 px-4 pb-4 pt-3.5 text-sm leading-relaxed text-gray-700 sm:px-5">
                <ol className="ml-5 list-decimal space-y-2 pl-1">{item.steps.map(step => <li key={step}>{step}</li>)}</ol>
                <Link href={item.link.href} className="mt-4 inline-flex min-h-9 items-center gap-1.5 rounded-sm font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                    {item.link.label}<LuArrowUpRight aria-hidden="true" className="h-4 w-4" />
                </Link>
            </div>
        </details>
    ))}</div>;
}

export default function FaqSearch() {
    const [query, setQuery] = useState("");
    const [topic, setTopic] = useState<FaqGroup | "all">("all");
    const results = searchClientFaqs(query, topic);
    const searching = Boolean(query.trim());
    return (
        <div className="mx-auto max-w-4xl space-y-7 pb-8">
            <header className="rounded-3xl border border-primary/15 bg-primary/5 px-5 py-6 sm:px-8 sm:py-8">
                <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-primary">Client help centre</p>
                <h1 className="font-serif text-3xl text-gray-900 sm:text-4xl">Frequently asked questions</h1>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-gray-600">Step-by-step help for booking a class, managing your plan and using your Shakti Yoga account.</p>
                <div role="search" className="mt-5">
                    <label htmlFor="client-faq-search" className="mb-1.5 block text-sm font-semibold text-gray-800">Search FAQs</label>
                    <div className="relative">
                        <LuSearch aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" />
                        <input id="client-faq-search" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Try “family invite”, “class link” or “invoice”" className="min-h-12 w-full rounded-xl border border-gray-300 bg-white py-3 pl-11 pr-4 text-base text-gray-900 placeholder:text-gray-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" />
                    </div>
                </div>
            </header>
            <div>
                <div role="group" aria-label="FAQ topic" className="flex flex-wrap gap-2">
                    {[{ id: "all" as const, title: "All topics" }, ...FAQ_GROUPS].map(group => (
                        <button key={group.id} type="button" aria-pressed={topic === group.id} onClick={() => setTopic(group.id)}
                            className={"min-h-10 rounded-full border px-3.5 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary " +
                                (topic === group.id ? "border-primary bg-primary text-white" : "border-gray-200 bg-white text-gray-700 hover:border-primary/40")}>
                            {group.title}
                        </button>
                    ))}
                </div>
                <p aria-live="polite" aria-atomic="true" className="mt-3 text-sm text-gray-600">{results.length} {results.length === 1 ? "question" : "questions"}{searching ? " found" : ""}</p>
            </div>
            {results.length === 0 ? (
                <div className="rounded-2xl border border-gray-200 bg-white p-5 text-sm text-gray-700">
                    <p className="font-semibold text-gray-900">No matching questions</p>
                    <p className="mt-1">Try a shorter phrase or search across all topics.</p>
                    <button type="button" onClick={() => { setQuery(""); setTopic("all"); }} className="mt-3 min-h-9 rounded-sm font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Clear search and filters</button>
                </div>
            ) : searching ? (
                <section aria-label="Search results"><Answers items={results} /></section>
            ) : (
                FAQ_GROUPS.map(group => {
                    const items = results.filter(item => item.group === group.id);
                    return items.length > 0 && (
                        <section key={group.id} aria-labelledby={"faq-group-" + group.id}>
                            <h2 id={"faq-group-" + group.id} className="mb-2.5 text-base font-semibold text-gray-900">{group.title}</h2>
                            <Answers items={items} />
                        </section>
                    );
                })
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white p-4 sm:px-5">
                <div><p className="text-sm font-semibold text-gray-900">Still need help?</p><p className="text-sm text-gray-600">Tell our team what you were trying to do.</p></div>
                <Link href="/dashboard/support" className="inline-flex min-h-10 items-center gap-2 rounded-full border border-primary/30 px-4 py-2 text-sm font-semibold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                    <LuLifeBuoy aria-hidden="true" className="h-4 w-4" />Contact Support
                </Link>
            </div>
        </div>
    );
}
