import {
  announcementImagePath,
  fetchAnnouncementFeed,
} from "@/lib/harvest-announcements.mjs";

const REVALIDATE_SECONDS = 5 * 60;

export const revalidate = 300;

const EMPTY_CACHE_CONTROL = "s-maxage=60, stale-while-revalidate=600";

export async function GET() {
  const feedUrl = process.env.ANNOUNCEMENTS_FEED_URL;
  if (!feedUrl) {
    return Response.json(
      { items: [] },
      { headers: { "Cache-Control": EMPTY_CACHE_CONTROL } },
    );
  }

  try {
    const feed = await fetchAnnouncementFeed({
      feedUrl,
      fetchOptions: { next: { revalidate: REVALIDATE_SECONDS } },
    });
    return Response.json(
      {
        updatedAt: feed.updatedAt,
        items: feed.items.map((item) => ({
          id: item.id,
          imageUrl: announcementImagePath(item.id, feed.version),
          width: feed.width,
          height: feed.height,
          alt: item.alt,
          en: item.en,
          es: item.es,
          link: item.link,
        })),
      },
      {
        headers: {
          "Cache-Control": `s-maxage=${REVALIDATE_SECONDS}, stale-while-revalidate=86400`,
        },
      },
    );
  } catch {
    // Without the feed the site falls back to its standard banner lines.
    return Response.json(
      { items: [] },
      { headers: { "Cache-Control": EMPTY_CACHE_CONTROL } },
    );
  }
}
