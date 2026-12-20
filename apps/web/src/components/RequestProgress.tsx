import { useEffect, useState } from "react";

export default function RequestProgress() {
  const [activeRequests, setActiveRequests] = useState(0);
  const [navigationActive, setNavigationActive] = useState(false);
  const [complete, setComplete] = useState(false);

  useEffect(() => {
    let resetTimer: number | undefined;
    let navigationTimer: number | undefined;

    const finishWhenIdle = () => {
      if (activeRequests === 0 && !navigationActive) {
        setComplete(true);
        resetTimer = window.setTimeout(() => setComplete(false), 220);
      }
    };

    const handleRequestCount = (event: Event) => {
      const count = (event as CustomEvent<number>).detail;
      setActiveRequests(count);
      if (count > 0) {
        if (resetTimer !== undefined) window.clearTimeout(resetTimer);
        setComplete(false);
      } else {
        finishWhenIdle();
      }
    };

    const handleNavigationStart = () => {
      if (resetTimer !== undefined) window.clearTimeout(resetTimer);
      if (navigationTimer !== undefined) window.clearTimeout(navigationTimer);
      setNavigationActive(true);
      setComplete(false);
      navigationTimer = window.setTimeout(() => {
        setNavigationActive(false);
        finishWhenIdle();
      }, 180);
    };

    window.addEventListener("shipsafe:api-request-count", handleRequestCount);
    window.addEventListener("shipsafe:navigation-start", handleNavigationStart);
    return () => {
      if (resetTimer !== undefined) window.clearTimeout(resetTimer);
      if (navigationTimer !== undefined) window.clearTimeout(navigationTimer);
      window.removeEventListener("shipsafe:api-request-count", handleRequestCount);
      window.removeEventListener("shipsafe:navigation-start", handleNavigationStart);
    };
  }, [activeRequests, navigationActive]);

  if (activeRequests === 0 && !navigationActive && !complete) return null;

  return (
    <div
      role="progressbar"
      aria-label="Loading"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={complete ? 100 : undefined}
      className={`request-progress${complete ? " request-progress-complete" : ""}`}
    />
  );
}
