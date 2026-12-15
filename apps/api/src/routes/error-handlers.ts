import type { ErrorRequestHandler, RequestHandler } from "express";
import { sendError } from "./http-errors.js";

export const notFoundHandler: RequestHandler = (_req, res) => {
  sendError(res, 404, "not_found", "Not found.");
};

function errorType(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "type" in error) {
    return typeof error.type === "string" ? error.type : undefined;
  }
  return undefined;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

/** Last middleware. Never puts error messages in the response or the log. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const type = errorType(err);
  if (type === "entity.parse.failed") {
    sendError(res, 400, "invalid_json", "Request body is not valid JSON.");
    return;
  }
  if (type === "entity.too.large") {
    sendError(res, 413, "payload_too_large", "Request body is too large.");
    return;
  }
  console.error("Unhandled request error:", errorName(err));
  sendError(res, 500, "internal_error", "Something went wrong.");
};
