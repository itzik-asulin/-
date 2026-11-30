// פיצול PDF ארוך שמכיל הרבה מסמכים (למשל דוח הוצאות ממורנינג) למסמכים נפרדים.
// שלב 1 (prepare): העמודים נחתכים ונשמרים בזיכרון לשעה. שלב 2: האתר שולח כל עמוד ל-AI (extractPage).
// שלב 3 (finish): עמודי המשך מצורפים למסמך שלפניהם, וכל מסמך נשמר כקובץ נפרד ב-Drive.
import crypto from 'node:crypto';
import { HttpError } from './google.js';
import { extractPage } from './extract.js';
import { saveFile } from './drive.js';

export const SPLIT_FROM_PAGES = 5; // PDF עם 5 עמודים ומעלה עובר פיצול
const TTL = 60 * 60 * 1000;
const sessions = new Map(); // id -> { email, name, pages: [Buffer], kinds: {}, at }

// pdf-lib נטען רק כשצריך: אם הספרייה חסרה בשרת, האתר ממשיך לעבוד כרגיל, רק בלי פיצול
let PDFDocument;
async function pdfLib(){
  if (PDFDocument === undefined){
    try { ({ PDFDocument } = await import('pdf-lib')); }
    catch (e){ PDFDocument = null; console.warn('pdf-lib not installed, long PDFs will not be split'); }
  }
  return PDFDocument;
}

function cleanup(){
  const now = Date.now();
  for (const [id, s] of sessions) if (now - s.at > TTL) sessions.delete(id);
}
function get(email, id){
  cleanup();
  const s = sessions.get(String(id || ''));
  if (!s || s.email !== email) throw new HttpError(410, 'split_expired', 'split session expired');
  s.at = Date.now();
  return s;
}

// מחזיר null כשאין צורך לפצל (מעט עמודים, או קובץ שלא נפתח)
export async function prepare(email, name, b64){
  if (!await pdfLib()) return null;
  let src;
  try { src = await PDFDocument.load(Buffer.from(b64, 'base64'), { ignoreEncryption: true }); }
  catch { return null; }
  const n = src.getPageCount();
  if (n < SPLIT_FROM_PAGES) return null;
  const pages = [];
  for (let i = 0; i < n; i++){
    const out = await PDFDocument.create();
    const [p] = await out.copyPages(src, [i]);
    out.addPage(p);
    pages.push(Buffer.from(await out.save()));
  }
  cleanup();
  const id = crypto.randomBytes(12).toString('base64url');
  sessions.set(id, { email, name, pages, kinds: {}, at: Date.now() });
  return { id, pages: n };
}

export async function page(email, { id, page: idx, bizNames, precise }){
  const s = get(email, id);
  const i = Number(idx);
  if (!Number.isInteger(i) || i < 0 || i >= s.pages.length) throw new HttpError(400, 'bad_page', 'bad page index');
  const r = await extractPage({ name: s.name, page: i + 1, pages: s.pages.length, data: s.pages[i].toString('base64'), bizNames, precise });
  s.kinds[i] = r.kind;
  return r;
}

// docs: [{ key, page, doc: { date, vendor, amount, dir } }]
export async function finish(email, { id, drive, docs }){
  const s = get(email, id);
  const list = (Array.isArray(docs) ? docs : []).filter(d => Number.isInteger(d?.page) && d.page >= 0 && d.page < s.pages.length).slice(0, 500);
  const starts = [...new Set(list.map(d => d.page))].sort((a, b) => a - b);
  const files = {};
  let driveError = null;
  if (drive && await pdfLib()){
    for (const start of starts){
      // עמודי ההמשך שאחרי עמוד הפתיחה, עד מסמך הבא או עמוד שאינו המשך
      const range = [start];
      for (let i = start + 1; i < s.pages.length && !starts.includes(i) && s.kinds[i] === 'continuation'; i++) range.push(i);
      const out = await PDFDocument.create();
      for (const i of range){ const src = await PDFDocument.load(s.pages[i]); const [p] = await out.copyPages(src, [0]); out.addPage(p); }
      const buf = Buffer.from(await out.save());
      const first = list.find(d => d.page === start);
      try {
        const f = await saveFile(email, { buf, mime: 'application/pdf', original: `${s.name.replace(/\.pdf$/i, '')} עמוד ${start + 1}.pdf`, doc: first?.doc || {} });
        for (const d of list) if (d.page === start) files[d.key] = { id: f.id, url: f.url };
      } catch (e){
        driveError = e.code || 'drive_failed';
        if (['needs_reauth', 'no_drive_scope', 'drive_api_disabled'].includes(e.code)) break;
      }
    }
  }
  sessions.delete(s.id || id);
  return { files, driveError, kinds: s.kinds };
}
