import type { Server } from "node:http";
import type { Express } from "express";

export interface RunningServer {
  readonly baseUrl: string;
  close(): Promise<void>;
}

/** Starts an Express app on a random local port. For tests only. */
export async function startServer(app: Express): Promise<RunningServer> {
  const server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => {
      resolve(listening);
    });
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Server has no address");
  }
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      }),
  };
}
