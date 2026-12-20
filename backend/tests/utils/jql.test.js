import mongoose from "mongoose";
import { describe, expect, it } from "vitest";
import { parseJqlToMongoose } from "../../src/utils/jql.js";

const oid = () => new mongoose.Types.ObjectId();

describe("Safe JQL parser & compiler", () => {
  it("compiles compound AND/OR/NOT/IN/ORDER BY queries with functions", () => {
    const userId = oid();
    const sprintId = oid();

    const { filter, sort } = parseJqlToMongoose(
      'type = Bug AND priority in (High, Highest) AND assignee = currentUser() AND sprint in openSprints() ORDER BY priority DESC, created ASC',
      {
        currentUserId: userId.toString(),
        openSprintIds: [sprintId.toString()],
      }
    );

    expect(filter.$and).toHaveLength(4);
    expect(filter.$and[0]).toEqual({ issueType: "bug" });
    expect(filter.$and[1]).toEqual({ priority: { $in: ["high", "highest"] } });
    expect(filter.$and[2]).toEqual({ assignedTo: userId });
    expect(filter.$and[3]).toEqual({ sprint: { $in: [sprintId] } });
    expect(sort).toEqual({ priority: -1, createdAt: 1 });
  });

  it("handles IS EMPTY / IS NOT EMPTY, category mapping, and escaped regex for text ~", () => {
    const { filter: emptyFilter } = parseJqlToMongoose("sprint IS EMPTY AND points IS NOT NULL");
    expect(emptyFilter.$and[0]).toEqual({
      $or: [{ sprint: null }, { sprint: { $exists: false } }],
    });
    expect(emptyFilter.$and[1]).toEqual({
      storyPoints: { $ne: null, $exists: true },
    });

    const { filter: textFilter } = parseJqlToMongoose('text ~ "auth.*(v2)" OR category = done');
    expect(textFilter.$or).toHaveLength(2);
    expect(textFilter.$or[0].$or[0].title).toBeInstanceOf(RegExp);
    expect(textFilter.$or[0].$or[0].title.source).toContain("\\.\\*\\(v2\\)");
    expect(textFilter.$or[1]).toEqual({ status: { $in: ["done"] } });
  });

  it("rejects unknown fields, $where, unknown functions, and malformed syntax with 400", () => {
    const invalidQueries = [
      "$where = '1==1'",
      "unknownField = foo",
      "type = Bug AND unknownFn()",
      "type = 'unterminated",
      "(type = Bug",
      "type = Bug ORDER foo",
      "type = Bug ORDER BY unknownField DESC",
      "type IN ('a', 'b'",
    ];

    for (const q of invalidQueries) {
      expect(() => parseJqlToMongoose(q, { currentUserId: oid().toString() })).toThrow(
        /JQL/
      );
      try {
        parseJqlToMongoose(q, { currentUserId: oid().toString() });
      } catch (err) {
        expect(err.statusCode).toBe(400);
      }
    }
  });
});
