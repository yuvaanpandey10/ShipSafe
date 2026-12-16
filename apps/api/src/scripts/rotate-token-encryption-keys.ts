import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { loadConfig } from "../config/env.js";
import { createPrismaClient } from "../data/prisma-client.js";
import {
  createTokenRotationRepository,
  type TokenRotationRepository,
} from "../data/token-rotation-repository.js";
import { TokenCipher } from "../security/token-cipher.js";

export interface TokenRotationCounts {
  readonly scanned: number;
  readonly rotated: number;
  readonly alreadyCurrent: number;
  readonly concurrentChanges: number;
  readonly failed: number;
}

export interface RotateTokensInput {
  readonly repository: TokenRotationRepository;
  readonly cipher: TokenCipher;
  readonly maxRecords: number;
  readonly batchSize: number;
}

/**
 * Performs a bounded, resumable pass. A conditional update prevents a rotation
 * from overwriting a newer OAuth token written concurrently.
 */
export async function rotateEncryptedTokens(input: RotateTokensInput): Promise<TokenRotationCounts> {
  if (!Number.isInteger(input.maxRecords) || input.maxRecords < 1 || input.maxRecords > 5000) {
    throw new RangeError("maxRecords must be between 1 and 5000");
  }
  if (!Number.isInteger(input.batchSize) || input.batchSize < 1 || input.batchSize > 100) {
    throw new RangeError("batchSize must be between 1 and 100");
  }

  let afterId: string | undefined;
  let scanned = 0;
  let rotated = 0;
  let alreadyCurrent = 0;
  let concurrentChanges = 0;
  let failed = 0;

  while (scanned < input.maxRecords) {
    const take = Math.min(input.batchSize, input.maxRecords - scanned);
    const rows = await input.repository.findBatch(afterId, take);
    if (rows.length === 0) break;

    for (const row of rows) {
      scanned += 1;
      afterId = row.id;
      try {
        const context = `user:${row.githubId.toString()}`;
        if (!input.cipher.needsRotation(row.encryptedToken)) {
          alreadyCurrent += 1;
          continue;
        }
        const replacement = input.cipher.reencrypt(row.encryptedToken, context);
        const updated = await input.repository.replaceIfUnchanged(row.id, row.encryptedToken, replacement);
        if (updated) rotated += 1;
        else concurrentChanges += 1;
      } catch {
        // Stop at the first unreadable record. Keep all keys and let an operator
        // investigate; never skip an undecryptable credential silently.
        failed += 1;
        return { scanned, rotated, alreadyCurrent, concurrentChanges, failed };
      }
    }
  }

  return { scanned, rotated, alreadyCurrent, concurrentChanges, failed };
}

async function main(): Promise<void> {
  let prisma: ReturnType<typeof createPrismaClient> | undefined;
  try {
    const config = loadConfig();
    const maxRecords = Number(process.env.TOKEN_ROTATION_MAX_RECORDS ?? "500");
    const batchSize = Number(process.env.TOKEN_ROTATION_BATCH_SIZE ?? "100");
    prisma = createPrismaClient(config.databaseUrl);
    const result = await rotateEncryptedTokens({
      repository: createTokenRotationRepository(prisma),
      cipher: new TokenCipher(config.tokenEncryption),
      maxRecords,
      batchSize,
    });
    console.info(`Token rotation counts: ${JSON.stringify(result)}`);
    if (result.failed > 0) process.exitCode = 1;
  } catch {
    console.error("Token rotation failed. No credentials or encryption material were logged.");
    process.exitCode = 1;
  } finally {
    await prisma?.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
