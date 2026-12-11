import TherapyPlanView from "../TherapyPlanView";

export const metadata = { title: "My Therapy Schedule" };

/** The member's 1:1 therapy schedule — allocated by the Shakti team, never self-booked. */
export default function TherapySchedulePage() {
    return (
        <div className="mx-auto max-w-2xl px-4 py-8">
            <header className="mb-6">
                <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">My Therapy</h1>
                <p className="mt-1 text-sm text-neutral-600">Your therapist, weekly schedule and upcoming 1:1 sessions.</p>
            </header>
            <TherapyPlanView />
        </div>
    );
}
