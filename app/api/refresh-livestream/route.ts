import { revalidatePath } from "next/cache";
import { handleSchedule } from "@vercel/schedules";

// Runs on the schedules declared in vercel.json (Sunday afternoons, Eastern
// time). It has no public URL: only Vercel's scheduler can invoke it.
//
// /api/latest-livestream is cached and normally refreshes in the background
// after a visitor asks for it, so the first visitor after a quiet stretch gets
// the old answer. Expiring the cache here makes the next request fetch
// YouTube's stream list fresh, right after Sunday service has gone live.
export const POST = handleSchedule(async (metadata) => {
  revalidatePath("/api/latest-livestream");
  console.log(
    `Expired the latest-livestream cache (${metadata.name}, scheduled for ${metadata.scheduledAt.toISOString()})`,
  );
});
