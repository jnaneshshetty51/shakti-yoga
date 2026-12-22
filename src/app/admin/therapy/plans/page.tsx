import TherapyPlansAdmin from "./TherapyPlansAdmin";

export const metadata = { title: "Therapy Allocation" };

/** Admin 1:1 Therapy allocation board. */
export default function TherapyPlansPage() {
    return (
        <div className="p-6">
            <header className="mb-6">
                <h1 className="text-xl font-semibold tracking-tight text-neutral-900">1:1 Therapy Allocation</h1>
                <p className="mt-1 text-sm text-neutral-600">
                    Assign each member a therapist and a recurring weekly schedule; reschedule, pause or complete plans.
                    Members never pick slots — every change notifies them.
                </p>
            </header>
            <TherapyPlansAdmin />
        </div>
    );
}
