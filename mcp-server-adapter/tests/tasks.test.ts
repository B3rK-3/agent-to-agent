import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { TaskStore } from "../src/tasks/task.store.js";
import { WaitManager } from "../src/tasks/wait.manager.js";
import { APIClient } from "../src/backend/api.client.js";
import type { Message } from "../src/backend/api.client.js";

describe("TaskStore", () => {
  let store: TaskStore;

  beforeEach(() => {
    store = new TaskStore();
  });

  it("should create a task with working status", () => {
    const task = store.create("task-1", "backend", "wait", 300);

    assert.equal(task.id, "task-1");
    assert.equal(task.status, "working");
    assert.equal(task.targetRole, "backend");
    assert.equal(task.type, "wait");
    assert.equal(task.ttl, 300);
    assert.ok(task.createdAt instanceof Date);
  });

  it("should complete a task with result", () => {
    store.create("task-1", "backend", "wait", 300);
    const task = store.complete("task-1", { messages: [] });

    assert.equal(task.status, "completed");
    assert.deepEqual(task.result, { messages: [] });
  });

  it("should fail a task with error", () => {
    store.create("task-1", null, "send", 300);
    const task = store.fail("task-1", "Connection lost");

    assert.equal(task.status, "failed");
    assert.equal(task.error, "Connection lost");
  });

  it("should cancel a task", () => {
    store.create("task-1", "frontend", "wait", 300);
    const task = store.cancel("task-1");

    assert.equal(task.status, "cancelled");
  });

  it("should get a task by id", () => {
    store.create("task-1", "backend", "wait", 60);
    const task = store.get("task-1");

    assert.ok(task);
    assert.equal(task!.id, "task-1");
    assert.equal(task!.status, "working");
  });

  it("should return undefined for nonexistent task", () => {
    const task = store.get("nope");
    assert.equal(task, undefined);
  });

  it("should list all tasks", () => {
    store.create("task-1", "backend", "wait", 300);
    store.create("task-2", "frontend", "send", 60);

    const tasks = store.list();
    assert.equal(tasks.length, 2);
  });

  it("should throw when completing a nonexistent task", () => {
    assert.throws(() => store.complete("nope", {}), /Task not found/);
  });

  it("should throw when cancelling a nonexistent task", () => {
    assert.throws(() => store.cancel("nope"), /Task not found/);
  });

  it("should cleanup expired tasks", () => {
    const oldTask = store.create("task-old", "backend", "wait", 0);
    const origTime = oldTask.createdAt.getTime();
    oldTask.createdAt = new Date(origTime - 120 * 1000);

    store.create("task-new", "frontend", "wait", 9999);

    const removed = store.cleanup();
    assert.equal(removed, 1);
    assert.equal(store.list().length, 1);
    assert.equal(store.list()[0].id, "task-new");
  });
});

describe("TaskStore lifecycle", () => {
  let store: TaskStore;

  beforeEach(() => {
    store = new TaskStore();
  });

  it("should handle create → working, complete → completed, list → all", () => {
    const t1 = store.create("t1", "backend", "wait", 300);
    assert.equal(t1.status, "working");

    const t2 = store.create("t2", "frontend", "send", 60);
    assert.equal(t2.status, "working");

    store.complete("t1", { messages: [{ id: "m1" }] });
    assert.equal(store.get("t1")!.status, "completed");

    const all = store.list();
    assert.equal(all.length, 2);

    const completed = all.find((t) => t.id === "t1");
    const working = all.find((t) => t.id === "t2");
    assert.equal(completed!.status, "completed");
    assert.equal(working!.status, "working");
  });
});

function createMockAPIClientForWait() {
  const client = new APIClient("http://localhost:0");
  const messages: Message[] = [
    {
      id: "msg-1",
      room_id: "room-1",
      correlation_id: "corr-1",
      type: "COUNTER",
      round: 2,
      from_dev_id: "dev-2",
      from_role: "backend",
      to_dev_id: "dev-1",
      to_role: "frontend",
      content: { text: "Counter offer" },
      timestamp: new Date().toISOString(),
      delivered_at: null,
      read_at: null,
    },
  ];

  client.getMessages = async () => ({ messages });
  return { client, messages };
}

