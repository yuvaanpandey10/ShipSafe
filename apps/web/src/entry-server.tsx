import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import App, { type AppInitialData } from "./App";
import type { ReleaseDetail, Repository } from "./api/client";
import ExperienceProviders from "./components/ExperienceProviders";
import RequestProgress from "./components/RequestProgress";
import "./index.css";

export function render(
  url: string,
  user: AppInitialData["user"],
  error: string | null,
  repositories: Repository[] = [],
  release?: ReleaseDetail,
  releaseError?: string | null,
) {
  const initialData: AppInitialData = {
    user,
    pathname: new URL(url, "http://shipsafe.internal").pathname,
    error,
    repositories,
    release,
    releaseError,
  };

  const html = renderToString(
    <StrictMode>
      <ExperienceProviders>
        <RequestProgress />
        <App initialData={initialData} />
      </ExperienceProviders>
    </StrictMode>,
  );

  return { html, initialData };
}
