import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import App, { type AppInitialData } from "./App";
import ExperienceProviders from "./components/ExperienceProviders";
import RequestProgress from "./components/RequestProgress";
import "./index.css";

const container = document.getElementById("root");
if (!container) throw new Error("Root element not found");

const dataElement = document.getElementById("__SHIPSAFE_DATA__");
const app = (
  <StrictMode>
    <ExperienceProviders>
      <RequestProgress />
      {dataElement?.textContent ? (
        <App initialData={JSON.parse(dataElement.textContent) as AppInitialData} />
      ) : (
        <App />
      )}
    </ExperienceProviders>
  </StrictMode>
);

if (dataElement?.textContent) {
  hydrateRoot(container, app);
} else {
  // Vite development remains usable without a production SSR server.
  createRoot(container).render(app);
}
