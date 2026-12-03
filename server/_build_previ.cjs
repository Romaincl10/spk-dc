const fs = require('fs');
const dir = 'data/';
const load = f => JSON.parse(fs.readFileSync(dir + f, 'utf8'));

const invoices = load('_invoices_full.json');             // toutes les factures (émises + prévues)
const allProp = load('_live_proposals.json').data;        // all proposals
const projects = load('_live_projects.json').data;        // projects
const am = load('_am_map.json');                          // project_id -> Achats Médias €
const propMargin = load('_prop_margin_map.json');         // proposal_id -> { sell, cost, media }

// --- FY 2026/2027 : 01/07/2026 -> 30/06/2027
const FY_START = new Date('2026-07-01');
const FY_END = new Date('2027-06-30');
const MONTHS = [];
for (let i = 0; i < 12; i++) {
  const d = new Date(2026, 6 + i, 1); // juillet 2026 = mois index 6
  MONTHS.push({ y: d.getFullYear(), m: d.getMonth(), label: d.toLocaleString('fr-FR', { month: 'short', year: '2-digit' }) });
}
function monthIndex(date) {
  if (!date || isNaN(date)) return -1;
  if (date < FY_START || date > FY_END) return -1;
  return (date.getFullYear() - 2026) * 12 + date.getMonth() - 6;
}
function parseDMY(s) {
  if (!s || typeof s !== 'string') return null;
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
}
function parseYMD(s) {
  if (!s || s === '0000-00-00' || typeof s !== 'string') return null;
  const d = new Date(s);
  return isNaN(d) ? null : d;
}

// --- Référentiels
const projById = {};
projects.forEach(p => { projById[String(p.id)] = p; });

const RECIP = ['SPORTPACK', 'SPK MEDIAS', 'SPK ACTIVATE', 'SPK STUDIO', 'SPK GROUP'];
function isRecip(name) {
  const n = (name || '').toUpperCase().trim();
  return RECIP.some(r => n === r || n.startsWith(r));
}
function isInternal(proj) {
  if (!proj) return false;
  const t = (proj.title || '').toUpperCase();
  const tl = (proj.type_label || '').toLowerCase();
  return t.startsWith('INTERNE') || tl.includes('interne') || proj.is_internal == 1;
}
// projets/devis exclus manuellement du reporting
const EXCLUDE_PROJECTS = [
  'SPK0388',
  'SPK0425', // PUMA Hyrox WC 26 - Creators : saisie Furious incohérente (CA 1 € / MB -76 k€)
  'SPK0424', // PUMA Project Podium Hyrox : achat 23 k€ saisi, vente pas encore chiffrée (CA 1 € / MB -23 k€) — à retirer quand le CA sera posé
  'MED0052', // Affiliation B4B 2526 : retiré du reporting (demande Romain)
];
// Paid media pass-through : CA net retraité = marge brute (achats médias = pass-through).
// S'applique aux SIGNÉS (onglet1), DEVIS (onglet2) et à la section semaine.
const PAID_MEDIA_CA_EQ_MB = [
  'SPK0321', // LE MANS / Amplification instagram @fiawec
  'SPK0101', // LE MANS / Paid Media - Ticketing (toutes variantes)
  'SPK0372', // CNOSF / Accompagnement OP France Olympique (paid)
  'SPK0532', // LE MANS / Paid Media - Ticketing 2027 (paid, achat média pass-through)
];
// Achat média saisi À LA MAIN (devis sans ligne média dans Furious -> pass-through non capté).
// code projet -> montant achat média € à retirer du CA (le reste = honoraires SPK, traité CA=MB).
const ACHAT_MEDIA_MANUAL = { 'SPK0532': 100000 }; // Paid Media Ticketing 2027 : 100 k€ d'achat média
const achatMediaManuelOf = title => {
  for (const [code, v] of Object.entries(ACHAT_MEDIA_MANUAL)) if ((title || '').toUpperCase().includes(code)) return v;
  return null;
};
// Correction manuelle de la proba d'un devis (code projet -> proba %). Suivi continu.
const PROBA_OVERRIDE = { 'SPK0545': 50 }; // Saucony Plan 2027 x IFR : proba forcée à 50%
const probaOverrideOf = title => {
  for (const [code, v] of Object.entries(PROBA_OVERRIDE)) if ((title || '').toUpperCase().includes(code)) return v;
  return null;
};
// Devis en attente de validation (écran Furious) à injecter dans "projets créés cette semaine" (demande Romain 26/11).
// Ils restent dans le pipe à leur proba Furious ; ils sont EN PLUS comptés comme créés la semaine du reporting.
const PROMOTE_TO_WEEKLY = ['SPK0633', 'SEEDING BOXS JULES', 'SPK0554', 'SPK0532'];
const isPromotedWeekly = title => { const c = (title || '').toUpperCase(); return PROMOTE_TO_WEEKLY.some(x => c.includes(x));
};
const isPaidMedia = title => PAID_MEDIA_CA_EQ_MB.some(c => (title || '').toUpperCase().includes(c));
// Correction manuelle de la MB% (bug de marge côté Furious). code projet -> taux de MB.
const MB_OVERRIDE = { 'SPK0156': 0.35, 'SPK0471': 0.5286 }; // ITS UTMB 26 : marge Furious erronée (~9%), forcée à 35% ; SPK0471 OP CO adidas x Decathlon : MB réelle 52,86%
const mbOverrideOf = title => {
  for (const [code, rate] of Object.entries(MB_OVERRIDE)) if ((title || '').toUpperCase().includes(code)) return rate;
  return null;
};
// Correction manuelle de la MB en montant fixe (€). code projet -> MB € forcée (signés + semaine).
const MB_OVERRIDE_EUR = {
  'SPK0430_': 19000, // ITS x HOKA Clifton Tour 2026 : MB forcée à 19 k€ (pas les variantes SPK0430.2)
  'SPK0461_': 20851, // AH27 Sell In Summit Marseille : MB forcée à 20 851 €
};
const mbEurOf = title => {
  for (const [code, v] of Object.entries(MB_OVERRIDE_EUR)) if ((title || '').toUpperCase().includes(code)) return v;
  return null;
};
// Devis à retirer du pipe (projet déjà validé -> ne doit plus compter en devis). code projet.
const DEVIS_EXCLUDE_FROM_PIPE = ['SPK0430', 'SPK0434'];
const isDevisExcluded = title => { const c = (title || '').toUpperCase(); return DEVIS_EXCLUDE_FROM_PIPE.some(x => c.includes(x)); };
const isExcl = t => EXCLUDE_PROJECTS.some(c => (t || '').toUpperCase().includes(c));
// facteur retraitement Achats Médias : caNet / caBrut par projet
function amFactor(projectId) {
  const proj = projById[String(projectId)];
  if (!proj) return 1;
  const brut = Number(proj.total_amount) || 0;
  const amEur = Number(am[String(projectId)]) || 0;
  if (brut <= 0) return 1;
  return Math.max(0, (brut - amEur)) / brut;
}

