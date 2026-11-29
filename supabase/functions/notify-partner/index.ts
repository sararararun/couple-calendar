// Sends web push notifications.
// Called two ways:
//  1. Database webhook on public.events INSERT/UPDATE -> notifies the partner.
//  2. Cron every minute with body {"mode":"reminders"} -> sends due reminders to both people.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com",
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

type EventRow = {
  id: string;
  couple_id: string;
  owner_id: string;
  title: string;
  kind: string;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  remind_minutes: number | null;
  source?: string;
  route?: string | null;
  location?: string | null;
  pickup?: boolean;
  pickup_minutes?: number;
  duty_type?: string | null;
  together?: boolean;
};

const TZ = () => Deno.env.get("APP_TIMEZONE") ?? "UTC";

function clock(iso: string) {
  return new Date(iso).toLocaleString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ() });
}

function dayLabel(iso: string) {
  return new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: TZ() });
}

/** Where the pickup is: last airport of a route, else the event location. */
function pickupPlace(e: EventRow) {
  const last = e.route?.split("-").filter((a) => a.length === 3).at(-1);
  return last ?? e.location ?? "";
}

async function pushTo(userIds: string[], payload: Record<string, unknown>) {
  if (userIds.length === 0) return;
  const { data: subs, error } = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .in("user_id", userIds);
  if (error) throw error;
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
      );
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode;
      // Subscription expired or revoked: remove it.
      if (code === 404 || code === 410) {
        await supabase.from("push_subscriptions").delete().eq("id", s.id);
      } else {
        console.error("push failed", code, err);
      }
    }
  }));
}

