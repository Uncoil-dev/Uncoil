"use client";

import { createContext, useContext } from "react";

/** Lets a settings tab panel switch to another settings tab. Null outside the settings page. */
export const SettingsTabContext = createContext<((tab: string) => void) | null>(null);

export function useSelectSettingsTab() {
  return useContext(SettingsTabContext);
}
