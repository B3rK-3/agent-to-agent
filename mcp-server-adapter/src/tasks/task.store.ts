export type TaskStatus = "working" | "completed" | "failed" | "cancelled";
export type TaskType = "send" | "wait";

export interface TaskState {
  id: string;
  status: TaskStatus;
  targetRole: string | null;
  type: TaskType;
  result?: unknown;
  error?: string;
  createdAt: Date;
  ttl: number;
}

const TTL_BUFFER_MS = 60 * 1000;

export class TaskStore {
  private tasks = new Map<string, TaskState>();

  create(
    taskId: string,
    targetRole: string | null,
    type: TaskType,
    ttl: number,
  ): TaskState {
    const task: TaskState = {
      id: taskId,
      status: "working",
      targetRole,
      type,
      createdAt: new Date(),
      ttl,
    };
    this.tasks.set(taskId, task);
    return task;
  }

  complete(taskId: string, result: unknown): TaskState {
    const task = this.getOrThrow(taskId);
    task.status = "completed";
    task.result = result;
    return task;
  }

  fail(taskId: string, error: string): TaskState {
    const task = this.getOrThrow(taskId);
    task.status = "failed";
    task.error = error;
    return task;
  }

  cancel(taskId: string): TaskState {
    const task = this.getOrThrow(taskId);
    task.status = "cancelled";
    return task;
  }

  get(taskId: string): TaskState | undefined {
    return this.tasks.get(taskId);
  }

  list(): TaskState[] {
    return Array.from(this.tasks.values());
  }

  cleanup(): number {
    const now = Date.now();
    let removed = 0;
    for (const [id, task] of this.tasks) {
      const expiresAt =
        task.createdAt.getTime() + task.ttl * 1000 + TTL_BUFFER_MS;
      if (now > expiresAt) {
        this.tasks.delete(id);
        removed++;
      }
    }
    return removed;
  }

  private getOrThrow(taskId: string): TaskState {
    const task = this.tasks.get(taskId);
    if (!task) {
      throw new Error(`Task not found: ${taskId}`);
    }
    return task;
  }
}
