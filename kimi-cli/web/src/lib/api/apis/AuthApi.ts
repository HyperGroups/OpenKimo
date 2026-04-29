import { getAuthHeader, getAuthToken, setAuthToken } from "../../auth";
import { getApiBaseUrl } from "../../../hooks/utils";

export interface UserInfo {
  user_id: string;
  username: string;
  role: string;
  /** Present on successful login; opaque session id for WebSocket `?token=` when gateway token is set */
  session_token?: string;
}

export type LoginResult = UserInfo & { session_token: string };

function apiUrl(path: string): string {
  return `${getApiBaseUrl()}${path}`;
}

export async function login(username: string, password: string): Promise<LoginResult> {
  const resp = await fetch(apiUrl("/api/auth/login"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeader(),
    },
    credentials: "include",
    body: JSON.stringify({ username, password }),
  });

  if (!resp.ok) {
    let message = "Login failed";
    try {
      const data = await resp.json();
      if (typeof data.detail === "string") {
        message = data.detail;
      } else if (typeof data.msg === "string") {
        message = data.msg;
      }
    } catch {
      // ignore JSON parse errors
    }
    throw new Error(message);
  }

  return resp.json() as Promise<LoginResult>;
}

/** When logged in via HttpOnly cookie but ``kimi_auth_token`` is absent (upgrade / new tab). */
export async function hydrateWsAuthTokenIfNeeded(): Promise<void> {
  if (typeof window === "undefined" || getAuthToken()) return;
  const resp = await fetch(apiUrl("/api/auth/ws-token"), {
    credentials: "include",
    headers: {
      ...getAuthHeader(),
    },
  });
  if (!resp.ok) return;
  const data = (await resp.json()) as { session_token?: string };
  if (data.session_token) {
    setAuthToken(data.session_token);
  }
}

export async function logout(): Promise<void> {
  await fetch(apiUrl("/api/auth/logout"), {
    method: "POST",
    headers: {
      ...getAuthHeader(),
    },
    credentials: "include",
  });
}

export async function getMe(): Promise<UserInfo | null> {
  const resp = await fetch(apiUrl("/api/auth/me"), {
    method: "GET",
    headers: {
      ...getAuthHeader(),
    },
    credentials: "include",
  });

  if (resp.status === 401 || resp.status === 404) {
    return null;
  }

  if (!resp.ok) {
    return null;
  }

  return resp.json() as Promise<UserInfo>;
}
