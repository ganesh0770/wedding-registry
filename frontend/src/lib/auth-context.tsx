"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiFetch } from "./api";
import { User } from "./types";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

<<<<<<< HEAD
interface ImpersonationConsentRequest {
  id: string;
  admin_name: string;
  expires_at: string;
}

=======
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  refreshUser: async () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
<<<<<<< HEAD
  const [consentRequests, setConsentRequests] = useState<ImpersonationConsentRequest[]>([]);
  const [supportError, setSupportError] = useState<string | null>(null);
=======
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d

  const refreshUser = useCallback(async () => {
    try {
      const me = await apiFetch<User>("/auth/me");
      setUser(me);
<<<<<<< HEAD
      if (!me.is_impersonating && !me.is_workspace_guest) {
        try {
          const requests = await apiFetch<ImpersonationConsentRequest[]>("/impersonation/requests");
          setConsentRequests(requests);
          setSupportError(null);
        } catch (error) {
          setConsentRequests([]);
          setSupportError(error instanceof Error ? error.message : "Could not load support consent requests.");
        }
      } else {
        setConsentRequests([]);
      }
    } catch {
      setUser(null);
      setConsentRequests([]);
=======
    } catch {
      setUser(null);
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
    } finally {
      setLoading(false);
    }
  }, []);

<<<<<<< HEAD
  const respondToSupportRequest = async (id: string, decision: "consented" | "declined") => {
    setSupportError(null);
    try {
      await apiFetch(`/impersonation/requests/${encodeURIComponent(id)}/consent`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      setConsentRequests((previous) => previous.filter((item) => item.id !== id));
    } catch (error) {
      setSupportError(error instanceof Error ? error.message : "Could not respond to the support request.");
    }
  };

  const endImpersonation = async () => {
    setSupportError(null);
    try {
      await apiFetch("/auth/impersonation/end", { method: "POST" });
      await refreshUser();
    } catch (error) {
      setSupportError(error instanceof Error ? error.message : "Could not end the support session.");
    }
  };

=======
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const logout = useCallback(async () => {
    await apiFetch("/auth/logout", { method: "POST" }).catch(() => {});
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, refreshUser, logout }}>
<<<<<<< HEAD
      {user?.is_impersonating && (
        <div role="status" className="flex items-center justify-between gap-3 bg-amber-100 px-4 py-2 text-sm text-amber-950">
          <span>Support session: viewing as {user.full_name}. Authorized by {user.impersonated_by_name || "an administrator"}.</span>
          <button type="button" onClick={() => void endImpersonation()} className="shrink-0 rounded-lg bg-amber-900 px-3 py-1 font-semibold text-white">
            End session
          </button>
        </div>
      )}
      {consentRequests.map((request) => (
        <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-200 bg-sky-50 px-4 py-2 text-sm text-sky-950">
          <span>{request.admin_name} requests temporary support access to your account. Expires {new Date(request.expires_at).toLocaleTimeString()}.</span>
          <span className="flex gap-2">
            <button type="button" onClick={() => void respondToSupportRequest(request.id, "declined")} className="rounded-lg border border-sky-800 px-3 py-1 font-semibold">Decline</button>
            <button type="button" onClick={() => void respondToSupportRequest(request.id, "consented")} className="rounded-lg bg-sky-900 px-3 py-1 font-semibold text-white">Allow 15 minutes</button>
          </span>
        </div>
      ))}
      {supportError && <p role="alert" className="bg-rose-50 px-4 py-2 text-sm text-rose-800">{supportError}</p>}
=======
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
