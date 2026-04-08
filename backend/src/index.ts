import "dotenv/config";
import { createServer } from "http";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { config } from "./config/server.js";
import { initDb, closeDb } from "./db/connection.js";
import { errorHandler } from "./middleware/error.middleware.js";
import { SSEConnectionManager } from "./sse/sse.manager.js";
import { setEventsSSEManager } from "./routes/events.routes.js";
import * as presenceService from "./services/presence.service.js";
import { logger } from "./utils/logger.util.js";

import authRoutes from "./routes/auth.routes.js";
import roomsRoutes from "./routes/rooms.routes.js";
import messagesRoutes from "./routes/messages.routes.js";
import agentsRoutes from "./routes/agents.routes.js";
import escalationsRoutes from "./routes/escalations.routes.js";
import eventsRoutes from "./routes/events.routes.js";
import dashboardRoutes from "./routes/dashboard.routes.js";

export const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json());

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

app.use("/api/auth", authRoutes);
app.use("/api/rooms", roomsRoutes);
app.use("/api/messages", messagesRoutes);
app.use("/api/agents", agentsRoutes);
app.use("/api/escalations", escalationsRoutes);
app.use("/api/agents", eventsRoutes);
app.use("/api/dashboard", dashboardRoutes);

app.use(errorHandler);

export function createApp() {
  const sseManager = new SSEConnectionManager();
  setEventsSSEManager(sseManager);
  return { app, sseManager };
}

function main() {
  initDb();

  const { sseManager } = createApp();

  sseManager.startCleanup(10_000);
  presenceService.startPresenceCleanup(10_000);

  const server = createServer(app);

  server.listen(config.PORT, () => {
    logger.info(`ACP Backend listening on port ${config.PORT}`, "SERVER_START", {
      port: config.PORT,
      env: config.NODE_ENV,
    });
  });

  function gracefulShutdown(signal: string): void {
    logger.info(`Received ${signal}, shutting down gracefully`, "SERVER_SHUTDOWN");
    sseManager.shutdown();
    presenceService.stopPresenceCleanup();
    closeDb();
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => {
      process.exit(1);
    }, 10_000);
  }

  process.on("SIGINT", () => gracefulShutdown("SIGINT"));
  process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
}

const isMainModule = process.argv[1]?.endsWith("index.js") && !process.argv[1]?.includes("test");
if (isMainModule) {
  main();
}
