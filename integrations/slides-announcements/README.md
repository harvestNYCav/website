# Harvest Slides-to-website announcements

This Google Apps Script lets the Sunday announcements deck in Google Slides
feed the website. Any slide whose speaker notes contain a `WEB` line appears in
the **Announcements** section of the home page. Its optional `EN`/`ES` line
appears as a caption when someone hovers over the slide (on phones, under it).

Edit the deck as usual; the website picks up changes within about ten minutes.
No code change or redeploy is needed. ProPresenter is unaffected.

## Marking a slide for the website

Add lines like these anywhere in the slide's speaker notes:

```text
WEB
EN: Fall retreat sign-ups close Dec 7
ES: Inscripciones para el retiro cierran el 7 de dic
LINK: https://forms.gle/example
UNTIL: 2026-12-07
```

- `WEB` on a line by itself is the only required line.
- `EN` and `ES` are optional captions, up to 160 characters each. If only one
  is given, it is shown in both languages. Leave both out to show the slide
  image without a caption. Keep them short: on computers the caption covers the
  bottom of the slide while the mouse is over it.
- `LINK` is optional and must begin with `https://`. The slide becomes
  clickable, with a "Learn more" link under it. This is the place for a sign-up
  form: add it to the slide that announces the event rather than making a
  separate slide for the link.
- `UNTIL` is optional. The slide stops appearing after that date (New York
  time), written as `YYYY-MM-DD`.
- Every other line in the notes is ignored, so reminders for whoever is
  presenting can stay.

Slides appear in deck order, up to twelve. A slide with a mistake, such as a
`LINK` without `https://` or an `UNTIL` date that isn't real, is left off the
website rather than shown with bad information. Run `checkAnnouncements` (see
below) to see why.

### Website-only slides

For something that only makes sense online, mark the slide `WEB` as usual and
then skip it in Slides (right-click the slide → **Skip slide**). Skipped slides
are left out when presenting, but the website shows every slide marked `WEB`,
skipped or not. Leave skipped slides out when bringing the deck into
ProPresenter.

## Install

The deck belongs to `harvestinthecitynyc@gmail.com`, but the script runs from
`harvestnycav@gmail.com`, the account that also runs the email-to-calendar
script. Nothing needs to be done while signed in as the deck's owner.

1. Share the deck with `harvestnycav@gmail.com` as an **Editor**: open the
   deck, click **Share**, add the address, choose **Editor**, and send. Any
   editor of the deck can do this unless the owner has turned off sharing by
   editors. Viewer access is not enough: Google only tells editors when a deck
   last changed, which the website uses to know when to refresh slide images.
   The script never changes the deck.
2. Sign in to [Google Apps Script](https://script.google.com/) as
   `harvestnycav@gmail.com` and create a standalone project named
   `Harvest Slides Announcements`.
3. Open **Project Settings** (gear icon) and tick **Show "appsscript.json"
   manifest file in editor**.
4. Back in the editor, replace the contents of `appsscript.json` and `Code.gs`
   with this folder's files.
5. In `Code.gs`, set `presentation` in `CONFIG` to the deck's URL (copying it
   from the browser's address bar is fine). Save. Keep the URL out of this
   repository: the repository is public, and the deck should stay private.
6. Mark at least one slide with `WEB` (see above). Select
   `checkAnnouncements` from the function menu and click **Run**, then approve
   the permissions. The **Execution log** lists the slides the website will
   show and the size of the first one's image. If it says the deck can't be
   opened or edited, check step 1.
7. Click **Deploy → New deployment**, choose **Web app**, keep **Execute as:
   Me** and **Who has access: Anyone**, then **Deploy**. Copy the **Web app
   URL** (it ends in `/exec`).

## Connect the website

1. In Vercel, open the project's **Settings → Environment Variables** and add
   `ANNOUNCEMENTS_FEED_URL` with the web app URL for Production and Preview.
2. Redeploy the latest production deployment so the setting takes effect.

Until `ANNOUNCEMENTS_FEED_URL` is set, the site shows no Announcements
section.

## Updating the script

Web apps keep serving the version that was deployed. After changing `Code.gs`
(including `CONFIG.presentation`, for example when switching to a new deck),
use **Deploy → Manage deployments → Edit (pencil) → Version: New version →
Deploy**. The URL stays the same, so the website needs no change.

Editing the deck itself never requires a new deployment.

## How it works

- The web app runs as the account that deployed it, so the deck can stay
  private. It only ever returns slides marked `WEB`. Requests for any other
  slide's image are refused. If the deck stops being shared with that account,
  the website hides the Announcements section.
- `<web app URL>` returns the list of marked slides plus a version fingerprint
  that changes whenever the deck is edited.
- `<web app URL>?image=<slide id>` returns that slide as a JPEG, rendered by the
  Google Slides API.
- The website caches the list for five minutes and caches each slide image
  until the deck changes (see `lib/harvest-announcements.mjs` and
  `app/api/announcements/`).
