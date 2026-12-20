import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import App, { type AppInitialData } from "./App";
import ExperienceProviders from "./components/ExperienceProviders";
import RequestProgress from "./components/RequestProgress";
import "./index.css";

export function render(url: string, user: AppInitialData["user"], error: string | null) {
  const initialData: AppInitialData = {
    user,
    pathname: new URL(url, "http://shipsafe.internal").pathname,
    error,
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