// --- Marge brute : MB% par client (historique projets, méthode v4) + global en repli
function projCaNet(p) {
  const brut = Number(p.total_amount) || 0;
  const amEur = Number(am[String(p.id)]) || 0;
  return Math.max(0, brut - amEur);
}
const mbByClient = {};                 // companyKey -> { margin, caNet }
const mbGlobal = { margin: 0, caNet: 0 };
projects.forEach(p => {
  const t = (p.title || '').toUpperCase();
  if (t.startsWith('SPK0101')) return;
  if (isInternal(p) || t.startsWith('INTERNE')) return;
  if (isRecip(p.company_name)) return;
  const caNet = projCaNet(p);
  if (caNet <= 0) return;
  const margin = Number(p.margin) || 0;
  const key = (p.company_name || '—').toUpperCase().trim();
  if (!mbByClient[key]) mbByClient[key] = { margin: 0, caNet: 0 };
  mbByClient[key].margin += margin; mbByClient[key].caNet += caNet;
  mbGlobal.margin += margin; mbGlobal.caNet += caNet;
});
const GLOBAL_MB = mbGlobal.caNet > 0 ? mbGlobal.margin / mbGlobal.caNet : 0.54;
function clientMB(company) {
  const e = mbByClient[(company || '—').toUpperCase().trim()];
  if (e && e.caNet > 0) return { pct: e.margin / e.caNet, src: 'client' };
  return { pct: GLOBAL_MB, src: 'global' };
}
// Marge brute d'un devis = ventes − achats externes, SANS coût humain (décision Romain).
// = (CA devis − Σ achats rate-card) / CA. Repli sur le MB% historique client si pas de lignes chiffrées.
function devisMB(proposalId, company, ca) {
  const e = propMargin[String(proposalId)];
  if (e && e.sell > 0 && ca > 0) return { pct: Math.max(0, (ca - e.cost) / ca), src: 'devis' };
  return clientMB(company);
}

const perim = { recip: 0, spk0101: 0, internal: 0, nbFactures: 0, amRetr: 0 };

// date effective d'une facture : invoice_date si saisie, sinon issue_date (factures prévues statut 0)
function effDate(inv) {
  const d1 = parseYMD(inv.invoice_date);
  if (d1) return d1;
  return parseYMD(inv.issue_date);
}

