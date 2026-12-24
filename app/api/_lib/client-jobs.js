import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { inflateSync } from 'node:zlib';
import { PNG } from 'pngjs';
import packing from '../../../public/sheet-packing';
import { NextResponse } from 'next/server';
import { getSupabaseConfig } from './supabase';
import { rpc, failure } from './user-management';
import { seal, unseal } from './export-security';
import { publicAppOrigin } from './public-app-url';
import { defaultDesignSize, validDesignSize } from '../../lib/client-design-size';
import { MAX_SOURCE_PIXELS, MAX_SOURCE_SIDE, uploadLimits } from '../../lib/client-portal-limits';
import { METER_LENGTH_IN, rollLayout } from '../../lib/client-roll-layout';

export const BUCKET = 'client-job-sources';
export const defaults = {
  shopName: '',
  email: '',
  machine: 'dtf',
  widthIn: 23,
  lengthIn: 39,
  dpi: 300,
  gapIn: 0.3,
  edgeIn: 0.5,
  rotate: true,
  autoExtend: true,
  maxFileMiB: 50,
  maxTotalMiB: 150
};
export const hash = (value) => createHash('sha256').update(value).digest('hex');
export async function jobs(action, args = {}) {
  if (!getSupabaseConfig().configured) {
    console.error('[client-portal-config]', 'Missing Supabase URL, anon key or service-role key.');
    const e = failure('Client portal server configuration is incomplete.', 503);
    e.code = 'portal_supabase_not_configured';
    throw e;
  }
  return rpc('ssb_client_jobs', { p_action: action, ...args });
}
export const reply = (data, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer'
    }
  });
