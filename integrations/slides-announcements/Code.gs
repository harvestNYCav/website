/**
 * Harvest Slides-to-website announcements feed.
 *
 * Deploy from a standalone Google Apps Script project owned by
 * harvestnycav@gmail.com as a web app (see README.md). The announcements deck
 * belongs to harvestinthecitynyc@gmail.com and is shared with harvestnycav as
 * an Editor. The website reads the web app URL from ANNOUNCEMENTS_FEED_URL and
 * shows every slide in the deck whose speaker notes contain a line that says
 * WEB. The deck itself can stay private: only marked slides are ever returned.
 */

const CONFIG = Object.freeze({
  // Paste the deck's full URL or just its ID (the long string after /d/).
  // Set this only in the Apps Script editor: this repository is public.
  presentation: "PASTE_THE_DECK_URL_HERE",
  timeZone: "America/New_York",
  marker: "WEB",
  maxSlides: 12,
  maxTextLength: 160,
  maxAltLength: 300,
  maxLinkLength: 500,
  thumbnailSize: "LARGE",
});

const NOTE_FIELDS = Object.freeze(["EN", "ES", "LINK", "UNTIL"]);

const ACCESS_HELP =
  "Share the deck with the account that runs this script, as an Editor.";

/**
 * Web app entry point.
 *
 *   <web app URL>             -> the list of slides marked for the website
 *   <web app URL>?image=<id>  -> one marked slide as a base64 JPEG
 *
 * Apps Script always answers HTTP 200, so failures are returned as { error }.
 */
function doGet(e) {
  const imageId = e && e.parameter && e.parameter.image;

  try {
    return jsonOutput_(
      imageId ? getSlideImage_(String(imageId)) : getAnnouncementFeed_(),
    );
  } catch (error) {
    console.error(`Announcements feed failed: ${error.message}`);
    return jsonOutput_({ error: error.message });
  }
}

/**
 * Run from the editor to preview what the website will show. The first run
 * also asks for the permissions the web app needs.
 */
function checkAnnouncements() {
  const feed = getAnnouncementFeed_();
  const lines = [`Slides on the website: ${feed.items.length}`];

  feed.items.forEach((item) => {
    lines.push(`  Slide ${item.slide}`);
    if (item.en) lines.push(`    EN: ${item.en}`);
    if (item.es) lines.push(`    ES: ${item.es}`);
    if (item.link) lines.push(`    LINK: ${item.link}`);
    if (item.until) lines.push(`    UNTIL: ${item.until}`);
  });

  if (feed.skipped.length) {
    lines.push("", "Marked WEB but left off:");
    feed.skipped.forEach((entry) => {
      lines.push(`  Slide ${entry.slide}: ${entry.reason}`);
    });
  }

  // Render one image too, so setup also exercises the Slides thumbnail path.
  if (feed.items.length) {
    const image = getSlideImage_(feed.items[0].id);
    const kilobytes = Math.round((image.data.length * 3) / 4 / 1024);
    lines.push(
      "",
      `Slide ${feed.items[0].slide} image: ${image.width}x${image.height}, ${kilobytes} KB`,
    );
  }

  console.log(lines.join("\n"));
}

function getAnnouncementFeed_() {
  const presentation = openDeck_();
  const today = todayString_();
  const items = [];
  const skipped = [];

  presentation.getSlides().forEach((slide, index) => {
    const slideNumber = index + 1;
    let fields;

    try {
      fields = parseNotes_(readSpeakerNotes_(slide));
    } catch (error) {
      skipped.push({ slide: slideNumber, reason: error.message });
      return;
    }

    if (!fields) return;

    if (fields.until && fields.until < today) {
      skipped.push({ slide: slideNumber, reason: `UNTIL ${fields.until} has passed.` });
      return;
    }

    if (items.length >= CONFIG.maxSlides) {
      skipped.push({
        slide: slideNumber,
        reason: `Only the first ${CONFIG.maxSlides} WEB slides are shown.`,
      });
      return;
    }

    items.push({
      id: slide.getObjectId(),
      slide: slideNumber,
      en: fields.en,
      es: fields.es,
      link: fields.link,
      until: fields.until,
      alt: readSlideText_(slide),
    });
  });

  return {
    version: getDeckVersion_(),
    updatedAt: new Date().toISOString(),
    pageWidth: presentation.getPageWidth(),
    pageHeight: presentation.getPageHeight(),
    items,
    skipped,
  };
}

