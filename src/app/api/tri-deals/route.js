// Page interne « Tri des deals » (/tri-deals) : Karim choisit, pour chaque deal ou
// demande reçue du CRM, Archiver / B2B / B2C / À traiter aujourd'hui / Urgent / Autre,
// avec une note, puis télécharge un PDF pour ses équipes.
//
//   POST { password }   → connexion (cookie httpOnly de 30 jours)
//   GET                 → liste des deals (lue en direct dans le CRM) + choix enregistrés
//   PUT  { id, c, n }   → enregistre le choix et la note d'une ligne
//
// Le mot de passe vit uniquement dans Vercel (variable TRI_DEALS_MOT_DE_PASSE),
// jamais dans le dépôt. Aucun nom de client n'est écrit dans le code : la liste
// vient du CRM à chaque ouverture.
//
// Les choix et les notes sont rangés dans Vercel Blob CHIFFRÉS (AES-256-GCM, clé
// tirée du mot de passe) : le stockage du site est public, le fichier ne doit donc
// rien laisser lire sans le mot de passe. Changer le mot de passe rend les anciennes
// notes illisibles ; la page le dit et n'écrase rien.
//
// Les deals à ne pas montrer (mots séparés par des virgules, sans tenir compte des
// majuscules) sont dans la variable Vercel TRI_DEALS_EXCLURE, pas dans le code.

import { NextResponse } from 'next/server';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readJson, writeJson } from '../../../lib/blob-json.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const COOKIE = 'v21_tri_deals';
const FICHIER = 'tri-deals/choix.json';
const CRM = 'https://crm.moroccovoyages21.com/api/prospection?deals=1';
const CHOIX = new Set(['', 'archiver', 'b2b', 'b2c', 'jour', 'urgent', 'autre']);
const noStore = { 'Cache-Control': 'no-store' };

const motDePasse = () => process.env.TRI_DEALS_MOT_DE_PASSE || '';
// Le cookie est une empreinte du mot de passe : changer le mot de passe dans
// Vercel déconnecte donc tout le monde.
const jeton = () => createHmac('sha256', motDePasse()).update('tri-deals-v1').digest('hex');

const cle = () => createHash('sha256').update('tri-deals-cle:' + motDePasse()).digest();

function chiffrer(obj) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', cle(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}

function dechiffrer(f) {
  if (!f || !f.data) return {};
  const d = createDecipheriv('aes-256-gcm', cle(), Buffer.from(f.iv, 'base64'));
  d.setAuthTag(Buffer.from(f.tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(f.data, 'base64')), d.final()]).toString('utf8'));
}

// Lève une erreur si le fichier existe mais ne se lit pas : on n'écrit alors rien.
async function lireChoix() {
  return dechiffrer(await readJson(FICHIER, null));
}

const exclus = () => (process.env.TRI_DEALS_EXCLURE || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);

