import {
  DEFAULT_AUTO_SCROLL_SETTINGS,
  DEFAULT_PAGER_SETTINGS,
  DEFAULT_SETTINGS,
  DEFAULT_VIDEO_CONTROLLER_SETTINGS,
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
  const {
    pager: pagerPatch,
    videoController: vcPatch,
    autoScroll: scrollPatch,
    ...topPatch
  } = patch;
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
    videoController: {
      ...DEFAULT_VIDEO_CONTROLLER_SETTINGS,
      ...base.videoController,
      ...(vcPatch ?? {}),
      hostRates: vcPatch?.hostRates
        ? { ...base.videoController.hostRates, ...vcPatch.hostRates }
        : base.videoController.hostRates,
      mutedHosts: Array.isArray(vcPatch?.mutedHosts)
        ? vcPatch.mutedHosts
        : base.videoController.mutedHosts,
    },
    autoScroll: {
      ...DEFAULT_AUTO_SCROLL_SETTINGS,
      ...base.autoScroll,
      ...(scrollPatch ?? {}),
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
