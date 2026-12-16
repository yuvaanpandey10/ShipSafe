import { EventEmitter } from "node:events";
import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { createDrainController } from "./drain-controller.js";

function createResponse() {
  const emitter = new EventEmitter();
  const response = Object.assign(emitter, {
    set: vi.fn().mockReturnThis(),
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  });
  return response as unknown as Response & EventEmitter;
}

function request(path: string): Request {
  return { path } as Request;
}

describe("drain controller", () => {
  it("waits for active HTTP responses to finish", async () => {
    const drain = createDrainController();
    const response = createResponse();
    const next = vi.fn();

    drain.middleware(request("/api/me"), response, next);
    expect(next).toHaveBeenCalledOnce();

    let settled = false;
    const idle = drain.waitForIdle().then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    response.emit("finish");
    await idle;
    expect(settled).toBe(true);
  });

  it("rejects new application requests during drain but keeps health observable", async () => {
    const drain = createDrainController();
    drain.beginDrain();
    drain.beginDrain();

    const rejected = createResponse();
    const next = vi.fn();
    drain.middleware(request("/api/me"), rejected, next);
    expect(next).not.toHaveBeenCalled();
    expect(rejected.set).toHaveBeenCalledWith("Connection", "close");
    expect(rejected.set).toHaveBeenCalledWith("Retry-After", "5");
    expect(rejected.status).toHaveBeenCalledWith(503);
    expect(rejected.json).toHaveBeenCalledWith({
      error: {
        code: "server_draining",
        message: "The server is restarting. Retry shortly.",
      },
    });

    const health = createResponse();
    const healthNext = vi.fn();
    drain.middleware(request("/health"), health, healthNext);
    expect(healthNext).toHaveBeenCalledOnce();
    let idleResolved = false;
    const idle = drain.waitForIdle().then(() => {
      idleResolved = true;
    });
    await Promise.resolve();
    expect(idleResolved).toBe(true);
    health.emit("finish");
    await idle;
  });

  it("continues tracking a publish operation after its client disconnects", async () => {
    const drain = createDrainController();
    const response = createResponse();
    drain.middleware(request("/api/releases/id/publish"), response, vi.fn());

    let finishOperation!: () => void;
    const operation = drain.trackOperation(
      () =>
        new Promise<void>((resolve) => {
          finishOperation = resolve;
        }),
    );
    response.emit("close");

    let settled = false;
    const idle = drain.waitForIdle().then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    finishOperation();
    await operation;
    await idle;
    expect(settled).toBe(true);
  });

  it("waits for tracked operations even when there are no active HTTP requests", async () => {
    const drain = createDrainController();
    let finishOperation!: () => void;
    const operation = drain.trackOperation(
      () =>
        new Promise<void>((resolve) => {
          finishOperation = resolve;
        }),
    );

    const idle = drain.waitForIdle();
    finishOperation();
    await Promise.all([operation, idle]);
    expect(drain.isDraining()).toBe(false);
  });
});
