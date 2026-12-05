/**
 * Promo codes from the command line. On the server:
 *
 *   cd /opt/armenak-films
 *   docker compose exec app node dist/scripts/promo.js create --film the-lyrics --count 10
 *   docker compose exec app node dist/scripts/promo.js create --film the-lyrics --uses 50 --until 2026-12-31 --prefix FEST --note "Фестиваль"
 *   docker compose exec app node dist/scripts/promo.js create --film the-lyrics --type rent --code PRESS2026
 *   docker compose exec app node dist/scripts/promo.js list
 *   docker compose exec app node dist/scripts/promo.js disable K7QM-RX4P
 *
 * Locally: npx ts-node src/scripts/promo.ts list
 *
 * create options:
 *   --film <slug>       required, e.g. the-lyrics
 *   --type buy|rent     buy = forever (default), rent = film's rental hours
 *   --count <n>         how many codes (default 1)
 *   --uses <n>          activations per code, one per person (default 1)
 *   --days <n> | --until <YYYY-MM-DD>   expiry (default: none)
 *   --prefix <TEXT>     e.g. FEST → FEST-K7QM-RX4P
 *   --code <TEXT>       one specific code instead of random ones
 *   --note <text>       who it's for, shown in `list`
 */
import { initDB, createPromoCode, listPromoCodes, disablePromoCode, closeDB } from '../db';
import { films } from '../data/films';
import { generatePromoCode, normalizePromoCode } from '../promo/codes';

function parseArgs(argv: string[]) {
  const opts: Record<string, string> = {};
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) opts[a.slice(2)] = argv[i + 1]?.startsWith('--') || argv[i + 1] === undefined ? 'true' : argv[++i];
    else rest.push(a);
  }
  return { opts, rest };
}

function fail(msg: string): never {
  console.error(`Error: ${msg}`);
  process.exit(1);
}

const baseUrl = (process.env.PUBLIC_URL || 'https://phenomenonfilms.art').replace(/\/$/, '');
const fmtDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '—');

async function create(opts: Record<string, string>) {
  const film = films.find(f => f.slug === opts.film);
  if (!film) fail(`--film must be one of: ${films.map(f => f.slug).join(', ')}`);
  if (film.comingSoon) fail(`${film.slug} is "coming soon" — codes for it can't be redeemed yet`);

  const type = (opts.type ?? 'buy') as 'buy' | 'rent';
  if (type !== 'buy' && type !== 'rent') fail('--type must be buy or rent');
  const count = Number(opts.count ?? 1);
  const maxUses = Number(opts.uses ?? 1);
  if (!Number.isInteger(count) || count < 1 || count > 1000) fail('--count must be 1..1000');
  if (!Number.isInteger(maxUses) || maxUses < 1) fail('--uses must be a positive whole number');

  let expiresAt: Date | null = null;
  if (opts.days) {
    const days = Number(opts.days);
    if (!(days > 0)) fail('--days must be positive');
    expiresAt = new Date(Date.now() + days * 86400e3);
  } else if (opts.until) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.until)) fail('--until must look like 2026-12-31');
    expiresAt = new Date(`${opts.until}T23:59:59+03:00`); // end of that day, Moscow time
  }
  if (opts.code && count > 1) fail('--code makes one code; drop --count');

  const note = opts.note && opts.note !== 'true' ? opts.note : null;
  const made = [];
  for (let i = 0; i < count; i++) {
    for (let attempt = 0; ; attempt++) {
      const code = opts.code ? normalizePromoCode(opts.code) : generatePromoCode(opts.prefix);
      if (!code) fail('--code is empty after cleanup');
      try {
        made.push(await createPromoCode({ code, filmSlug: film.slug, type, maxUses, expiresAt, note }));
        break;
      } catch (err: any) {
        if (err?.code === '23505' && !opts.code && attempt < 5) continue; // random collision: try another
        if (err?.code === '23505') fail(`code ${code} already exists`);
        throw err;
      }
    }
  }

  const what = type === 'buy' ? 'purchase (forever)' : `rental (${film.rentHours} h)`;
  console.log(`\n${made.length} code(s) for "${film.titleRu}" / ${film.title}: ${what}, ` +
    `${maxUses} activation(s) each, expires ${fmtDate(expiresAt)}${note ? `, note: ${note}` : ''}\n`);
  for (const p of made) console.log(`${p.code}    ${baseUrl}/film/${film.slug}?promo=${p.code}&lang=ru`);
  console.log('');
}

async function list() {
  const codes = await listPromoCodes();
  if (!codes.length) return console.log('No promo codes yet.');
  console.log('\ncode                 film            type  used    expires     status    note');
  for (const p of codes) {
    const status = p.disabled ? 'disabled' : p.expires_at && p.expires_at.getTime() < Date.now() ? 'expired'
      : p.used_count >= p.max_uses ? 'used up' : 'active';
    console.log([
      p.code.padEnd(20), p.film_slug.padEnd(15), p.type.padEnd(5),
      `${p.used_count}/${p.max_uses}`.padEnd(7), fmtDate(p.expires_at).padEnd(11), status.padEnd(9), p.note ?? '',
    ].join(' '));
  }
  console.log('');
}

async function main() {
  const [cmd, ...argv] = process.argv.slice(2);
  const { opts, rest } = parseArgs(argv);
  await initDB();
  if (cmd === 'create') await create(opts);
  else if (cmd === 'list') await list();
  else if (cmd === 'disable') {
    const code = normalizePromoCode(rest[0] ?? '');
    if (!code) fail('usage: disable <CODE>');
    console.log((await disablePromoCode(code)) ? `${code} disabled` : `${code} not found`);
  } else {
    console.log('Usage: promo create --film <slug> [--type buy|rent] [--count n] [--uses n] [--days n|--until YYYY-MM-DD] [--prefix X] [--code X] [--note "…"]');
    console.log('       promo list');
    console.log('       promo disable <CODE>');
  }
  await closeDB();
}

main().catch(err => { console.error(err); process.exit(1); });
