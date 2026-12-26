export interface ArgusSettings {
  probeBots: boolean;
  maxPages: number;
  maxDepth: number;
  render: boolean;
  checkExternal: boolean;
}

export const DEFAULT_SETTINGS: ArgusSettings = {
  probeBots: false,
  maxPages: 50,
  maxDepth: 4,
  render: false,
  checkExternal: false,
};

const KEY = "argus-settings";

export function getSettings(): ArgusSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<ArgusSettings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: ArgusSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage may be unavailable */
  }
}
