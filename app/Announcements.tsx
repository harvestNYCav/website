"use client";

import { useEffect, useState } from "react";
import { useLanguage, type Language } from "./LanguageContext";

// Slides marked WEB in the Sunday announcements deck, served by
// app/api/announcements (see integrations/slides-announcements/README.md).
export type Announcement = {
  id: string;
  imageUrl: string;
  width: number;
  height: number;
  alt: string;
  en: string;
  es: string;
  link: string;
};

const translations = {
  worship: {
    en: "JOIN US FOR WORSHIP ON SUNDAYS AT 3:30PM",
    es: "ÚNETE A NOSOTROS PARA ADORAR LOS DOMINGOS A LAS 3:30PM",
  },
  welcome: {
    en: "WELCOME TO HARVEST IN THE CITY",
    es: "BIENVENIDO A HARVEST EN LA CIUDAD",
  },
  announcementsTitle: {
    en: "ANNOUNCEMENTS",
    es: "ANUNCIOS",
  },
  learnMoreArrow: {
    en: "LEARN MORE →",
    es: "APRENDE MÁS →",
  },
  slideAlt: {
    en: "Harvest announcement",
    es: "Anuncio de Harvest",
  },
};

let announcementsRequest: Promise<Announcement[]> | undefined;

// One request per page load, even if the section mounts again.
function loadAnnouncements() {
  announcementsRequest ??= fetch("/api/announcements")
    .then((response) => (response.ok ? response.json() : { items: [] }))
    .then((data) => (Array.isArray(data?.items) ? (data.items as Announcement[]) : []))
    .catch(() => []);
  return announcementsRequest;
}

function useAnnouncements() {
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);

  useEffect(() => {
    let cancelled = false;
    loadAnnouncements().then((items) => {
      if (!cancelled) setAnnouncements(items);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return announcements;
}

function captionText(announcement: Announcement, language: Language) {
  return language === "es"
    ? announcement.es || announcement.en
    : announcement.en || announcement.es;
}

export function AnnouncementBar() {
  const { language } = useLanguage();
  const [tick, setTick] = useState(0);

  const lines = [translations.worship[language], translations.welcome[language]];

  useEffect(() => {
    const interval = setInterval(() => setTick((prev) => prev + 1), 5000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="announcement-bar">
      <span key={tick} className="announcement-text">
        {lines[tick % lines.length]}
      </span>
    </div>
  );
}

export function AnnouncementSlides() {
  const { language } = useLanguage();
  const announcements = useAnnouncements();

  if (announcements.length === 0) return null;

  return (
    <section className="announcements-section" aria-labelledby="announcements-title">
      <h2 id="announcements-title" className="announcements-title">
        {translations.announcementsTitle[language]}
      </h2>
      <ul className="announcements-list">
        {announcements.map((announcement) => {
          const caption = captionText(announcement, language);
          // The EN/ES line shows over the slide on hover, or under it on touch screens.
          const slide = (
            <figure className="announcement-figure">
              <img
                src={announcement.imageUrl}
                alt={announcement.alt || caption || translations.slideAlt[language]}
                width={announcement.width}
                height={announcement.height}
                loading="lazy"
                decoding="async"
                draggable="false"
                className="announcement-slide"
              />
              {caption && (
                <figcaption className="announcement-caption">{caption}</figcaption>
              )}
            </figure>
          );

          return (
            <li key={announcement.id} className="announcement-card">
              {announcement.link ? (
                <a
                  href={announcement.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="announcement-card-link"
                >
                  {slide}
                  <span className="announcement-card-cta">
                    {translations.learnMoreArrow[language]}
                  </span>
                </a>
              ) : (
                slide
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