// =================== ONGLET 1 — PROJETS SIGNÉS ===================
// Source : factures Furious (émises + prévues statut 0), placées au mois de leur date prévue.
const o1 = new Map(); // key -> {company, project, months[12], total}
const amApplied = new Set();
// Factures annulées : la prod saisit souvent un AVOIR miroir (négatif, cancel=0) EN PLUS de l'annulation.
// On neutralise ces avoirs orphelins (sinon ils plombent le CA : ex. SPK0085 -851k, SPK0227 -140k).
// Neutralisation des avoirs miroirs : UNIQUEMENT quand ils reflètent une facture annulée datée
// DANS LE MÊME EXERCICE 26/27 (refacturation interne, ex. SPK0085). Un avoir qui reverse une
// facture de l'exercice PRÉCÉDENT (25/26) doit, lui, compter : le CA d'origine est déjà dans les
// comptes 25/26, donc l'avoir réduit bien le 26/27 (évite le double compte à cheval). Décision Romain.
// Clé = valeur ABSOLUE arrondie (Math.round est asymétrique sur les négatifs : round(-7633.5)=-7633
// mais round(7633.5)=7634 -> le matching cassait sur les montants en demi-euro).
const cancelledAmts = {}; // project_id -> { |montant| arrondi : nombre } (annulées DANS l'exo seulement)
invoices.forEach(inv => {
  if (inv.is_cancelled != 1) return;
  if (monthIndex(effDate(inv)) < 0) return; // annulée hors exercice 26/27 -> ne neutralise pas
  const pid = String(inv.project_id); const a = Math.round(Math.abs(Number(inv.amount_ht) || 0));
  (cancelledAmts[pid] = cancelledAmts[pid] || {})[a] = (cancelledAmts[pid][a] || 0) + 1;
});
const perimAvoir = { n: 0 };
invoices.forEach(inv => {
  if (inv.is_cancelled == 1) return;
  // avoir miroir d'une facture annulée du même projet -> neutralisé (consomme un match)
  const raw = Number(inv.amount_ht) || 0;
  if (raw < 0) {
    const pid = String(inv.project_id); const c = cancelledAmts[pid]; const k = Math.round(Math.abs(raw));
    if (c && c[k] > 0) { c[k]--; perimAvoir.n++; return; }
  }
  const idx = monthIndex(effDate(inv));
  if (idx < 0) return; // hors exo 26/27
  const company = inv.company_name || '—';
  const title = inv.project_name || inv.project_id || '—';
  if (isRecip(company)) { perim.recip++; return; }
  if ((title || '').toUpperCase().startsWith('SPK0101')) { perim.spk0101++; return; }
  if (isExcl(title)) return;
  const proj = projById[String(inv.project_id)];
  if (isInternal(proj) || (title || '').toUpperCase().startsWith('INTERNE')) { perim.internal++; return; }
  const factor = amFactor(inv.project_id);
  const amt = (Number(inv.amount_ht) || 0) * factor;
  // marge brute facture = montant facturé × (margin projet / CA brut projet) — l'Achats Médias s'annule
  const brutP = Number(proj?.total_amount) || 0;
  const mbRate = brutP > 0 ? (Number(proj?.margin) || 0) / brutP : 0;
  // paid media : CA net = MB ; sinon MB = montant × taux ; override manuel si bug Furious
  const ovr = mbOverrideOf(title);
  const amtMB = isPaidMedia(title) ? amt : (ovr != null ? amt * ovr : (Number(inv.amount_ht) || 0) * mbRate);
  if (amt === 0 && amtMB === 0) return;
  const key = title + '||' + company;
  if (!o1.has(key)) o1.set(key, { company, project: title, nbInv: 0, months: Array(12).fill(0), total: 0, monthsMB: Array(12).fill(0), totalMB: 0 });
  const row = o1.get(key);
  row.months[idx] += amt; row.total += amt;
  row.monthsMB[idx] += amtMB; row.totalMB += amtMB;
  row.nbInv++;
  perim.nbFactures++;
  if (factor < 1) amApplied.add(String(inv.project_id));
});
perim.amRetr = amApplied.size;

// =================== ONGLET 2 — DEVIS EN COURS ===================
const EN_COURS = ['En attente Réponse client', 'Brief en attente', 'Reco En cours', 'Proactif'];
const fmtDate = d => d ? ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear() : '';
const o2 = new Map();
allProp.filter(p => EN_COURS.includes(p.pipe_name)).forEach(p => {
  const company = p.company_name || '—';
  if (isRecip(company)) { perim.recip++; return; }
  if (isExcl(p.title)) return;
  if (isDevisExcluded(p.title)) return; // projet validé -> devis retiré du pipe
  const _po = probaOverrideOf(p.title);
  const probaPct = _po != null ? _po : (Number(p.probability) || 0);
  if (probaPct <= 0) return;
  const factor = p.project_id ? amFactor(p.project_id) : 1;
  const _amMan = achatMediaManuelOf(p.title); // achat média saisi à la main -> retiré du CA (pass-through)
  const ca = Math.max(0, (Number(p.discounted_amount) || Number(p.amount) || 0) * factor - (_amMan || 0));
  const caPond = ca * probaPct / 100;
  if (caPond <= 0) return;
  const start = parseYMD(p.projet_start);
  const stop = parseYMD(p.projet_stop);
  if (!start || !stop) return;                         // pas de dates -> non répartissable
  if (stop < FY_START) return;                         // devis entièrement passé -> hors exercice
  // règle : devis comptabilisé sur le MOIS DE LA DATE DE FIN du projet.
  // Date de fin au-delà du 30/06/27 = erreur de saisie (pas de prod si loin) : on rattache
  // au mois de DÉBUT s'il tombe dans l'exercice, sinon au dernier mois (juin 27).
  let iStop = monthIndex(stop);
  if (iStop < 0) { const iStart = monthIndex(start); iStop = iStart >= 0 ? iStart : 11; }
  const months = Array(12).fill(0);
  let total = 0;
  if (iStop >= 0) { months[iStop] += caPond; total += caPond; }
  if (total <= 0) return;
  // marge brute pondérée : MB% RÉELLE du devis (lignes Furious vente-achat), repli client/global
  // paid avec achat média retiré à la main : le CA net = honoraires = marge (CA=MB)
  const mb = _amMan ? { pct: 1, src: 'paid (achat média manuel)' } : devisMB(p.id, company, ca);
  const monthsMB = months.map(v => v * mb.pct);
  const caPondMB = caPond * mb.pct;
  const key = (p.title || p.id) + '||' + company + '||' + p.id;
  o2.set(key, {
    company, project: p.title || String(p.id),
    statut: p.pipe_name, ca, proba: probaPct, caPond,
    start: fmtDate(start), stop: fmtDate(stop),
    months, total,
    mbPct: mb.pct * 100, mbSource: mb.src, caPondMB,
    monthsMB, totalMB: total * mb.pct,
  });
});

// Retraitement paid media pass-through (devis) : CA net retraité = marge brute.
[...o2.values()].forEach(r => {
  if (!isPaidMedia(r.project)) return;
  r.months = r.monthsMB.slice();
  r.total = r.totalMB;
  r.caPond = r.caPondMB;
  r.ca = r.proba > 0 ? r.caPondMB / (r.proba / 100) : r.caPondMB;
  r.mbPct = 100;
  r.mbSource = 'paid-media (CA=MB)';
});