function egal(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

function connecte(request) {
  if (!motDePasse()) return false;
  const c = request.cookies.get(COOKIE)?.value || '';
  return egal(c, jeton());
}

const refus = () => NextResponse.json({ ok: false, error: 'connexion requise' }, { status: 401, headers: noStore });

// Même classement que le PDF « Tous mes deals » ; e-mails écartés du CRM non repris.
function section(d) {
  if (String(d.id).startsWith('d-mail-')) return d.ecarte ? null : 'mails';
  if (d.statut === 'Sans suite') return 'perdus';
  if (d.statut === 'Gagné' || d.phase === 'Conclu') return 'gagnes';
  if (d.ecarte) return 'archives';
  if (d.phase === 'Reçu') return 'nonrep';
  if (d.phase === 'Chez le client') return 'envoyes';
  return 'attente';
}

// Itinéraire lu dans le devis de l'appli : chaque jour non final = une nuit dans la
// dernière ville de son parcours (« Marrakech › … › Ouarzazate » → Ouarzazate) ;
// jours voisins de même ville regroupés. Rien n'est déduit du texte du client.
// null = devis non lu (appli muette ou illisible) ; '' = devis sans jours.
const DEVIS = 'https://crm.moroccovoyages21.com/api/devis-appli?id=';
async function itineraire(id) {
  try {
    const r = await fetch(DEVIS + encodeURIComponent(id), { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const jours = ((await r.json()).devis || {}).jours || [];
    const etapes = [];
    for (const j of jours) {
      if (j.dernier) continue;
      const v = String(j.ville || '').split('›').pop().trim();
      if (!v) continue;
      const der = etapes[etapes.length - 1];
      if (der && der.v === v) der.n += 1; else etapes.push({ v, n: 1 });
    }
    return etapes.map((e) => e.v + ' (' + e.n + (e.n > 1 ? ' nuits' : ' nuit') + ')').join(' · ');
  } catch { return null; }
}

// Descriptif : le résumé de la fiche CRM, sinon le début de la demande du client.
function descriptif(d) {
  const t = String(d.resume || d.demande_exacte || '').replace(/\s+/g, ' ').trim();
  return t.length > 700 ? t.slice(0, 700) + '…' : t;
}

// E-mails envoyés aux transporteurs du Drive : lus dans les échanges « envoyé » de la
// fiche CRM, où chaque discussion note ses envois. Un transporteur est compté s'il est
// nommé dans un échange envoyé ; on garde la date du premier. Rien n'est déduit d'ailleurs.
// (Le CRM ne garde pas de champ inconnu : un champ transport_demandes y disparaît.)
const TRANSPORTEURS = [
  ['Spingo Rent Car', /spingo/i], ['Transport Ouhaddou', /ouhaddou/i],
  ['Ideal Tours Marrakech', /ideal\s*tours/i], ["R'tours Morocco", /r\s*['’]\s*tours|rtours/i],
  ['Transport Najmeddine', /najmeddine/i], ['Bouquet Tours', /bouquet\s*tours/i],
];
function demandesTransport(d) {
  const vus = new Map();
  for (const e of Array.isArray(d.echanges) ? d.echanges : []) {
    if (!e || e.sens !== 'envoyé') continue;
    const t = String(e.texte || ''), dt = String(e.date || '').slice(0, 10);
    for (const [n, re] of TRANSPORTEURS) {
      if (re.test(t) && (!vus.has(n) || (dt && dt < vus.get(n)))) vus.set(n, dt);
    }
  }
  return TRANSPORTEURS.filter(([n]) => vus.has(n)).map(([n]) => ({ n, dt: vus.get(n) }));
}

function titre(t) {
  return String(t || '').replace(/^(Particulier|B2B|URGENT) — /, '').slice(0, 120);
}

export async function POST(request) {
  if (!motDePasse()) {
    return NextResponse.json({ ok: false, error: "Le mot de passe n'est pas encore posé dans Vercel." }, { status: 503, headers: noStore });
  }
  let body = {};
  try { body = await request.json(); } catch { body = {}; }
  if (!egal(body.password || '', motDePasse())) {
    return NextResponse.json({ ok: false, error: 'Mot de passe incorrect.' }, { status: 401, headers: noStore });
  }
  const res = NextResponse.json({ ok: true }, { headers: noStore });
  res.cookies.set(COOKIE, jeton(), { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 30 });
  return res;
}

export async function GET(request) {
  if (!connecte(request)) return refus();
  let deals;
  try {
    const r = await fetch(CRM, { cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    deals = (await r.json()).deals || [];
  } catch (e) {
    return NextResponse.json({ ok: false, error: 'Le CRM ne répond pas (' + e.message + ').' }, { status: 502, headers: noStore });
  }
  const lignes = [];
  const ex = exclus();
  for (const d of deals) {
    const brut = JSON.stringify(d).toLowerCase();
    if (ex.some((m) => brut.includes(m))) continue;
    const s = section(d);
    if (!s) continue;
    const rec = (d.echanges && d.echanges[0] && d.echanges[0].date) || '';
    lignes.push({
      i: String(d.id), t: titre(d.titre), s,
      a: d.date_prestation || '', r: String(rec).slice(0, 10),
      p: d.phase || '', u: d.statut || '', d: d.devis_appli_id || '',
      x: descriptif(d), it: '', tr: demandesTransport(d),
    });
  }
  await Promise.all(lignes.filter((l) => l.d).map(async (l) => { l.it = await itineraire(l.d); }));
  // Datés d'abord (arrivée la plus proche), puis les autres (réception la plus ancienne).
  lignes.sort((x, y) => (x.a === '') - (y.a === '') || String(x.a || x.r).localeCompare(String(y.a || y.r)));
  let choix;
  try { choix = await lireChoix(); } catch {
    return NextResponse.json({ ok: false, error: 'Les choix enregistrés ne se lisent pas (mot de passe changé ?). Rien n\'a été effacé.' }, { status: 503, headers: noStore });
  }
  return NextResponse.json({ ok: true, lignes, choix }, { headers: noStore });
}

export async function PUT(request) {
  if (!connecte(request)) return refus();
  let body = {};
  try { body = await request.json(); } catch { body = {}; }
  const id = String(body.id || '').slice(0, 200);
  const c = String(body.c || '');
  const n = String(body.n || '').slice(0, 2000);
  // Rang de priorité dans « À traiter aujourd'hui » (flèches ↑ ↓), seulement pour ce choix.
  const o = c === 'jour' && Number.isInteger(body.o) && body.o >= 0 && body.o < 10000 ? body.o : undefined;
  if (!id || !CHOIX.has(c)) {
    return NextResponse.json({ ok: false, error: 'demande invalide' }, { status: 400, headers: noStore });
  }
  // Une lecture qui échoue arrête tout : repartir d'un fichier vide effacerait les choix.
  let choix;
  try { choix = await lireChoix(); } catch {
    return NextResponse.json({ ok: false, error: 'lecture impossible, rien enregistré' }, { status: 503, headers: noStore });
  }
  if (!c && !n) delete choix[id];
  else choix[id] = { c, n, ...(o !== undefined ? { o } : {}), at: new Date().toISOString() };
  await writeJson(FICHIER, chiffrer(choix));
  return NextResponse.json({ ok: true }, { headers: noStore });
}