function getSlideImage_(slideId) {
  const slide = openDeck_().getSlideById(slideId);
  const fields = slide ? parseNotes_(readSpeakerNotes_(slide)) : null;

  // Never render a slide that isn't marked for the website.
  if (!fields || (fields.until && fields.until < todayString_())) {
    throw new Error("That slide is not on the website.");
  }

  const thumbnail = Slides.Presentations.Pages.getThumbnail(deckId_(), slideId, {
    "thumbnailProperties.mimeType": "PNG",
    "thumbnailProperties.thumbnailSize": CONFIG.thumbnailSize,
  });
  const jpeg = UrlFetchApp.fetch(thumbnail.contentUrl)
    .getBlob()
    .getAs(MimeType.JPEG);

  return {
    id: slideId,
    mimeType: "image/jpeg",
    width: thumbnail.width,
    height: thumbnail.height,
    data: Utilities.base64Encode(jpeg.getBytes()),
  };
}

/**
 * Reads the WEB marker and optional fields from a slide's speaker notes.
 * Returns null when the slide is not marked for the website. Any other lines
 * (reminders for whoever is presenting) are ignored.
 */
function parseNotes_(notes) {
  const lines = String(notes || "")
    .replace(/\r\n?|\u000b/g, "\n")
    .split("\n")
    .map((line) => line.trim());

  if (!lines.some((line) => line.toUpperCase() === CONFIG.marker)) {
    return null;
  }

  const fields = {};
  lines.forEach((line) => {
    const match = /^([A-Z]+):\s*(.*)$/i.exec(line);
    if (!match) return;

    const key = match[1].toUpperCase();
    if (!NOTE_FIELDS.includes(key)) return;
    if (fields[key] !== undefined) {
      throw new Error(`Duplicate ${key} line.`);
    }
    fields[key] = match[2].trim();
  });

  const en = fields.EN || "";
  const es = fields.ES || "";
  const link = fields.LINK || "";
  const until = fields.UNTIL || "";

  validateLength_(en, "EN", CONFIG.maxTextLength);
  validateLength_(es, "ES", CONFIG.maxTextLength);
  validateLength_(link, "LINK", CONFIG.maxLinkLength);

  if (link && !/^https:\/\//i.test(link)) {
    throw new Error("LINK must begin with https://.");
  }

  if (until && !isRealDate_(until)) {
    throw new Error("UNTIL must be a real date written as YYYY-MM-DD.");
  }

  return { en, es, link, until };
}

function readSpeakerNotes_(slide) {
  const shape = slide.getNotesPage().getSpeakerNotesShape();
  return shape ? shape.getText().asString() : "";
}

// Text typed on the slide, used as the image's description for screen readers.
function readSlideText_(slide) {
  return slide
    .getShapes()
    .map((shape) => shape.getText().asString())
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, CONFIG.maxAltLength);
}

// A short fingerprint of the deck's current revision. It changes whenever the
// deck is edited, which tells the website to fetch fresh slide images.
function getDeckVersion_() {
  const { revisionId } = Slides.Presentations.get(deckId_(), {
    fields: "revisionId",
  });

  // Google only reports the revision to accounts that can edit the deck.
  if (!revisionId) {
    throw new Error(`This account can view the deck but not edit it. ${ACCESS_HELP}`);
  }

  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.MD5,
    revisionId,
  );

  return digest
    .map((byte) => ((byte + 256) % 256).toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 16);
}

function openDeck_() {
  const id = deckId_();

  try {
    return SlidesApp.openById(id);
  } catch (error) {
    throw new Error(`Could not open the deck (${error.message}). ${ACCESS_HELP}`);
  }
}

function deckId_() {
  const value = CONFIG.presentation.trim();
  const fromUrl = /\/d\/([A-Za-z0-9_-]+)/.exec(value);
  const id = fromUrl ? fromUrl[1] : value;

  if (!/^[A-Za-z0-9_-]{20,}$/.test(id)) {
    throw new Error("Set CONFIG.presentation to the deck's URL or ID.");
  }

  return id;
}

function todayString_() {
  return Utilities.formatDate(new Date(), CONFIG.timeZone, "yyyy-MM-dd");
}

function isRealDate_(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const date = new Date(`${value}T00:00:00Z`);
  return !isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validateLength_(value, fieldName, maxLength) {
  if (value.length > maxLength) {
    throw new Error(`${fieldName} must be ${maxLength} characters or fewer.`);
  }
}

function jsonOutput_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
