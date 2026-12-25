import { Router } from "express";
import multer from "multer";
import { finishCall, takeTurn, type LiveEvent } from "../lib/livecall.js";
import { h } from "../lib/server.js";

// Sarvam calls, for the Talk tab and public links alike: the call id is the permission.
export const live = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } });

// Answers as one JSON event per line, so speech starts playing before it is all generated.
live.post("/:id/turn", upload.single("audio"), h(async (req, res) => {
  const audio = req.file && new Blob([new Uint8Array(req.file.buffer)], { type: req.file.mimetype });
  res.setHeader("content-type", "application/x-ndjson");
  res.setHeader("cache-control", "no-store");
  const send = (e: LiveEvent) => res.write(`${JSON.stringify(e)}\n`);
  try {
    for await (const e of takeTurn(req.params.id, audio)) send(e);
  } catch (e) {
    console.error("Live turn failed:", e);
    send({ type: "error", message: e instanceof Error ? e.message : "Something went wrong. Say that again." });
    send({ type: "done", ended: false });
  }
  res.end();
}));

// Waits for the summary: on Vercel, work left running after the response may never finish.
live.post("/:id/end", h(async (req, res) => {
  res.json({ saved: Boolean(await finishCall(req.params.id)) });
}));
