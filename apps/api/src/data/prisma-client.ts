import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

export type { PrismaClient };

/**
 * Creates the Prisma client for the API. Prisma 7 needs a driver adapter.
 * The connection string is only handed to the driver and is never logged.
 * The client connects lazily, on the first query.
 */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  const adapter = new PrismaPg({ connectionString: databaseUrl });
  return new PrismaClient({ adapter });
}
