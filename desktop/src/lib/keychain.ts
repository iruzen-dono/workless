import { invoke } from "@tauri-apps/api/core";
import { isDesktop } from "./notify";

/**
 * Le coffre Windows (Credential Manager) via les commandes Rust `keychain_*`
 * de lib.rs. Hors app Tauri (navigateur de dev, vitest) : no-op silencieux.
 */

export const TOKEN_ACCOUNT = "token";

export async function keychainSet(account: string, secret: string): Promise<void> {
  if (!isDesktop()) return;
  try {
    await invoke("keychain_set", { account, secret });
  } catch {
    // best effort : localStorage reste le miroir
  }
}

export async function keychainGet(account: string): Promise<string | null> {
  if (!isDesktop()) return null;
  try {
    return await invoke<string | null>("keychain_get", { account });
  } catch {
    return null;
  }
}

export async function keychainDelete(account: string): Promise<void> {
  if (!isDesktop()) return;
  try {
    await invoke("keychain_delete", { account });
  } catch {
    // best effort
  }
}
