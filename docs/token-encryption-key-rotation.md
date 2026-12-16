# Token encryption key rotation

This procedure rotates encrypted GitHub access tokens without returning plaintext to an operator,
logging credentials, or deleting old keys automatically. It is an operator-run maintenance task,
not an HTTP endpoint.

## Format and configuration

New ciphertexts use `v2.<key-id>.<iv>.<auth-tag>.<ciphertext>` with AES-256-GCM. The
user-specific AAD retains `user:<GitHub numeric ID>` and additionally authenticates the ciphertext
version and key ID. Existing `v1` ciphertexts are decrypted only with `TOKEN_ENCRYPTION_KEY`;
the application never tries every key in the keyring.

- `TOKEN_ENCRYPTION_KEY`: legacy v1 decryption key. Required when no keyring is configured; can be
  omitted after all v1 records have been verified migrated.
- `TOKEN_ENCRYPTION_KEYS`: JSON array of 1–8 entries, each
  `{"id":"key-id","key":"<base64-32-byte-key>"}`.
- `TOKEN_ENCRYPTION_ACTIVE_KEY_ID`: ID of the key used for all new ciphertexts.
- `TOKEN_ROTATION_BATCH_SIZE`: optional database page size, 1–100 (default 100).

Key IDs contain 1–32 ASCII letters, digits, underscores, or hyphens. Store every key in a secret
manager. Do not put key material in source control, tickets, logs, command history, or CI output.

With only `TOKEN_ENCRYPTION_KEY` configured, the application uses it as the active key with ID
`legacy` and writes v2 ciphertexts. During a later rotation, include every still-needed v2 key in
`TOKEN_ENCRYPTION_KEYS`. The legacy v1 key is separately supplied through
`TOKEN_ENCRYPTION_KEY` until all v1 records are migrated.

## Planned rotation

1. Schedule a maintenance window and take a verified PostgreSQL backup. Securely preserve the
   database backup and every currently deployed encryption key in separate protected locations.
2. Deploy the keyring-capable application with the existing `TOKEN_ENCRYPTION_KEY`, a keyring
   containing the old key under its existing v2 ID (normally `legacy`) and the newly generated
   key, and `TOKEN_ENCRYPTION_ACTIVE_KEY_ID` set to the new key ID. Do not remove any old key.
3. Confirm the application starts and can decrypt existing credentials. New OAuth sign-ins now
   write v2 ciphertext using the new active key.
4. Run from the repository root:

   ```powershell
   pnpm -C apps/api tokens:rotate-encryption-keys
   ```

   The command scans the table in bounded pages, decrypts each record using only its format/key ID,
   and conditionally replaces the stored ciphertext only if it has not changed since it was read.
   It prints aggregate counts only. It stops at the first decryption or processing failure; it
   does not skip bad records.

5. If `failed` is nonzero, stop. Keep all keys, investigate the record and restore the
   missing/correct key or recover from backup before retrying. Never delete or overwrite an old key
   to make the command pass.
6. Run the command a second time as a verification pass. A clean pass must report `failed: 0`,
   `concurrentChanges: 0`, `rotated: 0`, and `alreadyCurrent` equal to `scanned`. If concurrent
   changes were reported, run it again; OAuth updates made during the first pass are written with
   the active key.
7. Only after the clean verification pass, remove retired v2 keys from
   `TOKEN_ENCRYPTION_KEYS`. If all v1 records have also been migrated, `TOKEN_ENCRYPTION_KEY`
   may be omitted. Keep the active key. Restart/redeploy and verify sign-in plus repository access.
8. Preserve the old keys offline for the agreed rollback/backup-retention period. Removing a key
   from the live keyring is not permission to destroy its protected backup copy. Destroy retired
   key material only under the organization's documented retention and recovery policy.

## Recovery and failure behavior

- Losing the active key makes ciphertexts encrypted with it unrecoverable unless a protected copy
  exists. The database backup alone is insufficient.
- After v2 ciphertext has been written, do not roll back to an application build that only
  understands v1; it cannot decrypt v2 records. Application rollback must use a keyring-capable
  build with the matching key configuration. A database restore must use the key set corresponding
  to that backup.
- Restoring a database backup requires the exact key set that was active when that backup was
  taken, including legacy v1 material if the backup contains v1 rows.
- Never replace `TOKEN_ENCRYPTION_KEY` or remove a keyring entry before migration and
  verification. A missing key causes decryption to fail closed; no token is returned.
- The rotation command uses compare-and-set updates. If OAuth writes a new token while a row is
  being rotated, the old rotation result cannot overwrite the newer token.
- The command is repeatable. Records already encrypted with the active key are not rewritten. It
  has no public HTTP route and emits no plaintext or ciphertext.
- This procedure does not provide a distributed lock. Run only one rotation command at a time
  against the single supported API/database deployment.
