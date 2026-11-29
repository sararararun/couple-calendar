// Reads crew roster screenshots and returns the duties as JSON. Writes nothing.
// The app classifies duties and converts time zones itself (src/lib/roster.ts);
// this function only transcribes what is on screen.
import Anthropic from "npm:@anthropic-ai/sdk@1.14.0";
import { zodOutputFormat } from "npm:@anthropic-ai/sdk@1.14.0/helpers/zod";
import * as z from "npm:zod@4.6.7/v4";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const RawDate = z.object({
  month: z.number().int().describe("1-12"),
  day: z.number().int(),
  weekday: z.string().describe('Two-letter weekday exactly as printed, e.g. "Su"'),
  time: z.string().describe('"HH:MM" exactly as printed'),
});

const Roster = z.object({
  duties: z.array(z.object({
    code: z.string().describe('Text before the colon on the first line, e.g. "HGH-1", "SBD-1", "CBT SMS VIA LMS -1"'),
    route: z.string().describe('Text after the colon, e.g. "BKK-HGH-BKK" or "BKKBKK". Empty string if cut off.'),
    start: RawDate,
    end: RawDate.describe("If the second line shows only a time after the dash, copy the start month/day/weekday"),
  })),
});

const SYSTEM = `You transcribe airline crew roster screenshots (a "Duties" list view).
Each duty has two lines:
  CODE: ROUTE
  Mon DD (Dd) HH:MM L - [Mon DD (Dd)] HH:MM L
Copy every duty in every image, top to bottom, exactly as printed. Do not interpret codes, do not convert times, do not skip training or leave rows.
If one duty appears in two overlapping screenshots, include it only once.
If the title is cut off with "...", copy the visible part including "..." and use an empty route if none is visible.`;

const MAX_IMAGES = 8;
const MAX_B64 = 5_000_000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

  // Only signed-in users of this app.
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return json({ error: "Not signed in" }, 401);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json({ error: "Roster reading is not set up yet (ANTHROPIC_API_KEY missing)" }, 503);

  const { images } = await req.json().catch(() => ({ images: null }));
  if (!Array.isArray(images) || images.length === 0 || images.length > MAX_IMAGES) {
    return json({ error: `Send 1-${MAX_IMAGES} screenshots` }, 400);
  }
  const content: Anthropic.ContentBlockParam[] = [];
  for (const img of images) {
    if (typeof img?.data !== "string" || img.data.length > MAX_B64 || !["image/jpeg", "image/png", "image/webp"].includes(img.media_type)) {
      return json({ error: "Each screenshot must be a JPEG, PNG or WebP under 3.5 MB" }, 400);
    }
    content.push({ type: "image", source: { type: "base64", media_type: img.media_type, data: img.data } });
  }
  content.push({ type: "text", text: `Transcribe all duties from these ${images.length} screenshot(s).` });

  const client = new Anthropic({ apiKey });
  try {
    const response = await client.messages.parse({
      model: "claude-haiku-5-5",
      max_tokens: 16000,
      system: SYSTEM,
      output_config: { effort: "low", format: zodOutputFormat(Roster) },
      messages: [{ role: "user", content }],
    });
    if (response.stop_reason === "refusal") return json({ error: "The screenshots could not be read" }, 422);
    if (response.stop_reason === "max_tokens" || !response.parsed_output) {
      return json({ error: "Too many duties in one go; try fewer screenshots" }, 422);
    }
    console.log("parse-roster", { user: user.id, images: images.length, duties: response.parsed_output.duties.length, usage: response.usage });
    return json(response.parsed_output);
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return json({ error: "Busy, try again in a minute" }, 429);
    if (err instanceof Anthropic.AuthenticationError) return json({ error: "Roster reading key is invalid" }, 503);
    if (err instanceof Anthropic.APIError) {
      console.error("anthropic error", err.status, err.message);
      return json({ error: "Could not read the screenshots right now" }, 502);
    }
    throw err;
  }
});
