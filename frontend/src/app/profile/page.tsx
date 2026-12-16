"use client";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { ProfileActivity } from "@/lib/types";
import { Gift, Heart, LogOut, Shield, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export default function ProfilePage() {
  const { user, refreshUser, logout } = useAuth();
  const router = useRouter();

  const [fullName, setFullName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [bio, setBio] = useState("");
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwMsg, setPwMsg] = useState<string | null>(null);

  const [activity, setActivity] = useState<ProfileActivity | null>(null);
  const [activeTab, setActiveTab] = useState<"weddings" | "claims">("weddings");

  const loadActivity = async () => {
    const data = await apiFetch<ProfileActivity>("/profile/activity");
    setActivity(data);
  };

  useEffect(() => {
    if (user) {
      setFullName(user.full_name);
      setAvatarUrl(user.avatar_url || "");
      setBio(user.bio || "");
    }
    loadActivity().catch(() => { });
  }, [user]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    await apiFetch("/profile", {
      method: "PATCH",
      body: JSON.stringify({
        full_name: fullName,
        avatar_url: avatarUrl || null,
        bio: bio || null,
      }),
    });
    await refreshUser();
    setProfileMsg("Profile updated.");
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    try {
      await apiFetch("/profile/change-password", {
        method: "POST",
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setPwMsg("Password updated and other sessions signed out.");
    } catch (err) {
      setPwMsg(err instanceof ApiError ? err.message : "Failed to change password.");
    }
  };

  const handleLogoutAll = async () => {
    await apiFetch("/auth/logout-all", { method: "POST" });
    await logout();
    router.push("/login");
  };

  const handleUnclaim = async (giftId: string) => {
    await apiFetch(`/gifts/${giftId}/unclaim`, { method: "POST" });
    await loadActivity();
  };


  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleDelete = async (slug: string) => {
    if (!window.confirm("Are you sure you want to delete this registry?")) return;

    setDeletingId(slug);
    try {
      await apiFetch(`/weddings/${encodeURIComponent(slug)}`, {
        method: "DELETE",
      });

      setActivity((prev) =>
        prev
          ? {
            ...prev,
            owned_weddings: prev.owned_weddings.filter((w) => w.slug !== slug),
          }
          : prev
      );
    } catch (err) {
      console.error("Delete error:", err);
      alert(err instanceof ApiError ? err.message : "Could not delete registry.");
    } finally {
      setDeletingId(null);
    }
  };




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
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 space-y-10">
      <div className="grid gap-8 md:grid-cols-2">
<<<<<<< HEAD
        <form onSubmit={saveProfile} className="space-y-4 rounded-2xl border border-stone-200 bg-white p-4 sm:p-6">
=======
        <form onSubmit={saveProfile} className="rounded-2xl border border-stone-200 bg-white p-6 space-y-4">
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
          <h1 className="font-serif text-2xl text-stone-900">Your Profile</h1>
          {profileMsg && <p className="text-sm text-emerald-700">{profileMsg}</p>}
          <div>
            <label className="block text-xs font-semibold uppercase text-stone-700">Display Name</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-stone-700">Avatar URL</label>
            <input
              type="url"
              value={avatarUrl}
              onChange={(e) => setAvatarUrl(e.target.value)}
              placeholder="https://..."
              className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-stone-700">Default Blessing Signature</label>
            <textarea
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
            />
          </div>
          <button type="submit" className="rounded-xl bg-stone-900 px-5 py-2.5 text-sm font-medium text-white">
            Save Changes
          </button>
        </form>

<<<<<<< HEAD
        <div className="space-y-6 rounded-2xl border border-stone-200 bg-white p-4 sm:p-6">
=======
        <div className="rounded-2xl border border-stone-200 bg-white p-6 space-y-6">
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-rose-800" />
            <h2 className="font-serif text-2xl text-stone-900">Security</h2>
          </div>

          <form onSubmit={handleChangePassword} className="space-y-3">
            {pwMsg && <p className="text-sm text-rose-800">{pwMsg}</p>}
            <input
              type="password"
              required
              placeholder="Current password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
            />
            <input
              type="password"
              required
              minLength={8}
              placeholder="New password (min 8 chars)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
            />
            <button type="submit" className="rounded-xl border border-stone-900 px-4 py-2 text-sm font-medium">
              Update Password
            </button>
          </form>
          <div className="border-t border-stone-200 pt-4 flex flex-col gap-4">
            <button
              onClick={handleLogoutAll}
              className="self-start text-sm font-medium text-rose-700 hover:underline px-3.5 py-1.5  "
            >
              Sign out of all devices
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex w-28 sm:w-32 lg:w-36 items-center justify-center gap-1.5 rounded-full border border-stone-300 px-3 py-1.5 text-xs lg:text-sm font-medium text-stone-700 hover:border-stone-400 hover:bg-stone-100 hover:text-stone-950 transition cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign out</span>
            </button>


          </div>
        </div>
      </div>

<<<<<<< HEAD
      <div className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-6">
        <div className="flex flex-wrap gap-x-4 gap-y-2 border-b border-stone-200 pb-3">
=======
      <div className="rounded-2xl border border-stone-200 bg-white p-6">
        <div className="flex gap-4 border-b border-stone-200 pb-3">
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
          <button
            onClick={() => setActiveTab("weddings")}
            className={`inline-flex items-center gap-1.5 text-sm font-semibold ${activeTab === "weddings" ? "text-rose-800" : "text-stone-500"
              }`}
          >
            <Heart className="h-4 w-4" /> My Weddings ({activity?.owned_weddings.length ?? 0})
          </button>
          <button
            onClick={() => setActiveTab("claims")}
            className={`inline-flex items-center gap-1.5 text-sm font-semibold ${activeTab === "claims" ? "text-rose-800" : "text-stone-500"
              }`}
          >
            <Gift className="h-4 w-4" /> Gifts I&apos;ve Claimed ({activity?.claimed_gifts.length ?? 0})
          </button>
        </div>

        {activeTab === "weddings" ? (
          <div className="mt-4 divide-y divide-stone-100">
            {activity?.owned_weddings.map((w) => (
<<<<<<< HEAD
              <div key={w.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="break-words font-serif text-lg text-stone-900">{w.couple_names}</p>
=======
              <div key={w.id} className="flex items-center justify-between py-3">
                <div>
                  <p className="font-serif text-lg text-stone-900">{w.couple_names}</p>
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
                  <p className="text-xs text-stone-500">
                    {w.claimed_gifts} of {w.total_gifts} gifts claimed
                  </p>
                </div>

<<<<<<< HEAD
                <div className="flex shrink-0 items-center gap-2">
=======
                <div className="flex items-center gap-2">
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
                  <Link
                    href={`/w/${w.slug}/manage`}
                    className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium hover:bg-stone-100"
                  >
                    Manage
                  </Link>

                  <button
                    type="button"
                    onClick={() => handleDelete(w.slug)}
                    disabled={deletingId === w.slug}
                    aria-label={`Delete ${w.couple_names}`}
                    title="Delete"
                    className="inline-flex items-center justify-center rounded-lg border border-stone-300 p-1.5 text-stone-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 transition cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>

                </div>
              </div>
            ))}

            {activity?.owned_weddings.length === 0 && (
              <p className="py-6 text-sm text-stone-500">
                You haven&apos;t created a registry yet.
              </p>
            )}
          </div>
        ) : (
          <div className="mt-4 divide-y divide-stone-100">
            {activity?.claimed_gifts.map((g) => (
<<<<<<< HEAD
              <div key={g.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="break-words font-medium text-stone-900">{g.title}</p>
=======
              <div key={g.id} className="flex items-center justify-between py-3">
                <div>
                  <p className="font-medium text-stone-900">{g.title}</p>
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
                  <p className="text-xs text-stone-500">
                    For{" "}
                    <Link href={`/w/${g.wedding_slug}`} className="underline">
                      {g.wedding_couple_names}
                    </Link>
                  </p>
                </div>
                <button
                  onClick={() => handleUnclaim(g.id)}
<<<<<<< HEAD
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-stone-300 px-3 py-1.5 text-xs hover:bg-stone-100"
=======
                  className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-3 py-1.5 text-xs hover:bg-stone-100"
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
                >
                  <Undo2 className="h-3.5 w-3.5" /> Release Gift
                </button>
              </div>
            ))}
            {activity?.claimed_gifts.length === 0 && (
              <p className="py-6 text-sm text-stone-500">You haven&apos;t claimed any gifts yet.</p>
            )}
          </div>
        )
        }
      </div >
    </div >
  );
}
