/**
 * Server-side <head> tags: title, description, canonical, hreflang,
 * Open Graph / Twitter cards and JSON-LD. Search engines and link previews
 * (Telegram, WhatsApp, VK, Facebook…) don't run the page's JavaScript,
 * so these have to be in the HTML the server sends.
 *
 * Language: `?lang=ru` / `?lang=en` (English is the default, as on the page).
 */
import fs from 'fs';
import path from 'path';
import { Request } from 'express';
import { Film, films, director } from './data/films';

export type Lang = 'en' | 'ru';

const SITE_NAME = 'Phenomenon Films';
const PAGES_DIR = path.join(__dirname, 'pages');

export function publicBaseUrl(req: Request): string {
  return (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
}

export function requestLang(req: Request): Lang {
  return req.query.lang === 'ru' ? 'ru' : 'en';
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Templates are read once in production; in dev, on every request so edits show up immediately.
const templateCache = new Map<string, string>();
function readTemplate(name: string): string {
  if (process.env.NODE_ENV === 'production' && templateCache.has(name)) return templateCache.get(name)!;
  const html = fs.readFileSync(path.join(PAGES_DIR, `${name}.html`), 'utf8');
  templateCache.set(name, html);
  return html;
}

interface PageMeta {
  title: string;
  description: string;
  path: string;              // e.g. "/film/the-lyrics"
  type?: 'website' | 'video.movie';
  image?: string;            // site-relative, e.g. "/images/posters/x.jpg"
  imageAlt?: string;
  jsonLd?: object;
  noindex?: boolean;         // personal pages: keep out of search results
}

function langUrl(base: string, pagePath: string, lang: Lang): string {
  return lang === 'en' ? `${base}${pagePath}` : `${base}${pagePath}?lang=${lang}`;
}

export function renderPage(name: string, req: Request, meta: PageMeta): string {
  const base = publicBaseUrl(req);
  const lang = requestLang(req);
  const url = langUrl(base, meta.path, lang);
  const description = meta.description.replace(/\s+/g, ' ').trim().slice(0, 300);

  const tags = [
    `<title>${esc(meta.title)}</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    `<link rel="canonical" href="${esc(url)}" />`,
    `<link rel="alternate" hreflang="en" href="${esc(langUrl(base, meta.path, 'en'))}" />`,
    `<link rel="alternate" hreflang="ru" href="${esc(langUrl(base, meta.path, 'ru'))}" />`,
    `<link rel="alternate" hreflang="x-default" href="${esc(langUrl(base, meta.path, 'en'))}" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:type" content="${meta.type ?? 'website'}" />`,
    `<meta property="og:title" content="${esc(meta.title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:locale" content="${lang === 'ru' ? 'ru_RU' : 'en_US'}" />`,
    `<meta property="og:locale:alternate" content="${lang === 'ru' ? 'en_US' : 'ru_RU'}" />`,
    `<meta name="twitter:card" content="${meta.image ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="twitter:title" content="${esc(meta.title)}" />`,
    `<meta name="twitter:description" content="${esc(description)}" />`,
  ];
  if (meta.noindex) tags.push('<meta name="robots" content="noindex" />');
  if (meta.image) {
    const image = `${base}${meta.image}`;
    tags.push(
      `<meta property="og:image" content="${esc(image)}" />`,
      `<meta property="og:image:alt" content="${esc(meta.imageAlt ?? meta.title)}" />`,
      `<meta name="twitter:image" content="${esc(image)}" />`,
    );
  }
  if (meta.jsonLd) {
    // "<" escaped so a title can never close the script tag
    const json = JSON.stringify(meta.jsonLd).replace(/</g, '\\u003c');
    tags.push(`<script type="application/ld+json">${json}</script>`);
  }

  return readTemplate(name)
    .replace(/<html lang="[a-z]+" data-lang="[a-z]+">/, `<html lang="${lang}" data-lang="${lang}">`)
    .replace(/\s*<meta name="description"[^>]*>/, '')
    .replace(/<title>[\s\S]*?<\/title>/, tags.join('\n  '));
}

// ── Page-specific meta ──

export function homeMeta(req: Request): PageMeta {
  const base = publicBaseUrl(req);
  const ru = requestLang(req) === 'ru';
  const name = ru ? director.nameRu : director.nameEn;
  const titles = films.map(f => (ru ? f.titleRu : f.title)).join(', ');
  return {
    // Russian copy avoids putting the name in a declined form ("фильмы Арменака")
    title: ru ? `${SITE_NAME} — авторское кино, режиссёр ${name}` : `${SITE_NAME} — films by ${name}`,
    description: ru
      ? `Авторское кино. Режиссёр — ${name}. Фильмы: ${titles}. Смотрите онлайн — покупка и аренда.`
      : `Independent films by ${name}: ${titles}. Watch online — buy or rent.`,
    path: '/',
    image: films[0]?.poster,
    imageAlt: ru ? films[0]?.titleRu : films[0]?.title,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: SITE_NAME,
      url: `${base}/`,
      inLanguage: ru ? 'ru' : 'en',
      author: { '@type': 'Person', name: director.nameEn, alternateName: director.nameRu },
    },
  };
}

export function filmMeta(req: Request, film: Film): PageMeta {
  const base = publicBaseUrl(req);
  const ru = requestLang(req) === 'ru';
  const title = ru ? film.titleRu : film.title;
  const genre = ru ? film.genreRu : film.genre;
  const minutes = ru ? 'мин' : 'min';
  const url = langUrl(base, `/film/${film.slug}`, ru ? 'ru' : 'en');

  return {
    title: `${title} (${film.year}) — ${SITE_NAME}`,
    description: `${genre}, ${film.year}, ${film.duration} ${minutes}. ${ru ? film.synopsisRu : film.synopsis}`,
    path: `/film/${film.slug}`,
    type: 'video.movie',
    image: film.poster,
    imageAlt: title,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'Movie',
      name: title,
      alternateName: ru ? film.title : film.titleRu,
      description: ru ? film.synopsisRu : film.synopsis,
      image: `${base}${film.poster}`,
      url,
      dateCreated: String(film.year),
      duration: `PT${film.duration}M`,
      genre,
      director: { '@type': 'Person', name: director.nameEn, alternateName: director.nameRu },
      // No offers while the film isn't on sale
      offers: film.comingSoon ? undefined : [
        { '@type': 'Offer', name: ru ? 'Аренда' : 'Rent', price: film.rentPriceRub.toFixed(2), priceCurrency: 'RUB', availability: 'https://schema.org/InStock', url },
        { '@type': 'Offer', name: ru ? 'Покупка' : 'Buy', price: film.buyPriceRub.toFixed(2), priceCurrency: 'RUB', availability: 'https://schema.org/InStock', url },
      ],
    },
  };
}

