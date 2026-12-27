import type { IncomingMessage, ServerResponse } from "node:http";
import { handleDemoRequest } from "../src/app.js";

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  await handleDemoRequest(req, res);
}
