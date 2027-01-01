import { useEffect, useRef } from "react";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { useGenie } from "@/lib/genie-context";

const ROOT_MINIMIZE_ROUTES = new Set(["/dashboard", "/login"]);
const STUDY_SUB_ROUTES = new Set(["/flashcards", "/quiz", "/pomodoro"]);

function normalizePath(path: string): string {
  const clean = path.split("?")[0].replace(/\/+$/, "");
  return clean || "/";
}

function hasOpenOverlay(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector(
      [
        '[role="dialog"][data-state="open"]',
        '[role="alertdialog"][data-state="open"]',
        '[role="dialog"][aria-modal="true"]',
        '[data-vaul-drawer][data-state="open"]',
        '[aria-label="Genie Quick Options"]',
        '[data-radix-popper-content-wrapper]',
      ].join(",")
    )
  );
}

/**
 * Native-only Android hardware/gesture back button handler powered by @capacitor/app.
 *
 * Priority order:
 * 1. Close any open dialog / alert-dialog / sheet / drawer / popover / Genie quick menu.
 * 2. Dismiss an open Genie speech bubble.
 * 3. Let route guards (e.g. /settings unsaved-changes guard) intercept via cancelable "sg-native-back".
 * 4. On root screens (/dashboard, /login), minimize the app instead of killing it.
 * 5. On study sub-screens (/flashcards, /quiz, /pomodoro), return to /plan (replacing history to avoid back loops).
 * 6. Otherwise go back in router history.
 */
export function NativeBackHandler() {
  const router = useRouter();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { message, isVisible, dismiss } = useGenie();

  const stateRef = useRef({ path, message, isVisible, dismiss });
  stateRef.current = { path, message, isVisible, dismiss };

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let removed = false;
    let handlePromise: ReturnType<typeof App.addListener> | null = null;

    handlePromise = App.addListener("backButton", () => {
      if (removed) return;

      // 1. Close open dialog, alert dialog, sheet, drawer, popover, or Genie quick menu
      if (hasOpenOverlay()) {
        const target = (document.activeElement as HTMLElement | null) ?? document.body;
        target.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            code: "Escape",
            bubbles: true,
            cancelable: true,
          })
        );
        return;
      }

      // 2. Dismiss open Genie speech bubble
      const { path: currentPath, message: currentMsg, isVisible: bubbleOpen, dismiss: dismissGenie } =
        stateRef.current;
      if (bubbleOpen && currentMsg) {
        dismissGenie();
        return;
      }

      // 3. Let page-level guards (e.g. /settings unsaved-changes prompt) intercept first
      const backEvent = new CustomEvent("sg-native-back", { cancelable: true });
      window.dispatchEvent(backEvent);
      if (backEvent.defaultPrevented) {
        return;
      }

      // 4. Minimize app from root screens instead of exiting
      const normalized = normalizePath(currentPath);
      if (ROOT_MINIMIZE_ROUTES.has(normalized)) {
        void App.minimizeApp();
        return;
      }

      // 5. Study sub-screens always return to /plan
      if (STUDY_SUB_ROUTES.has(normalized)) {
        void router.navigate({ to: "/plan", replace: true });
        return;
      }

      // 6. Navigate back in router history
      if (window.history.length > 1) {
        router.history.back();
      } else {
        void App.minimizeApp();
      }
    });

    return () => {
      removed = true;
      void handlePromise?.then((h) => h.remove()).catch(() => {});
    };
  }, [router]);

  return null;
}
