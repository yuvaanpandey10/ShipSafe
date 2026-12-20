import { StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import App, { type AppInitialData } from "./App";
import ExperienceProviders from "./components/ExperienceProviders";
import RequestProgress from "./components/RequestProgress";
import "./index.css";

const container = document.getElementById("root");
if (!container) throw new Error("Root element not found");

const dataElement = document.getElementById("__SHIPSAFE_DATA__");
if (!dataElement?.textContent) throw new Error("Server-rendered ShipSafe state was not found");

const initialData = JSON.parse(dataElement.textContent) as AppInitialData;

hydrateRoot(
  container,
  <StrictMode>
    <ExperienceProviders>
      <RequestProgress />
      <App initialData={initialData} />
    </ExperienceProviders>
  </StrictMode>,
);
