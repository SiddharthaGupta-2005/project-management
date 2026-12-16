import { describe, expect, it, vi } from "vitest";
import {
  applyAccent,
  getAccent,
  loadAccent,
  subscribeAccent,
  THEMES,
} from "../../src/utils/theme.js";

describe("theme utilities", () => {
  it("returns default Violet theme when localStorage has no valid saved theme", () => {
    expect(loadAccent()).toBe(THEMES[0][1]);

    localStorage.setItem("project-camp-accent", "#000000");
    expect(loadAccent()).toBe(THEMES[0][1]);
  });

  it("loads previously saved valid theme from localStorage", () => {
    const teal = THEMES.find(([name]) => name === "Teal")[1];
    localStorage.setItem("project-camp-accent", teal);

    expect(loadAccent()).toBe(teal);
  });

  it("handles localStorage read failures gracefully in loadAccent", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementationOnce(() => {
      throw new Error("SecurityError");
    });
    expect(loadAccent()).toBe(THEMES[0][1]);
  });

  it("applies CSS variable, persists to storage, notifies subscribers, and supports unsubscribe", () => {
    const handler = vi.fn();
    const unsubscribe = subscribeAccent(handler);
    const blue = THEMES.find(([name]) => name === "Blue")[1];

    applyAccent(blue);

    expect(getAccent()).toBe(blue);
    expect(localStorage.getItem("project-camp-accent")).toBe(blue);
    expect(handler).toHaveBeenCalledTimes(1);

    unsubscribe();
    applyAccent(THEMES[0][1]);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("still updates CSS variable if localStorage.setItem throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("QuotaExceededError");
    });
    const rose = THEMES.find(([name]) => name === "Rose")[1];

    applyAccent(rose);

    expect(getAccent()).toBe(rose);
  });
});
