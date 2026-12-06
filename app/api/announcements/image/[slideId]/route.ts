import {
  fetchAnnouncementFeed,
  fetchAnnouncementImage,
} from "@/lib/harvest-announcements.mjs";

const FEED_REVALIDATE_SECONDS = 5 * 60;

// Image links carry the deck version (?v=), so a link for the current version
// can be cached for good. Anything else is cached briefly so an outdated link
// can't pin an old image.
const CURRENT_CACHE_CONTROL = "public, max-age=31536000, s-maxage=31536000, immutable";
const OUTDATED_CACHE_CONTROL = "public, max-age=300, s-maxage=300";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slideId: string }> },
) {
  const feedUrl = process.env.ANNOUNCEMENTS_FEED_URL;
  if (!feedUrl) {
    return new Response("Not found", { status: 404 });
  }

  const { slideId } = await params;

  try {
    const feed = await fetchAnnouncementFeed({
      feedUrl,
      fetchOptions: { next: { revalidate: FEED_REVALIDATE_SECONDS } },
    });

    // Only proxy slides the deck currently marks for the website.
    if (!feed.items.some((item) => item.id === slideId)) {
      return new Response("Not found", {
        status: 404,
        headers: { "Cache-Control": "public, s-maxage=60" },
      });
    }

    const image = await fetchAnnouncementImage({
      feedUrl,
      slideId,
      fetchOptions: { cache: "no-store" },
    });
    const version = new URL(request.url).searchParams.get("v");
    const isCurrent = Boolean(feed.version) && version === feed.version;

    return new Response(image.bytes, {
      headers: {
        "Content-Type": image.mimeType,
        "Cache-Control": isCurrent ? CURRENT_CACHE_CONTROL : OUTDATED_CACHE_CONTROL,
      },
    });
  } catch {
    return new Response("Announcement image unavailable", {
      status: 502,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
