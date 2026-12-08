// Bello Book's little preferences: whether the toolbar and helper show, the
// reading text size, and Edit or Reading. They describe this device's screen,
// so they stay here (not in SYNCED_FIELDS).

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { shipStorage, storageKey } from "../lib/storage.js";

export const TEXT_SIZES = [16, 18, 20, 22] as const;

export interface BelloPrefs {
  toolbar: boolean;
  helper: boolean;
  /** Reading-mode text size in px. */
  textSize: number;
  mode: "read" | "edit";
  set(patch: Partial<Omit<BelloPrefs, "set">>): void;
}

export const useBello = create<BelloPrefs>()(
  persist(
    (set) => ({
      toolbar: true,
      helper: false,
      textSize: 18,
      mode: "read",
      set: (patch) => set(patch),
    }),
    {
      name: storageKey("bello"),
      storage: shipStorage,
      version: 1,
      partialize: ({ toolbar, helper, textSize, mode }) => ({ toolbar, helper, textSize, mode }),
    },
  ),
);
