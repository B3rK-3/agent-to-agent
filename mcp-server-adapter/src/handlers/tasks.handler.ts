import type { WaitManager } from "../tasks/wait.manager.js";
import type { TaskState } from "../tasks/task.store.js";

export interface TasksHandlerDeps {
  waitManager: WaitManager;
}

function success(data: unknown) {
  return { ok: true as const, data };
}

function err(message: string, code?: string) {
  return { ok: false as const, error: message, code };
}

type HandlerResult =
  | { ok: true; data: unknown }
  | { ok: false; error: string; code?: string };

function formatTaskSummary(task: TaskState) {
  return {
    id: task.id,
    status: task.status,
    type: task.type,
    target_role: task.targetRole,
    created_at: task.createdAt.toISOString(),
  };
}

export function handleListTasks(deps: TasksHandlerDeps): HandlerResult {
  const tasks = deps.waitManager.listTasks();
  return success(tasks.map(formatTaskSummary));
}

export function handleGetTask(
  taskId: string,
  deps: TasksHandlerDeps,
): HandlerResult {
  const task = deps.waitManager.getTask(taskId);
  if (!task) {
    return err(`Task not found: ${taskId}`, "NOT_FOUND");
  }
  return success({
    id: task.id,
    status: task.status,
    type: task.type,
    target_role: task.targetRole,
    result: task.result,
    error: task.error,
    created_at: task.createdAt.toISOString(),
    ttl: task.ttl,
  });
}

export function handleCancelTask(
  taskId: string,
  deps: TasksHandlerDeps,
): HandlerResult {
  const task = deps.waitManager.cancelWait(taskId);
  if (!task) {
    return err(`Task not found: ${taskId}`, "NOT_FOUND");
  }
  return success({
    id: task.id,
    status: task.status,
    type: task.type,
    target_role: task.targetRole,
    created_at: task.createdAt.toISOString(),
  });
}

export function handleGetTaskResult(
  taskId: string,
  deps: TasksHandlerDeps,
): HandlerResult {
  const task = deps.waitManager.getTask(taskId);
  if (!task) {
    return err(`Task not found: ${taskId}`, "NOT_FOUND");
  }

  if (task.status === "working") {
    return success({
      id: task.id,
      status: task.status,
      message: "Task is still in progress",
    });
  }

  return success({
    id: task.id,
    status: task.status,
    result: task.result,
    error: task.error,
  });
}
