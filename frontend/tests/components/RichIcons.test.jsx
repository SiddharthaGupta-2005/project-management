import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { IssueTypeIcon, PriorityIcon } from "../../src/components/RichIcons.jsx";

describe("RichIcons", () => {
  it("renders all Jira issue type icons with accessible labels", () => {
    const types = [
      ["epic", "Epic"],
      ["story", "Story"],
      ["task", "Task"],
      ["bug", "Bug"],
      ["subtask", "Subtask"],
    ];

    render(
      <div>
        {types.map(([key]) => (
          <IssueTypeIcon key={key} type={key} />
        ))}
      </div>
    );

    for (const [, label] of types) {
      expect(screen.getByRole("img", { name: label })).toBeInTheDocument();
    }
  });

  it("renders all Jira priority icons with accessible labels", () => {
    const priorities = [
      ["highest", "Priority: Highest"],
      ["high", "Priority: High"],
      ["medium", "Priority: Medium"],
      ["low", "Priority: Low"],
      ["lowest", "Priority: Lowest"],
    ];

    render(
      <div>
        {priorities.map(([key]) => (
          <PriorityIcon key={key} priority={key} />
        ))}
      </div>
    );

    for (const [, label] of priorities) {
      expect(screen.getByRole("img", { name: label })).toBeInTheDocument();
    }
  });
});
