import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.style.removeProperty("--accent");
  window.history.replaceState({}, "", "/");
  if (!URL.createObjectURL) {
    URL.createObjectURL = vi.fn((file) => `blob:mock/${file?.name || "file"}`);
  }
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
