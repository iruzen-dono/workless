import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";

/**
 * Native notification wrapper. The permission is asked once, on the first
 * notice; a refusal or a missing plugin (running in a plain browser during
 * dev) must never break the screen that asked.
 */

let granted: boolean | null = null;

export function isDesktop(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (granted !== null) return granted;
  try {
    let ok = await isPermissionGranted();
    if (!ok) {
      const answer = await requestPermission();
      ok = answer === "granted";
    }
    granted = ok;
    return ok;
  } catch {
    granted = false;
    return false;
  }
}

export async function notify(title: string, body: string): Promise<void> {
  if (!isDesktop()) return;
  if (!(await ensureNotificationPermission())) return;
  try {
    sendNotification({ title, body });
  } catch {
    // a failed notice is not an error the user needs to see
  }
}
