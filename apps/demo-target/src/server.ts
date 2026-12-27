import http from "node:http";
import { handleDemoRequest } from "./app.js";

const port = Number(process.env.PORT ?? 3005);

const server = http.createServer((req, res) => {
  handleDemoRequest(req, res).catch((err) => {
    console.error("[demo-target] request error:", err);
    res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Internal server error" }));
  });
});

server.listen(port, "0.0.0.0", () => {
  console.log(`[demo-target] Listening on http://127.0.0.1:${port}`);
});
