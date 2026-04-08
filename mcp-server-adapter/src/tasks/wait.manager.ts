import { TaskStore, type TaskState, type TaskType } from "./task.store.js";
import type { APIClient, Message } from "../backend/api.client.js";

export interface WaitResult {
  messages: Message[];
}

export class WaitManager {
  private taskStore: TaskStore;
  private apiClient: APIClient;
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(taskStore: TaskStore, apiClient: APIClient) {
    this.taskStore = taskStore;
    this.apiClient = apiClient;
  }

  startWait(
    taskId: string,
    targetRole: string | null,
    type: TaskType,
    timeoutSeconds: number,
  ): TaskState {
    const task = this.taskStore.create(taskId, targetRole, type, timeoutSeconds);

    const timer = setTimeout(() => {
      this.onTimeout(taskId);
    }, timeoutSeconds * 1000);

    this.timers.set(taskId, timer);

    return task;
  }

  async onBackendMessage(fromRole: string, _message: object): Promise<void> {
    const workingTasks = this.taskStore.list().filter(
      (t) =>
        t.status === "working" &&
        (t.targetRole === null || t.targetRole === fromRole),
    );

    if (workingTasks.length === 0) return;

    let messages: Message[];
    try {
      const result = await this.apiClient.getMessages({
        to_role: fromRole,
        unread_only: true,
      });
      messages = result.messages;
    } catch {
      return;
    }

    for (const task of workingTasks) {
      this.clearTimer(task.id);
      this.taskStore.complete(task.id, { messages });
    }
  }

  onTimeout(taskId: string): void {
    const task = this.taskStore.get(taskId);
    if (!task || task.status !== "working") {
      this.timers.delete(taskId);
      return;
    }

    this.timers.delete(taskId);
    this.taskStore.complete(taskId, { messages: [] });
  }

  cancelWait(taskId: string): TaskState | undefined {
    this.clearTimer(taskId);

    const task = this.taskStore.get(taskId);
    if (!task) return undefined;

    return this.taskStore.cancel(taskId);
  }

  getTask(taskId: string): TaskState | undefined {
    return this.taskStore.get(taskId);
  }

  listTasks(): TaskState[] {
    return this.taskStore.list();
  }

  shutdown(): void {
    for (const [taskId] of this.timers) {
      const task = this.taskStore.get(taskId);
      if (task && task.status === "working") {
        this.taskStore.fail(taskId, "Adapter shutting down");
      }
    }
    this.clearAllTimers();
  }

  private clearTimer(taskId: string): void {
    const timer = this.timers.get(taskId);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.timers.delete(taskId);
    }
  }

  private clearAllTimers(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }
}
