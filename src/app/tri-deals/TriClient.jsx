'use client';

// Écran « Tri des deals » : connexion, liste par section, 6 choix + note par ligne
// (enregistrés aussitôt), PDF pour l'équipe groupé par choix (jsPDF, chargé à la demande).

import { useEffect, useMemo, useRef, useState } from 'react';
import s from './tri.module.css';

const SEC = [
  ['nonrep', 'Non répondus'], ['attente', 'En attente chez nous'], ['envoyes', 'Envoyés au client'],
  ['gagnes', 'Gagnés'], ['perdus', 'Perdus'], ['archives', 'Archivés au CRM'], ['mails', 'E-mails reçus, pas encore classés'],
];
const CH = [['archiver', 'Archiver'], ['b2b', 'B2B'], ['b2c', 'B2C'], ['jour', "À traiter aujourd'hui"], ['urgent', 'Urgent'], ['autre', 'Autre']];
const ORD = ['urgent', 'jour', 'b2b', 'b2c', 'autre', 'archiver'];
const LAB = Object.fromEntries(CH);
const SL = Object.fromEntries(SEC);
const fr = (d) => (d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '');
const API = '/api/tri-deals';

function charger(src) {
  return new Promise((ok, ko) => {
    if (document.querySelector(`script[src="${src}"]`)) return ok();
    const el = document.createElement('script');
    el.src = src; el.onload = () => ok(); el.onerror = () => ko(new Error(src));
    document.head.appendChild(el);
  });
}

// Couleurs du tableau des deals du CRM (v21-prospection, assets/deals-vue.js, Karim 23/12/2026) : le statut l'emporte
// sur la phase ; sans statut ni phase connus, pas de pastille (rien n'est deviné).
const COUL = { recu: '#4FC8DD', traitement: '#F4D03F', envoye: '#F7B48C', gagne: '#58B56E', reporte: '#5E615C' };
const PAR_STATUT = { 'Sans suite': 'reporte', 'Gagné': 'gagne', 'Accroché': 'traitement' };
const PAR_PHASE = { 'Reçu': 'recu', 'Précisions': 'traitement', 'Traitement': 'traitement', 'Validation Karim': 'traitement', 'Chez le client': 'envoye', 'Conclu': 'gagne' };
const couleurCRM = (o) => PAR_STATUT[(o.u || '').trim()] || PAR_PHASE[(o.p || '').trim()] || '';