export function errorReply(e) {
  const setupErrors = {
    portal_supabase_not_configured: 'Client Portal database access is not configured in this environment. Configure NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY on the server.',
    portal_origin_not_configured: 'Client Portal public URL is not configured in this environment. Set SMART_SHEET_SITE_URL to the public app origin (HTTPS in production).',
    portal_email_not_configured: 'Client Portal email delivery is not configured in this environment. The submission has not been confirmed. Ask the shop to configure email delivery, then retry; your uploaded designs and preview are still available until this draft expires.'
  };
  if (setupErrors[e.code]) return reply({ code: e.code, message: setupErrors[e.code] }, 503);
  const portalErrors = {
    P0404: [404, 'portal_not_found', 'This upload link is invalid or has been replaced. Ask the shop for the current link.'],
    P0403: [403, 'portal_disabled', 'This upload portal is currently disabled.'],
    P0423: [403, 'portal_paused', 'This shop is not currently accepting uploads.'],
    P0410: [410, 'submission_expired', 'This submission session has expired. Start a new submission.']
  };
  const mapped = portalErrors[e.data?.code];
  if (mapped) return reply({ code: mapped[1], message: mapped[2] }, mapped[0]);
  const legacyLookup = e.data?.code === 'P0002' && e.message === 'Upload link unavailable. Ask the shop for a new link.';
  if (legacyLookup || (e.data?.code === '42501' && /^permission denied/i.test(e.message)) || ['PGRST202', 'PGRST205', '42P01', '42883', '42703'].includes(e.data?.code)) {
    console.error('[client-portal-schema]', e.data?.code, 'Apply supabase-client-jobs-v1.sql, supabase-client-upload-profiles-v1.sql, supabase-client-upload-limits-v1.sql, then supabase-client-upload-limits-v2.sql in the same project as NEXT_PUBLIC_SUPABASE_URL; reload PostgREST schema.');
    return reply({ code: 'portal_setup_required', message: 'The upload portal needs a server database update. Please contact the shop; replacing the link will not fix this.' }, 503);
  }
  const code = e.data?.code,
    status =
      code === '42501'
        ? 403
        : code === 'P0002'
          ? 404
          : code === '40001'
            ? 409
            : code === '22023'
              ? 400
              : e.data
                ? 503
                : e.status || 503;
  if (status >= 500) console.error('[client-portal-service]', e.data?.code || e.code || 'configuration_or_transport', 'Check Supabase environment, Client Jobs migration, public URL and notification/maintenance setup.');
  return reply(
    {
      code: status >= 500 ? 'portal_configuration_error' : e.code || 'portal_request_failed',
      message:
        status >= 500
          ? 'Client Portal could not complete this request. Please retry. If it continues, the shop administrator should check the server logs.'
          : e.message
    },
    status
  );
}
export function uuid(value) {
  if (
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
      value || ''
    )
  )
    throw failure('Invalid job or file.', 400);
  return value;
}
export function text(value, max = 120) {
  if (typeof value !== 'string' || value.length > max)
    throw failure(`Text must be at most ${max} characters.`, 400);
  return value.trim();
}
export function settings(value) {
  const s = { ...defaults, ...value };
  if (s.mediaMode !== undefined && !['fixed', 'continuous'].includes(s.mediaMode))
    throw failure('Choose Fixed sheet or Continuous roll.', 400);
  s.shopName = text(s.shopName);
  s.email = text(s.email, 254);
  if (!s.shopName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email))
    throw failure('Enter a shop name and notification email.', 400);
  if (!['dtf', 'uvdtf24', 'uvdtf12', 'tarpaulin'].includes(s.machine))
    throw failure('Choose a printing machine.', 400);
  for (const [key, min, max] of [
    ['widthIn', 1, 63],
    ['lengthIn', 1, 120],
    ['dpi', 72, 600],
    ['gapIn', 0, 2],
    ['edgeIn', 0, 3]
  ])
    if (
      typeof s[key] !== 'number' ||
      !Number.isFinite(s[key]) ||
      s[key] < min ||
      s[key] > max
    )
      throw failure(`Invalid ${key}. Allowed range: ${min}–${max}.`, 400);
  for (const [key, min, max] of [['maxFileMiB', 1, 100], ['maxTotalMiB', 1, 300]])
    if (!Number.isInteger(s[key]) || s[key] < min || s[key] > max)
      throw failure(`Invalid ${key}. Allowed range: ${min}–${max}.`, 400);
  if (s.maxTotalMiB < s.maxFileMiB)
    throw failure('The total upload limit must be at least the per-file limit.', 400);
  if (s.mediaMode !== 'continuous' && s.machine !== 'dtf' && s.lengthIn > 39)
    throw failure('This machine uses sheets up to 39 inches long.', 400);
  s.rotate = s.rotate === true;
  s.autoExtend = s.autoExtend !== false;
  if (
    s.widthIn <= 2 * s.edgeIn ||
    (s.mediaMode !== 'continuous' && s.lengthIn <= Math.max(0.36, s.edgeIn) + s.edgeIn)
  )
    throw failure('The edge allowance leaves no usable sheet area.', 400);
  const saved = Object.fromEntries(Object.keys(defaults).map((k) => [k, s[k]]));
  if (s.instructions) saved.instructions = text(s.instructions, 360);
  if (s.shopContact) saved.shopContact = text(s.shopContact, 120);
  if (s.logo) {
    const logo = text(s.logo, 56000);
    if (!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(logo)) throw failure('Choose a PNG shop logo.', 400);
    const data = Buffer.from(logo.slice(22), 'base64');
    if (data.length < 33 || data.readUInt32BE(16) > 96 || data.readUInt32BE(20) > 96)
      throw failure('Use a shop logo up to 96 × 96 pixels.', 400);
    decodePng(data);
    saved.logo = logo;
  }
  // Missing mode preserves the exact legacy fixed/autoExtend contract. No
  // existing JSON, link or confirmed manifest is rewritten on read.
  if (s.mediaMode !== undefined) saved.mediaMode = s.mediaMode;
  if (s.mediaMode === 'continuous') {
    for (const key of ['leadIn', 'trailIn']) {
      const amount = s[key] ?? s.edgeIn;
      if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0 || amount > 3)
        throw failure(`Invalid ${key}. Allowed range: 0–3 inches.`, 400);
      saved[key] = amount;
    }
    saved.segmentLengthIn = METER_LENGTH_IN;
  }
  return saved;
}
export function newLink() {
  const token = randomBytes(32).toString('base64url');
  return {
    token,
    hash: hash(token),
    secret: seal({ type: 'client-link', token })
  };
}
export function linkToken(portal) {
  const value = unseal(portal?.link_secret);
  return value?.type === 'client-link' && typeof value.token === 'string' && hash(value.token) === portal.link_hash ? value.token : '';
}
export function publicOrigin(request) {
  try { return publicAppOrigin(request, { localPortal: true }); }
  catch (e) { e.code = 'portal_origin_not_configured'; throw e; }
}
export function emailReady() {
  return Boolean(
    process.env.RESEND_API_KEY &&
      process.env.CLIENT_JOBS_EMAIL_FROM
  );
}
export function portalSetup(request) {
  const issues = [];
  try { publicOrigin(request); } catch { issues.push('Set SMART_SHEET_SITE_URL to the public app origin.'); }
  return issues;
}
export function portalServiceWarnings() {
  const warnings = [];
  if (!emailReady()) warnings.push('Client Portal email delivery is not configured in this environment. Add RESEND_API_KEY and CLIENT_JOBS_EMAIL_FROM before clients confirm submissions. Profile settings, links, uploads and previews can still be saved.');
  if (!process.env.CRON_SECRET) warnings.push('Scheduled cleanup is not configured in this environment. Add CRON_SECRET to authorize the daily maintenance job. Profile settings can still be saved; exact access expiry remains enforced independently of cleanup. Vercel does not run cron on localhost.');
  return warnings;
}
export async function rate(request, scope, limit) {
  const name = process.env.VERCEL
    ? 'x-vercel-forwarded-for'
    : process.env.SMART_SHEET_TRUSTED_IP_HEADER;
  const ip = name
    ? String(request.headers.get(name) || '')
        .split(',')[0]
        .trim()
    : '';
  const key = createHmac(
    'sha256',
    process.env.SMART_SHEET_EXPORT_SECRET || getSupabaseConfig().serviceRoleKey
  )
    .update(`client:${scope}:${isIP(ip) ? ip : 'shared-untrusted-network'}`)
    .digest('hex');
  if (!(await jobs('rate', { p_data: { key, limit } })).allowed)
    throw failure('Too many requests. Please try again in an hour.', 429);
}
export async function publicActor(request, token, needsDraft = true) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token))
    throw Object.assign(failure('This upload link is invalid. Ask the shop for the current link.', 404), { code: 'portal_not_found' });
  const link = hash(token),
    portal = await jobs('info', { p_link: link });
  if (!needsDraft) return { link, portal };
  const session = unseal(request.headers.get('x-client-submission'));
  if (
    session?.type !== 'client-draft' ||
    session.link !== link
  )
    throw Object.assign(failure('This submission session is invalid. Start a new submission.', 401), { code: 'submission_invalid' });
  if (session.exp <= Date.now())
    throw Object.assign(failure('This submission session has expired. Start a new submission.', 410), { code: 'submission_expired' });
  const args = { p_link: link, p_job: uuid(session.id) },
    job = await jobs('get', args);
  return { link, portal, job, args };
}
export function publicJob(job) {
  return {
    id: job.id,
    reference: job.reference,
    profile_name: job.profile_name,
    machine: job.machine,
    revision: job.revision,
    confirmed_at: job.confirmed_at,
    expires_at: job.expires_at,
    quantity: job.quantity,
    meters: job.meters,
    assets: job.assets
      .filter((a) => a.ready)
      .map(({ id, name, bytes, width, height, crop, qty, widthIn, heightIn }) => ({
        id,
        name,
        bytes,
        width,
        height,
        crop,
        qty,
        widthIn,
        heightIn
      })),
    manifest: job.manifest ? { ...job.manifest, config: undefined, profile: undefined } : null
  };
}
export function decodePng(bytes, limits = uploadLimits()) {
  if (
    bytes.length > limits.maxFileBytes ||
    bytes.length < 33 ||
    !bytes
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
    bytes.toString('ascii', 12, 16) !== 'IHDR'
  )
    throw failure(`Upload a valid static PNG up to ${limits.maxFileMiB} MiB.`, 400);
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20);
  if (
    !width ||
    !height ||
    width > MAX_SOURCE_SIDE ||
    height > MAX_SOURCE_SIDE ||
    width * height > MAX_SOURCE_PIXELS
  )
    throw failure(
      `PNG ${width} × ${height} exceeds the portal source safety limit: ${(MAX_SOURCE_PIXELS / 1000000).toFixed(0)} megapixels, ${MAX_SOURCE_SIDE} pixels per side. The source is never downscaled.`,
      400
    );
  if (bytes[24] !== 8)
    throw failure('Use an 8-bit PNG for this upload portal.', 400);
  // Enforce chunk framing and reject animation before decompression. pngjs verifies CRCs.
  let pos = 8,
    ended = false;
  const compressed = [];
  while (pos + 12 <= bytes.length) {
    const size = bytes.readUInt32BE(pos),
      type = bytes.toString('ascii', pos + 4, pos + 8);
    if (size > bytes.length - pos - 12 || type === 'acTL')
      throw failure('Invalid or animated PNG. Use a static PNG.', 400);
    if (type === 'IDAT' && bytes[28] === 1)
      compressed.push(bytes.subarray(pos + 8, pos + 8 + size));
    pos += size + 12;
    if (type === 'IEND') {
      ended = true;
      break;
    }
  }
  if (!ended || pos !== bytes.length)
    throw failure('Invalid PNG contents.', 400);
  // pngjs bounds ordinary PNG inflation internally, but its Adam7 path uses
  // unbounded zlib. Preflight that path with a strict native-pixel bound.
  if (bytes[28] === 1) {
    try {
      inflateSync(Buffer.concat(compressed), {
        maxOutputLength: width * height * 4 + height * 7 + 64
      });
    } catch {
      throw failure('Invalid or oversized interlaced PNG data.', 400);
    }
  }
  let png;
  try {
    png = PNG.sync.read(bytes, { checkCRC: true });
  } catch {
    throw failure(
      'The PNG could not be decoded. Re-save it as a PNG and retry.',
      400
    );
  }
  let l = width,
    t = height,
    r = -1,
    b = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (png.data[(y * width + x) * 4 + 3]) {
        l = Math.min(l, x);
        t = Math.min(t, y);
        r = Math.max(r, x);
        b = Math.max(b, y);
      }
  if (r < 0) throw failure('This PNG is entirely transparent.', 400);
  // Exactly the builder trim: alpha > 0, one native pixel padding, no resampling.
  l = Math.max(0, l - 1);
  t = Math.max(0, t - 1);
  r = Math.min(width - 1, r + 1);
  b = Math.min(height - 1, b + 1);
  return {
    width,
    height,
    crop: { x: l, y: t, w: r - l + 1, h: b - t + 1 },
    sha256: hash(bytes)
  };
}
export function layout(assets, config) {
  const s = settings(config),
    dpi = s.dpi,
    width = Math.round(s.widthIn * dpi),
    length = Math.round(s.lengthIn * dpi),
    gap = Math.ceil(s.gapIn * dpi),
    edge = Math.ceil(s.edgeIn * dpi),
    top = Math.max(Math.round(0.36 * dpi), edge);
  const items = [];
  for (const a of assets) {
    if (!a.ready || !Number.isInteger(a.qty) || a.qty < 1 || a.qty > 500)
      throw failure('Use 1–500 copies per design.', 400);
    const size = defaultDesignSize(a);
    if (!validDesignSize(size)) throw failure('Enter a positive width and height up to 120 inches for each design.', 400);
    if (size.widthIn * dpi < 1 || size.heightIn * dpi < 1) throw failure('Requested dimensions must span at least one output pixel.', 400);
    for (let i = 0; i < a.qty; i++)
      items.push({
        id: `${a.id}:${i}`,
        assetId: a.id,
        baseW: Math.max(1, Math.round(size.widthIn * dpi)),
        baseH: Math.max(1, Math.round(size.heightIn * dpi))
      });
  }
  if (!items.length || items.length > 500)
    throw failure('A submission must contain 1–500 pieces.', 400);
  if (s.mediaMode === 'continuous') {
    try { return rollLayout(items, s); }
    catch (e) { throw failure(e.message, 400); }
  }
  const continuous = !s.mediaMode && s.machine === 'dtf' && !s.autoExtend,
    sheets = [];
  let remaining = items;
  while (remaining.length) {
    const packed = packing.packSheet(
      remaining,
      width - edge * 2,
      (continuous ? 3000000 : length) - top - edge,
      gap,
      s.rotate
    );
    if (!packed.placements.length)
      throw failure(
        'A design cannot fit the shop’s sheet preset at the requested size. Request a smaller size or contact the shop.',
        400
      );
    const placements = packed.placements.map((p) => ({
      assetId: p.inst.assetId,
      x: p.x + edge,
      y: p.y + top,
      w: p.w,
      h: p.h,
      baseW: p.inst.baseW,
      baseH: p.inst.baseH,
      rotation: p.inst.rotation
    }));
    const used = Math.max(...placements.map((p) => p.y + p.h)) + gap + edge,
      height = continuous ? Math.max(length, used) : length;
    // Geometry only: output allocation limits belong to the selected owner
    // export, not the bounded public preview. At most 500 pieces/sheets.
    sheets.push({
      widthPx: width,
      heightPx: height,
      widthIn: width / dpi,
      heightIn: height / dpi,
      headerHeightPx: Math.round(0.36 * dpi),
      gapPx: gap,
      autoEdgeAllowancePx: edge,
      placements
    });
    remaining = packed.unplaced;
    if (remaining.length && !s.autoExtend && !continuous)
      throw failure(
        'The requested quantity needs more sheets. Ask the shop to enable additional sheets.',
        400
      );
  }
  return {
    version: 1,
    config: s,
    dpi,
    sheets,
    totalPieces: items.length,
    meters: sheets.reduce((n, p) => n + p.heightIn * 0.0254, 0)
  };
}
export async function storage(method, path, bytes) {
  const c = getSupabaseConfig(),
    response = await fetch(
      `${c.url}/storage/v1/object/${BUCKET}${path ? '/' + path : ''}`,
      {
        method,
        headers: {
          apikey: c.serviceRoleKey,
          Authorization: `Bearer ${c.serviceRoleKey}`,
          'Content-Type':
            method === 'DELETE' ? 'application/json' : 'image/png',
          'Cache-Control': 'no-store'
        },
        ...(bytes ? { body: bytes } : {}),
        cache: 'no-store',
        signal: AbortSignal.timeout(10000)
      }
    );
  if (!response.ok)
    throw failure('Private upload storage is unavailable. Please retry.', 503);
  return response;
}
export async function removePaths(paths) {
  if (paths.length)
    await storage('DELETE', '', JSON.stringify({ prefixes: paths }));
}
export async function signedUpload(path) {
  const c = getSupabaseConfig();
  const response = await fetch(`${c.url}/storage/v1/object/upload/sign/${BUCKET}/${path}`, {
    method: 'POST', headers: { apikey: c.serviceRoleKey, Authorization: `Bearer ${c.serviceRoleKey}`, 'Content-Type': 'application/json' },
    body: '{}', cache: 'no-store', signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw failure('Private upload storage is unavailable. Please retry.', 503);
  const data = await response.json();
  const url = new URL(`${c.url}/storage/v1${data.url}`);
  if (url.origin !== new URL(c.url).origin || !url.searchParams.get('token')) throw failure('Private upload storage is unavailable.', 503);
  return url.href; // Upload-only, one reserved path, no overwrite or read grant.
}
export async function cleanup() {
  const expired = await jobs('cleanup-list');
  let removed = 0;
  for (const job of expired) {
    // Signed uploads last two hours. Draft access still expires immediately,
    // but defer physical deletion until no late upload can recreate an orphan.
    if (job.assets.some(a => a.directUpload && Date.now() < new Date(a.uploadCleanupAfter).getTime())) continue;
    await removePaths(job.assets.map((a) => a.path));
    await jobs('purged', { p_job: job.id });
    removed++;
  }
  return removed;
}
export async function notifications() {
  if (!emailReady())
    throw failure('Shop email notifications are not configured.', 503);
  const pending = await jobs('notifications');
  let sent = 0;
  for (const job of pending) {
    const n = job.notification;
    // Stable bytes across retries are required by the provider's idempotency key.
    // Email clients cannot reliably execute a live countdown; the job page can.
    const expires = new Date(n.expiresAt).toISOString(),
      summary = `${n.designCount} designs · ${n.quantity} pieces · ${Number(n.meters).toFixed(3)} m`;
    const escape = (v) =>
      String(v).replace(
        /[&<>"']/g,
        (c) =>
          ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
          })[c]
      );
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `client-job-${job.id}`
      },
      body: JSON.stringify({
        from: process.env.CLIENT_JOBS_EMAIL_FROM,
        to: [n.email],
        subject: n.profileName ? `New client job — ${n.reference} · ${n.profileName}` : `New client job — ${n.shopName}`,
        text: `${n.shopName}\n${n.reference || 'Client submission'}${n.profileName ? `\n${n.profileName} (${n.machine})` : ''}\n${summary}\nExpires exactly ${expires} (UTC), 24 hours after confirmation.\nOpen Client Job (sign in required): ${n.url}\nThe job page shows the live countdown. Files are temporary and access ends at expiry.`,
        html: `<h1>${escape(n.shopName)}</h1><p>${escape(n.reference || 'Client submission')}</p>${n.profileName ? `<p>${escape(n.profileName)} (${escape(n.machine)})</p>` : ''}<p>${escape(summary)}</p><p>Expires exactly ${escape(expires)} (UTC), 24 hours after confirmation.</p><p><a style="display:inline-block;background:#164753;color:white;padding:12px 20px;border-radius:8px" href="${escape(n.url)}">Open Client Job</a></p><p>Sign in to see the live countdown. Files are temporary and access ends at expiry.</p>`
      }),
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok)
      throw failure(
        'Client notification delivery failed. The notification remains queued for retry.',
        503
      );
    await jobs('notified', { p_job: job.id });
    sent++;
  }
  return sent;
}
export function submission(id, link) {
  return seal({
    type: 'client-draft',
    id,
    link,
    exp: Date.now() + 2 * 3600000
  });
}
export function sourceId() {
  return randomUUID();
}
