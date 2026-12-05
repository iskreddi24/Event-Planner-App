import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import express from "express";
import { createRequire } from "module";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appRoot = path.resolve(__dirname, "..");

dotenv.config({ path: path.resolve(appRoot, ".env") });
dotenv.config({ path: path.resolve(__dirname, ".env") });

const require = createRequire(import.meta.url);
const { createApp } = require("./appFactory.cjs");

async function startServer() {
  const { app, httpServer } = await createApp({ enableRateLimit: true });
  const isProd = process.env.NODE_ENV === "production";

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      root: appRoot,
      configFile: path.resolve(appRoot, "vite.config.js"),
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(appRoot, "dist");
    app.use(express.static(distDir));
    app.get("/{*splat}", (req, res) => {
      res.sendFile(path.resolve(distDir, "index.html"));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  const HOST = "0.0.0.0";

  httpServer.listen(PORT, HOST, () => {
    console.log(`JUEYM Events unified server running at http://${HOST}:${PORT} (${isProd ? "production" : "development"})`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start JUEYM Events server:", err);
  process.exit(1);
});
