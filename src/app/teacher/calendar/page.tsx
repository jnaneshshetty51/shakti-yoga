import TeacherCalendar from "./TeacherCalendar";

export const metadata = { title: "My Calendar" };

/** Therapist day/week/month calendar of assigned 1:1 sessions. */
export default function TeacherCalendarPage() {
    return (
        <div className="mx-auto max-w-3xl p-6">
            <header className="mb-6">
                <h1 className="text-xl font-semibold tracking-tight text-neutral-900">My 1:1 Calendar</h1>
                <p className="mt-1 text-sm text-neutral-600">Your assigned therapy sessions by day, week or month (IST).</p>
            </header>
            <TeacherCalendar />
        </div>
    );
}
