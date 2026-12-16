import { beforeEach, describe, expect, it } from "vitest";
import {
  demoApi,
  resetDemoState,
  setDemoUserRole,
} from "../../src/api/demoData.js";

describe("demoData engine", () => {
  beforeEach(() => {
    resetDemoState();
  });

  it("loads initial demo user, projects, tasks, subtasks, and notes and resets cleanly", async () => {
    const userRes = await demoApi.getCurrentUser();
    expect(userRes.data.username).toBe("ananya");

    const projectsRes = await demoApi.getProjects();
    expect(projectsRes.data).toHaveLength(2);
    expect(projectsRes.data[0].role).toBe("admin");

    setDemoUserRole("p_1", "member");
    const afterRoleSwitch = await demoApi.getProjects();
    expect(
      afterRoleSwitch.data.find((entry) => entry.project._id === "p_1").role
    ).toBe("member");

    resetDemoState();
    const afterReset = await demoApi.getProjects();
    expect(
      afterReset.data.find((entry) => entry.project._id === "p_1").role
    ).toBe("admin");
  });

  it("supports project creation, update, and cascade deletion", async () => {
    const created = await demoApi.createProject({
      name: "QA Sprint",
      description: "Testing",
    });
    expect(created.data.name).toBe("QA Sprint");

    const updated = await demoApi.updateProject(created.data._id, {
      name: "QA Sprint v2",
    });
    expect(updated.data.name).toBe("QA Sprint v2");

    await demoApi.deleteProject("p_1");
    const remainingProjects = await demoApi.getProjects();
    expect(
      remainingProjects.data.some((p) => p.project._id === "p_1")
    ).toBe(false);
    expect((await demoApi.getTasks("p_1")).data).toEqual([]);
    expect((await demoApi.getNotes("p_1")).data).toEqual([]);

    await expect(
      demoApi.updateProject("missing", { name: "X" })
    ).rejects.toThrow("Project not found");
  });

  it("manages members, tasks with FormData attachments, subtasks, and notes", async () => {
    const invited = await demoApi.addMember("p_1", {
      email: "dev@company.com",
      role: "project_admin",
    });
    expect(invited.data.user.username).toBe("dev");

    await demoApi.updateMemberRole("p_1", invited.data.user._id, {
      newRole: "member",
    });
    await expect(
      demoApi.updateMemberRole("p_1", "missing", { newRole: "admin" })
    ).rejects.toThrow("Member not found");

    const fd = new FormData();
    fd.append("title", "Write Vitest tests");
    fd.append("status", "in_progress");
    fd.append("assignedTo", "u_2");
    fd.append(
      "attachments",
      new File(["hello"], "notes.txt", { type: "text/plain" })
    );

    const createdTask = await demoApi.createTask("p_1", fd);
    expect(createdTask.data.assignedTo.username).toBe("kabir");
    expect(createdTask.data.attachments).toHaveLength(1);

    const subtask = await demoApi.createSubTask("p_1", createdTask.data._id, {
      title: "Cover client.js",
    });
    await demoApi.updateSubTask("p_1", subtask.data._id, { isCompleted: true });

    const fetchedTask = await demoApi.getTaskById("p_1", createdTask.data._id);
    expect(fetchedTask.data.subtasks).toHaveLength(1);
    expect(fetchedTask.data.subtasks[0].isCompleted).toBe(true);

    await demoApi.deleteSubTask("p_1", subtask.data._id);
    await demoApi.deleteTask("p_1", createdTask.data._id);
    await expect(
      demoApi.getTaskById("p_1", createdTask.data._id)
    ).rejects.toThrow("Task not found");

    const note = await demoApi.createNote("p_1", { content: "Note 1" });
    const updatedNote = await demoApi.updateNote("p_1", note.data._id, {
      content: "Note 2",
    });
    expect(updatedNote.data.content).toBe("Note 2");
    await demoApi.deleteNote("p_1", note.data._id);
    await expect(
      demoApi.updateNote("p_1", "missing", { content: "X" })
    ).rejects.toThrow("Note not found");
  });
});
