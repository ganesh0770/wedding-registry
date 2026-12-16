// "use client";

// import Link from "next/link";
// import { useRouter } from "next/navigation";
// import { Gift, Heart, LayoutDashboard, LogOut, UserCircle } from "lucide-react";
// import { useAuth } from "@/lib/auth-context";

// export function Navbar() {
//   const { user, loading, logout } = useAuth();
//   const router = useRouter();

//   const handleLogout = async () => {
//     await logout();
//     router.push("/");
//     router.refresh();
//   };

//   return (
//     <header className="sticky top-0 z-40 border-b border-stone-200/80 bg-[#FAF8F5]/90 backdrop-blur-md">
//       <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
//         <Link href="/" className="flex items-center gap-2 text-stone-900">
//           <Heart className="h-5 w-5 fill-rose-800 text-rose-800" />
//           <span className="font-serif text-xl tracking-tight">Vow &amp; Vessel</span>
//         </Link>

//         <nav className="flex items-center gap-3 sm:gap-5 text-sm font-medium text-stone-700">
//           <Link href="/w/claire-and-julian" className="hidden sm:inline-flex items-center gap-1.5 hover:text-stone-950">
//             <Gift className="h-4 w-4 text-rose-800" />
//             Live Demo
//           </Link>

//           {!loading && user ? (
//             <>
//               <Link href="/dashboard" className="inline-flex items-center gap-1.5 hover:text-stone-950">
//                 <LayoutDashboard className="h-4 w-4" />
//                 Dashboard
//               </Link>
//               <Link href="/profile" className="inline-flex items-center gap-1.5 hover:text-stone-950">
//                 <UserCircle className="h-4 w-4" />
//                 <span className="max-w-[110px] truncate">{user.full_name}</span>
//               </Link>
//               <button
//                 onClick={handleLogout}
//                 className="inline-flex items-center gap-1 rounded-full border border-stone-300 px-3 py-1.5 text-xs hover:bg-stone-100"
//               >
//                 <LogOut className="h-3.5 w-3.5" />
//                 Sign out
//               </button>
//             </>
//           ) : !loading ? (
//             <>
//               <Link href="/login" className="hover:text-stone-950">
//                 Log in
//               </Link>
//               <Link
//                 href="/signup"
//                 className="rounded-full bg-stone-900 px-4 py-2 text-white hover:bg-stone-800 transition"
//               >
//                 Create Registry
//               </Link>
//             </>
//           ) : null}
//         </nav>
//       </div>
//     </header>
//   );
// }


"use client";

