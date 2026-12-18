const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let refreshPromise: Promise<boolean> | null = null;
let logoutInProgress = false;

// async function attemptTokenRefresh(): Promise<boolean> {
//   if (!refreshPromise) {
//     refreshPromise = fetch(`${API_BASE}/auth/refresh`, {
//       method: "POST",
//       credentials: "include",
//     })
//       .then((res) => res.ok)
//       .catch(() => false)
//       .finally(() => {
//         refreshPromise = null;
//       });
//   }
//   return refreshPromise;
// }
async function attemptTokenRefresh(): Promise<boolean> {
  if (logoutInProgress) return false;

  if (!refreshPromise) {
    refreshPromise = fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }

  return refreshPromise;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  retryOn401 = true
): Promise<T> {
  const headers = new Headers(options.headers || {});
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  if (options.body && !headers.has("Content-Type") && !isFormData) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: "include",
  });

if (
  response.status === 401 &&
  retryOn401 &&
  !path.startsWith("/auth/login") &&
  !path.startsWith("/auth/signup") &&
  !path.startsWith("/auth/refresh") &&
  !path.startsWith("/auth/logout")
) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      return apiFetch<T>(path, options, false);
    }
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const code = data?.error?.code || `HTTP_${response.status}`;
    const message = data?.error?.message || "Something went wrong.";
    throw new ApiError(response.status, code, message);
  }

  return data as T;
}
export async function logoutRequest(): Promise<void> {
  logoutInProgress = true;

  try {
    // Wait for any ongoing token refresh.
    const pendingRefresh = refreshPromise;

    if (pendingRefresh) {
      await pendingRefresh;
    }

    // Send logout directly without automatic refresh retry.
    const response = await fetch(`${API_BASE}/auth/logout`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
    });

    if (!response.ok) {
      const data = await response.json().catch(() => null);

      throw new ApiError(
        response.status,
        data?.error?.code || `HTTP_${response.status}`,
        data?.error?.message || "Could not sign out. Please try again."
      );
    }
  } finally {
    logoutInProgress = false;
  }
}
