"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";

interface Invoice {
    number: string;
    date: string;
    billedTo: { name: string; email: string };
    lineItem: string;
    amount: number;
    tax: number;
    currency: string;
    /** Present only when the order carried discounts; amount stays what was charged. */
    gross?: number;
    discounts?: { label: string; amount: number }[];
    reference: string;
    provider: string;
}

function money(amount: number, currency: string) {
    try {
        return new Intl.NumberFormat("en-IN", { style: "currency", currency, minimumFractionDigits: 2 }).format(amount);
    } catch {
        return `${currency} ${amount.toFixed(2)}`;
    }
}

export default function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    const [invoice, setInvoice] = useState<Invoice | null>(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        fetch(`/api/billing/invoice/${id}`)
            .then(async (r) => {
                const d = await r.json();
                if (!r.ok) throw new Error(d.error || "Could not load invoice");
                setInvoice(d.invoice);
            })
            .catch((e) => setError(e.message))
            .finally(() => setLoading(false));
    }, [id]);

    if (loading) return <div className="p-20 text-center text-gray-400">Loading invoice…</div>;
    if (error || !invoice) {
        return (
            <div className="max-w-2xl mx-auto p-8 text-center">
                <p className="text-gray-500 mb-4">{error || "Invoice not found."}</p>
                <Link href="/dashboard/billing" className="text-primary font-semibold hover:underline">← Back to billing</Link>
            </div>
        );
    }

    return (
        <div className="max-w-2xl mx-auto bg-white p-5 sm:p-8 rounded-2xl shadow-[0_1px_3px_rgba(16,24,40,0.04)] border border-gray-100 print:shadow-none print:border-0">
            <div className="flex flex-col sm:flex-row justify-between items-start gap-4 mb-8">
                <div>
                    <h1 className="font-serif text-2xl text-primary mb-2">Shakti Yoga Kendra</h1>
                    <p className="text-sm text-gray-500">LIG 77, Hudco 4th Main Rd, Doddangudde, Udupi, Karnataka 576102</p>
                    <p className="text-sm text-gray-500">contactus@shaktiyoga.in</p>
                </div>
                <div className="text-left sm:text-right shrink-0">
                    <h2 className="text-xl font-bold text-gray-800">INVOICE</h2>
                    <p className="text-sm text-gray-500">{invoice.number}</p>
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 sm:gap-8 mb-8">
                <div>
                    <h3 className="text-xs font-bold uppercase text-gray-500 mb-2">Bill To</h3>
                    <p className="font-medium">{invoice.billedTo.name}</p>
                    <p className="text-sm text-gray-600 break-words">{invoice.billedTo.email}</p>
                </div>
                <div className="text-left sm:text-right">
                    <h3 className="text-xs font-bold uppercase text-gray-500 mb-2">Date</h3>
                    <p className="font-medium">
                        {new Date(invoice.date).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}
                    </p>
                </div>
            </div>

            <div className="overflow-x-auto mb-8">
                <table className="w-full">
                    <thead>
                        <tr className="border-b-2 border-gray-200">
                            <th className="text-left py-3 text-xs font-bold uppercase text-gray-500">Description</th>
                            <th className="text-right py-3 text-xs font-bold uppercase text-gray-500">Amount</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                        <tr>
                            <td className="py-4">{invoice.lineItem}</td>
                            <td className="py-4 text-right font-medium whitespace-nowrap">
                                {money(invoice.gross ?? invoice.amount - invoice.tax, invoice.currency)}
                            </td>
                        </tr>
                        {(invoice.discounts ?? []).map((d) => (
                            <tr key={d.label}>
                                <td className="py-2 text-sm text-green-700">{d.label}</td>
                                <td className="py-2 text-right text-sm text-green-700 whitespace-nowrap">
                                    &minus; {money(d.amount, invoice.currency)}
                                </td>
                            </tr>
                        ))}
                        {invoice.tax > 0 && (
                            <tr>
                                <td className="py-2 text-sm text-gray-500">GST</td>
                                <td className="py-2 text-right text-sm text-gray-500 whitespace-nowrap">{money(invoice.tax, invoice.currency)}</td>
                            </tr>
                        )}
                    </tbody>
                    <tfoot className="border-t-2 border-gray-200">
                        <tr>
                            <td className="py-4 font-bold">Total paid</td>
                            <td className="py-4 text-right font-bold text-lg whitespace-nowrap">{money(invoice.amount, invoice.currency)}</td>
                        </tr>
                    </tfoot>
                </table>
            </div>

            <p className="text-xs text-gray-400 mb-8">
                Paid via {invoice.provider} · Reference {invoice.reference}
            </p>

            <div className="flex flex-col sm:flex-row sm:justify-between items-center gap-4 print:hidden">
                <button
                    onClick={() => window.print()}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-full bg-primary text-white text-sm font-semibold hover:bg-primary/90 transition-colors"
                >
                    Print / Save PDF
                </button>
                <Link href="/dashboard/billing" className="text-sm text-gray-500 hover:text-primary transition-colors">
                    ← Back to billing
                </Link>
            </div>
        </div>
    );
}
