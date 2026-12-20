import { useEffect, useState } from "react";

export default function RequestProgress() {
  const [state, setState] = useState<"idle" | "active" | "complete">("idle");

  useEffect(() => {
    let activeRequests = 0;
    let navigationActive = false;
    let navigationTimer: number | undefined;
    let hideTimer: number | undefined;

    const sync = () => {
      if (activeRequests > 0 || navigationActive) {
        if (hideTimer !== undefined) window.clearTimeout(hideTimer);
        setState("active");
        return;
      }

      setState("complete");
      hideTimer = window.setTimeout(() => setState("idle"), 180);
    };

    const handleRequestCount = (event: Event) => {
      activeRequests = Math.max(0, (event as CustomEvent<number>).detail);
      sync();
    };

    const handleNavigationStart = () => {
      navigationActive = true;
      if (navigationTimer !== undefined) window.clearTimeout(navigationTimer);
      navigationActive = true;
      sync();
      navigationTimer = window.setTimeout(() => {
        navigationActive = false;
        sync();
      }, 180);
    };

    window.addEventListener("shipsafe:api-request-count", handleRequestCount);
    window.addEventListener("shipsafe:navigation-start", handleNavigationStart);
    return () => {
      if (navigationTimer !== undefined) window.clearTimeout(navigationTimer);
      if (hideTimer !== undefined) window.clearTimeout(hideTimer);
      window.removeEventListener("shipsafe:api-request-count", handleRequestCount);
      window.removeEventListener("shipsafe:navigation-start", handleNavigationStart);
    };
  }, []);

  if (state === "idle") return null;

  return (
    <div
      role="progressbar"
      aria-label="Loading"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={state === "complete" ? 100 : undefined}
      className={`request-progress${state === "complete" ? " request-progress-complete" : ""}`}
    />
  );
}