import { useAuth } from "@/lib/auth-context";
import {
  CalendarDays,
  Gift,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  UserCircle
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export function Navbar() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  // Close mobile drawer automatically on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Close mobile drawer on Escape key or outside click, and close if resized to desktop
  useEffect(() => {
    if (!mobileOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };

    const handleClickOutside = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMobileOpen(false);
      }
    };

    const handleResize = () => {
      if (window.innerWidth >= 768) setMobileOpen(false);
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("resize", handleResize);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("resize", handleResize);
    };
  }, [mobileOpen]);

  const handleLogout = async () => {
    setMobileOpen(false);
    await logout();
    router.push("/");
    router.refresh();
  };

  const isActive = (href: string) =>
    pathname === href || pathname?.startsWith(`${href}/`);

  const navLinkClass = (href: string) =>
    `inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition ${isActive(href)
      ? "bg-stone-200/70 text-stone-950"
      : "text-stone-700 hover:bg-stone-200/40 hover:text-stone-950"
    }`;

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 w-full border-b border-stone-200/80 bg-[#FAF8F5]/95 backdrop-blur-md"
    >

      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Brand */}
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2.5 text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-800/40 rounded-lg"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 32 32"
            fill="none"
            aria-hidden="true"
            className="h-8 w-8 sm:h-9 sm:w-9 shrink-0"
          >
            {/* QR Viewfinder Brackets */}
            <path
              d="M6 10.5V7.5C6 6.67157 6.67157 6 7.5 6H10.5"
              stroke="#9F1239"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <path
              d="M21.5 6H24.5C25.3284 6 26 6.67157 26 7.5V10.5"
              stroke="#9F1239"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <path
              d="M26 21.5V24.5C26 25.3284 25.3284 26 24.5 26H21.5"
              stroke="#9F1239"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <path
              d="M10.5 26H7.5C6.67157 26 6 25.3284 6 24.5V21.5"
              stroke="#9F1239"
              strokeWidth="2.2"
              strokeLinecap="round"
            />

            {/* Gift Box */}
            <rect
              x="10"
              y="13.5"
              width="12"
              height="9"
              rx="1.5"
              stroke="currentColor"
              strokeWidth="2.2"
            />
            <path d="M16 13.5V22.5" stroke="currentColor" strokeWidth="2.2" />

            {/* Ribbon Bow */}
            <path
              d="M16 13.5C16 13.5 12.5 13.5 12.5 11.2C12.5 10 13.5 9 14.8 9C15.5 9 16 10.2 16 13.5Z"
              stroke="#9F1239"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path
              d="M16 13.5C16 13.5 19.5 13.5 19.5 11.2C19.5 10 18.5 9 17.2 9C16.5 9 16 10.2 16 13.5Z"
              stroke="#9F1239"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </svg>
          <span className="font-serif text-lg sm:text-xl lg:text-[1.35rem] tracking-tight">
            EverGift
          </span>
        </Link>


        {/* Tablet & Desktop Navigation (md: 768px+) */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-2 lg:gap-4"
        >
          <Link
            href="/w/claire-and-julian"
            className={navLinkClass("/w/claire-and-julian")}
          >
            <Gift className="h-4 w-4 text-rose-800" />
            <span>Live Demo</span>
          </Link>

          {loading ? (
            <div className="flex items-center gap-3" aria-hidden="true">
              <div className="h-8 w-20 animate-pulse rounded-lg bg-stone-200/70" />
              <div className="h-9 w-28 animate-pulse rounded-full bg-stone-200/70" />
            </div>
          ) : user ? (
            <>
              {!user.is_workspace_guest && (
                <Link href="/dashboard" className={navLinkClass("/dashboard")}>
                  <LayoutDashboard className="h-4 w-4" />
                  <span>Dashboard</span>
                </Link>
              )}
              {!user.is_workspace_guest && (
                <Link href="/workspace" className={navLinkClass("/workspace")}>
                  <CalendarDays className="h-4 w-4" />
                  <span>Planning</span>
                </Link>
              )}
              <Link href={user.is_workspace_guest ? "/workspace" : "/chat"} className={navLinkClass(user.is_workspace_guest ? "/workspace" : "/chat")}>
                <MessageCircle className="h-4 w-4" />
                <span>{user.is_workspace_guest ? "Vendor chat" : "Chat"}</span>
              </Link>
              {!user.is_workspace_guest && (
                <Link href="/profile" className={navLinkClass("/profile")}>
                  <UserCircle className="h-4 w-4 shrink-0" />
                  <span className="max-w-[110px] lg:max-w-[180px] truncate">{user.full_name}</span>
                </Link>
              )}
              <div className="mx-1 h-4 w-px bg-stone-200" aria-hidden="true" />
              {user.is_workspace_guest && (
                <button type="button" onClick={handleLogout} className="rounded-full border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-100">
                  Sign out
                </button>
              )}
              {/* <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-full border border-stone-300 px-3.5 py-1.5 text-xs lg:text-sm font-medium text-stone-700 hover:border-stone-400 hover:bg-stone-100 hover:text-stone-950 transition cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </button> */}
            </>
          ) : (
            <>
              <Link href="/login" className={navLinkClass("/login")}>
                Log in
              </Link>
              <Link
                href="/signup"
                className="rounded-full bg-stone-900 px-4 lg:px-5 py-2 text-sm font-medium text-white shadow-xs hover:bg-stone-800 transition"
              >
                Create Registry
              </Link>
            </>
          )}
        </nav>

        {/* Mobile Actions + Hamburger Toggle (< 768px) */}
        <div className="flex items-center gap-2 md:hidden">
          {!loading && !user && (
            <Link
              href="/signup"
              className="rounded-full bg-stone-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-stone-800 transition"
            >
              Create Registry
            </Link>
          )}
          {/* <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-drawer"
            aria-label={
              mobileOpen ? "Close navigation menu" : "Open navigation menu"
            }
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-stone-200 bg-white/60 text-stone-700 hover:bg-stone-100 transition"
          >
            {mobileOpen ? (
              <X className="h-5 w-5" />
            ) : (
              <Menu className="h-5 w-5" />
            )}
          </button> */}
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-drawer"
            aria-label={
              mobileOpen ? "Close navigation menu" : "Open navigation menu"
            }
            className={`relative inline-flex h-11 w-11 touch-manipulation items-center justify-center rounded-2xl ring-1 backdrop-blur-md transition-colors duration-200 [-webkit-tap-highlight-color:transparent] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-900 focus-visible:ring-offset-2 motion-reduce:transition-none md:hidden ${mobileOpen
                ? "bg-stone-900 text-white ring-stone-900"
                : "bg-white/70 text-stone-900 ring-stone-900/10 active:bg-white"
              }`}
          >
            <span aria-hidden="true" className="relative block h-3 w-5">
              <span
                className={`absolute left-0 h-0.5 w-5 rounded-full bg-current transition-all duration-200 ease-out motion-reduce:transition-none ${mobileOpen ? "top-1/2 -translate-y-1/2 rotate-45" : "top-0"
                  }`}
              />
              <span
                className={`absolute left-0 h-0.5 rounded-full bg-current transition-all duration-200 ease-out motion-reduce:transition-none ${mobileOpen
                    ? "top-1/2 w-5 -translate-y-1/2 -rotate-45"
                    : "top-2.5 w-3"
                  }`}
              />
            </span>
          </button>
        </div>
      </div>

      {/* Mobile Dropdown Drawer (< 768px) */}
      {mobileOpen && (
        <div
          id="mobile-nav-drawer"
          className="border-t border-stone-200/80 bg-[#FAF8F5] px-4 pb-5 pt-3 shadow-lg sm:px-6 md:hidden"
        >
          <nav
            aria-label="Mobile navigation"
            className="mx-auto flex max-w-lg flex-col space-y-1 text-sm font-medium text-stone-700"
          >
            <Link
              href="/w/claire-and-julian"
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 ${isActive("/w/claire-and-julian")
                ? "bg-stone-200/70 text-stone-950"
                : "hover:bg-stone-200/50 hover:text-stone-950"
                }`}
            >
              <Gift className="h-4 w-4 text-rose-800" />
              <span>Live Demo</span>
            </Link>

            {!loading && user ? (
              <>
                {!user.is_workspace_guest && <Link
                  href="/dashboard"
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 ${isActive("/dashboard")
                    ? "bg-stone-200/70 text-stone-950"
                    : "hover:bg-stone-200/50 hover:text-stone-950"
                    }`}
                >
                  <LayoutDashboard className="h-4 w-4" />
                  <span>Dashboard</span>
                </Link>}
                {!user.is_workspace_guest && <Link
                  href="/workspace"
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 ${isActive("/workspace")
                    ? "bg-stone-200/70 text-stone-950"
                    : "hover:bg-stone-200/50 hover:text-stone-950"
                    }`}
                >
                  <CalendarDays className="h-4 w-4" />
                  <span>Planning</span>
                </Link>}
                <Link
                  href={user.is_workspace_guest ? "/workspace" : "/chat"}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 ${isActive(user.is_workspace_guest ? "/workspace" : "/chat")
                    ? "bg-stone-200/70 text-stone-950"
                    : "hover:bg-stone-200/50 hover:text-stone-950"
                    }`}
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>{user.is_workspace_guest ? "Vendor chat" : "Chat"}</span>
                </Link>
                {!user.is_workspace_guest && <Link
                  href="/profile"
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 ${isActive("/profile")
                    ? "bg-stone-200/70 text-stone-950"
                    : "hover:bg-stone-200/50 hover:text-stone-950"
                    }`}
                >
                  <UserCircle className="h-4 w-4 shrink-0" />
                  <span className="truncate">{user.full_name}</span>
                </Link>}
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center justify-center gap-2 rounded-full border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-800 hover:bg-stone-100"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>Sign out</span>
                  </button>
                </div>
              </>
            ) : !loading ? (
              <div className="flex flex-col gap-2 pt-2">
                <Link
                  href="/login"
                  className="flex w-full items-center justify-center rounded-full border border-stone-300 px-4 py-2.5 text-center hover:bg-stone-100"
                >
                  Log in
                </Link>
                <Link
                  href="/signup"
                  className="flex w-full items-center justify-center rounded-full bg-stone-900 px-4 py-2.5 text-center text-white hover:bg-stone-800"
                >
                  Create Registry
                </Link>
              </div>
            ) : null}
          </nav>
        </div>
      )}
    </header>
  );
}
