import "dotenv/config";
import { createServer } from "http";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { config } from "./config/server.js";
import { initDb, closeDb } from "./db/connection.js";

const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json());

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

const server = createServer(app);

server.listen(config.PORT, () => {
  initDb();
  console.log(`[ACP Backend] listening on port ${config.PORT} (${config.NODE_ENV})`);
});

process.on("SIGINT", () => {
  closeDb();
  server.close();
  process.exit(0);
});

process.on("SIGTERM", () => {
  closeDb();
  server.close();
  process.exit(0);
});

export { app, server };
