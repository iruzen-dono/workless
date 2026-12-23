import { getCurrentWindow } from "@tauri-apps/api/window";
import { isDesktop } from "./notify";

/** Window controls for the custom titlebar (decorations: false). */

export async function minimizeWindow(): Promise<void> {
  if (!isDesktop()) return;
  try {
    await getCurrentWindow().minimize();
  } catch {
    // browser preview
  }
}

export async function toggleMaximizeWindow(): Promise<void> {
  if (!isDesktop()) return;
  try {
    await getCurrentWindow().toggleMaximize();
  } catch {
    // browser preview
  }
}

export async function closeWindow(): Promise<void> {
  if (!isDesktop()) return;
  try {
    await getCurrentWindow().close();
  } catch {
    // browser preview
  }
}

export async function isWindowMaximized(): Promise<boolean> {
  if (!isDesktop()) return false;
  try {
    return await getCurrentWindow().isMaximized();
  } catch {
    return false;
  }
}

export type ResizeEdge =
  | "North"
  | "South"
  | "East"
  | "West"
  | "NorthEast"
  | "NorthWest"
  | "SouthEast"
  | "SouthWest";

/** The window has no native frame: the 5 px edges call this to start a resize. */
export async function startWindowResize(edge: ResizeEdge): Promise<void> {
  if (!isDesktop()) return;
  try {
    await getCurrentWindow().startResizeDragging(edge);
  } catch {
    // browser preview
  }
}
