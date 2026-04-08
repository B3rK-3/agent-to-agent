import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http, { type IncomingMessage } from "node:http";
import { initDb, closeDb } from "../db/connection.js";
import * as devModel from "../models/dev.model.js";
import jwt from "jsonwebtoken";
import { config } from "../config/server.js";
import { createApp, app } from "../index.js";

let server: http.Server;
let baseUrl: string;

function post(
  path: string,
  body?: unknown,
  token?: string,
): Promise<{ status: number; data: unknown }> {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : "";
    const headers: http.OutgoingHttpHeaders = {
      "Content-Type": "application/json",
    };
    if (token) headers["Authorization"] = `Bearer ${token}`;

    const req = http.request(
      baseUrl + path,
      { method: "POST", headers },
      (res: IncomingMessage) => {
        let raw = "";
        res.on("data", (chunk: Buffer) => (raw += chunk));
        res.on("end", () => {
          let parsed: unknown;
          try {
            parsed = JSON.parse(raw);
          } catch {
            parsed = raw;
          }
          resolve({ status: res.statusCode ?? 0, data: parsed });
        });
      },
    );
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

describe("Auth API", () => {
  before(() => {
    initDb(":memory:");
    createApp();

    server = http.createServer(app);
    return new Promise<void>((resolve) => {
      server.listen(0, () => {
        const addr = server.address();
        if (addr && typeof addr === "object") {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(() => {
    return new Promise<void>((resolve) => {
      closeDb();
      server.close(() => resolve());
    });
  });

  describe("POST /api/auth/login", () => {
    it("returns 200 + JWT with valid PIN", async () => {
      devModel.createDev("111111");

      const res = await post("/api/auth/login", {
        pin: "111111",
        role: "frontend",
      });

      assert.equal(res.status, 200);
      const d = res.data as Record<string, unknown>;
      assert.ok(typeof d["token"] === "string" && d["token"].length > 0);
      assert.ok(typeof d["dev_id"] === "string");
      assert.ok(typeof d["agent_id"] === "string");
      assert.equal(d["role"], "frontend");
      assert.ok(typeof d["expires_at"] === "string");

      const decoded = jwt.verify(
        d["token"] as string,
        config.JWT_SECRET,
      ) as { devId: string; role: string };
      assert.equal(decoded.role, "frontend");
      assert.equal(decoded.devId, d["dev_id"]);
    });

    it("returns 401 with invalid PIN", async () => {
      const res = await post("/api/auth/login", {
        pin: "no-such-pin",
        role: "backend",
      });

      assert.equal(res.status, 401);
      const d = res.data as Record<string, unknown>;
      assert.equal(d["code"], "AUTH_INVALID_PIN");
    });

    it("returns 429 after 6 login attempts (rate limiting)", async () => {
      for (let i = 0; i < 5; i++) {
        const r = await post("/api/auth/login", {
          pin: "ratelimit-pin",
          role: "backend",
        });
        assert.equal(r.status, 401, `attempt ${i + 1} should be 401`);
      }

      const res = await post("/api/auth/login", {
        pin: "ratelimit-pin",
        role: "backend",
      });

      assert.equal(res.status, 429);
      const d = res.data as Record<string, unknown>;
      assert.equal(d["code"], "AUTH_TOO_MANY_ATTEMPTS");
    });

    it("returns 409 for duplicate role registration", async () => {
      const pin = "222222";
      devModel.createDev(pin);

      const r1 = await post("/api/auth/login", { pin, role: "reviewer" });
      assert.equal(r1.status, 200);

      const r2 = await post("/api/auth/login", { pin, role: "reviewer" });
      assert.equal(r2.status, 409);
      const d = r2.data as Record<string, unknown>;
      assert.equal(d["code"], "AUTH_ROLE_ALREADY_ACTIVE");
    });
  });

  describe("POST /api/auth/refresh", () => {
    it("returns new JWT and old token remains valid", async () => {
      const pin = "333333";
      devModel.createDev(pin);

      const loginRes = await post("/api/auth/login", { pin, role: "backend" });
      assert.equal(loginRes.status, 200);
      const loginData = loginRes.data as Record<string, unknown>;
      const oldToken = loginData["token"] as string;

      const refreshRes = await post(
        "/api/auth/refresh",
        undefined,
        oldToken,
      );
      assert.equal(refreshRes.status, 200);
      const refreshData = refreshRes.data as Record<string, unknown>;
      const newToken = refreshData["token"] as string;

      assert.ok(typeof newToken === "string" && newToken.length > 0);
      assert.ok(typeof refreshData["expires_at"] === "string");

      const decoded = jwt.verify(newToken, config.JWT_SECRET) as {
        devId: string;
        role: string;
      };
      assert.equal(decoded.role, "backend");

      const oldStillValid = await post(
        "/api/auth/refresh",
        undefined,
        oldToken,
      );
      assert.equal(oldStillValid.status, 200);
    });

    it("returns 401 with expired token", async () => {
      const expired = jwt.sign(
        { devId: "fake", role: "frontend" },
        config.JWT_SECRET,
        { expiresIn: "0s" },
      );

      await new Promise((r) => setTimeout(r, 100));

      const res = await post("/api/auth/refresh", undefined, expired);

      assert.equal(res.status, 401);
      const d = res.data as Record<string, unknown>;
      assert.equal(d["code"], "AUTH_SESSION_EXPIRED");
    });

    it("returns 401 without Authorization header", async () => {
      const res = await post("/api/auth/refresh");
      assert.equal(res.status, 401);
    });
  });
});
