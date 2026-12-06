// Shared logic for the Slides-to-website announcements feed.
//
// The feed is a Google Apps Script web app (integrations/slides-announcements)
// that lists the slides in the Sunday deck whose speaker notes contain a WEB
// line. It answers two requests:
//
//   <feed URL>             -> { version, updatedAt, pageWidth, pageHeight, items }
//   <feed URL>?image=<id>  -> { mimeType, data } with the slide as base64
//
// Apps Script web apps always answer HTTP 200, so failures arrive as { error }.

export const TIME_ZONE = "America/New_York";

const MAX_ITEMS = 12;
const MAX_TEXT_LENGTH = 160;
const MAX_ALT_LENGTH = 300;
const MAX_LINK_LENGTH = 500;
const IMAGE_WIDTH = 1600;
const FETCH_TIMEOUT_MS = 20_000;
const SLIDE_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png"]);

/**
 * @typedef {object} Announcement
 * @property {string} id Slide object ID in the deck.
 * @property {string} en Short English banner line, or "".
 * @property {string} es Short Spanish banner line, or "".
 * @property {string} link https:// link for the slide, or "".
 * @property {string} until Last day to show it (YYYY-MM-DD), or "".
 * @property {string} alt Text typed on the slide, for screen readers.
 */

/**
 * @typedef {object} AnnouncementFeed
 * @property {string} version Fingerprint that changes whenever the deck is edited.
 * @property {string} updatedAt
 * @property {number} width Slide image width in pixels.
 * @property {number} height Slide image height in pixels.
 * @property {Announcement[]} items
 */

/**
 * Today's date as YYYY-MM-DD in New York, to compare against UNTIL dates.
 *
 * @param {Date} [now]
 */
export function todayInTimeZone(now = new Date()) {
  // The en-CA locale formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function cleanText(value, maxLength) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, maxLength) : "";
}

function httpsLink(value) {
  const link = cleanText(value, MAX_LINK_LENGTH);
  try {
    return new URL(link).protocol === "https:" ? link : "";
  } catch {
    return "";
  }
}

function imageHeight(pageWidth, pageHeight) {
  const ratio = pageHeight / pageWidth;
  // Fall back to 16:9 if the deck didn't report a usable page size.
  return Number.isFinite(ratio) && ratio > 0 ? Math.round(IMAGE_WIDTH * ratio) : (IMAGE_WIDTH * 9) / 16;
}

/**
 * Validate the feed's JSON, dropping malformed and expired slides.
 *
 * @param {any} raw
 * @param {{ today?: string }} [options]
 * @returns {AnnouncementFeed}
 */
export function normalizeFeed(raw, { today = todayInTimeZone() } = {}) {
  if (!raw || typeof raw !== "object") {
    throw new Error("Announcements feed did not return an object");
  }
  if (raw.error) {
    throw new Error(`Announcements feed error: ${raw.error}`);
  }
  if (!Array.isArray(raw.items)) {
    throw new Error("Announcements feed has no items list");
  }

  /** @type {Announcement[]} */
  const items = [];
  for (const item of raw.items) {
    if (!item || typeof item.id !== "string" || !SLIDE_ID_PATTERN.test(item.id)) continue;

    const until = cleanText(item.until, 10);
    if (until && (!DATE_PATTERN.test(until) || until < today)) continue;

    items.push({
      id: item.id,
      en: cleanText(item.en, MAX_TEXT_LENGTH),
      es: cleanText(item.es, MAX_TEXT_LENGTH),
      link: httpsLink(item.link),
      until,
      alt: cleanText(item.alt, MAX_ALT_LENGTH),
    });
  }

  return {
    version: cleanText(raw.version, 100),
    updatedAt: cleanText(raw.updatedAt, 40),
    width: IMAGE_WIDTH,
    height: imageHeight(Number(raw.pageWidth), Number(raw.pageHeight)),
    items: items.slice(0, MAX_ITEMS),
  };
}

/**
 * Where the website serves a slide's image. The deck version busts caches
 * whenever the deck is edited.
 *
 * @param {string} slideId
 * @param {string} version
 */
export function announcementImagePath(slideId, version) {
  return `/api/announcements/image/${encodeURIComponent(slideId)}?v=${encodeURIComponent(version)}`;
}

/**
 * Fetch the list of slides marked for the website.
 *
 * @param {{ feedUrl: string, fetchOptions?: RequestInit, today?: string }} options
 *   `fetchOptions` takes extra fetch options, e.g. Next.js revalidation hints.
 * @returns {Promise<AnnouncementFeed>}
 */
export async function fetchAnnouncementFeed({ feedUrl, fetchOptions = {}, today }) {
  const response = await fetch(feedUrl, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    ...fetchOptions,
  });
  if (!response.ok) {
    throw new Error(`Announcements feed returned ${response.status}`);
  }
  return normalizeFeed(await response.json(), { today });
}

/**
 * Fetch one marked slide's image from the feed.
 *
 * @param {{ feedUrl: string, slideId: string, fetchOptions?: RequestInit }} options
 * @returns {Promise<{ mimeType: string, bytes: Uint8Array<ArrayBuffer> }>}
 */
export async function fetchAnnouncementImage({ feedUrl, slideId, fetchOptions = {} }) {
  if (!SLIDE_ID_PATTERN.test(slideId)) {
    throw new Error("Invalid slide ID");
  }

  const url = new URL(feedUrl);
  url.searchParams.set("image", slideId);

  const response = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    ...fetchOptions,
  });
  if (!response.ok) {
    throw new Error(`Announcements feed returned ${response.status} for slide ${slideId}`);
  }

  const raw = await response.json();
  if (raw.error) {
    throw new Error(`Announcements feed error: ${raw.error}`);
  }
  if (!IMAGE_TYPES.has(raw.mimeType) || typeof raw.data !== "string" || !raw.data) {
    throw new Error(`Announcements feed returned no image for slide ${slideId}`);
  }

  return {
    mimeType: raw.mimeType,
    bytes: new Uint8Array(Buffer.from(raw.data, "base64")),
  };
}
