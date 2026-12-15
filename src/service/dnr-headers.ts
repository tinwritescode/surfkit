import type { HeaderPair } from "../shared/types.ts";
import { collectTargetDomains } from "../shared/headers.ts";

let nextRuleId = 10_000;

const DNR_ALLOWED_HEADERS = new Set([
  "referer",
  "origin",
  "user-agent",
  "authorization",
  "accept-language",
]);

/**
 * Installs temporary declarativeNetRequest session rules so fetch() calls from
 * our service worker and offscreen worker (tabId = -1) send the exact Referer / Origin /
 * Authorization headers the CDN requires.
 */
export async function attachDownloadHeaderRules(params: {
  readonly urls: readonly string[];
  readonly headers: readonly HeaderPair[];
}): Promise<number[]> {
  const requestHeaders: chrome.declarativeNetRequest.ModifyHeaderInfo[] = [];
  for (const h of params.headers) {
    if (!DNR_ALLOWED_HEADERS.has(h.name.toLowerCase()) || !h.value) continue;
    requestHeaders.push({
      header: h.name,
      operation: chrome.declarativeNetRequest.HeaderOperation.SET,
      value: h.value,
    });
  }
  if (requestHeaders.length === 0) return [];

  const domains = collectTargetDomains(params.urls);
  if (domains.length === 0) return [];

  const ruleId = nextRuleId++;
  if (nextRuleId > 900_000) nextRuleId = 10_000;

  const rule: chrome.declarativeNetRequest.Rule = {
    id: ruleId,
    priority: 1,
    action: {
      type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
      requestHeaders,
    },
    condition: {
      requestDomains: domains,
      tabIds: [-1],
      resourceTypes: [
        chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST,
        chrome.declarativeNetRequest.ResourceType.OTHER,
      ],
    },
  };

  try {
    await chrome.declarativeNetRequest.updateSessionRules({ addRules: [rule] });
    return [ruleId];
  } catch {
    return [];
  }
}

export async function removeDownloadHeaderRules(ruleIds: readonly number[]): Promise<void> {
  if (ruleIds.length === 0) return;
  try {
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [...ruleIds] });
  } catch {
    // ignore already-removed rules
  }
}
