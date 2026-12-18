"use client";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { ProfileActivity } from "@/lib/types";
import { Gift, Heart, LogOut, Plus, Shield, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { uploadProfileAvatar } from "@/lib/upload-public-image";

export default function ProfilePage() {
  const { user, refreshUser, logout } = useAuth();
  const router = useRouter();

  const [fullName, setFullName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [avatarUploading, setAvatarUploading] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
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
      setPhoneNumber(user.phone_number || "");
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
        phone_number: phoneNumber || null,
        avatar_url: avatarUrl || null,
        bio: bio || null,
      }),
    });
    await refreshUser();
    setProfileMsg("Profile updated.");
  };

  const handleAvatarSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setAvatarUploading(true);
    setProfileMsg(null);
    try {
      const publicUrl = await uploadProfileAvatar(file);
      setAvatarUrl(publicUrl);
      await apiFetch("/profile", {
        method: "PATCH",
        body: JSON.stringify({ avatar_url: publicUrl }),
      });
      await refreshUser();
      setProfileMsg("Profile photo uploaded and saved.");
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : "Could not upload profile photo.");
    } finally {
      setAvatarUploading(false);
    }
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
        <form onSubmit={saveProfile} className="space-y-4 rounded-2xl border border-stone-200 bg-white p-4 sm:p-6">
          <h1 className="font-serif text-2xl text-stone-900">Your Profile</h1>
          <div className="flex items-center gap-3 rounded-xl bg-stone-50 p-3">
            <input ref={avatarInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" className="sr-only" onChange={(event) => void handleAvatarSelect(event)} />
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              disabled={avatarUploading}
              aria-label={avatarUrl ? "Change profile photo" : "Add profile photo"}
              title={avatarUrl ? "Change profile photo" : "Add profile photo"}
              className="group relative h-16 w-16 shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700 focus-visible:ring-offset-2 disabled:opacity-70"
            >
              {avatarUrl ? (
                <img src={avatarUrl} alt="" className="h-full w-full rounded-full object-cover" />
              ) : (
                <span className="grid h-full w-full place-items-center rounded-full bg-rose-100 text-xl font-semibold text-rose-900">
                  {fullName.slice(0, 1).toUpperCase() || "U"}
                </span>
              )}
              <span className="absolute bottom-0 right-0 grid h-6 w-6 place-items-center rounded-full border-2 border-white bg-stone-900 text-white shadow-sm">
                {avatarUploading ? <span className="text-xs">…</span> : <Plus className="h-3.5 w-3.5" />}
              </span>
            </button>
            <div className="min-w-0"><p className="text-xs text-stone-500">Signed in as</p><p className="truncate text-sm font-medium text-stone-900">{user?.email || ""}</p></div>
          </div>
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
            <label className="block text-xs font-semibold uppercase text-stone-700">Mobile Number</label>
            <input type="tel" value={phoneNumber} onChange={(e) => setPhoneNumber(e.target.value)} placeholder="+919876543210" autoComplete="tel" className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm" />
            <p className="mt-1 text-xs text-stone-500">Include your country code. Phone verification is not enabled yet.</p>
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

        <div id="security" className="scroll-mt-24 space-y-6 rounded-2xl border border-stone-200 bg-white p-4 sm:p-6">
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

      <div className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-6">
        <div className="flex flex-wrap gap-x-4 gap-y-2 border-b border-stone-200 pb-3">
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
              <div key={w.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="break-words font-serif text-lg text-stone-900">{w.couple_names}</p>
                  <p className="text-xs text-stone-500">
                    {w.claimed_gifts} of {w.total_gifts} gifts claimed
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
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
              <div key={g.id} className="flex items-start justify-between gap-3 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-stone-100 text-rose-800">
                    <Gift className="h-5 w-5" />
                    {g.image_url && <img src={g.image_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" onError={(event) => event.currentTarget.remove()} />}
                  </div>
                  <div className="min-w-0">
                    <p className="break-words font-medium text-stone-900">{g.title}</p>
                    <p className="text-xs text-stone-500">
                      For{" "}
                      <Link href={`/w/${g.wedding_slug}`} className="underline">
                        {g.wedding_couple_names}
                      </Link>
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => handleUnclaim(g.id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-stone-300 px-3 py-1.5 text-xs hover:bg-stone-100"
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
