import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_SETTINGS,
  type TabPanelState,
  type UiToServiceMessage,
  type UserSettingsPatch,
} from "../../shared/types.ts";
import { parseTabPanelState } from "../schemas.ts";

const EMPTY_STATE: TabPanelState = {
  tabId: -1,
  tabTitle: "",
  tabUrl: "",
  pagerState: null,
  videoState: null,
  scrollState: { active: false, paused: false, speed: DEFAULT_SETTINGS.autoScroll.defaultSpeed },
  media: [],
  downloads: [],
  history: [],
  settings: DEFAULT_SETTINGS,
};

async function sendUiMessage<T = unknown>(msg: UiToServiceMessage): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}

async function getActiveTabId(): Promise<number> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab?.id ?? -1;
  } catch {
    return -1;
  }
}

export interface SurfKitActions {
  readonly refresh: () => Promise<void>;
  readonly rescanTab: () => Promise<void>;
  readonly clearTabMedia: () => Promise<void>;
  readonly startDownload: (params: {
    readonly mediaId: string;
    readonly variantId?: string;
    readonly customTitle?: string;
  }) => Promise<boolean>;
  readonly cancelDownload: (downloadId: string) => Promise<void>;
  readonly showDownload: (chromeDownloadId: number) => Promise<void>;
  readonly clearHistory: () => Promise<void>;
  readonly updateSettings: (patch: UserSettingsPatch) => Promise<void>;
  readonly setVideoRate: (rate: number) => Promise<void>;
  readonly stepVideoRate: (delta: number) => Promise<void>;
  readonly setVideoBoost: (percent: number) => Promise<void>;
  readonly toggleVideoPip: () => Promise<void>;
  readonly stepPage: (delta: number) => Promise<void>;
  readonly jumpPage: (page: number) => Promise<void>;
  readonly toggleScroll: (speed?: number) => Promise<void>;
  readonly setScrollSpeed: (speed: number) => Promise<void>;
  readonly stopScroll: () => Promise<void>;
  readonly openSidePanel: () => Promise<void>;
  readonly copyText: (text: string, label: string) => Promise<void>;
}

