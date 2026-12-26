export type UpdaterStatus =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "available"; version: string }
  | { state: "downloading"; percent: number; version?: string }
  | { state: "downloaded"; version: string; mode?: "open-dmg" | string }
  | { state: "not-available" }
  | { state: "error"; message?: string }
  | { state: "dev"; message?: string };

export interface ArgusUpdater {
  getStatus: () => Promise<UpdaterStatus>;
  getVersion?: () => Promise<string>;
  onStatus: (cb: (s: UpdaterStatus) => void) => () => void;
  check: () => void;
  install: () => void;
}

declare global {
  interface Window {
    argusUpdater?: ArgusUpdater;
  }
}
