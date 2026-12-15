import type { UserRepository } from "../data/user-repository.js";
import { generateOAuthState, statesMatch } from "../domain/oauth-state.js";
import { GitHubOAuthError, type GitHubOAuthClient } from "../integrations/github/oauth-client.js";
import type { TokenCipher } from "../security/token-cipher.js";
import type { CreatedSession, SessionService } from "./session-service.js";

export type AuthFlowErrorCode = "invalid_state" | "bad_code" | "github_unavailable";

/** A sign-in failure the browser can be told about. The message holds only the code. */
export class AuthFlowError extends Error {
  readonly code: AuthFlowErrorCode;

  constructor(code: AuthFlowErrorCode) {
    super(`Sign-in failed: ${code}`);
    this.name = "AuthFlowError";
    this.code = code;
  }
}

/** The AAD context for a user's encrypted token. Ties the ciphertext to one user. */
export function tokenContext(githubId: bigint): string {
  return `user:${githubId.toString()}`;
}

export interface LoginStart {
  readonly state: string;
  readonly authorizeUrl: string;
}

export interface CompleteLoginInput {
  readonly code: string;
  /** The state from the callback query string. */
  readonly state: string;
  /** The state from the cookie set when the login started. */
  readonly expectedState: string | undefined;
}

export interface AuthService {
  startLogin(): LoginStart;
  completeLogin(input: CompleteLoginInput): Promise<CreatedSession>;
}

export interface AuthServiceDeps {
  readonly oauth: GitHubOAuthClient;
  readonly cipher: Pick<TokenCipher, "encrypt">;
  readonly users: UserRepository;
  readonly sessions: SessionService;
}

export function createAuthService(deps: AuthServiceDeps): AuthService {
  return {
    startLogin() {
      const state = generateOAuthState();
      return { state, authorizeUrl: deps.oauth.buildAuthorizeUrl(state) };
    },

    async completeLogin(input) {
      // Check the state first: GitHub is never contacted for a forged callback.
      if (!statesMatch(input.expectedState, input.state)) {
        throw new AuthFlowError("invalid_state");
      }

      let accessToken: string;
      let profile: Awaited<ReturnType<GitHubOAuthClient["fetchAuthenticatedUser"]>>;
      try {
        accessToken = await deps.oauth.exchangeCodeForToken(input.code);
        profile = await deps.oauth.fetchAuthenticatedUser(accessToken);
      } catch (error) {
        if (error instanceof GitHubOAuthError) {
          throw new AuthFlowError(
            error.code === "bad_verification_code" ? "bad_code" : "github_unavailable",
          );
        }
        throw error;
      }

      const user = await deps.users.upsertFromGitHub({
        githubId: profile.githubId,
        username: profile.username,
        avatarUrl: profile.avatarUrl,
        encryptedToken: deps.cipher.encrypt(accessToken, tokenContext(profile.githubId)),
      });
      return deps.sessions.create(user.id);
    },
  };
}