// Override MB manuel (bug marge Furious) — devis
[...o2.values()].forEach(r => {
  const ovr = mbOverrideOf(r.project);
  if (ovr == null) return;
  r.mbPct = ovr * 100;
  r.caPondMB = r.caPond * ovr;
  r.monthsMB = r.months.map(v => v * ovr);
  r.totalMB = r.total * ovr;
  r.mbSource = 'override (bug Furious)';
});

// Règle Romain (26/11) : une MB à 100% sur un devis = ligne d'achat non saisie (erreur) -> ramenée
// à 48% (MB moyenne). Exempté : paid media (CA=MB légitime) et overrides manuels (bug Furious déjà traité).
const MB_FLOOR_100 = 0.48;
[...o2.values()].forEach(r => {
  if (/paid|override/i.test(r.mbSource || '')) return;
  if (r.mbPct < 99.9) return;
  r.mbPct = MB_FLOOR_100 * 100;
  r.caPondMB = r.caPond * MB_FLOOR_100;
  r.monthsMB = r.months.map(v => v * MB_FLOOR_100);
  r.totalMB = r.total * MB_FLOOR_100;
  r.mbSource = 'plafond 100%->48% (saisie achat manquante)';
});

// Override MB en montant fixe (€) — signés (répartition mensuelle rescalée au prorata)
[...o1.values()].forEach(r => {
  const v = mbEurOf(r.project);
  if (v == null) return;
  const k = r.totalMB ? v / r.totalMB : 0;
  r.monthsMB = r.totalMB ? r.monthsMB.map(x => x * k) : r.months.map(() => v / 12);
  r.totalMB = v;
});

// Dédoublonnage automatique : quand un même code projet a plusieurs devis en cours,
// on ne garde que le devis à PLUS FAIBLE PROBA (choix prudent ; variantes obsolètes écartées).
// Départage à proba égale : on garde le plus faible CA pondéré.
const codeOf = p => { const m = (p || '').match(/((?:SPK|MED|DC)\d{3,4})/i); return m ? m[1].toUpperCase() : null; };
const dupByCode = new Map();
[...o2.entries()].forEach(([key, r]) => {
  const c = codeOf(r.project); if (!c) return;
  if (!dupByCode.has(c)) dupByCode.set(c, []);
  dupByCode.get(c).push([key, r]);
});
dupByCode.forEach(grp => {
  if (grp.length < 2) return;
  grp.sort((a, b) => (a[1].proba - b[1].proba) || (a[1].caPond - b[1].caPond));
  grp.slice(1).forEach(([key]) => o2.delete(key)); // garde le 1er = plus faible proba
});

// Décodage des entités HTML (Furious renvoie &#039; &amp; &eacute; etc. dans les libellés)
const decodeHtml = s => typeof s !== 'string' ? s : s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&apos;/g, "'").replace(/&quot;/g, '"')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&'); // &amp; en dernier
// Regroupement de clients (variantes d'un même nom)
const COMPANY_ALIAS = { 'INTERSPORT': 'INTERSPORT FRANCE' };
const aliasCompany = c => COMPANY_ALIAS[(c || '').trim()] || c;
const clean = r => ({ ...r, company: aliasCompany(decodeHtml(r.company)), project: decodeHtml(r.project), statut: decodeHtml(r.statut) });

// ===== Données hebdo (pour intégration au weekly reporting) =====
const pad = n => String(n).padStart(2, '0');
const ymd = dt => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
const now = new Date();
const dow = now.getDay() || 7;                       // lundi=1 … dimanche=7
// Fenêtre "semaine". Deux overrides possibles pour rattraper un weekly sauté :
//   PREVI_WEEK_START / PREVI_WEEK_END = 'AAAA-MM-JJ' -> fenêtre explicite (prioritaire)
//   PREVI_WEEKS_BACK = N             -> N semaines en arrière depuis la semaine en cours
// Sans override : semaine en cours (lundi → dimanche), comportement historique.
const WEEKS_BACK = Math.max(1, Number(process.env.PREVI_WEEKS_BACK) || 1);
const backDays = 7 * (WEEKS_BACK - 1);
const envStart = (process.env.PREVI_WEEK_START || '').trim();
const envEnd = (process.env.PREVI_WEEK_END || '').trim();
let weekStart, weekEnd;
if (envStart && envEnd) {
  weekStart = parseYMD(envStart);
  weekEnd = parseYMD(envEnd);
} else {
  weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (dow - 1) - backDays);
  weekEnd = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 6 + backDays);
}
const wkStart = ymd(weekStart), wkEnd = ymd(weekEnd), todayYMD = ymd(now);
// nb de semaines couvertes (sert à mettre les cibles hebdo à l'échelle de la fenêtre)
const WEEK_SPAN = Math.max(1, Math.round(((weekEnd - weekStart) / 86400000 + 1) / 7));
const createdThisWeek = s => { const dd = (s || '').slice(0, 10); return dd >= wkStart && dd <= wkEnd; };

// Média vs Agence : champ Furious "Média" (cf_mdia projets / cf_mdias devis) ou code MED/M0
const MED_PACKS = new Set(['footpack', 'runpack', 'velopack', 'basketpack', 'padelpack']);
const packOfCf = cf => { const v = (cf || '').toLowerCase().trim(); return MED_PACKS.has(v) ? v : null; };
const isMediaItem = (cf, title) => MED_PACKS.has((cf || '').toLowerCase().trim()) || /\bMED\d/i.test(title || '') || /\bM\d{3,4}_/i.test(title || '');

