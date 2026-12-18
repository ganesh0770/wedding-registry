"use client";

import { useAuth } from "@/lib/auth-context";

import {
  CalendarDays,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  ShieldCheck,
  Settings,
  UserCircle,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

export function Navbar() {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  const [mobileOpen, setMobileOpen] = useState(false);

  // const closeMenu = () => setMobileOpen(false);
  const closeMenu = () => {
    setMobileOpen(false);
    setSettingsOpen(false);
  };

  // Automatically close drawer when navigating.
  useEffect(() => {
    closeMenu();
  }, [pathname]);

  // Prevent background scrolling while drawer is open.
  useEffect(() => {
    if (!mobileOpen) return;

    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;

    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMenu();
    };

    const handleResize = () => {
      if (window.innerWidth >= 768) closeMenu();
    };

    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleResize);

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;

      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleResize);
    };
  }, [mobileOpen]);

  const handleLogout = async () => {
    closeMenu();

    try {
      await logout();

      router.replace("/");
      router.refresh();
    } catch (error) {
      console.error("Logout failed:", error);

      window.alert(
        error instanceof Error
          ? error.message
          : "Could not sign out. Please try again.",
      );
    }
  };

  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);

  const authHref = (href: "/login" | "/signup") => {
    const invitePath = pathname?.startsWith("/w/") ? pathname : null;
    return invitePath ? `${href}?next=${encodeURIComponent(invitePath)}` : href;
  };

  const linkClass = (href: string) =>
    `inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors hover:underline hover:decoration-red-600 hover:underline-offset-4 ${
      isActive(href)
        ? "bg-rose-50 text-rose-900"
        : "text-stone-700 hover:bg-stone-100"
    }`;

  const mobileLinkClass = (href: string) =>
    `flex w-full items-center gap-3 rounded-xl px-3 py-3.5 text-sm font-medium transition-colors ${
      isActive(href)
        ? "bg-rose-50 text-rose-900"
        : "text-stone-700 hover:bg-stone-100"
    }`;

  // Authentication-based navigation.

  const primaryLinks = user
    ? [
        ...(!user.is_workspace_guest
          ? [
              {
                href: "/dashboard",
                label: "Manage",
                Icon: LayoutDashboard,
              },
              {
                href: "/workspace",
                label: "Planning",
                Icon: CalendarDays,
              },
            ]
          : []),

        {
          href: user.is_workspace_guest ? "/workspace" : "/chat",
          label: user.is_workspace_guest ? "Vendor chat" : "Chat",
          Icon: MessageCircle,
        },

        {
          href: "/claimed-gifts",
          label: "Claimed Gifts",
          // Icon: Gift,
        },
      ]
    : [
        {
          href: "/w/claire-and-julian",
          label: "Live Demo",
          // Icon: Gift,
        },
        {
          href: "/claimed-gifts",
          label: "Claim a Gift",
          // Icon: Gift,
        },
      ];

  return (
    <>
      {/* ================= HEADER ================= */}

      {/* Transparent */}
      {/* <header className="sticky top-0 z-40 w-full bg-[#FAF8F5]/95 backdrop-blur-xl"> */}

      {/* Transparent */}
      <header className="sticky top-0 z-40 w-full bg-transparent border-b border-transparent">
        <div className="flex h-16 w-full items-center gap-3 px-3 sm:px-6 lg:px-8">
          {/* SINGLE TWO-LINE MOBILE HAMBURGER */}

          <button
            type="button"
            onClick={() => setMobileOpen((open) => !open)}
            aria-expanded={mobileOpen}
            aria-controls="mobile-navigation-drawer"
            aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
            className="relative z-50 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-0 bg-transparent text-stone-900 shadow-none transition hover:bg-stone-900/5 focus-visible:ring-2 focus-visible:ring-rose-800 md:hidden"
          >
            <span className="relative block h-5 w-6">
              {/* First line */}

              <span
                  className={`absolute left-0 top-[5px] h-[2px] w-[60%] rounded-full bg-stone-900 transition-all duration-300 ${
                  mobileOpen ? "translate-y-[4px] rotate-45" : ""
                }`}
              />

              {/* Second line */}

              <span
                className={`absolute left-0 top-[13px] h-[2px] w-6 rounded-full bg-stone-900 transition-all duration-300 ${
                  mobileOpen ? "translate-y-[-4px] -rotate-45" : ""
                }`}
              />
            </span>
          </button>

          {/* DESKTOP BRAND */}

          <Link
            href={user ? "/dashboard" : "/"}
            className="hidden shrink-0 items-center gap-2.5 text-stone-900 md:flex"
          >
            <span className="grid h-9 w-9 place-items-center rounded-xl  text-white">
              <img
                src="/icon.svg"
                alt="EverGift logo"
                className="h-8 w-8 object-contain"
              />
            </span>

            <span className="font-serif text-xl tracking-tight">EverGift</span>
          </Link>
          {/* DESKTOP NAVIGATION */}

          <nav
            aria-label="Primary navigation"
            className="ml-auto hidden items-center gap-2 md:flex"
          >
            {loading ? (
              <span className="text-sm text-stone-400">Loading...</span>
            ) : (
              <>
                {primaryLinks.map(({ href, label, Icon }) => (
                  <Link
                    key={`${href}-${label}`}
                    href={href}
                    className={linkClass(href)}
                  >
                    {label}
                  </Link>
                ))}

                {user && !user.is_workspace_guest ? (
                  <>
                    <Link href="/profile" className={linkClass("/profile")}>
                      <UserCircle className="h-4 w-4" />
                      <span className="max-w-[160px] truncate">{user.full_name}</span>
                    </Link>
                    <Link href="/security" className={linkClass("/security")}>
                      <ShieldCheck className="h-4 w-4" />
                      Security
                    </Link>
                  </>
                ) : user?.is_workspace_guest ? (
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="rounded-xl border border-stone-300 px-3 py-2 text-sm hover:underline hover:decoration-red-600 hover:underline-offset-4"
                  >
                    Sign out
                  </button>
                ) : (
                  <>
                    <Link href={authHref("/login")} className={linkClass("/login")}>
                      Log in
                    </Link>

                    <Link
                      href={authHref("/signup")}
                      className="rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-medium text-white hover:underline hover:decoration-red-500 hover:underline-offset-4"
                    >
                      Sign up
                    </Link>
                  </>
                )}
              </>
            )}
          </nav>

          {/* MOBILE LOGIN */}

          {!loading && !user && (
            <Link
              href={authHref("/login")}
              className="ml-auto rounded-full border border-stone-200 bg-white/95 px-4 py-2 text-sm font-medium text-stone-800 shadow-md shadow-stone-900/10 backdrop-blur hover:bg-white md:hidden"
            >
              Log in
            </Link>
          )}
        </div>
      </header>

      {/* ================= FULL VIEWPORT BACKDROP ================= */}

      <div
        onClick={closeMenu}
        aria-hidden="true"
        className={`fixed inset-0 z-50 h-[100dvh] bg-black/50 backdrop-blur-md transition-opacity duration-300 ease-in-out md:hidden ${
          mobileOpen
            ? "visible opacity-100"
            : "invisible pointer-events-none opacity-0"
        }`}
      />

      {/* ================= LEFT COLLAPSIBLE SIDEBAR ================= */}

      <aside
        id="mobile-navigation-drawer"
        role="dialog"
        aria-modal={mobileOpen ? "true" : undefined}
        aria-label="Mobile navigation"
        aria-hidden={!mobileOpen}
        className={`fixed inset-y-[max(0.75rem,env(safe-area-inset-top))] bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3 z-[60] flex w-[min(88vw,320px)] flex-col overflow-hidden rounded-3xl border border-stone-200 bg-[#FAF8F5]/95 shadow-2xl backdrop-blur-2xl transition-transform duration-300 ease-in-out motion-reduce:transition-none md:hidden ${
          mobileOpen ? "translate-x-0" : "-translate-x-[calc(100%+1.5rem)]"
        }`}
        // className={`fixed left-0 top-0 z-[60] flex h-[100dvh] max-h-[100dvh] w-[min(88vw,230px)] flex-col overflow-hidden rounded-r-3xl border-r border-stone-200 bg-[#FAF8F5]/95 shadow-2xl backdrop-blur-2xl transition-transform duration-300 ease-in-out motion-reduce:transition-none md:hidden ${
        //   mobileOpen
        //     ? "translate-x-0"
        //     : "-translate-x-full"
        // }`}
      >
        {/* SIDEBAR HEADER */}

        <div className="flex shrink-0 items-center justify-between border-b border-stone-200 px-5 py-5">
          <div className="min-w-0">
            <h2 className="truncate font-serif text-xl text-stone-900">
              Welcome to EverGift
            </h2>
            <p className="mt-0.5 truncate text-xs text-stone-500">
              {user?.full_name || "Your celebration starts here"}
            </p>
          </div>

          {/* SIDEBAR COLLAPSE / CLOSE BUTTON */}

          <button
            type="button"
            onClick={closeMenu}
            aria-label="Close sidebar"
            tabIndex={mobileOpen ? 0 : -1}
            className="ml-3 flex h-8 w-8 shrink-0 items-center justify-center text-stone-500 transition hover:text-stone-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* SCROLLABLE MENU CONTENT */}

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5">
          <nav aria-label="Mobile main navigation" className="space-y-1.5">
            {loading ? (
              <p className="px-3 py-3 text-sm text-stone-500">
                Loading navigation...
              </p>
            ) : (
              primaryLinks.map(({ href, label, Icon }) => (
                <Link
                  // key={href}
                  key={`${href}-${label}`}
                  href={href}
                  onClick={closeMenu}
                  tabIndex={mobileOpen ? 0 : -1}
                  className={mobileLinkClass(href)}
                >
                  {/* <Icon className="h-5 w-5 shrink-0" /> */}
                  <span>{label}</span>
                </Link>
              ))
            )}

            {!user && !loading && (
              <Link
                href={authHref("/signup")}
                onClick={closeMenu}
                tabIndex={mobileOpen ? 0 : -1}
                className={mobileLinkClass("/signup")}
              >
                Create Registry
              </Link>
            )}

            {!user && !loading && (
              <Link
                href={authHref("/login")}
                onClick={closeMenu}
                tabIndex={mobileOpen ? 0 : -1}
                className={mobileLinkClass("/login")}
              >
                Log in
              </Link>
            )}
          </nav>

          {/* ACCOUNT SETTINGS */}
          {/* 
          {user && !user.is_workspace_guest && (
            <div className="mt-7 border-t border-stone-200 pt-5">

              <p className="mb-3 px-3 text-[11px] font-semibold uppercase tracking-widest text-stone-400">
                Account
              </p>

              <nav className="space-y-1.5">

                <Link
                  href="/profile"
                  onClick={closeMenu}
                  tabIndex={mobileOpen ? 0 : -1}
                  className={mobileLinkClass("/profile")}
                >
                  <UserCircle className="h-5 w-5" />
                  Profile
                </Link>

                <Link
                  href="/profile#security"
                  onClick={closeMenu}
                  tabIndex={mobileOpen ? 0 : -1}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3.5 text-sm font-medium text-stone-700 transition hover:bg-stone-100"
                >
                  <ShieldCheck className="h-5 w-5" />
                  Security
                </Link>

                <Link
                  href="/dashboard"
                  onClick={closeMenu}
                  tabIndex={mobileOpen ? 0 : -1}
                  className={mobileLinkClass("/dashboard")}
                >
                  <LayoutDashboard className="h-5 w-5" />
                  Manage
                </Link>

              </nav>
            </div>
          )} */}
        </div>

        {/* FIXED BOTTOM LOGOUT */}

        {/* {user && (
          <div className="shrink-0 border-t border-stone-200 bg-[#FAF8F5] px-4 py-4">

            <button
              type="button"
              onClick={handleLogout}
              tabIndex={mobileOpen ? 0 : -1}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-3.5 text-sm font-medium text-rose-800 transition hover:bg-rose-50"
            >
              <LogOut className="h-5 w-5" />
              Log out
            </button>

          </div>
        )} */}

        {/* ================= BOTTOM ACCOUNT BAR ================= */}

        {user && (
          <div className="relative shrink-0 border-t border-stone-200 bg-[#FAF8F5] px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              {/* PROFILE - BOTTOM LEFT */}

              {!user.is_workspace_guest ? (
                <Link
                  href="/profile"
                  onClick={closeMenu}
                  tabIndex={mobileOpen ? 0 : -1}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 transition hover:bg-stone-100"
                >
                  <UserCircle className="h-6 w-6 shrink-0 text-rose-900" />

                  <span className="truncate text-sm font-semibold text-stone-800">
                    Profile
                  </span>
                </Link>
              ) : (
                <span className="flex-1 text-sm text-stone-500">
                  Guest account
                </span>
              )}

              {/* SETTINGS BUTTON */}

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setSettingsOpen((open) => !open)}
                  aria-expanded={settingsOpen}
                  aria-label="Account settings"
                  aria-controls="account-settings-menu"
                  tabIndex={mobileOpen ? 0 : -1}
                  className={`flex h-11 w-11 items-center justify-center rounded-xl transition-all duration-200 ${
                    settingsOpen
                      ? "bg-rose-50 text-rose-900"
                      : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"
                  }`}
                >
                  <Settings
                    className={`h-5 w-5 transition-transform duration-300 ${
                      settingsOpen ? "rotate-90" : "rotate-0"
                    }`}
                  />
                </button>

                {/* SETTINGS SUBMENU */}

                {settingsOpen && (
                  <div
                    id="account-settings-menu"
                    className="absolute bottom-full right-0 z-[70] mb-3 w-56 overflow-hidden rounded-2xl border border-stone-200 bg-white p-2 shadow-xl"
                  >
                    <div className="border-b border-stone-100 px-3 py-2">
                      <p className="text-xs font-semibold uppercase tracking-widest text-stone-400">
                        Account Settings
                      </p>
                    </div>

                    {/* SECURITY */}

                    {!user.is_workspace_guest && (
                      <Link
                        href="/security"
                        onClick={closeMenu}
                        className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-stone-700 transition hover:bg-stone-100"
                      >
                        <ShieldCheck className="h-5 w-5 text-stone-500" />
                        Security
                      </Link>
                    )}

                    {/* LOGOUT */}

                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-medium text-rose-800 transition hover:bg-rose-50"
                    >
                      <LogOut className="h-5 w-5" />
                      Log out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
