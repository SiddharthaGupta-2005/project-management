import { describe, expect, it } from "vitest";
import {
  formatDate,
  formatFileSize,
  getFileNameFromUrl,
  getInitials,
} from "../../src/utils/format.js";

describe("format utilities", () => {
  describe("getInitials", () => {
    it("returns first letters of first two words in uppercase", () => {
      expect(getInitials("Ananya Rao")).toBe("AR");
      expect(getInitials("  kabir   sen  kumar ")).toBe("KS");
    });

    it("returns first two characters for single-word handles or emails", () => {
      expect(getInitials("meera")).toBe("ME");
      expect(getInitials("a")).toBe("A");
    });

    it("returns ? for empty or whitespace strings", () => {
      expect(getInitials("")).toBe("?");
      expect(getInitials("   ")).toBe("?");
      expect(getInitials()).toBe("?");
    });
  });

  describe("formatDate", () => {
    it("formats valid ISO date strings into short US dates", () => {
      expect(formatDate("2026-12-10T12:00:00.000Z")).toBe("Dec 10, 2026");
    });

    it("returns empty string for empty or invalid date values", () => {
      expect(formatDate("")).toBe("");
      expect(formatDate(null)).toBe("");
      expect(formatDate("not-a-date")).toBe("");
    });
  });

  describe("formatFileSize", () => {
    it("formats bytes, kilobytes, megabytes, and gigabytes cleanly", () => {
      expect(formatFileSize(0)).toBe("0 B");
      expect(formatFileSize()).toBe("0 B");
      expect(formatFileSize(512)).toBe("512 B");
      expect(formatFileSize(1536)).toBe("1.5 KB");
      expect(formatFileSize(15 * 1024)).toBe("15 KB");
      expect(formatFileSize(2.5 * 1024 * 1024)).toBe("2.5 MB");
      expect(formatFileSize(3 * 1024 * 1024 * 1024)).toBe("3.0 GB");
    });
  });

  describe("getFileNameFromUrl", () => {
    it("decodes URL component and strips leading timestamp prefix", () => {
      expect(
        getFileNameFromUrl(
          "http://localhost:8000/images/1700000000-design%20spec.pdf"
        )
      ).toBe("design spec.pdf");
    });

    it("falls back to attachment on empty URL or malformed URI sequence", () => {
      expect(getFileNameFromUrl("")).toBe("attachment");
      expect(getFileNameFromUrl("http://localhost:8000/")).toBe("attachment");
      expect(getFileNameFromUrl("http://localhost/images/%E0%A4%A")).toBe(
        "attachment"
      );
    });
  });
});