// Projets créés cette semaine
const projectsThisWeek = projects
  .filter(p => createdThisWeek(p.created_at) && !isRecip(p.company_name) && !isInternal(p) && !isExcl(p.title))
  .map(p => {
    let ca = Number(p.total_amount) || 0;
    const cost = Number(p.total_cost) || 0;
    let mb = p.margin != null && p.margin !== '' ? Number(p.margin) : ca - cost;
    // paid media pass-through (SPK0101/SPK0321…) : CA net = CA − achats médias, et CA = MB
    if (PAID_MEDIA_CA_EQ_MB.some(c => (p.title || '').toUpperCase().includes(c))) {
      ca = ca * amFactor(p.id);
      mb = ca;
    }
    // override MB manuel (bug marge Furious, ex. ITS UTMB)
    const ovrW = mbOverrideOf(p.title);
    if (ovrW != null) mb = ca * ovrW;
    // override MB en montant fixe (€) (ex. ITS x HOKA)
    const eurW = mbEurOf(p.title);
    if (eurW != null) mb = eurW;
    return {
      company: aliasCompany(decodeHtml(p.company_name || '—')),
      referent: decodeHtml(p.business_account || p.project_manager || '—'),
      project: decodeHtml(p.title || String(p.id)),
      ca, mb, mbPct: ca > 0 ? mb / ca * 100 : 0,
      media: isMediaItem(p.cf_mdia, p.title), pack: packOfCf(p.cf_mdia),
      created: (p.created_at || '').slice(0, 10),
    };
  });
// Ajouts manuels aux "projets créés cette semaine" : avenants signés dont le projet Furious
// est antérieur (non capté par created_at). Injectés seulement si la date de signature ∈ fenêtre.
const WEEKLY_MANUAL_PROJECTS = [
  { signedDate: '2026-08-13', company: 'PUMA FRANCE SAS', referent: 'Clément',
    project: 'SPK0160_Puma Player Manager (avenant signé)', ca: 59370, mb: 59370, media: false, pack: null },
];
WEEKLY_MANUAL_PROJECTS.forEach(m => {
  if (m.signedDate >= wkStart && m.signedDate <= wkEnd) {
    projectsThisWeek.push({ company: m.company, referent: m.referent, project: m.project,
      ca: m.ca, mb: m.mb, mbPct: m.ca > 0 ? m.mb / m.ca * 100 : 0, media: m.media, pack: m.pack, created: m.signedDate });
  }
});
// Devis "en attente de validation" (écran Furious) comptés comme projets créés la semaine de leur validation
// (demande Romain 26/11). CA/MB tirés du devis (SPK0532 retraité paid). Restent par ailleurs dans le pipe.
const PROMOTED_WEEKLY = [
  { id: '262980', signedDate: '2026-11-26' }, // SPK0633 NB-Vidéo Marseille Cassis
  { id: '262930', signedDate: '2026-11-26' }, // Seeding Boxs Jules
  { id: '262894', signedDate: '2026-11-26' }, // SPK0554 Film IA Lacoste x Australian Open 2027
  { id: '262871', signedDate: '2026-11-26' }, // SPK0532 Paid Media Ticketing 2027
];
const codeOfTitle = t => { const x = /((?:SPK|MED|DC)\d{3,4})/i.exec(t || ''); return x ? x[1].toUpperCase() : null; };
PROMOTED_WEEKLY.forEach(m => {
  if (!(m.signedDate >= wkStart && m.signedDate <= wkEnd)) return;
  const p = allProp.find(x => String(x.id) === m.id);
  if (!p) return;
  // anti-doublon : si le projet est déjà présent (créé nativement cette semaine), ne pas réinjecter
  const codeP = codeOfTitle(p.title);
  if (codeP && projectsThisWeek.some(x => codeOfTitle(x.project) === codeP)) return;
  const company = p.company_name || '—';
  const _amMan = achatMediaManuelOf(p.title);
  const factor = p.project_id ? amFactor(p.project_id) : 1;
  const ca = Math.max(0, (Number(p.discounted_amount) || Number(p.amount) || 0) * factor - (_amMan || 0));
  const mb = ca * (_amMan ? 1 : devisMB(p.id, company, ca).pct);
  projectsThisWeek.push({
    company: aliasCompany(decodeHtml(company)), referent: decodeHtml(p.assigned_to || '—'),
    project: decodeHtml(p.title || String(p.id)) + ' (validé)',
    ca, mb, mbPct: ca > 0 ? mb / ca * 100 : 0,
    media: isMediaItem(p.cf_mdias, p.title), pack: null, created: m.signedDate,
  });
});
projectsThisWeek.sort((a, b) => b.ca - a.ca);

// Devis créés cette semaine (avec MB% réelle pour CA/MB probable)
const proposalsThisWeek = allProp
  .filter(q => createdThisWeek(q.created_at) && !isRecip(q.company_name) && !isExcl(q.title) && !isDevisExcluded(q.title))
  .map(q => {
    const ca = Number(q.discounted_amount) || Number(q.amount) || 0;
    const proba = Number(q.probability) || 0;
    const mb = devisMB(q.id, q.company_name || '', ca);
    return {
      company: aliasCompany(decodeHtml(q.company_name || '—')),
      referent: decodeHtml((q.assigned_to || '—').trim().split(/\s+/)[0] || '—'), // premier référent seulement
      project: decodeHtml(q.title || String(q.id)),
      statut: decodeHtml(q.pipe_name || ''),
      ca, proba, mbPct: mb.pct * 100,
      caProb: ca * proba / 100,
      mbProb: ca * proba / 100 * mb.pct,
      media: isMediaItem(q.cf_mdias, q.title), pack: packOfCf(q.cf_mdias),
    };
  })
  .sort((a, b) => b.caProb - a.caProb);

