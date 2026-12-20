import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import RequestProgress from "./components/RequestProgress";
import "./index.css";

const container = document.getElementById("root");
if (!container) {
  throw new Error("Root element not found");
}

createRoot(container).render(
  <StrictMode>
    <>
      <RequestProgress />
      <App />
    </>
  </StrictMode>,
);
