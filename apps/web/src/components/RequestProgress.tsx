import { useEffect, useState } from "react";

export default function RequestProgress() {
  const [activeRequests, setActiveRequests] = useState(0);
  const [visible, setVisible] = useState(false);
  const [complete, setComplete] = useState(false);

  useEffect(() => {
    let resetTimer: number | undefined;
    const handleRequestCount = (event: Event) => {
      const count = (event as CustomEvent<number>).detail;
      setActiveRequests(count);
      if (count > 0) {
        if (resetTimer !== undefined) window.clearTimeout(resetTimer);
        setVisible(true);
        setComplete(false);
      } else {
        setComplete(true);
        resetTimer = window.setTimeout(() => {
          setVisible(false);
          setComplete(false);
        }, 220);
      }
    };

    window.addEventListener("shipsafe:api-request-count", handleRequestCount);
    return () => {
      if (resetTimer !== undefined) window.clearTimeout(resetTimer);
      window.removeEventListener("shipsafe:api-request-count", handleRequestCount);
    };
  }, []);

  if (!visible && activeRequests === 0) return null;

  return (
    <div
      role="progressbar"
      aria-label="Page request in progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={complete ? 100 : undefined}
      className={`request-progress${complete ? " request-progress-complete" : ""}`}
    />
  );
}
