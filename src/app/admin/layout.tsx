"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useState } from "react";
import {
    LuSearch, LuMenu, LuX, LuChevronDown, LuLogOut, LuUserRound, LuSettings, LuArchive, LuCircleHelp,
} from "react-icons/lu";
import { CommandPalette, useCommandPalette } from "@/components/admin/CommandPalette";
import { NotificationsBell } from "@/components/admin/NotificationsBell";
import { ToastProvider } from "@/components/admin/Toast";
import { Menu, MenuItem, MenuLabel, MenuSep } from "@/components/admin/ui";
import { visibleNavGroups, type NavGroup } from "@/components/admin/nav";
import { AdminStudentProvider } from "@/context/AdminStudentContext";
import { GlobalStudentSelector } from "@/components/admin/GlobalStudentSelector";

function Avatar({ url, name }: { url?: string | null; name?: string | null }) {
    return (
        <div className="w-9 h-9 bg-brand/15 rounded-full flex items-center justify-center text-brand font-semibold text-xs overflow-hidden shrink-0">
            {url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt="" className="w-full h-full object-cover" />
            ) : (
                name?.charAt(0) || "A"
            )}
        </div>
    );
}

function NavList({
    groups,
    pathname,
    onNavigate,
}: {
    groups: NavGroup[];
    pathname: string;
    onNavigate?: () => void;
}) {
    return (
        <nav className="flex-1 px-3 py-2 overflow-y-auto">
            {groups.map((group) => (
                <div key={group.label} className="mb-3 last:mb-1">
                    <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-ink-subtle">
                        {group.label}
                    </div>
                    <div className="space-y-0.5">
                        {group.items.map((item) => {
                            const isActive = pathname === item.href;
                            const Icon = item.icon;
                            return (
                                <Link
                                    prefetch={false}
                                    key={item.href}
                                    href={item.href}
                                    onClick={onNavigate}
                                    className={`relative flex items-center gap-3 px-3 py-1.5 rounded-control text-sm font-medium transition-colors ${
                                        isActive
                                            ? "bg-brand/10 text-brand"
                                            : "text-ink-muted hover:bg-surface-hover hover:text-ink"
                                    }`}
                                >
                                    {isActive && (
                                        <span className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-0.5 rounded-r-full bg-brand" />
                                    )}
                                    <Icon className={`text-base shrink-0 ${isActive ? "text-brand" : "text-ink-subtle"}`} />
                                    {item.name}
                                </Link>
                            );
                        })}
                    </div>
                </div>
            ))}
        </nav>
    );
}

function UserMenu({
    url, name, tierLabel, onLogout,
}: { url?: string | null; name?: string | null; tierLabel: string; onLogout: () => void }) {
    return (
        <Menu
            trigger={
                <span className="flex items-center gap-1.5 pl-0.5 pr-1.5 py-0.5 rounded-full hover:bg-surface-hover transition-colors">
                    <Avatar url={url} name={name} />
                    <LuChevronDown className="w-4 h-4 text-ink-subtle" />
                </span>
            }
        >
            <MenuLabel>{name || "Admin"} · {tierLabel}</MenuLabel>
            <MenuItem href="/admin/settings" icon={LuSettings}>Settings</MenuItem>
            <MenuItem href="/admin/settings?tab=audit" icon={LuArchive}>Audit log</MenuItem>
            <MenuItem href="/dashboard" icon={LuUserRound}>My member view</MenuItem>
            <MenuSep />
            <MenuItem onClick={onLogout} icon={LuLogOut} tone="danger">Sign out</MenuItem>
        </Menu>
    );
}

