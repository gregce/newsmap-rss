import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { createRequire } from "module";

// feedProxy.js is CommonJS and shared with server.js, so load it via require.
const require = createRequire(import.meta.url);
const { feedProxyMiddleware } = require("./feedProxy.js");

/**
 * Dev-server equivalent of the production `/feed` CORS proxy in server.js.
 * Lets `npm start` (Vite) work without the Express server.
 */
function feedProxyPlugin() {
  return {
    name: "feed-proxy",
    configureServer(server) {
      server.middlewares.use("/feed", (req, res) => {
        feedProxyMiddleware(req, res);
      });
    },
    // Also wire it into `vite preview` so a built app can be previewed locally.
    configurePreviewServer(server) {
      server.middlewares.use("/feed", (req, res) => {
        feedProxyMiddleware(req, res);
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  base: "/",
  plugins: [react(), feedProxyPlugin()],
  server: {
    proxy: {
      "/api": {
        target: "https://news.google.com/",
        changeOrigin: true,
        headers: {
          referer: "https://news.google.com/",
        },
        autoRewrite: true,
        rewrite: (s) => s.replace(/^\/api/, ""),
      },
    },
  },
});