function when(e: EventRow) {
  const d = new Date(e.starts_at);
  const opts: Intl.DateTimeFormatOptions = e.all_day
    ? { weekday: "short", month: "short", day: "numeric" }
    : { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
  return d.toLocaleString("en-US", { ...opts, timeZone: Deno.env.get("APP_TIMEZONE") ?? "UTC" });
}

async function nameOf(userId: string) {
  const { data } = await supabase.from("profiles").select("display_name").eq("id", userId).single();
  return data?.display_name ?? "Your partner";
}

async function coupleMembers(coupleId: string) {
  const { data, error } = await supabase.from("profiles").select("id").eq("couple_id", coupleId);
  if (error) throw error;
  return (data ?? []).map((p) => p.id as string);
}

async function handleWebhook(body: { type: string; record: EventRow; old_record?: EventRow }) {
  const e = body.record;
  if (!e) return;
  const members = await coupleMembers(e.couple_id);
  const partner = members.filter((id) => id !== e.owner_id);
  const who = await nameOf(e.owner_id);
  const old = body.old_record;
  const place = pickupPlace(e);
  const at = `${clock(e.ends_at)}${place ? ` at ${place}` : ""}, ${dayLabel(e.ends_at)}`;

  // Grab me requests, changes and cancellations.
  if (e.pickup && !old?.pickup) {
    await pushTo(partner, { title: `🚗 ${who} asked you for a pickup`, body: `${e.title} · done ${at}`, url: `/?date=${e.ends_at.slice(0, 10)}` });
    return;
  }
  if (!e.pickup && old?.pickup) {
    await pushTo(partner, { title: `${who} cancelled the pickup`, body: `${e.title} · ${dayLabel(e.ends_at)}`, url: `/?date=${e.ends_at.slice(0, 10)}` });
    return;
  }
  if (e.pickup && old && old.ends_at !== e.ends_at) {
    await pushTo(partner, { title: `🚗 Pickup time changed`, body: `${who}: ${e.title} · now done ${at}`, url: `/?date=${e.ends_at.slice(0, 10)}` });
    return;
  }
  // Duties (imported or with a duty icon) are private to the owner unless shared; don't announce them.
  if (e.source === "roster" || (e.duty_type && !e.together)) return;

  const verb = body.type === "INSERT" ? "added" : "updated";
  const label = e.kind === "activity" ? "an activity" : e.kind === "busy" ? "busy time" : "an appointment";
  await pushTo(partner, {
    title: `${who} ${verb} ${label}`,
    body: `${e.title} · ${when(e)}`,
    url: `/?date=${e.starts_at.slice(0, 10)}`,
  });
}

// One push after a roster import (apply_roster), instead of one per duty.
async function handleRosterImport(body: { owner_id: string; couple_id: string; count: number; from: string }) {
  const members = await coupleMembers(body.couple_id);
  const partner = members.filter((id) => id !== body.owner_id);
  const who = await nameOf(body.owner_id);
  const month = new Date(body.from).toLocaleString("en-US", { month: "long", timeZone: Deno.env.get("APP_TIMEZONE") ?? "UTC" });
  await pushTo(partner, {
    title: `${who} imported the ${month} roster ✈`,
    body: `${body.count} duties added to your calendar`,
    url: `/?date=${body.from.slice(0, 10)}`,
  });
}

// Remind the partner shortly before a "Grab me" event ends.
async function handlePickups() {
  const now = new Date();
  const { data: events, error } = await supabase
    .from("events")
    .select("id, couple_id, owner_id, title, kind, starts_at, ends_at, all_day, remind_minutes, route, location, pickup_minutes")
    .eq("pickup", true)
    .eq("pickup_reminded", false)
    .gte("ends_at", now.toISOString())
    .lte("ends_at", new Date(now.getTime() + 2 * 3600e3).toISOString());
  if (error) throw error;
  for (const e of (events ?? []) as EventRow[]) {
    const due = new Date(e.ends_at).getTime() - (e.pickup_minutes ?? 60) * 60000;
    if (due > now.getTime()) continue;
    const members = await coupleMembers(e.couple_id);
    const who = await nameOf(e.owner_id);
    const place = pickupPlace(e);
    await pushTo(members.filter((id) => id !== e.owner_id), {
      title: `🚗 Time to pick up ${who}`,
      body: `Done ${clock(e.ends_at)}${place ? ` at ${place}` : ""} · ${e.title}`,
      url: `/?date=${e.ends_at.slice(0, 10)}`,
    });
    const { error: upErr } = await supabase.from("events").update({ pickup_reminded: true }).eq("id", e.id);
    if (upErr) throw upErr;
  }
}

async function handleReminders() {
  const now = new Date();
  const horizon = new Date(now.getTime() + 7 * 24 * 3600 * 1000).toISOString();
  const { data: events, error } = await supabase
    .from("events")
    .select("id, couple_id, owner_id, title, kind, starts_at, all_day, remind_minutes, together")
    .eq("reminded", false)
    .not("remind_minutes", "is", null)
    .gte("starts_at", now.toISOString())
    .lte("starts_at", horizon);
  if (error) throw error;
  for (const e of (events ?? []) as (EventRow & { together: boolean })[]) {
    const due = new Date(e.starts_at).getTime() - (e.remind_minutes ?? 0) * 60000;
    if (due > now.getTime()) continue;
    const targets = e.together ? await coupleMembers(e.couple_id) : [e.owner_id];
    await pushTo(targets, { title: `Reminder: ${e.title}`, body: when(e), url: `/?date=${e.starts_at.slice(0, 10)}` });
    const { error: upErr } = await supabase.from("events").update({ reminded: true }).eq("id", e.id);
    if (upErr) throw upErr;
  }
}

Deno.serve(async (req) => {
  const secret = Deno.env.get("WEBHOOK_SECRET");
  if (!secret || req.headers.get("x-webhook-secret") !== secret) {
    return new Response("unauthorized", { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  try {
    if (body.mode === "reminders") {
      await handleReminders();
      await handlePickups();
    }
    else if (body.type === "ROSTER") await handleRosterImport(body);
    else {
      await handleWebhook(body);
      // A saved event may already be inside its reminder window: send it now.
      await handleReminders();
      await handlePickups();
    }
  } catch (err) {
    console.error("notify-partner failed", err);
    return new Response(`error: ${(err as { message?: string }).message ?? err}`, { status: 500 });
  }
  return new Response("ok");
});
