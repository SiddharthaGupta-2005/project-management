import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MarkdownContent } from "../../src/components/MarkdownContent.jsx";

describe("MarkdownContent", () => {
  it("renders headings, formatting, lists, blockquotes, code blocks, and mentions", () => {
    const md = [
      "# Heading One",
      "## Heading Two",
      "",
      "Hello **bold** and *italic* with `inlineCode` and @ananya!",
      "",
      "> Quoted line",
      "",
      "- First bullet",
      "- Second bullet",
      "",
      "1. Step one",
      "2. Step two",
      "",
      "```js",
      "const x = 1;",
      "```",
    ].join("\n");

    const { container } = render(<MarkdownContent content={md} />);

    expect(screen.getByRole("heading", { level: 1, name: "Heading One" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Heading Two" })).toBeInTheDocument();
    expect(screen.getByText("bold").tagName).toBe("STRONG");
    expect(screen.getByText("italic").tagName).toBe("EM");
    expect(screen.getByText("inlineCode").tagName).toBe("CODE");
    expect(screen.getByText("@ananya")).toHaveClass("mention-pill");
    expect(container.querySelector("blockquote")).toHaveTextContent("Quoted line");
    expect(container.querySelectorAll("ul li")).toHaveLength(2);
    expect(container.querySelectorAll("ol li")).toHaveLength(2);
    expect(container.querySelector("pre code")).toHaveTextContent("const x = 1;");
  });

  it("renders safe http(s) links and neutralizes unsafe URLs and raw HTML XSS", () => {
    const md = [
      "Safe: [Docs](https://example.com/docs)",
      "Unsafe: [Click](javascript:alert(1))",
      "Data: [Data](data:text/html,<script>alert(1)</script>)",
      'Raw: <img src=x onerror="alert(1)"> <script>alert(2)</script>',
    ].join("\n\n");

    const { container } = render(<MarkdownContent content={md} />);

    const safeLink = screen.getByRole("link", { name: "Docs" });
    expect(safeLink).toHaveAttribute("href", "https://example.com/docs");
    expect(safeLink).toHaveAttribute("target", "_blank");
    expect(safeLink).toHaveAttribute("rel", "noopener noreferrer");

    expect(screen.queryByRole("link", { name: "Click" })).not.toBeInTheDocument();
    expect(screen.getByText("Click")).toHaveClass("md-unsafe-link");
    expect(screen.queryByRole("link", { name: "Data" })).not.toBeInTheDocument();

    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
  });

  it("renders emptyText when content is empty", () => {
    render(<MarkdownContent content="" emptyText="No description" />);
    expect(screen.getByText("No description")).toBeInTheDocument();
  });
});
