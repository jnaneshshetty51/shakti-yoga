import Link from "next/link";

export default function TrialConfirmationPage() {
    return (
        <main className="min-h-screen flex items-center justify-center bg-primary/5 py-20 px-4">
            <div className="max-w-xl w-full bg-white p-10 rounded-lg shadow-xl text-center border-t-4 border-secondary">
                <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center text-3xl mx-auto mb-6">
                    ✓
                </div>

                <h1 className="font-serif text-3xl text-primary mb-4">Your Free Trial Is Active</h1>
                <p className="text-text/70 mb-8">
                    You have access to 1 live Everyday Yoga group class. Your dashboard shows today&apos;s class and the schedule.
                </p>

                <div className="bg-gray-50 p-6 rounded-lg border border-gray-100 mb-8 text-left">
                    <h3 className="font-bold text-gray-800 mb-4 text-sm uppercase tracking-widest">Next Steps</h3>
                    <ul className="space-y-3 text-sm text-gray-600">
                        <li className="flex items-start gap-3">
                            <span className="text-secondary font-bold">1.</span>
                            <span>Open your dashboard a few minutes before class and tap <strong>Join Google Meet</strong>.</span>
                        </li>
                        <li className="flex items-start gap-3">
                            <span className="text-secondary font-bold">2.</span>
                            <span>Join your batch&apos;s WhatsApp group for daily reminders.</span>
                        </li>
                        <li className="flex items-start gap-3">
                            <span className="text-secondary font-bold">3.</span>
                            <span>We&apos;ll email you before the trial ends — nothing is charged automatically.</span>
                        </li>
                    </ul>
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                    <Link
                        href="/dashboard/classes"
                        className="flex-1 block py-4 bg-primary text-white font-bold uppercase tracking-widest text-sm rounded text-center hover:bg-secondary transition-colors shadow-md"
                    >
                        Join Your Class
                    </Link>
                    <Link
                        href="/programs"
                        className="flex-1 block py-4 border-2 border-primary text-primary font-bold uppercase tracking-widest text-sm rounded text-center hover:bg-primary hover:text-white transition-colors"
                    >
                        Book Paid Classes
                    </Link>
                </div>
                <p className="mt-4 text-xs text-text/50">
                    You can start a paid membership today — there&apos;s no need to wait for your trial class to happen.
                </p>
            </div>
        </main>
    );
}