export function useSurfKit(): {
  readonly state: TabPanelState;
  readonly toast: string;
  readonly actions: SurfKitActions;
} {
  const [state, setState] = useState<TabPanelState>(EMPTY_STATE);
  const [toast, setToast] = useState("");
  const tabIdRef = useRef(-1);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== undefined) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast("");
      toastTimerRef.current = undefined;
    }, 1800);
  }, []);

  const refresh = useCallback(async () => {
    const tabId = await getActiveTabId();
    tabIdRef.current = tabId;
    if (tabId < 0) return;
    try {
      const raw: unknown = await sendUiMessage({ type: "ui:getState", tabId });
      const parsed = parseTabPanelState(raw);
      if (parsed) setState(parsed);
    } catch {
      // service worker warming up
    }
  }, []);

  useEffect(() => {
    void refresh();

    const onMessage = (raw: unknown): void => {
      if (
        typeof raw === "object" &&
        raw !== null &&
        (raw as { type?: unknown }).type === "service:stateUpdated"
      ) {
        const msgTabId = (raw as { tabId?: number }).tabId;
        if (msgTabId === undefined || msgTabId === tabIdRef.current) {
          void refresh();
        }
      }
    };

    const onTabActivated = (): void => {
      void refresh();
    };

    chrome.runtime.onMessage.addListener(onMessage);
    chrome.tabs.onActivated.addListener(onTabActivated);
    return () => {
      chrome.runtime.onMessage.removeListener(onMessage);
      chrome.tabs.onActivated.removeListener(onTabActivated);
      if (toastTimerRef.current !== undefined) clearTimeout(toastTimerRef.current);
    };
  }, [refresh]);

  const actions: SurfKitActions = {
    refresh,
    rescanTab: async () => {
      if (tabIdRef.current < 0) return;
      await sendUiMessage({ type: "ui:rescanTab", tabId: tabIdRef.current });
      showToast("Rescanned page");
      setTimeout(() => void refresh(), 250);
    },
    clearTabMedia: async () => {
      if (tabIdRef.current < 0) return;
      await sendUiMessage({ type: "ui:clearTabMedia", tabId: tabIdRef.current });
      await refresh();
    },
    startDownload: async (params) => {
      if (tabIdRef.current < 0) return false;
      const res = await sendUiMessage<{ ok: boolean; error?: string }>({
        type: "ui:startDownload",
        tabId: tabIdRef.current,
        mediaId: params.mediaId,
        variantId: params.variantId,
        customTitle: params.customTitle,
      });
      if (!res.ok) {
        showToast(res.error ?? "Download failed");
        return false;
      }
      showToast("Download started");
      await refresh();
      return true;
    },
    cancelDownload: async (downloadId) => {
      await sendUiMessage({ type: "ui:cancelDownload", downloadId });
      await refresh();
    },
    showDownload: async (chromeDownloadId) => {
      await sendUiMessage({ type: "ui:showDownload", chromeDownloadId });
    },
    clearHistory: async () => {
      await sendUiMessage({ type: "ui:clearHistory" });
      await refresh();
    },
    updateSettings: async (patch) => {
      const res = await sendUiMessage<{ ok: boolean }>({ type: "ui:updateSettings", patch });
      if (res.ok) {
        showToast("Saved");
        await refresh();
      }
    },
    setVideoRate: async (rate) => {
      if (tabIdRef.current < 0) return;
      await sendUiMessage({ type: "ui:videoSetRate", tabId: tabIdRef.current, rate });
      await refresh();
    },
    stepVideoRate: async (delta) => {
      if (tabIdRef.current < 0) return;
      await sendUiMessage({ type: "ui:videoStepRate", tabId: tabIdRef.current, delta });
      await refresh();
    },
    setVideoBoost: async (percent) => {
      if (tabIdRef.current < 0) return;
      await sendUiMessage({ type: "ui:videoSetBoost", tabId: tabIdRef.current, percent });
      await refresh();
    },
    toggleVideoPip: async () => {
      if (tabIdRef.current < 0) return;
      await sendUiMessage({ type: "ui:videoTogglePip", tabId: tabIdRef.current });
      await refresh();
    },
    stepPage: async (delta) => {
      if (tabIdRef.current < 0) return;
      await sendUiMessage({ type: "ui:stepPage", tabId: tabIdRef.current, delta });
      setTimeout(() => void refresh(), 260);
    },
    jumpPage: async (page) => {
      if (tabIdRef.current < 0) return;
      await sendUiMessage({ type: "ui:jumpPage", tabId: tabIdRef.current, page });
      setTimeout(() => void refresh(), 260);
    },
    toggleScroll: async (speed) => {
      if (tabIdRef.current < 0) return;
      await sendUiMessage({ type: "ui:scrollToggle", tabId: tabIdRef.current, speed });
      await refresh();
    },
    setScrollSpeed: async (speed) => {
      if (tabIdRef.current < 0) return;
      await sendUiMessage({ type: "ui:scrollSetSpeed", tabId: tabIdRef.current, speed });
      await refresh();
    },
    stopScroll: async () => {
      if (tabIdRef.current < 0) return;
      await sendUiMessage({ type: "ui:scrollStop", tabId: tabIdRef.current });
      await refresh();
    },
    openSidePanel: async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.windowId !== undefined) {
          await chrome.sidePanel?.open?.({ windowId: tab.windowId });
        }
      } catch {
        // ignore if unsupported
      }
    },
    copyText: async (text, label) => {
      try {
        await navigator.clipboard.writeText(text);
        showToast(`Copied ${label}`);
      } catch {
        showToast("Clipboard blocked");
      }
    },
  };

  return { state, toast, actions };
}
