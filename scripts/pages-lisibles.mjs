// Pages lisibles par Google et les IA — fiches voyage et pages destinations.
//
//   node scripts/pages-lisibles.mjs [manifeste.json]     écrit les blocs
//   node scripts/pages-lisibles.mjs --verifier [manif.]  sort 1 si une page n'est pas à jour
//
// Pourquoi : les 47 fiches de public/voyages/ et les pages de public/voyages/destinations/
// sont dessinées par un script (render.js, destination-render.js). La plupart des robots
// d'IA n'exécutent pas JavaScript : relevé Performances Sites du 07/12/2026, 73 pages sans
// texte lisible et 74 sans données structurées. Ce script écrit dans chaque page, à partir
// des MÊMES données que le script (data.js + corrections de l'admin), deux blocs délimités :
//   <!-- LISIBLE-DONNEES:debut/fin -->  dans le <head> : un bloc schema.org (JSON-LD) ;
//   <!-- LISIBLE-TEXTE:debut/fin -->    dans le <body> : le texte dans un <noscript>.
// Le <noscript> n'est jamais affiché à un visiteur dont le navigateur exécute JavaScript :
// rien ne change à l'écran.
//
// Règles (Karim, 11/12/2026) :
//  - aucun prix ni aucune date dans ces blocs : les prix et les dates changent dans l'admin,
//    un texte figé les contredirait ; la page, elle, les affiche à jour ;
//  - un voyage retiré de la vente (ou prescrit) reste visible « À la demande » ;
//  - rien n'est inventé : seuls les champs existants sont recopiés.
//
// Le manifeste est la réponse de https://www.voyages21.com/api/produits (corrections de
// l'admin, statuts, produits ajoutés). Sans lui, seules les données de data.js sont lues.
// À relancer après toute modification d'un voyage (data.js ou admin), puis PR.

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const RACINE = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const DOSSIER = path.join(RACINE, "public", "voyages");
const SITE = "https://www.voyages21.com";
const args = process.argv.slice(2);
const verifier = args.includes("--verifier");
const fichierManifeste = args.find((a) => !a.startsWith("--"));
const manifeste = fichierManifeste ? JSON.parse(fs.readFileSync(fichierManifeste, "utf8")) : {};

