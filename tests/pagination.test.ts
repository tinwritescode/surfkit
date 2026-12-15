import { describe, expect, it } from "vitest";
import {
  buildPageUrl,
  canStepNext,
  canStepPrev,
  detectPaginationFromLinks,
  detectPaginationFromUrl,
  stepPageUrl,
} from "../src/shared/pagination.ts";

describe("detectPaginationFromUrl", () => {
  it("detects ?page=2 on URLs like https://site.example/en/hot?page=2 and preserves other params", () => {
    const url = "https://site.example/en/hot?sort=views&page=2#list";
    const state = detectPaginationFromUrl(url);
    expect(state).toEqual({
      kind: "query",
      paramName: "page",
      page: 2,
      minPage: 1,
      inferredFromDom: false,
      label: "?page=2",
    });

    expect(canStepPrev(state!)).toBe(true);
    expect(canStepNext(state!)).toBe(true);
    expect(stepPageUrl(url, state!, 1)).toBe("https://site.example/en/hot?sort=views&page=3#list");
    expect(stepPageUrl(url, state!, -1)).toBe("https://site.example/en/hot?sort=views&page=1#list");
    expect(buildPageUrl(url, state!, 15)).toBe("https://site.example/en/hot?sort=views&page=15#list");
  });

  it("blocks stepping below page 1", () => {
    const url = "https://site.example/en/hot?page=1";
    const state = detectPaginationFromUrl(url)!;
    expect(canStepPrev(state)).toBe(false);
    expect(stepPageUrl(url, state, -1)).toBeNull();
    expect(stepPageUrl(url, state, 1)).toBe("https://site.example/en/hot?page=2");
  });

  it("supports path-based pagination like /en/hot/page/3/", () => {
    const url = "https://site.example/en/hot/page/3/?filter=new";
    const state = detectPaginationFromUrl(url);
    expect(state?.kind).toBe("path");
    expect(stepPageUrl(url, state!, 1)).toBe("https://site.example/en/hot/page/4/?filter=new");
    expect(stepPageUrl(url, state!, -1)).toBe("https://site.example/en/hot/page/2/?filter=new");
  });

  it("returns null for non-paginated URLs", () => {
    expect(detectPaginationFromUrl("https://site.example/en/hot")).toBeNull();
    expect(detectPaginationFromUrl("https://site.example/watch?v=abc123")).toBeNull();
    expect(detectPaginationFromUrl("brave://extensions/?id=123")).toBeNull();
  });
});

describe("detectPaginationFromLinks", () => {
  it("infers page 1 on /en/hot when a link to /en/hot?page=2 exists on the page", () => {
    const url = "https://site.example/en/hot";
    const state = detectPaginationFromLinks(url, [
      { href: "https://site.example/en/about" },
      { href: "https://site.example/en/hot?page=2" },
    ]);
    expect(state).toEqual({
      kind: "query",
      paramName: "page",
      page: 1,
      minPage: 1,
      inferredFromDom: true,
      label: "?page=1",
    });
    expect(canStepPrev(state!)).toBe(false);
    expect(stepPageUrl(url, state!, 1)).toBe("https://site.example/en/hot?page=2");
  });

  it("falls back to rel=next / rel=prev links when no numeric page param exists", () => {
    const url = "https://site.example/feed?cursor=abc";
    const state = detectPaginationFromLinks(url, [
      { href: "https://site.example/feed?cursor=def", rel: "next" },
    ]);
    expect(state).toEqual({
      kind: "rel",
      prevUrl: undefined,
      nextUrl: "https://site.example/feed?cursor=def",
      label: "rel",
    });
    expect(canStepPrev(state!)).toBe(false);
    expect(canStepNext(state!)).toBe(true);
    expect(stepPageUrl(url, state!, 1)).toBe("https://site.example/feed?cursor=def");
  });
});
