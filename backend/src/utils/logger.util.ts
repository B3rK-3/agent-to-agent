type LogLevel = "debug" | "info" | "warn" | "error";

interface LogEntry {
  timestamp: string;
  level: LogLevel;
  code?: string;
  message: string;
  details?: Record<string, unknown>;
}

function formatEntry(
  level: LogLevel,
  message: string,
  code?: string,
  details?: Record<string, unknown>,
): string {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level,
    code,
    message,
    details,
  };
  return JSON.stringify(entry);
}

export const logger = {
  debug(message: string, details?: Record<string, unknown>): void {
    if (process.env.NODE_ENV === "development") {
      process.stdout.write(formatEntry("debug", message, undefined, details) + "\n");
    }
  },
  info(message: string, code?: string, details?: Record<string, unknown>): void {
    process.stdout.write(formatEntry("info", message, code, details) + "\n");
  },
  warn(message: string, code?: string, details?: Record<string, unknown>): void {
    process.stderr.write(formatEntry("warn", message, code, details) + "\n");
  },
  error(message: string, code?: string, details?: Record<string, unknown>): void {
    process.stderr.write(formatEntry("error", message, code, details) + "\n");
  },
};