// data.js et fin-voyage.js s'exécutent comme dans le navigateur.
const ctx = { window: {} };
ctx.window.window = ctx.window;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(DOSSIER, "data.js"), "utf8"), ctx);
vm.runInContext(fs.readFileSync(path.join(DOSSIER, "fin-voyage.js"), "utf8"), ctx);
const VOYAGES = ctx.window.VOYAGES;

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// Les champs de data.js contiennent parfois des balises (<b>, <br>) : on garde le texte.
const texte = (s) => String(s ?? "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const liste = (x) => (Array.isArray(x) ? x : x ? [x] : []);

function fiche(slug) {
  const base = VOYAGES[slug];
  if (!base) return null;
  const corr = (manifeste.overrides || {})[slug] || {};
  const v = { ...base };
  for (const [k, val] of Object.entries(corr)) if (k !== "updatedAt") v[k] = val;
  return v;
}

function aLaDemande(slug, v) {
  const st = (manifeste.status || {})[slug] || {};
  if (st.removed) return true;
  const F = ctx.window.V21Fin;
  return !!(F && v && F.prescritInfo(v, st).aSupprimer);
}

// Les jours du programme : « days » (objets) ou « programme » (lignes).
function jours(v) {
  if (liste(v.days).length) return v.days.map((d) => ({ titre: texte([d.num, d.title].filter(Boolean).join(" — ")), texte: texte(d.text) }));
  return liste(v.programme).map((l) => ({ titre: "", texte: texte(l) }));
}

const fournisseur = { "@type": "TravelAgency", name: "Voyages21", url: SITE + "/" };

function blocsFiche(slug) {
  const v = fiche(slug);
  const url = `${SITE}/voyages/${slug}.html`;
  const demande = aLaDemande(slug, v);
  const st = (manifeste.status || {})[slug] || {};
  const intro = liste(v.intro).map(texte).filter(Boolean);
  const j = jours(v);
  const donnees = {
    "@context": "https://schema.org",
    "@type": "TouristTrip",
    name: texte(v.title),
    url,
    description: intro.join(" ").slice(0, 600),
    provider: fournisseur,
  };
  if (j.length) donnees.itinerary = { "@type": "ItemList", itemListElement: j.map((d, i) => ({ "@type": "ListItem", position: i + 1, name: d.titre || d.texte.slice(0, 120) })) };
  const p = [];
  p.push(`<h1>${esc(texte(v.title))}</h1>`);
  const infos = [texte(v.tag), texte(v.duration)].filter(Boolean).join(" · ");
  if (infos) p.push(`<p>${esc(infos)}</p>`);
  if (demande) p.push(`<p>À la demande : ce voyage peut être organisé à vos dates. Contactez-nous pour un itinéraire et un tarif personnalisés.</p>`);
  else if (st.surDevis) p.push(`<p>Sur devis : ce voyage est proposé sur mesure. Contactez-nous pour un itinéraire et un tarif personnalisés.</p>`);
  intro.forEach((t) => p.push(`<p>${esc(t)}</p>`));
  const pf = liste(v.highlights).map(texte).filter(Boolean);
  if (pf.length) p.push(`<h2>Pourquoi vous allez adorer ce voyage</h2><ul>${pf.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);
  if (j.length) p.push(`<h2>Itinéraire</h2>` + j.map((d) => (d.titre ? `<h3>${esc(d.titre)}</h3>` : "") + (d.texte ? `<p>${esc(d.texte)}</p>` : "")).join(""));
  const inc = liste(v.inclus).map(texte).filter(Boolean), exc = liste(v.exclus).map(texte).filter(Boolean);
  if (inc.length) p.push(`<h2>Notre tarif comprend</h2><ul>${inc.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);
  if (exc.length) p.push(`<h2>Notre tarif ne comprend pas</h2><ul>${exc.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);
  p.push(`<p><a href="/contact">Demander un devis</a> · <a href="/">Voyages21, agence de voyages à Marrakech</a></p>`);
  return { donnees, html: p.join("\n") };
}

function cfgDestination(html) {
  const m = html.match(/window\.DESTINATION_PAGE\s*=\s*(\{[\s\S]*?\});/);
  if (!m) return null;
  return vm.runInNewContext("(" + m[1] + ")");
}

// Produits ajoutés dans l'admin et rangés sous cette destination (même règle que la page).
function produitsAdmin(cfg) {
  const noms = [cfg.title, ...(cfg.tags || [])].filter(Boolean).map((n) => String(n).toLowerCase());
  return Object.entries(manifeste.custom || {})
    .filter(([s, v]) => v && (noms.includes(String(v.tag || "").toLowerCase()) || liste(v.destinations).some((d) => noms.includes(String(d).toLowerCase()))))
    .filter(([s, v]) => {
      const st = (manifeste.status || {})[s] || {};
      const F = ctx.window.V21Fin;
      return !st.hidden && !st.removed && !(F && F.prescritInfo(v, st).aSupprimer);
    });
}

function blocsDestination(nom, cfg) {
  const url = `${SITE}/voyages/destinations/${nom}.html`;
  const items = [];
  for (const s of cfg.slugs || []) {
    const v = fiche(s);
    if (!v) continue;
    const st = (manifeste.status || {})[s] || {};
    const demande = aLaDemande(s, v);
    if (st.hidden && !demande) continue;
    items.push({ nom: texte(v.title), url: `${SITE}/voyages/${s}.html`, lien: `../${s}.html`, duree: texte(v.duration), intro: texte(liste(v.intro)[0] || ""), mention: demande ? "À la demande" : st.surDevis ? "Sur devis" : "" });
  }
  for (const [s, v] of produitsAdmin(cfg)) {
    items.push({ nom: texte(v.title), url: `${SITE}/voyages/voyage-admin.html?slug=${encodeURIComponent(s)}`, lien: `../voyage-admin.html?slug=${encodeURIComponent(s)}`, duree: texte(v.duration), intro: texte(liste(v.intro)[0] || ""), mention: "" });
  }
  const titre = texte(cfg.pageTitle || cfg.title);
  const donnees = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: titre,
    url,
    description: texte(cfg.description),
    provider: fournisseur,
    mainEntity: { "@type": "ItemList", itemListElement: items.map((x, i) => ({ "@type": "ListItem", position: i + 1, url: x.url, name: x.nom })) },
  };
  const p = [`<h1>${esc(texte(cfg.title))}</h1>`];
  if (cfg.description) p.push(`<p>${esc(texte(cfg.description))}</p>`);
  p.push("<ul>" + items.map((x) => `<li><a href="${esc(x.lien)}">${esc(x.nom)}</a>${x.duree ? " — " + esc(x.duree) : ""}${x.mention ? " — " + esc(x.mention) : ""}${x.intro ? "<br>" + esc(x.intro) : ""}</li>`).join("") + "</ul>");
  p.push(`<p><a href="/contact">Demander un devis</a> · <a href="/">Voyages21, agence de voyages à Marrakech</a></p>`);
  return { donnees, html: p.join("\n") };
}

// Pages destinations écrites à la main (texte déjà lisible) : seulement la description de
// la page pour les machines, tirée de son propre <title> et de sa description.
function blocsPageEcrite(url, html) {
  const titre = texte((html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1]);
  const desc = texte((html.match(/<meta\s+name=["']description["']\s+content=["']([^"']*)/i) || [])[1]);
  const donnees = { "@context": "https://schema.org", "@type": "WebPage", name: titre, url, provider: fournisseur };
  if (desc) donnees.description = desc;
  return { donnees, html: null };
}

function poser(html, { donnees, html: corps }) {
  const json = JSON.stringify(donnees, null, 1).replace(/</g, "\\u003c");
  const bd = `<!-- LISIBLE-DONNEES:debut -->\n<script type="application/ld+json">\n${json}\n</script>\n<!-- LISIBLE-DONNEES:fin -->`;
  let h = html.replace(/\n?<!-- LISIBLE-DONNEES:debut -->[\s\S]*?<!-- LISIBLE-DONNEES:fin -->/, "");
  h = h.replace(/\n?<!-- LISIBLE-TEXTE:debut -->[\s\S]*?<!-- LISIBLE-TEXTE:fin -->/, "");
  h = h.replace(/<\/head>/i, bd + "\n</head>");
  if (corps) {
    const bt = `<!-- LISIBLE-TEXTE:debut -->\n<noscript>\n${corps}\n</noscript>\n<!-- LISIBLE-TEXTE:fin -->`;
    h = h.replace(/(<body[^>]*>)/i, "$1\n" + bt);
  }
  return h;
}

const PAGES_ECRITES = ["omra.html"];
const pages = [];
for (const f of fs.readdirSync(DOSSIER).filter((f) => f.endsWith(".html"))) {
  const chemin = path.join(DOSSIER, f);
  const html = fs.readFileSync(chemin, "utf8");
  const slug = (html.match(/data-voyage="([^"]+)"/) || [])[1];
  // Page écrite à la main et donnée à Google (omra.html) : seulement la description.
  if (!slug && PAGES_ECRITES.includes(f)) { pages.push([chemin, poser(html, blocsPageEcrite(`${SITE}/voyages/${f}`, html))]); continue; }
  if (!slug || !VOYAGES[slug]) continue;
  pages.push([chemin, poser(html, blocsFiche(slug))]);
}
const DEST = path.join(DOSSIER, "destinations");
for (const f of fs.readdirSync(DEST).filter((f) => f.endsWith(".html"))) {
  const chemin = path.join(DEST, f);
  const html = fs.readFileSync(chemin, "utf8");
  const nom = f.replace(/\.html$/, "");
  const cfg = cfgDestination(html);
  pages.push([chemin, poser(html, cfg ? blocsDestination(nom, cfg) : blocsPageEcrite(`${SITE}/voyages/destinations/${nom}.html`, html))]);
}

let aJour = 0, changees = 0;
for (const [chemin, nouveau] of pages) {
  if (fs.readFileSync(chemin, "utf8") === nouveau) { aJour++; continue; }
  changees++;
  if (verifier) console.log("pas à jour :", path.relative(RACINE, chemin));
  else fs.writeFileSync(chemin, nouveau);
}
console.log(`${pages.length} pages · ${verifier ? "à mettre à jour" : "écrites"} : ${changees} · déjà à jour : ${aJour}`);
if (verifier && changees) process.exit(1);
