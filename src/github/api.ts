import { isTauri } from "../workspace/fs";

export interface DeviceStart {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}
export interface PollResult { status: "pending" | "slow_down" | "done" | "denied" | "expired"; interval: number | null }
export interface GithubStatus { configured: boolean; signed_in: boolean; login: string | null }

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export const githubAvailable = isTauri;
export const deviceStart = () => call<DeviceStart>("github_device_start");
export const devicePoll = (deviceCode: string) => call<PollResult>("github_device_poll", { deviceCode });
export const githubStatus = () => call<GithubStatus>("github_status");
export const githubSignOut = () => call<void>("github_sign_out");

/** GET against api.github.com. The sign-in token is added by the app's Rust side, never seen here. */
export async function githubGet<T>(path: string): Promise<T> {
  const r = await call<{ status: number; body: string }>("github_api_get", { path });
  if (r.status >= 400) {
    let message = `GitHub answered ${r.status}`;
    try { message = JSON.parse(r.body).message ?? message; } catch { /* keep the generic message */ }
    throw new Error(r.status === 404 ? "Not found on GitHub (check the name, and that the app is installed on this repository)" : message);
  }
  return JSON.parse(r.body) as T;
}