export function privacyMeta(req: Request): PageMeta {
  const ru = requestLang(req) === 'ru';
  return {
    title: ru ? `Политика конфиденциальности — ${SITE_NAME}` : `Privacy Policy — ${SITE_NAME}`,
    description: ru
      ? 'Как Phenomenon Films обрабатывает персональные данные: email для входа и покупок.'
      : 'How Phenomenon Films handles personal data: the email used for sign-in and purchases.',
    path: '/privacy',
  };
}

export function legalMeta(req: Request): PageMeta {
  const ru = requestLang(req) === 'ru';
  return {
    title: ru ? `Реквизиты и оферта — ${SITE_NAME}` : `Terms & contacts — ${SITE_NAME}`,
    description: ru
      ? 'Продавец, ИНН и контакты, условия аренды и покупки фильмов, как получить фильм после оплаты, возврат.'
      : 'Seller details and contacts, rental and purchase terms, how you get the film after payment, refunds.',
    path: '/legal',
  };
}

export function libraryMeta(req: Request): PageMeta {
  const ru = requestLang(req) === 'ru';
  return {
    title: ru ? `Мои фильмы — ${SITE_NAME}` : `My films — ${SITE_NAME}`,
    description: ru ? 'Купленные и арендованные фильмы.' : 'Films you have bought or rented.',
    path: '/library',
    noindex: true,
  };
}

// ── robots.txt and sitemap.xml ──

export function robotsTxt(req: Request): string {
  return [
    'User-agent: *',
    'Disallow: /api/',
    '',
    `Sitemap: ${publicBaseUrl(req)}/sitemap.xml`,
    '',
  ].join('\n');
}

export function sitemapXml(req: Request): string {
  const base = publicBaseUrl(req);
  const paths = ['/', ...films.map(f => `/film/${f.slug}`), '/legal', '/privacy'];
  const entry = (p: string, lang: Lang) => `  <url>
    <loc>${esc(langUrl(base, p, lang))}</loc>
    <xhtml:link rel="alternate" hreflang="en" href="${esc(langUrl(base, p, 'en'))}"/>
    <xhtml:link rel="alternate" hreflang="ru" href="${esc(langUrl(base, p, 'ru'))}"/>
  </url>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${paths.flatMap(p => [entry(p, 'en'), entry(p, 'ru')]).join('\n')}
</urlset>
`;
}
