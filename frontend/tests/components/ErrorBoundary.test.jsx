import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "../../src/components/ErrorBoundary.jsx";

function Bomb({ throwRef }) {
  if (throwRef.current) {
    throw new Error("Boom rendering panel");
  }
  return <div>Recovered content</div>;
}

describe("ErrorBoundary", () => {
  it("renders children when no error is thrown", () => {
    render(
      <ErrorBoundary>
        <div>Healthy view</div>
      </ErrorBoundary>
    );

    expect(screen.getByText("Healthy view")).toBeInTheDocument();
  });

  it("renders recoverable fallback on error and resets when clicking Try again", async () => {
    const user = userEvent.setup();
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const throwRef = { current: true };
    const onReset = vi.fn();

    render(
      <ErrorBoundary onReset={onReset}>
        <Bomb throwRef={throwRef} />
      </ErrorBoundary>
    );

    expect(
      screen.getByRole("heading", { name: "Something went wrong" })
    ).toBeInTheDocument();
    expect(screen.getByText("Boom rendering panel")).toBeInTheDocument();
    expect(consoleSpy).toHaveBeenCalled();

    throwRef.current = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Recovered content")).toBeInTheDocument();
  });

  it("reloads the page when clicking Reload page", async () => {
    const user = userEvent.setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reloadMock = vi.fn();
    vi.stubGlobal("location", {
      ...window.location,
      reload: reloadMock,
    });

    render(
      <ErrorBoundary>
        <Bomb throwRef={{ current: true }} />
      </ErrorBoundary>
    );

    await user.click(screen.getByRole("button", { name: "Reload page" }));
    expect(reloadMock).toHaveBeenCalledTimes(1);
  });
});