// Pipe courant par statut (EN_COURS, tous horizons) — avec split Média / Agence
const pipeMap = {};
allProp.filter(p => EN_COURS.includes(p.pipe_name) && !isRecip(p.company_name) && !isExcl(p.title) && !isDevisExcluded(p.title)).forEach(p => {
  const stop = parseYMD(p.projet_stop);
  if (stop && stop < FY_START) return; // devis périmé (projet terminé avant l'exercice) -> hors pipe
  const ca = Math.max(0, (Number(p.discounted_amount) || Number(p.amount) || 0) - (achatMediaManuelOf(p.title) || 0));
  const _poP = probaOverrideOf(p.title);
  const proba = _poP != null ? _poP : (Number(p.probability) || 0);
  const caPond = ca * proba / 100;
  const media = isMediaItem(p.cf_mdias, p.title);
  const o = pipeMap[p.pipe_name] = pipeMap[p.pipe_name] || { statut: p.pipe_name, n: 0, ca: 0, caPond: 0, med: { n: 0, caPond: 0 }, ag: { n: 0, caPond: 0 } };
  o.n++; o.ca += ca; o.caPond += caPond;
  const seg = media ? o.med : o.ag; seg.n++; seg.caPond += caPond;
});
const pipeArr = Object.values(pipeMap).sort((a, b) => b.ca - a.ca);
const sumSeg = key => pipeArr.reduce((t, s) => ({ n: t.n + s[key].n, caPond: t.caPond + s[key].caPond }), { n: 0, caPond: 0 });
const pipeTotal = { n: pipeArr.reduce((a, s) => a + s.n, 0), ca: pipeArr.reduce((a, s) => a + s.ca, 0), caPond: pipeArr.reduce((a, s) => a + s.caPond, 0), med: sumSeg('med'), ag: sumSeg('ag') };

// Snapshot pipe : un fichier par jour (conservé). Comparaison ciblée "semaine dernière" (J-7) :
// on prend le snapshot le plus récent qui a au moins 6 jours ; sinon le plus ancien disponible.
const snapDir = dir + '_pipe_snapshots/';
if (!fs.existsSync(snapDir)) fs.mkdirSync(snapDir, { recursive: true });
const snaps = fs.readdirSync(snapDir).filter(f => /^pipe_\d{4}-\d{2}-\d{2}\.json$/.test(f)).map(f => f.slice(5, 15)).sort();
const target = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)); // J-6
const allPrior = snaps.filter(dt => dt < todayYMD);
// préférer les snapshots portant le découpage média/agence (pour comparer S-1 aussi par filtre)
const hasSplit = dt => { try { const j = JSON.parse(fs.readFileSync(snapDir + 'pipe_' + dt + '.json', 'utf8')); return !!(j.total && j.total.med); } catch (e) { return false; } };
const prior = allPrior.filter(hasSplit).length ? allPrior.filter(hasSplit) : allPrior;
const weekOld = prior.filter(dt => dt <= target);
// PREVI_PIPE_PREV='AAAA-MM-JJ' force la date de comparaison pipe (ex. reporting bi-hebdo vs dernier communiqué)
const envPrev = (process.env.PREVI_PIPE_PREV || '').trim();
const prevDate = (envPrev && snaps.includes(envPrev)) ? envPrev
  : (weekOld.length ? weekOld[weekOld.length - 1] : (prior.length ? prior[0] : null));
let pipePrev = null;
if (prevDate) {
  pipePrev = JSON.parse(fs.readFileSync(snapDir + 'pipe_' + prevDate + '.json', 'utf8'));
  const ageDays = Math.round((new Date(todayYMD) - new Date(prevDate)) / 86400000);
  pipePrev.ageDays = ageDays;
  pipePrev.weekly = ageDays >= 6;
}
fs.writeFileSync(snapDir + 'pipe_' + todayYMD + '.json', JSON.stringify({ date: todayYMD, byStatus: pipeArr, total: pipeTotal }, null, 1));

const weekly = {
  weekStart: wkStart, weekEnd: wkEnd,
  projectsThisWeek, proposalsThisWeek,
  pipe: { byStatus: pipeArr, total: pipeTotal },
  pipePrev,
};