function SidebarFooter({ url, name, tierLabel }: { url?: string | null; name?: string | null; tierLabel: string }) {
    return (
        <div className="p-3 border-t border-hairline">
            <div className="flex items-center gap-3 px-2 py-1.5">
                <Avatar url={url} name={name} />
                <div className="overflow-hidden">
                    <div className="text-sm font-semibold text-ink truncate">{name || "Admin"}</div>
                    <div className="text-xs text-ink-subtle truncate">{tierLabel}</div>
                </div>
            </div>
        </div>
    );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
    const pathname = usePathname();
    const { user, logout } = useAuth();
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const cmd = useCommandPalette();

    const isSuper = user?.tier === "super";
    const department = user?.department ?? null;
    const DEPT_LABEL: Record<string, string> = {
        CONTENT: "Content Team", SUPPORT: "Support Staff", TRAINER: "Everyday Trainer", THERAPIST: "Yoga Therapist",
    };
    const tierLabel = department
        ? DEPT_LABEL[department] ?? "Staff"
        : user?.tier === "staff" ? "Staff Admin" : "Super Admin";
    // A departmented staff account (Content Team / Support Staff) sees ONLY its
    // own department's items — this is their whole admin experience, not a
    // filtered version of the full one. A full admin (no department) sees
    // everything except superOnly items, as before.
    const groups = visibleNavGroups(department, isSuper);
    const isBlogEditor = pathname.startsWith("/admin/blog/");

    return (
        <AdminStudentProvider>
            <ToastProvider>
                <div data-app-shell className="w-full min-h-screen flex bg-surface">
                    {/* Desktop sidebar */}
                    <aside className="w-64 bg-surface border-r border-hairline hidden lg:flex flex-col fixed h-full z-10">
                        <div className="px-5 pt-5 pb-3">
                            <Link href="/" className="text-xl font-semibold text-brand tracking-tight">
                                Shakti<span className="text-secondary">.</span>
                            </Link>
                            <button
                                onClick={() => cmd.setIsOpen(true)}
                                className="mt-3 w-full flex items-center gap-2 px-3 py-2 rounded-control border border-hairline text-xs text-ink-subtle hover:border-brand/30 hover:text-ink-muted transition-colors"
                            >
                                <LuSearch className="text-sm" />
                                <span className="flex-1 text-left">Quick search…</span>
                                <kbd className="px-1.5 py-0.5 bg-black/[0.05] rounded text-[10px]">⌘K</kbd>
                            </button>
                        </div>

                        <NavList groups={groups} pathname={pathname} />
                        <SidebarFooter url={user?.avatarUrl} name={user?.name} tierLabel={tierLabel} />
                    </aside>

                    {/* Mobile drawer */}
                    {isMenuOpen && (
                        <div className="lg:hidden fixed inset-0 bg-black/50 z-40 animate-fade-in" onClick={() => setIsMenuOpen(false)} />
                    )}
                    <aside
                        className={`lg:hidden fixed left-0 top-0 h-full w-64 bg-surface border-r border-hairline z-50 transform transition-transform duration-300 ease-in-out flex flex-col ${isMenuOpen ? "translate-x-0" : "-translate-x-full"}`}
                    >
                        <div className="px-5 pt-5 pb-3 flex items-start justify-between">
                            <Link href="/" className="text-xl font-semibold text-brand tracking-tight" onClick={() => setIsMenuOpen(false)}>
                                Shakti<span className="text-secondary">.</span>
                            </Link>
                            <button onClick={() => setIsMenuOpen(false)} className="p-2 -mr-2 hover:bg-surface-hover rounded-control" aria-label="Close menu">
                                <LuX className="w-5 h-5 text-ink-muted" />
                            </button>
                        </div>
                        <div className="px-4 pb-2">
                            <GlobalStudentSelector />
                        </div>
                        <NavList groups={groups} pathname={pathname} onNavigate={() => setIsMenuOpen(false)} />
                        <SidebarFooter url={user?.avatarUrl} name={user?.name} tierLabel={tierLabel} />
                    </aside>

                    {/* Main */}
                    <div className="flex-1 lg:ml-64 flex flex-col min-w-0 w-full">
                        {!isBlogEditor && (
                            <header className="sticky top-0 z-30 bg-surface-sunken/85 backdrop-blur-md border-b border-hairline">
                                <div className="flex items-center gap-1.5 sm:gap-3 px-3.5 sm:px-6 lg:px-8 h-16 w-full">
                                    <button
                                        className="lg:hidden p-2 -ml-1.5 shrink-0 text-ink-muted hover:bg-surface-hover rounded-control"
                                        onClick={() => setIsMenuOpen(true)}
                                        aria-label="Open menu"
                                    >
                                        <LuMenu className="w-6 h-6" />
                                    </button>
                                    <button
                                        onClick={() => cmd.setIsOpen(true)}
                                        className="min-w-0 flex-1 max-w-xs sm:max-w-md lg:max-w-xl flex items-center gap-2 sm:gap-2.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-full bg-surface border border-hairline text-xs sm:text-sm text-ink-subtle hover:border-brand/30 transition-colors"
                                    >
                                        <LuSearch className="text-base shrink-0" />
                                        <span className="flex-1 text-left truncate">
                                            <span className="sm:hidden">Search…</span>
                                            <span className="hidden sm:inline">Search pages, actions…</span>
                                        </span>
                                        <kbd className="hidden sm:inline px-1.5 py-0.5 bg-black/[0.05] rounded text-[10px]">⌘K</kbd>
                                    </button>

                                    {/* Everywhere Student Dropdown */}
                                    {/* On phones it lives in the side menu, so search keeps room */}
                                    <div className="shrink-0 hidden sm:block">
                                        <GlobalStudentSelector />
                                    </div>

                                    <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                                        {user?.role === "admin" && !department && <NotificationsBell key={user.id} />}
                                        <a
                                            href="/contact"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="hidden sm:flex p-2 text-ink-subtle hover:bg-surface-hover rounded-full transition-colors"
                                            aria-label="Help & support"
                                            title="Help & support"
                                        >
                                            <LuCircleHelp className="w-5 h-5" />
                                        </a>
                                        <UserMenu url={user?.avatarUrl} name={user?.name} tierLabel={tierLabel} onLogout={() => logout()} />
                                    </div>
                                </div>
                            </header>
                        )}

                        <main className={`w-full min-w-0 flex-1 flex flex-col ${isBlogEditor ? "" : "px-3.5 sm:px-6 lg:px-8 py-4 sm:py-6"}`}>{children}</main>
                    </div>

                    <CommandPalette isOpen={cmd.isOpen} onClose={() => cmd.setIsOpen(false)} department={department} isSuper={isSuper} />
                </div>
            </ToastProvider>
        </AdminStudentProvider>
    );
}
