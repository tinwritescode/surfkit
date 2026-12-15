import {
  DEFAULT_PAGER_SETTINGS,
  DEFAULT_SETTINGS,
  type UserSettings,
  type UserSettingsPatch,
} from "./types.ts";

export const SETTINGS_KEY = "surfkit_settings_v1";
export const LEGACY_SETTINGS_KEY = "vidgrab_settings_v1";

export function mergeUserSettings(
  base: UserSettings,
  patch: UserSettingsPatch | undefined,
): UserSettings {
  if (!patch) return base;
  const { pager: pagerPatch, ...topPatch } = patch;
  return {
    ...base,
    ...topPatch,
    pager: {
      ...DEFAULT_PAGER_SETTINGS,
      ...base.pager,
      ...(pagerPatch ?? {}),
      position: {
        ...DEFAULT_PAGER_SETTINGS.position,
        ...base.pager.position,
        ...(pagerPatch?.position ?? {}),
      },
      mutedHosts: Array.isArray(pagerPatch?.mutedHosts)
        ? pagerPatch.mutedHosts
        : base.pager.mutedHosts,
    },
  };
}

export async function loadUserSettings(): Promise<UserSettings> {
  try {
    const data = await chrome.storage.local.get([SETTINGS_KEY, LEGACY_SETTINGS_KEY]);
    const saved = (data[SETTINGS_KEY] ?? data[LEGACY_SETTINGS_KEY]) as
      | UserSettingsPatch
      | undefined;
    if (!saved || typeof saved !== "object") return { ...DEFAULT_SETTINGS };
    return mergeUserSettings(DEFAULT_SETTINGS, saved);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveUserSettingsPatch(patch: UserSettingsPatch): Promise<UserSettings> {
  const current = await loadUserSettings();
  const next = mergeUserSettings(current, patch);
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}