// ===== Focus Médias : CA PRÉVI 26/27 par pack vs objectifs (cohérent avec le reste du rapport) =====
const MEDIA_OBJ = { footpack: 400000, runpack: 500000, basketpack: 40000, velopack: 110000, padelpack: 50000 };
const PACKS = Object.keys(MEDIA_OBJ);
const packOf = t => { const s = (t || '').toLowerCase(); return PACKS.find(p => s.includes(p)) || null; };
// Lignes média ajoutées à la main (exercice 26/27) — signées, MB = CA (accompagnement service, à ajuster)
const MEDIA_MANUAL = [
  { project: 'SPK0172_Accompagnement contrat Intersport 2026_Accompagnement Media_footpack (2/4)', company: 'INTERSPORT FRANCE', pack: 'footpack', ca: 31500 },
  { project: 'SPK0172_Accompagnement contrat Intersport 2026_Accompagnement Media_runpack (2/4)', company: 'INTERSPORT FRANCE', pack: 'runpack', ca: 12000 },
  { project: 'SPK0172_Accompagnement contrat Intersport 2026_Accompagnement footlab_runpack (2/4)', company: 'INTERSPORT FRANCE', pack: 'runpack', ca: 4200 },
  { project: 'SPK0172_Accompagnement contrat Intersport 2026_Accompagnement runlab_runpack (2/4)', company: 'INTERSPORT FRANCE', pack: 'runpack', ca: 4200 },
];
// Répartition manuelle d'un projet média sur plusieurs packs (quote-part CA & MB).
// clé = code projet (MED0206…), valeur = { pack: part } ; la somme des parts doit faire 1.
const MEDIA_SPLIT = {
  MED0206: { runpack: 0.5, velopack: 0.5 }, // JULBO VISION LAB — 50/50 run & vélo
};
// Reclassement manuel d'un projet média vers un pack (code projet -> pack).
const MEDIA_RECLASS = {
  MED0232: 'runpack', // Pack UTMB 2026 x MERRELL -> runpack (trail/running)
  MED0243: 'runpack', // PackUTMB2026 x X-Bionic
  MED0245: 'runpack', // WISE UTMB
  MED0246: 'runpack', // i-run x On Running
  MED0248: 'runpack', // Nutripure suivi athlète UTMB
  MED0257: 'footpack', // Amplification Maillot OGC Nice (champ Furious = "LANGUE DE BUT", média foot)
  MED0283: 'footpack', // Langue de But x OGC Nice (média foot)
  MED0291: 'runpack',  // alltricks x UA Hiver (Alltricks = running/trail)
  MED0282: 'padelpack', // PLAYERS 4PADEL Football Cup (tagué "Multimédia", event club 4Padel) - à confirmer
  MED0160: 'velopack', // VIDÉO ON TOP MONDOVELO x SPK 2026
};
// Affiliation : revenus (Awin, Kwanko, Effinity, Adsense, Partenize…) — ce ne sont PAS des packs.
// Retirés du Focus Médias / du "à classer" (restent comptés dans le CA global comme agence).
const isAffiliation = t => /affiliation/i.test(t || '');
// Table de secours code->pack : utilisée quand le champ Furious "Média" (cf_mdia/cf_mdias) est vide
// (le champ a été vidé côté Furious le 14/08/26). Auto-mise à jour à chaque build où le champ est rempli.
let MEDIA_FALLBACK = {};
try { MEDIA_FALLBACK = JSON.parse(fs.readFileSync(dir + '_media_pack_map.json', 'utf8')); } catch (e) { MEDIA_FALLBACK = {}; }
let mediaRows = [...o1.values()].map(r => ({ company: aliasCompany(decodeHtml(r.company)), project: decodeHtml(r.project), ca: r.total, mb: r.totalMB, type: 'Signé' }))
  .concat([...o2.values()].map(r => ({ company: aliasCompany(decodeHtml(r.company)), project: decodeHtml(r.project), ca: r.total, mb: r.totalMB, type: 'Devis' })));
MEDIA_MANUAL.forEach(m => mediaRows.push({ company: m.company, project: m.project, ca: m.ca, mb: m.ca, type: 'Signé (manuel)', manual: true, pack: m.pack }));
// éclatement des projets à cheval sur plusieurs packs
mediaRows = mediaRows.flatMap(r => {
  const code = (r.project || '').match(/\b((?:SPK|MED|DC|M)\d{3,4})/i);
  const split = code ? MEDIA_SPLIT[code[1].toUpperCase()] : null;
  if (!split) return [r];
  return Object.entries(split).map(([pack, share]) => ({
    ...r, pack, ca: r.ca * share, mb: r.mb * share,
    project: `${r.project} (${Math.round(share * 100)}% ${pack})`, split: true,
  }));
});
// Pack média = champ Furious "Média" : cf_mdia (projets) / cf_mdias (devis), via le code projet.
const PACK_SET = new Set(PACKS);
const normPack = v => { const s = (v || '').toLowerCase().trim(); return PACK_SET.has(s) ? s : null; };
const codeKey = t => { const m = (t || '').match(/\b((?:SPK|MED|DC|M)\d{3,4})/i); return m ? m[1].toUpperCase() : null; };
const cfByCode = {};
projects.forEach(p => { const c = codeKey(p.title), pk = normPack(p.cf_mdia); if (c && pk && !cfByCode[c]) cfByCode[c] = pk; });
allProp.forEach(p => { const c = codeKey(p.title), pk = normPack(p.cf_mdias); if (c && pk && !cfByCode[c]) cfByCode[c] = pk; });
// auto-persistance : si le champ Furious est de nouveau rempli, on rafraîchit la table de secours.
if (Object.keys(cfByCode).length) {
  try { fs.writeFileSync(dir + '_media_pack_map.json', JSON.stringify({ ...MEDIA_FALLBACK, ...cfByCode }, null, 1)); } catch (e) {}
}
const medCode = p => { const m = (p || '').match(/MED\d{3,4}/i); return m ? m[0].toUpperCase() : null; };
// La table de secours ne sert QUE si le champ Furious est globalement en panne (incident 14/08).
// Quand il fonctionne, on fait confiance à Furious : un projet détagué ne doit pas être ressuscité.
const cfWorking = Object.keys(cfByCode).length >= 20;
const packKey = r => r.pack || MEDIA_RECLASS[codeKey(r.project)] || cfByCode[codeKey(r.project)]
  || (cfWorking ? null : MEDIA_FALLBACK[codeKey(r.project)]) || packOf(r.project);
