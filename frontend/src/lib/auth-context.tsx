"use client";

import { User } from "./types";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { apiFetch, logoutRequest } from "./api";
interface AuthContextValue {
  user: User | null;
  loading: boolean;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

interface ImpersonationConsentRequest {
  id: string;
  admin_name: string;
  expires_at: string;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  refreshUser: async () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [consentRequests, setConsentRequests] = useState<
    ImpersonationConsentRequest[]
  >([]);
  const [supportError, setSupportError] = useState<string | null>(null);
  const authRequestVersion = useRef(0);
  const refreshUser = useCallback(async () => {
    const requestVersion = ++authRequestVersion.current;

    try {
      const me = await apiFetch<User>("/auth/me");

      if (requestVersion !== authRequestVersion.current) return;

      setUser(me);

      if (!me.is_impersonating && !me.is_workspace_guest) {
        try {
          const requests = await apiFetch<ImpersonationConsentRequest[]>(
            "/impersonation/requests",
          );

          if (requestVersion !== authRequestVersion.current) return;

          setConsentRequests(requests);
          setSupportError(null);
        } catch (error) {
          if (requestVersion !== authRequestVersion.current) return;

          setConsentRequests([]);

          setSupportError(
            error instanceof Error
              ? error.message
              : "Could not load support consent requests.",
          );
        }
      } else {
        setConsentRequests([]);
        setSupportError(null);
      }
    } catch {
      if (requestVersion !== authRequestVersion.current) return;

      setUser(null);
      setConsentRequests([]);
      setSupportError(null);
    } finally {
      if (requestVersion === authRequestVersion.current) {
        setLoading(false);
      }
    }
  }, []);

  const respondToSupportRequest = async (
    id: string,
    decision: "consented" | "declined",
  ) => {
    setSupportError(null);
    try {
      await apiFetch(
        `/impersonation/requests/${encodeURIComponent(id)}/consent`,
        {
          method: "POST",
          body: JSON.stringify({ decision }),
        },
      );
      setConsentRequests((previous) =>
        previous.filter((item) => item.id !== id),
      );
    } catch (error) {
      setSupportError(
        error instanceof Error
          ? error.message
          : "Could not respond to the support request.",
      );
    }
  };

  const endImpersonation = async () => {
    setSupportError(null);
    try {
      await apiFetch("/auth/impersonation/end", { method: "POST" });
      await refreshUser();
    } catch (error) {
      setSupportError(
        error instanceof Error
          ? error.message
          : "Could not end the support session.",
      );
    }
  };

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const logout = useCallback(async () => {
    // Prevent an older authentication request from restoring the user.
    authRequestVersion.current += 1;

    // First revoke the server-side session.
    await logoutRequest();

    // Then clear the frontend authentication state.
    setUser(null);
    setConsentRequests([]);
    setSupportError(null);
    setLoading(false);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, refreshUser, logout }}>
      {user?.is_impersonating && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 bg-amber-100 px-4 py-2 text-sm text-amber-950"
        >
          <span>
            Support session: viewing as {user.full_name}. Authorized by{" "}
            {user.impersonated_by_name || "an administrator"}.
          </span>
          <button
            type="button"
            onClick={() => void endImpersonation()}
            className="shrink-0 rounded-lg bg-amber-900 px-3 py-1 font-semibold text-white"
          >
            End session
          </button>
        </div>
      )}
      {consentRequests.map((request) => (
        <div
          key={request.id}
          className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-200 bg-sky-50 px-4 py-2 text-sm text-sky-950"
        >
          <span>
            {request.admin_name} requests temporary support access to your
            account. Expires {new Date(request.expires_at).toLocaleTimeString()}
            .
          </span>
          <span className="flex gap-2">
            <button
              type="button"
              onClick={() =>
                void respondToSupportRequest(request.id, "declined")
              }
              className="rounded-lg border border-sky-800 px-3 py-1 font-semibold"
            >
              Decline
            </button>
            <button
              type="button"
              onClick={() =>
                void respondToSupportRequest(request.id, "consented")
              }
              className="rounded-lg bg-sky-900 px-3 py-1 font-semibold text-white"
            >
              Allow 15 minutes
            </button>
          </span>
        </div>
      ))}
      {supportError && (
        <p role="alert" className="bg-rose-50 px-4 py-2 text-sm text-rose-800">
          {supportError}
        </p>
      )}
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
