import { Suspense } from "react";
import PageHeader from "@/components/PageHeader";
import ContactForm from "./ContactForm";
import { getSocialLinks, isVerifiedWhatsAppChannelUrl } from "@/lib/settings";

import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "Contact",
    description: "Questions about classes, therapy or your membership? Reach the Shakti Yoga team.",
    alternates: { canonical: "/contact" },
};

const BUSINESS_WHATSAPP_URL = "https://wa.me/917760222478";

export default async function ContactPage() {
    const social = await getSocialLinks();
    const enquiryWhatsAppUrl = social.whatsapp?.startsWith("https://") ? social.whatsapp : BUSINESS_WHATSAPP_URL;
    const hasVerifiedChannel = isVerifiedWhatsAppChannelUrl(social.whatsappChannel);

    return (
        <main>
            <PageHeader
                title="Get in Touch"
                subtitle="We are here to answer your questions and guide you on your yoga journey."
            />

            <section className="py-20 px-4 sm:px-8 bg-background">
                <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-16">
                    <div>
                        <h2 className="font-serif text-3xl text-primary mb-8">Contact Information</h2>
                        <div className="space-y-6 font-sans text-text/80">
                            <div>
                                <h3 className="font-bold text-lg text-text mb-2">Address</h3>
                                <p>
                                    LIG 77, Hudco 4th Main Rd, near Netaji Nandanavana Park,
                                    <br />
                                    Karnataka Housing Board Colony, Doddangudde,
                                    <br />
                                    Udupi, Karnataka 576102
                                </p>
                            </div>
                            <div>
                                <h3 className="font-bold text-lg text-text mb-2">Email</h3>
                                <p>contactus@shaktiyoga.in</p>
                            </div>
                            <div>
                                <h3 className="font-bold text-lg text-text mb-2">Phone / WhatsApp</h3>
                                <p>+91 7760222478</p>
                            </div>
                            <div>
                                <h3 className="font-bold text-lg text-text mb-2">Office Hours</h3>
                                <p>Mon - Fri: 9:00 AM - 6:00 PM IST</p>
                            </div>
                        </div>

                        <div className="mt-12 grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="p-6 bg-accent/30 rounded-xl border border-primary/10 flex flex-col justify-between">
                                <div>
                                    <h3 className="font-serif text-xl text-primary mb-2">Classes &amp; Fee Enquiries</h3>
                                    <p className="font-sans text-sm text-text/80 mb-5">
                                        Ask about batch timings, 1:1 yoga therapy, or membership fees on WhatsApp.
                                    </p>
                                </div>
                                <a
                                    href={enquiryWhatsAppUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center justify-center px-5 py-2.5 bg-green-700 text-white text-sm font-bold rounded-lg hover:bg-green-800 transition-colors text-center"
                                >
                                    Chat with Shakti Yoga
                                </a>
                            </div>

                            <div className="p-6 bg-white rounded-xl border border-primary/15 flex flex-col justify-between">
                                <div>
                                    <h3 className="font-serif text-xl text-secondary mb-2">Arogyamayam Community</h3>
                                    <p className="font-sans text-sm text-text/80 mb-5">
                                        Daily practice tips, wellness notes, and community updates on WhatsApp Channels.
                                    </p>
                                </div>
                                {hasVerifiedChannel ? (
                                    <a
                                        href={social.whatsappChannel}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center justify-center px-5 py-2.5 border-2 border-primary text-primary text-sm font-bold rounded-lg hover:bg-primary hover:text-white transition-colors text-center"
                                    >
                                        Follow Arogyamayam
                                    </a>
                                ) : (
                                    <p className="font-sans text-xs text-text/60 bg-accent/20 rounded-lg px-3.5 py-2.5 border border-primary/10">
                                        Channel invite link is being updated — check back shortly for the verified Arogyamayam link.
                                    </p>
                                )}
                            </div>
                        </div>
                    </div>

                    <Suspense fallback={<div className="bg-white p-8 rounded-lg shadow-lg border-t-4 border-primary h-[520px]" />}>
                        <ContactForm />
                    </Suspense>
                </div>
            </section>
        </main>
    );
}
