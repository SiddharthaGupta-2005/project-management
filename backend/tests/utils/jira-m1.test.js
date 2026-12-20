import mongoose from "mongoose";
import { describe, expect, it } from "vitest";
import { validationResult } from "express-validator";
import {
  AvailableIssueLinkTypes,
  AvailableIssuePriorities,
  AvailableIssueTypes,
  AvailableProjectTypes,
  AvailableStatusCategories,
  DEFAULT_WORKFLOW_COLUMNS,
  IssueLinkTypeEnum,
  IssuePriorityEnum,
  IssueTypeEnum,
  ProjectTypeEnum,
  StatusCategoryEnum,
} from "../../src/utils/constants.js";
import { deriveProjectKeyBase } from "../../src/models/project.models.js";
import { IssueComment } from "../../src/models/issue-comment.models.js";
import { IssueActivity } from "../../src/models/issue-activity.models.js";
import { IssueLink } from "../../src/models/issue-link.models.js";
import {
  createCommentValidator,
  createIssueLinkValidator,
  reorderTaskValidator,
  updateProjectLabelsValidator,
  updateWorkflowValidator,
} from "../../src/validators/index.js";

const oid = () => new mongoose.Types.ObjectId();

async function runValidator(chains, body) {
  const req = { body };
  for (const chain of chains) {
    await chain.run(req);
  }
  const result = validationResult(req);
  return {
    isValid: result.isEmpty(),
    errors: result.array().map((e) => ({ path: e.path, msg: e.msg })),
  };
}

describe("Milestone 1 Jira constants, models, and validators", () => {
  it("defines Jira enums and DEFAULT_WORKFLOW_COLUMNS", () => {
    expect(ProjectTypeEnum).toEqual({ SCRUM: "scrum", KANBAN: "kanban" });
    expect(AvailableProjectTypes).toEqual(["scrum", "kanban"]);
    expect(IssueTypeEnum).toEqual({
      EPIC: "epic",
      STORY: "story",
      TASK: "task",
      BUG: "bug",
      SUBTASK: "subtask",
    });
    expect(AvailableIssueTypes).toHaveLength(5);
    expect(IssuePriorityEnum).toEqual({
      HIGHEST: "highest",
      HIGH: "high",
      MEDIUM: "medium",
      LOW: "low",
      LOWEST: "lowest",
    });
    expect(AvailableIssuePriorities).toHaveLength(5);
    expect(StatusCategoryEnum).toEqual({
      TODO: "todo",
      IN_PROGRESS: "in_progress",
      DONE: "done",
    });
    expect(AvailableStatusCategories).toEqual(["todo", "in_progress", "done"]);
    expect(IssueLinkTypeEnum).toEqual({
      BLOCKS: "blocks",
      IS_BLOCKED_BY: "is_blocked_by",
      RELATES_TO: "relates_to",
      DUPLICATES: "duplicates",
      IS_DUPLICATED_BY: "is_duplicated_by",
    });
    expect(AvailableIssueLinkTypes).toHaveLength(5);
    expect(DEFAULT_WORKFLOW_COLUMNS.map((c) => c.id)).toEqual([
      "todo",
      "in_progress",
      "in_review",
      "done",
    ]);
  });

  it("derives valid uppercase project key bases from project names", () => {
    expect(deriveProjectKeyBase("Shared Audit Project")).toBe("SAP");
    expect(deriveProjectKeyBase("Core")).toBe("CORE");
    expect(deriveProjectKeyBase("123 Alpha")).toMatch(/^[A-Z][A-Z0-9]{1,9}$/);
    expect(deriveProjectKeyBase("X")).toMatch(/^[A-Z][A-Z0-9]{1,9}$/);
  });

  it("validates IssueComment, IssueActivity, and IssueLink schemas", () => {
    const comment = new IssueComment({
      task: oid(),
      project: oid(),
      author: oid(),
      body: "  Looks good @alice ",
    });
    expect(comment.validateSync()).toBeUndefined();
    expect(comment.body).toBe("Looks good @alice");

    const activity = new IssueActivity({
      task: oid(),
      project: oid(),
      actor: oid(),
      action: "updated",
      changes: [{ field: "status", from: "todo", to: "in_progress" }],
    });
    expect(activity.validateSync()).toBeUndefined();

    const badActivity = new IssueActivity({
      task: oid(),
      project: oid(),
      actor: oid(),
      action: "unknown_action",
    });
    expect(badActivity.validateSync().errors.action).toBeDefined();

    const link = new IssueLink({
      project: oid(),
      sourceTask: oid(),
      targetTask: oid(),
      linkType: "blocks",
      createdBy: oid(),
    });
    expect(link.validateSync()).toBeUndefined();

    const badLink = new IssueLink({
      project: oid(),
      sourceTask: oid(),
      targetTask: oid(),
      linkType: "is_blocked_by",
      createdBy: oid(),
    });
    expect(badLink.validateSync().errors.linkType).toBeDefined();
  });

  it("validates M1 workflow, labels, reorder, comment, and issue link validators", async () => {
    const okWf = await runValidator(updateWorkflowValidator(), {
      workflowColumns: [
        { id: "todo", name: "To Do", category: "todo", wipLimit: null },
        { id: "qa", name: "QA", category: "in_progress", wipLimit: 3 },
        { id: "done", name: "Done", category: "done" },
      ],
      fallbackStatus: "todo",
    });
    expect(okWf.isValid).toBe(true);

    const badWf = await runValidator(updateWorkflowValidator(), {
      workflowColumns: [],
    });
    expect(badWf.isValid).toBe(false);

    const okLabels = await runValidator(updateProjectLabelsValidator(), {
      labels: ["frontend", "urgent"],
      removeFromIssues: true,
    });
    expect(okLabels.isValid).toBe(true);

    const okReorder = await runValidator(reorderTaskValidator(), {
      status: "in_review",
      beforeTaskId: oid().toString(),
      afterTaskId: "",
    });
    expect(okReorder.isValid).toBe(true);

    const badComment = await runValidator(createCommentValidator(), {
      body: "   ",
    });
    expect(badComment.isValid).toBe(false);

    const okLink = await runValidator(createIssueLinkValidator(), {
      targetTaskId: oid().toString(),
      linkType: "is_blocked_by",
    });
    expect(okLink.isValid).toBe(true);

    const badLink = await runValidator(createIssueLinkValidator(), {
      targetTaskId: "not-an-id",
      linkType: "parent_of",
    });
    expect(badLink.isValid).toBe(false);
  });
});