describe("WaitManager", () => {
  let store: TaskStore;
  let waitManager: WaitManager;
  let mockClient: ReturnType<typeof createMockAPIClientForWait>;

  beforeEach(() => {
    store = new TaskStore();
    mockClient = createMockAPIClientForWait();
    waitManager = new WaitManager(store, mockClient.client);
  });

  afterEach(() => {
    waitManager.shutdown();
  });

  it("should startWait and create a task with targetRole", () => {
    const task = waitManager.startWait("task-1", "backend", "wait", 300);

    assert.equal(task.id, "task-1");
    assert.equal(task.status, "working");
    assert.equal(task.targetRole, "backend");
    assert.equal(task.type, "wait");
  });

  it("should complete task with empty messages on timeout", () => {
    waitManager.startWait("task-1", "backend", "wait", 0);

    waitManager.onTimeout("task-1");

    const task = store.get("task-1");
    assert.ok(task);
    assert.equal(task!.status, "completed");
    assert.deepEqual(task!.result, { messages: [] });
  });

  it("should complete task with messages on backend message", async () => {
    waitManager.startWait("task-1", "backend", "wait", 300);

    await waitManager.onBackendMessage("backend", { text: "hello" });

    const task = store.get("task-1");
    assert.ok(task);
    assert.equal(task!.status, "completed");
    const result = task!.result as { messages: Message[] };
    assert.equal(result.messages.length, 1);
    assert.equal(result.messages[0].from_role, "backend");
  });

  it("should match tasks with null targetRole on any backend message", async () => {
    waitManager.startWait("task-1", null, "wait", 300);

    await waitManager.onBackendMessage("backend", { text: "hello" });

    const task = store.get("task-1");
    assert.ok(task);
    assert.equal(task!.status, "completed");
  });

  it("should not match tasks with different targetRole", async () => {
    waitManager.startWait("task-1", "frontend", "wait", 300);

    await waitManager.onBackendMessage("backend", { text: "hello" });

    const task = store.get("task-1");
    assert.ok(task);
    assert.equal(task!.status, "working");
  });

  it("should cancel a wait and mark it cancelled", () => {
    waitManager.startWait("task-1", "backend", "wait", 300);

    const task = waitManager.cancelWait("task-1");
    assert.ok(task);
    assert.equal(task!.status, "cancelled");
  });

  it("should return undefined when cancelling nonexistent task", () => {
    const task = waitManager.cancelWait("nope");
    assert.equal(task, undefined);
  });

  it("should list all tasks", () => {
    waitManager.startWait("task-1", "backend", "wait", 300);
    waitManager.startWait("task-2", "frontend", "send", 60);

    const tasks = waitManager.listTasks();
    assert.equal(tasks.length, 2);
  });

  it("should get a task by id", () => {
    waitManager.startWait("task-1", "backend", "wait", 300);

    const task = waitManager.getTask("task-1");
    assert.ok(task);
    assert.equal(task!.id, "task-1");
  });

  it("should shutdown and fail all working tasks", () => {
    waitManager.startWait("task-1", "backend", "wait", 300);
    waitManager.startWait("task-2", "frontend", "send", 60);

    waitManager.shutdown();

    assert.equal(store.get("task-1")!.status, "failed");
    assert.equal(store.get("task-2")!.status, "failed");
  });

  it("should not double-complete on timeout after cancel", () => {
    waitManager.startWait("task-1", "backend", "wait", 0);

    waitManager.cancelWait("task-1");
    waitManager.onTimeout("task-1");

    const task = store.get("task-1");
    assert.ok(task);
    assert.equal(task!.status, "cancelled");
  });

  it("should handle onTimeout for nonexistent task gracefully", () => {
    assert.doesNotThrow(() => {
      waitManager.onTimeout("nope");
    });
  });
});
