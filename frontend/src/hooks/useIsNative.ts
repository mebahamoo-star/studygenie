import { useSyncExternalStore } from "react";
import { Capacitor } from "@capacitor/core";

const noopSubscribe = () => () => {};
const getClientSnapshot = () => Capacitor.isNativePlatform();
const getServerSnapshot = () => false;

/**
 * Hydration-safe check for whether the app is running inside the Capacitor native shell.
 * Returns `false` during SSR / initial hydration, then resolves synchronously to
 * `Capacitor.isNativePlatform()` on the client and on all subsequent mounts without flashing.
 */
export function useIsNative(): boolean {
  return useSyncExternalStore(noopSubscribe, getClientSnapshot, getServerSnapshot);
}
