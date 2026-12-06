import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import {
  announcementImagePath,
  fetchAnnouncementImage,
  normalizeFeed,
  todayInTimeZone,
} from "../lib/harvest-announcements.mjs";

// Load the Apps Script source so its helpers can be tested in Node, with a
// made-up deck URL and stand-ins for whichever Google services a test needs.
function loadAppsScript(googleServices = {}) {
  const source = readFileSync(
    new URL("../integrations/slides-announcements/Code.gs", import.meta.url),
    "utf8",
  ).replace(
    "PASTE_THE_DECK_URL_HERE",
    `https://docs.google.com/presentation/d/${"a".repeat(44)}/edit`,
  );
  const context = vm.createContext({ ...googleServices });
  vm.runInContext(source, context);
  return context;
}

const appsScript = loadAppsScript();
// Spread copies the result out of the script's realm so deepEqual can compare it.
const parseNotes = (notes) => {
  const fields = appsScript.parseNotes_(notes);
  return fields && { ...fields };
};

test("parseNotes_ ignores slides without a WEB line", () => {
  assert.equal(parseNotes(""), null);
  assert.equal(parseNotes("Remind people to grab a bulletin"), null);
  assert.equal(parseNotes("WEBSITE\nEN: Not marked"), null);
});

test("parseNotes_ reads the optional fields and skips presenter notes", () => {
  const notes = [
    "Pastor will mention this after worship",
    "web",
    "EN: Fall retreat sign-ups close Dec 7",
    "es:  Inscripciones cierran el 7 de dic ",
    "LINK: https://forms.gle/example",
    "UNTIL: 2026-12-07",
    "Note: bring the clipboard",
  ].join("\r\n");

  assert.deepEqual(parseNotes(notes), {
    en: "Fall retreat sign-ups close Dec 7",
    es: "Inscripciones cierran el 7 de dic",
    link: "https://forms.gle/example",
    until: "2026-12-07",
  });
});

test("parseNotes_ treats Slides soft line breaks as new lines", () => {
  assert.deepEqual(parseNotes("WEB\u000bEN: Potluck after service"), {
    en: "Potluck after service",
    es: "",
    link: "",
    until: "",
  });
});

test("parseNotes_ rejects marked slides with bad fields", () => {
  assert.throws(() => parseNotes("WEB\nEN: One\nEN: Two"), /Duplicate EN line/);
  assert.throws(() => parseNotes("WEB\nLINK: http://example.com"), /LINK must begin with https/);
  assert.throws(() => parseNotes("WEB\nUNTIL: 12/7/2026"), /UNTIL must be a real date/);
  assert.throws(() => parseNotes("WEB\nUNTIL: 2026-02-30"), /UNTIL must be a real date/);
  assert.throws(() => parseNotes(`WEB\nEN: ${"x".repeat(161)}`), /EN must be 160 characters/);
});

test("the Apps Script explains when its account can't open the deck", () => {
  const script = loadAppsScript({
    SlidesApp: {
      openById() {
        throw new Error("No item with the given ID could be found.");
      },
    },
  });
  assert.throws(
    () => script.openDeck_(),
    /Could not open the deck \(No item with the given ID could be found\.\)\. Share the deck .* as an Editor/,
  );
});

test("the Apps Script explains when its account can only view the deck", () => {
  // The Slides API leaves out revisionId for accounts without edit access.
  const script = loadAppsScript({ Slides: { Presentations: { get: () => ({}) } } });
  assert.throws(() => script.getDeckVersion_(), /can view the deck but not edit it/);
});

test("the Apps Script turns the deck revision into a short hex fingerprint", () => {
  const script = loadAppsScript({
    Slides: { Presentations: { get: () => ({ revisionId: "rev-1" }) } },
    // Apps Script digests are arrays of signed bytes.
    Utilities: { DigestAlgorithm: { MD5: "MD5" }, computeDigest: () => [-1, 0, 15, 16, -128] },
  });
  assert.equal(script.getDeckVersion_(), "ff000f1080");
});

test("todayInTimeZone uses the New York date", () => {
  // 03:00 UTC on Dec 8 is still the evening of Dec 7 in New York.
  assert.equal(todayInTimeZone(new Date("2026-12-08T03:00:00Z")), "2026-12-07");
  assert.equal(todayInTimeZone(new Date("2026-12-08T05:30:00Z")), "2026-12-08");
});

test("normalizeFeed keeps valid slides and drops expired or malformed ones", () => {
  const feed = normalizeFeed(
    {
      version: "abc123",
      updatedAt: "2026-12-01T12:00:00.000Z",
      pageWidth: 720,
      pageHeight: 405,
      items: [
        { id: "g1", en: "  Retreat\nsign-ups  ", es: "", link: "https://forms.gle/x", until: "2026-12-07", alt: "Retreat" },
        { id: "g2", en: "Last week", until: "2026-12-06" },
        { id: "g3", en: "Bad date", until: "Dec 9" },
        { id: "../etc", en: "Bad id" },
        { id: "g4", es: "Solo español", link: "http://insecure.example" },
        null,
      ],
    },
    { today: "2026-12-07" },
  );

  assert.equal(feed.version, "abc123");
  assert.equal(feed.width, 1600);
  assert.equal(feed.height, 900);
  assert.deepEqual(feed.items, [
    { id: "g1", en: "Retreat sign-ups", es: "", link: "https://forms.gle/x", until: "2026-12-07", alt: "Retreat" },
    { id: "g4", en: "", es: "Solo español", link: "", until: "", alt: "" },
  ]);
});

test("normalizeFeed falls back to 16:9 and surfaces feed errors", () => {
  assert.equal(normalizeFeed({ items: [] }).height, 900);
  assert.equal(normalizeFeed({ items: [], pageWidth: 720, pageHeight: 540 }).height, 1200);
  assert.throws(() => normalizeFeed({ error: "Set CONFIG.presentation" }), /Set CONFIG.presentation/);
  assert.throws(() => normalizeFeed({}), /no items list/);
});

test("announcementImagePath carries the deck version", () => {
  assert.equal(
    announcementImagePath("g2f_a-1", "v 1"),
    "/api/announcements/image/g2f_a-1?v=v%201",
  );
});

test("fetchAnnouncementImage asks the feed for one slide and decodes it", async (t) => {
  const requested = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    requested.push(String(url));
    return Response.json({ mimeType: "image/jpeg", data: Buffer.from("jpeg-bytes").toString("base64") });
  });

  const image = await fetchAnnouncementImage({
    feedUrl: "https://script.google.com/macros/s/abc/exec?lang=en",
    slideId: "g1",
  });

  assert.deepEqual(requested, ["https://script.google.com/macros/s/abc/exec?lang=en&image=g1"]);
  assert.equal(image.mimeType, "image/jpeg");
  assert.equal(Buffer.from(image.bytes).toString(), "jpeg-bytes");

  await assert.rejects(
    fetchAnnouncementImage({ feedUrl: "https://script.google.com/macros/s/abc/exec", slideId: "../x" }),
    /Invalid slide ID/,
  );
});