export default function TriClient() {
  const [etat, setEtat] = useState('chargement'); // chargement | login | pret | erreur
  const [err, setErr] = useState('');
  const [mdp, setMdp] = useState('');
  const [lignes, setLignes] = useState([]);
  const [choix, setChoix] = useState({});
  const [fs, setFs] = useState('');
  const [fc, setFc] = useState('');
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const file = useRef(Promise.resolve());
  const tim = useRef({});

  async function lire() {
    setEtat('chargement');
    const r = await fetch(API, { cache: 'no-store' });
    if (r.status === 401) return setEtat('login');
    const j = await r.json().catch(() => ({}));
    if (!j.ok) { setErr(j.error || 'Erreur'); return setEtat('erreur'); }
    setLignes(j.lignes); setChoix(j.choix || {}); setEtat('pret');
  }
  useEffect(() => { lire(); }, []);

  async function connexion(e) {
    e.preventDefault(); setErr('');
    const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: mdp }) });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) return setErr(j.error || 'Connexion refusée');
    setMdp(''); lire();
  }

  // Une seule écriture à la fois : chaque enregistrement attend le précédent.
  function enregistrer(id, v) {
    file.current = file.current.then(async () => {
      try {
        const r = await fetch(API, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, c: v.c || '', n: v.n || '', ...(Number.isInteger(v.o) ? { o: v.o } : {}) }) });
        if (r.status === 401) { setEtat('login'); return; }
        const j = await r.json().catch(() => ({}));
        setMsg(j.ok ? 'Enregistré.' : 'Pas enregistré : ' + (j.error || 'erreur'));
      } catch { setMsg('Pas enregistré : pas de connexion.'); }
    });
  }

  // Ordre de priorité de « À traiter aujourd'hui » : rang o croissant, sans rang à la fin.
  const rang = (o) => (Number.isInteger(choix[o.i]?.o) ? choix[o.i].o : 1e9);
  const parPriorite = (g) => g.map((o, k) => [o, k]).sort((a, b) => rang(a[0]) - rang(b[0]) || a[1] - b[1]).map((x) => x[0]);

  // Monte (-1) ou descend (+1) une ligne : on renumérote toute la section et on
  // n'enregistre que les lignes dont le rang change.
  function deplacer(liste, idx, sens) {
    const j = idx + sens;
    if (j < 0 || j >= liste.length) return;
    const ordre = liste.slice();
    [ordre[idx], ordre[j]] = [ordre[j], ordre[idx]];
    const nouv = { ...choix };
    ordre.forEach((o, k) => {
      if (nouv[o.i]?.o !== k) { nouv[o.i] = { ...(nouv[o.i] || {}), o: k }; enregistrer(o.i, nouv[o.i]); }
    });
    setChoix(nouv);
  }

  function choisir(id, c) {
    const v = { ...(choix[id] || {}) };
    v.c = v.c === c ? '' : c;
    if (v.c !== 'jour') delete v.o;
    setChoix({ ...choix, [id]: v });
    enregistrer(id, v);
  }

  function noter(id, n) {
    const v = { ...(choix[id] || {}), n };
    setChoix((x) => ({ ...x, [id]: v }));
    clearTimeout(tim.current[id]);
    tim.current[id] = setTimeout(() => enregistrer(id, v), 800);
  }

  const compte = useMemo(() => {
    const c = Object.fromEntries(CH.map(([k]) => [k, 0])); let n = 0;
    lignes.forEach((o) => { const v = choix[o.i]?.c; if (v) { c[v]++; n++; } });
    return { c, n };
  }, [lignes, choix]);

  async function pdf() {
    const g0 = ORD.map((c) => { const g = lignes.filter((o) => choix[o.i]?.c === c); return [c, c === 'jour' ? parPriorite(g) : g]; }).filter(([, g]) => g.length);
    if (!g0.length) return setMsg("Aucun choix pour l'instant : rien à mettre dans le PDF.");
    try {
      await charger('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
      await charger('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js');
    } catch { return setMsg("Le module PDF n'a pas chargé."); }
    const lat = (t) => String(t || '').replace(/[\u2018\u2019]/g, "'").replace(/[^\x20-\xFF\u20AC\u2013\u2014]/g, '');
    const doc = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const d = new Date();
    const today = String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
    doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(0, 70, 60);
    doc.text('Tri des deals — consignes du ' + today, 12, 14);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(90);
    doc.text('Choix et notes de Karim. Document interne.', 12, 20);
    let y = 26, tot = 0;
    for (const [c, g] of g0) {
      tot += g.length;
      if (y > 180) { doc.addPage(); y = 14; }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
      if (c === 'urgent') doc.setTextColor(200, 60, 40); else doc.setTextColor(0, 70, 60);
      doc.text(lat(LAB[c]) + ' — ' + g.length, 12, y + 4);
      doc.autoTable({
        startY: y + 7, margin: { left: 12, right: 12 },
        styles: { fontSize: 8.5, cellPadding: 1.8, valign: 'top' },
        headStyles: { fillColor: [0, 70, 60] }, alternateRowStyles: { fillColor: [245, 248, 247] },
        columnStyles: { 0: { cellWidth: 85 }, 1: { cellWidth: 22 }, 2: { cellWidth: 26 }, 4: { cellWidth: 20 } },
        head: [['Deal', 'Arrivée', 'Étape', 'Note de Karim', 'Lien']],
        body: g.map((o) => [lat(o.t), o.a ? fr(o.a) : '—', lat(o.p || SL[o.s]), lat(choix[o.i]?.n), 'Fiche CRM']),
        didParseCell: (h) => { if (h.section === 'body' && h.column.index === 4) h.cell.styles.textColor = [17, 85, 204]; },
        didDrawCell: (h) => {
          if (h.section === 'body' && h.column.index === 4) {
            doc.link(h.cell.x, h.cell.y, h.cell.width, h.cell.height, { url: 'https://crm.moroccovoyages21.com/#deal=' + encodeURIComponent(g[h.row.index].i) });
          }
        },
      });
      y = doc.lastAutoTable.finalY + 6;
    }
    doc.save('Tri-des-deals-' + today.split('/').reverse().join('-') + '.pdf');
    setMsg('PDF téléchargé : ' + tot + ' lignes.');
  }

  if (etat === 'chargement') return <div className={s.page}><p className={s.centre}>Chargement…</p></div>;
  if (etat === 'erreur') return <div className={s.page}><p className={s.centre}>{err} <button className={s.go} onClick={lire}>Réessayer</button></p></div>;
  if (etat === 'login') {
    return (
      <div className={s.page}>
        <form className={s.login} onSubmit={connexion}>
          <h1>Tri des deals</h1>
          <label htmlFor="mdp">Mot de passe</label>
          <input id="mdp" type="password" value={mdp} onChange={(e) => setMdp(e.target.value)} autoComplete="current-password" />
          <button className={s.go} type="submit">Entrer</button>
          {err && <p className={s.err}>{err}</p>}
        </form>
      </div>
    );
  }

  const ql = q.trim().toLowerCase();
  return (
    <div className={s.page}>
      <header className={s.head}><div className={s.w}>
        <h1>Tri des deals</h1>
        <p>Pour chaque deal ou demande reçue : un choix, et ta note si besoin. Tout s'enregistre au fur et à mesure. Le bouton orange fait le PDF pour l'équipe, groupé par choix.</p>
        <div className={s.cnt}>
          <span><b>{compte.n}</b> / {lignes.length} triés</span>
          {CH.map(([k, l]) => <span key={k}>{l} : <b>{compte.c[k]}</b></span>)}
        </div>
      </div></header>
      <div className={s.bar}><div className={s.w}>
        <select value={fs} onChange={(e) => setFs(e.target.value)} aria-label="Section">
          <option value="">Toutes les sections</option>
          {SEC.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select value={fc} onChange={(e) => setFc(e.target.value)} aria-label="Choix">
          <option value="">Tous</option><option value="-">Sans choix</option>
          {CH.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un nom" aria-label="Chercher" />
        <button className={s.go} onClick={pdf}>Télécharger le PDF équipe</button>
        <div className={s.msg}>{msg}</div>
      </div></div>
      <div className={s.w + ' ' + s.list}>
        {[['jour-tete', "À traiter aujourd'hui"], ...SEC].map(([k, l]) => {
          // Les lignes cochées « À traiter aujourd'hui » sont regroupées tout en haut,
          // pour que l'équipe les voie d'abord ; décochées, elles retournent dans leur section.
          const tete = k === 'jour-tete';
          if (fs && fs !== k && !tete) return null;
          const g0 = lignes.filter((o) => (tete ? choix[o.i]?.c === 'jour' && (!fs || o.s === fs) : o.s === k && choix[o.i]?.c !== 'jour') &&
            (!ql || o.t.toLowerCase().includes(ql)) &&
            (!fc || (fc === '-' ? !choix[o.i]?.c : choix[o.i]?.c === fc)));
          const g = tete ? parPriorite(g0) : g0;
          if (!g.length) return null;
          return (
            <section key={k} className={tete ? s.jour : ''}>
              <h2>{l} — {g.length}</h2>
              {g.map((o, idx) => {
                const v = choix[o.i] || {};
                return (
                  <div key={o.i} className={s.row + (v.c ? ' ' + s.on : '') + (v.c === 'urgent' ? ' ' + s.urg : '')}>
                    <div className={s.top}>
                      {tete && (
                        <span className={s.prio}>
                          <b>{idx + 1}</b>
                          <button type="button" aria-label="Monter" disabled={idx === 0} onClick={() => deplacer(g, idx, -1)}>↑</button>
                          <button type="button" aria-label="Descendre" disabled={idx === g.length - 1} onClick={() => deplacer(g, idx, 1)}>↓</button>
                        </span>
                      )}
                      {o.d
                        ? <a className={s.dv} href={'https://devis.voyages21.com/#devis=' + encodeURIComponent(o.d)} target="_blank" rel="noreferrer">Devis</a>
                        : <span className={s.dv + ' ' + s.dvNon} title="Ce deal n'a pas encore de devis dans l'appli devis">Pas encore de devis</span>}
                      <span className={s.t}>{o.t}</span>
                      <span className={s.m}>
                        {(() => { const k = couleurCRM(o), u = (o.u || '').trim(), ph = (o.p || '').trim(); return k ? <span className={s.crm} style={{ background: COUL[k], color: k === 'reporte' ? '#fff' : '#1d211e' }}>{PAR_STATUT[u] ? u : ph}</span> : null; })()}
                        Arrivée : {o.a ? fr(o.a) : 'non remplie'} · Reçu : {o.r ? fr(o.r) : '—'}{!couleurCRM(o) && o.p ? ' · ' + o.p : ''} · <a href={'https://crm.moroccovoyages21.com/#deal=' + encodeURIComponent(o.i)} target="_blank" rel="noreferrer">Fiche CRM</a>
                      </span>
                    </div>
                    <div className={s.it}>Itinéraire : {o.it || (!o.d ? 'pas encore de devis' : o.it === null ? 'devis non lu (réessayer plus tard)' : 'pas encore de jours dans le devis')}</div>
                    {o.tr && o.tr.length > 0 && (
                      <div className={s.tr}>Demandes transport envoyées par e-mail ({o.tr.length}) : {o.tr.map((x) => x.n + (x.dt ? ' (' + fr(x.dt) + ')' : '')).join(' · ')}</div>
                    )}
                    {o.x && <details className={s.dx}><summary>Demande du client</summary><p>{o.x}</p></details>}
                    <div className={s.ch}>
                      {CH.map(([c, lc]) => (
                        <button key={c} type="button" className={c === 'urgent' ? s.u : ''} aria-pressed={v.c === c} onClick={() => choisir(o.i, c)}>{lc}</button>
                      ))}
                    </div>
                    <textarea rows={1} value={v.n || ''} onChange={(e) => noter(o.i, e.target.value)} placeholder="Ma note pour l'équipe" aria-label="Note" />
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
    </div>
  );
}
