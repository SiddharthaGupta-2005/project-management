import mongoose from "mongoose";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/models/notification.models.js", async () => {
  const actual = await vi.importActual("../../src/models/notification.models.js");
  return {
    ...actual,
    Notification: {
      ...actual.Notification,
      insertMany: vi.fn(),
    },
  };
});

import {
  Notification,
  NotificationTypeEnum,
} from "../../src/models/notification.models.js";
import { dispatchNotifications } from "../../src/utils/notifications.js";

const oid = () => new mongoose.Types.ObjectId();

describe("dispatchNotifications utility", () => {
  it("deduplicates recipients, skips actorId, and inserts notifications", async () => {
    const actor = oid();
    const u1 = oid();
    const u2 = oid();
    const project = oid();
    const task = oid();

    Notification.insertMany.mockResolvedValueOnce([{ _id: oid() }, { _id: oid() }]);

    const res = await dispatchNotifications({
      recipients: [actor, u1, u1.toString(), u2, null, "invalid"],
      actorId: actor,
      projectId: project,
      taskId: task,
      issueKey: "CORE-1",
      type: NotificationTypeEnum.MENTIONED,
      title: "Mentioned in CORE-1",
      body: "Hey @u1",
      link: `/projects/${project}/issues/CORE-1`,
    });

    expect(Notification.insertMany).toHaveBeenCalledTimes(1);
    const docs = Notification.insertMany.mock.calls[0][0];
    expect(docs).toHaveLength(2);
    expect(docs.map((d) => d.recipient.toString()).sort()).toEqual(
      [u1.toString(), u2.toString()].sort()
    );
    expect(res).toHaveLength(2);
  });

  it("swallows errors cleanly so core API actions never fail", async () => {
    Notification.insertMany.mockRejectedValueOnce(new Error("DB down"));
    const res = await dispatchNotifications({
      recipients: [oid()],
      actorId: oid(),
      projectId: oid(),
      type: NotificationTypeEnum.ASSIGNED,
      title: "Assigned",
    });
    expect(res).toEqual([]);
  });
});
