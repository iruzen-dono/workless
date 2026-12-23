import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { isDesktop } from "./notify";

/**
 * A run can leave the main window: its own desktop window, hash-routed to the
 * same run detail screen. One window per run (label `run-<id>`) — asking again
 * focuses the one that exists.
 */
export async function openRunWindow(id: number, title: string): Promise<void> {
  if (!isDesktop()) {
    window.open(`#/runs/${id}`, "_blank");
    return;
  }

  const label = `run-${id}`;

  try {
    const existing = await WebviewWindow.getByLabel(label);
    if (existing) {
      await existing.setFocus();
      return;
    }

    const win = new WebviewWindow(label, {
      url: `/#/runs/${id}`,
      title,
      width: 1000,
      height: 760,
      minWidth: 720,
      minHeight: 520,
    });
    win.once("tauri://error", (e) => {
      console.error("run window failed", e);
    });
  } catch (e) {
    console.error("run window failed", e);
  }
}
