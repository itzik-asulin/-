// הצגת הקבלה עצמה באתר: הקובץ נלקח מ-Google Drive (אם נשמר שם) או ישירות מהמייל ב-Gmail.
// שום קובץ לא נשמר בשרת. מוחזרים רק תמונות ו-PDF.
import * as google from './google.js';
import { HttpError } from './google.js';

const MAX = 25 * 1024 * 1024;
const OK_MIME = /^(image\/(jpeg|png|gif|webp|heic|heif)|application\/pdf)$/;
export function normMime(mime, name){
  const m = String(mime || '').toLowerCase().replace('image/jpg', 'image/jpeg');
  if (OK_MIME.test(m)) return m;
  const n = String(name || '').toLowerCase();
  if (n.endsWith('.pdf')) return 'application/pdf';
  if (/\.jpe?g$/.test(n)) return 'image/jpeg';
  if (n.endsWith('.png')) return 'image/png';
  if (n.endsWith('.webp')) return 'image/webp';
  if (/\.hei[cf]$/.test(n)) return 'image/heic';
  return 'application/octet-stream';
}
const isDoc = a => /pdf/i.test(a.mimeType) || /\.pdf$/i.test(a.filename) || /^image\//i.test(a.mimeType);
const isLogo = a => /^image\//i.test(a.mimeType) && (a.inline || a.size < 15000);

export async function fromDrive(email, id){
  const base = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`;
  const meta = await google.gfetch(email, `${base}?fields=id,name,mimeType,size,trashed`, {}, { scopeCode: 'no_drive_scope' });
  if (Number(meta.size) > MAX) throw new HttpError(413, 'too_big', 'file too large');
  const r = await google.gfetch(email, `${base}?alt=media`, {}, { scopeCode: 'no_drive_scope', raw: true });
  return { buf: Buffer.from(await r.arrayBuffer()), mime: normMime(meta.mimeType, meta.name), name: meta.name || 'file' };
}

// name: שם הקובץ המצורף. בלי שם, או כשלא נמצא קובץ מתאים, מוחזר תוכן המייל (קבלה שכתובה בגוף המייל)
export async function fromEmail(email, emailId, name){
  const m = await google.getMessage(email, emailId);
  const files = m.attachments.filter(isDoc);
  const want = String(name || '').trim();
  let a = null;
  if (want){
    a = m.attachments.find(x => x.filename === want) || m.attachments.find(x => x.filename.toLowerCase() === want.toLowerCase());
    if (!a){ const real = files.filter(x => !isLogo(x)); if (real.length === 1) a = real[0]; }
  }
  if (!a) return { text: { subject: m.subject, from: m.from, date: m.date, body: m.body, files: files.filter(x => !isLogo(x)).map(x => x.filename) } };
  if (a.size > MAX) throw new HttpError(413, 'too_big', 'attachment too large');
  const buf = a.data ? Buffer.from(String(a.data), 'base64url') : await google.getAttachment(email, m.id, a.id);
  return { buf, mime: normMime(a.mimeType, a.filename), name: a.filename };
}
