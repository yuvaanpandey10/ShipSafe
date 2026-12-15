import { createRequire } from "node:module";
import { dirname } from "node:path";

import express, { type Router } from "express";

import { sendError } from "./http-errors.js";
import { buildOpenApiDocument } from "./openapi-document.js";

const require = createRequire(import.meta.url);
const assetsDir = dirname(require.resolve("swagger-ui-dist"));

const allowedAssets = new Set(["swagger-ui.css", "swagger-ui-bundle.js"]);

const docsHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>ShipSafe API documentation</title>
  <link rel="stylesheet" href="/docs/assets/swagger-ui.css">
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="/docs/assets/swagger-ui-bundle.js"></script>
  <script src="/docs/swagger-init.js"></script>
</body>
</html>`;

export function createDocsRouter(): Router {
  const router = express.Router();

  router.get("/openapi.json", (_req, res) => {
    res.json(buildOpenApiDocument());
  });

  router.get("/docs", (_req, res) => {
    res.type("html").send(docsHtml);
  });

  router.get("/docs/swagger-init.js", (_req, res) => {
    res
      .type("application/javascript")
      .send('SwaggerUIBundle({ url: "/openapi.json", dom_id: "#swagger-ui" });');
  });

  router.get("/docs/assets/:file", (req, res, next) => {
    const file = req.params.file;

    if (!allowedAssets.has(file)) {
      sendError(res, 404, "not_found", "Not found.");
      return;
    }

    // Resolve an allowlisted filename relative to the assets directory.
    res.sendFile(file, { root: assetsDir }, (error) => {
      if (error) {
        next(error);
      }
    });
  });

  return router;
}
