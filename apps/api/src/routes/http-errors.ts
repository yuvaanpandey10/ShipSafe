import type { Response } from "express";

export interface ApiErrorBody {
  readonly error: { readonly code: string; readonly message: string };
}

/** Every API error has the same JSON shape and is never cached. */
export function sendError(res: Response, status: number, code: string, message: string): void {
  const body: ApiErrorBody = { error: { code, message } };
  res.status(status).set("Cache-Control", "no-store").json(body);
}