const isMedRow = r => (!!packKey(r) || !!medCode(r.project)) && !isAffiliation(r.project);
const lineOf = r => ({ project: r.project, company: r.company, type: r.type, ca: r.ca, mb: r.mb });
const media = {
  fyLabel: '2026/2027', objectifTotal: Object.values(MEDIA_OBJ).reduce((a, b) => a + b, 0),
  packs: PACKS.map(p => {
    const g = mediaRows.filter(r => packKey(r) === p).sort((a, b) => b.ca - a.ca);
    const sig = g.filter(r => r.type !== 'Devis'), dev = g.filter(r => r.type === 'Devis');
    const caSig = sig.reduce((s, r) => s + r.ca, 0), caDev = dev.reduce((s, r) => s + r.ca, 0);
    const mbSig = sig.reduce((s, r) => s + r.mb, 0), mbDev = dev.reduce((s, r) => s + r.mb, 0);
    return {
      pack: p, objectif: MEDIA_OBJ[p],
      caSig, caDev, mbSig, mbDev,
      clients: new Set(g.map(r => r.company)).size, nSig: sig.length, nDev: dev.length,
      lines: g.map(lineOf),
    };
  }),
  // Lignes média (code MED) sans pack identifié — à classer manuellement
  unclassified: mediaRows.filter(r => isMedRow(r) && !packKey(r)).sort((a, b) => b.ca - a.ca).map(lineOf),
};

// Snapshot média par pack (variation hebdo) — même logique que le pipe (préférer J-6, sinon plus ancien)
const medSnapDir = dir + '_media_snapshots/';
if (!fs.existsSync(medSnapDir)) fs.mkdirSync(medSnapDir, { recursive: true });
const medCur = {};
media.packs.forEach(p => { medCur[p.pack] = { ca: p.caSig + p.caDev, caSig: p.caSig }; });
const medSnaps = fs.readdirSync(medSnapDir).filter(f => /^media_\d{4}-\d{2}-\d{2}\.json$/.test(f)).map(f => f.slice(6, 16)).sort();
const medPrior = medSnaps.filter(dt => dt < todayYMD);
const medWeekOld = medPrior.filter(dt => dt <= target);
const medPrevDate = medWeekOld.length ? medWeekOld[medWeekOld.length - 1] : (medPrior.length ? medPrior[0] : null);
let medPrev = null;
if (medPrevDate) { const j = JSON.parse(fs.readFileSync(medSnapDir + 'media_' + medPrevDate + '.json', 'utf8')); medPrev = { date: medPrevDate, ageDays: Math.round((new Date(todayYMD) - new Date(medPrevDate)) / 86400000), packs: j.packs }; }
fs.writeFileSync(medSnapDir + 'media_' + todayYMD + '.json', JSON.stringify({ date: todayYMD, packs: medCur }, null, 1));
media.prev = medPrev;

// Cibles hebdo mises à l'échelle de la fenêtre (WEEKS_BACK=1 par défaut -> valeurs nominales inchangées)
const config = { fixedMonthly: 320000, weeklyMbTarget: 85000 * WEEK_SPAN, weeklyMbTargetAg: 70000 * WEEK_SPAN, weeklyMbTargetMed: 15000 * WEEK_SPAN, objCA: 9800000, objMB: 4900000 };

// pack média (cf_mdia/cf_mdias via code projet) attaché à chaque ligne du prévi
const cleanPack = r => { const c = clean(r); c.pack = cfByCode[codeKey(c.project)] || packOf(c.project) || null; return c; };

const out = {
  fy: '2026-2027',
  months: MONTHS.map(m => m.label),
  generatedAt: new Date().toISOString(),
  mbGlobalPct: GLOBAL_MB * 100,
  onglet1: [...o1.values()].sort((a, b) => b.total - a.total).map(cleanPack),
  onglet2: [...o2.values()].sort((a, b) => b.total - a.total).map(cleanPack),
  perimetre: perim,
  weekly,
  media,
  config,
};
fs.writeFileSync(dir + '_previ_data.json', JSON.stringify(out, null, 1));

// --- Diagnostic
const sum = arr => arr.reduce((s, r) => s + r.total, 0);
const sumMB = arr => arr.reduce((s, r) => s + (r.totalMB || 0), 0);
console.log('=== DIAGNOSTIC PRÉVI FY 2026/2027 ===');
console.log('Onglet 1 (signés)      : ' + out.onglet1.length + ' projets, CA ' + Math.round(sum(out.onglet1)).toLocaleString('fr-FR') + ' € | MB ' + Math.round(sumMB(out.onglet1)).toLocaleString('fr-FR') + ' €');
console.log('Onglet 2 (devis pond.) : ' + out.onglet2.length + ' devis, CA ' + Math.round(sum(out.onglet2)).toLocaleString('fr-FR') + ' € | MB ' + Math.round(sumMB(out.onglet2)).toLocaleString('fr-FR') + ' €');
console.log('MB% global (repli devis): ' + (GLOBAL_MB * 100).toFixed(1) + ' %');
console.log('Périmètre exclu/retraité:', JSON.stringify(perim));
console.log('\nMois     | Signés CA    | Signés MB    | Devis CA     | Devis MB');
MONTHS.forEach((m, i) => {
  const s1 = out.onglet1.reduce((s, r) => s + r.months[i], 0);
  const s1mb = out.onglet1.reduce((s, r) => s + (r.monthsMB ? r.monthsMB[i] : 0), 0);
  const s2 = out.onglet2.reduce((s, r) => s + r.months[i], 0);
  const s2mb = out.onglet2.reduce((s, r) => s + (r.monthsMB ? r.monthsMB[i] : 0), 0);
  console.log(m.label.padEnd(8) + ' | ' + Math.round(s1).toLocaleString('fr-FR').padStart(11) + ' | ' + Math.round(s1mb).toLocaleString('fr-FR').padStart(11) + ' | ' + Math.round(s2).toLocaleString('fr-FR').padStart(11) + ' | ' + Math.round(s2mb).toLocaleString('fr-FR').padStart(11));
});
