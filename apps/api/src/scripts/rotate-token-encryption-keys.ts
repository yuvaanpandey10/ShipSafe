import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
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
  readonly batchSize: number;
}

/**
 * Performs a full, repeatable pass using bounded database pages. Re-running is
 * safe: records already encrypted with the active key are left unchanged.
 */
export async function rotateEncryptedTokens(
  input: RotateTokensInput,
): Promise<TokenRotationCounts> {
  if (!Number.isInteger(input.batchSize) || input.batchSize < 1 || input.batchSize > 100) {
    throw new RangeError("batchSize must be between 1 and 100");
  }

  let afterId: string | undefined;
  let scanned = 0;
  let rotated = 0;
  let alreadyCurrent = 0;
  let concurrentChanges = 0;
  let failed = 0;

  while (true) {
    const rows = await input.repository.findBatch(afterId, input.batchSize);
    if (rows.length === 0) {
      break;
    }

    for (const row of rows) {
      scanned += 1;
      afterId = row.id;
      try {
        const context = `user:${row.githubId.toString()}`;
        // Verify every record, including records already on the active key.
        input.cipher.decrypt(row.encryptedToken, context);
        if (!input.cipher.needsRotation(row.encryptedToken)) {
          alreadyCurrent += 1;
          continue;
        }
        const replacement = input.cipher.reencrypt(row.encryptedToken, context);
        const updated = await input.repository.replaceIfUnchanged(
          row.id,
          row.encryptedToken,
          replacement,
        );
        if (updated) {
          rotated += 1;
        } else {
          concurrentChanges += 1;
        }
      } catch {
        // Stop at the first unreadable record. Keep all keys and investigate;
        // never skip an undecryptable credential silently.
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
    const batchSize = Number(process.env.TOKEN_ROTATION_BATCH_SIZE ?? "100");
    prisma = createPrismaClient(config.databaseUrl);
    const result = await rotateEncryptedTokens({
      repository: createTokenRotationRepository(prisma),
      cipher: new TokenCipher(config.tokenEncryption),
      batchSize,
    });
    console.info(`Token rotation counts: ${JSON.stringify(result)}`);
    if (result.failed > 0) {
      process.exitCode = 1;
    }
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
