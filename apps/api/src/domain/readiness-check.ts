/** Result shared by every readiness check. Domain code stays independent of HTTP and GitHub. */
export type ReadinessCheckStatus = "pass" | "fail" | "warn";
export type ReadinessCheckSeverity = "blocking" | "warning";

export interface ReadinessCheckResult {
  readonly id: string;
  readonly status: ReadinessCheckStatus;
  readonly severity: ReadinessCheckSeverity;
  readonly message: string;
  /** True when the user must explicitly acknowledge a warning before continuing. */
  readonly acknowledgmentRequired: boolean;
}
