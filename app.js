import * as L from './logica.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...figli) => { const n = Object.assign(document.createElement(tag), props); n.append(...figli); return n; };
const memoria = {
  leggi: (k, d) => { try { return JSON.parse(localStorage.getItem('spese.' + k)) ?? d; } catch { return d; } },
  scrivi: (k, v) => localStorage.setItem('spese.' + k, JSON.stringify(v)),
};
const FILE = 'data/movimenti.csv';

// Pagina di sola lettura creata da strumenti/pagina.py: i dati sono già dentro la pagina.
const FISSI = globalThis.DATI_FISSI;
let cfg = FISSI ? null : memoria.leggi('cfg', null);
let base = FISSI?.righe ?? memoria.leggi('righe', []);   // ultima copia letta da GitHub
let coda = FISSI ? [] : memoria.leggi('coda', []);       // operazioni non ancora salvate su GitHub
let categorie = FISSI?.categorie ?? memoria.leggi('categorie', []);
// inizio: primo giorno mostrato. confronti_da: i periodi precedenti non si confrontano, perché incompleti.
let impostazioni = FISSI?.impostazioni ?? memoria.leggi('impostazioni', []);
const impostazione = (k) => impostazioni.find((x) => x.chiave === k)?.valore ?? '';
let ricorrenti = memoria.leggi('ricorrenti', []), negozi = memoria.leggi('negozi', []);
let inCorso = false, errore = '', vista = '', ultimo = null;
let per = L.periodo('mese', L.oggi());
let codaFisse = FISSI ? [] : memoria.leggi('codaFisse', []);   // come coda, per le spese fisse
const righe = () => L.applica(base, coda);
const fisse = () => L.applica(ricorrenti, codaFisse);
const inAttesa = () => coda.length + codaFisse.length;

// ---------- GitHub ----------
const daBase64 = (t) => new TextDecoder().decode(Uint8Array.from(atob(t.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
const inBase64 = (t) => { let s = ''; for (const b of new TextEncoder().encode(t)) s += String.fromCharCode(b); return btoa(s); };

async function api(percorso, opzioni = {}) {
  const r = await fetch(`https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/${percorso}`, {
    ...opzioni, cache: 'no-store',
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${cfg.token}` },
  });
  if (r.ok) return r.json();
  const motivi = { 401: 'Chiave non valida o scaduta: creane una nuova.', 403: 'La chiave non ha il permesso di scrivere, o troppe richieste.', 404: 'Repository o file non trovato con questa chiave.' };
  throw Object.assign(new Error(motivi[r.status] ?? `Errore GitHub ${r.status}.`), { stato: r.status });
}
async function leggiFile(percorso) {
  const f = await api(`contents/${percorso}?ref=main`);
  // Oltre 1 MB GitHub non include il contenuto: va chiesto a parte.
  const testo = f.encoding === 'base64' ? f.content : (await api(`git/blobs/${f.sha}`)).content;
  return { sha: f.sha, testo: daBase64(testo) };
}
// Rilegge un file da GitHub e ci applica le operazioni in attesa.
async function allinea(percorso, colonne, inviate) {
  for (let prova = 1; ; prova++) {
    const f = await leggiFile(percorso);
    const nuove = L.applica(L.leggiCsv(f.testo, colonne), inviate);
    if (!inviate.length) return nuove;
    try {
      await api(`contents/${percorso}`, { method: 'PUT', body: JSON.stringify({ message: 'Aggiorna dall\'app', branch: 'main', sha: f.sha, content: inBase64(L.scriviCsv(nuove, colonne)) }) });
      return nuove;
    } catch (e) {
      // Qualcun altro (es. la chat) ha salvato nel frattempo: rileggo e riapplico.
      if (e.stato !== 409 || prova >= 4) throw e;
    }
  }
}
async function sincronizza() {
  if (!cfg || inCorso) return;
  inCorso = true; errore = ''; mostraStato();
  try {
    do {
      const fisse = codaFisse.slice();
      ricorrenti = await allinea('data/ricorrenti.csv', L.COL_RICORRENTI, fisse);
      codaFisse = codaFisse.slice(fisse.length);
      memoria.scrivi('ricorrenti', ricorrenti); memoria.scrivi('codaFisse', codaFisse);
      const inviate = coda.slice();
      base = await allinea(FILE, L.COLONNE, inviate);
      coda = coda.slice(inviate.length);
      memoria.scrivi('righe', base); memoria.scrivi('coda', coda);
    } while (coda.length || codaFisse.length);
    const elenco = async (nome, colonne) => { const r = L.leggiCsv((await leggiFile(`data/${nome}.csv`)).testo, colonne); memoria.scrivi(nome, r); return r; };
    [categorie, negozi, impostazioni] = await Promise.all([elenco('categorie', ['tipo', 'nome']), elenco('negozi', ['testo', 'categoria']), elenco('impostazioni', ['chiave', 'valore'])]);
  } catch (e) {
    errore = e instanceof TypeError ? 'Senza connessione' : e.message;
  }
  inCorso = false;
  disegna();
}
function esegui(op, opFisse) {
  if (op) coda.push(op);
  if (opFisse) codaFisse.push(opFisse);
  memoria.scrivi('coda', coda); memoria.scrivi('codaFisse', codaFisse);
  disegna(); sincronizza();
}

// ---------- Interfaccia ----------
let timer;
function avviso(t) { $('avviso').textContent = t; clearTimeout(timer); timer = setTimeout(() => { $('avviso').textContent = ''; }, 5000); }
function mostraStato() {
  const attesa = inAttesa() ? ` · ${inAttesa()} da inviare` : '';
  $('stato').textContent = FISSI ? `Aggiornata: ${FISSI.aggiornata}` : !cfg ? 'Non collegata' : inCorso ? 'Salvo…' : errore ? errore + attesa : 'Aggiornata';
}
function vai(v) {
  vista = v;
  for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== v;
  for (const b of document.querySelectorAll('nav button')) {
    if (b.dataset.vai === v) { b.setAttribute('aria-current', 'page'); $('titolo').textContent = b.textContent; } else b.removeAttribute('aria-current');
  }
  disegna(); scrollTo(0, 0);
}
function opzioni(select, tipo, attuale = select.value) {
  const nomi = categorie.filter((c) => c.tipo === tipo).map((c) => c.nome);
  if (attuale && !nomi.includes(attuale)) attuale = '';
  select.replaceChildren(el('option', { value: '', textContent: 'Scegli…' }), ...nomi.map((n) => el('option', { value: n, textContent: n })));
  select.value = attuale;
}
const filtra = (rr, cat) => (cat ? rr.filter((r) => r.categoria === cat) : rr);
function opzioniFiltro(select) {
  const attuale = select.value, nomi = [...new Set([...categorie.map((c) => c.nome), ...righe().map((r) => r.categoria).filter(Boolean)])];
  select.replaceChildren(el('option', { value: '', textContent: 'Tutte' }), ...nomi.map((n) => el('option', { value: n, textContent: n })));
  select.value = nomi.includes(attuale) ? attuale : '';
}
function disegna() {
  mostraStato();
  for (const id of ['data', 'm-data', 'vai-data']) $(id).min = impostazione('inizio');
  $('scollega').hidden = !cfg; $('scarica').hidden = !cfg;
  if (vista === 'aggiungi') aggiornaModulo();
  if (vista === 'riepilogo') disegnaRiepilogo();
  if (vista === 'movimenti') disegnaMovimenti();
  if (vista === 'debiti') disegnaDebiti();
  if (vista === 'impostazioni') disegnaFisse();
}

// Aggiungi
function disegnaScadute() {
  const limite = L.piuGiorni(L.oggi(), -60);
  $('scadute').replaceChildren(...(cfg ? L.scadenze(fisse(), righe(), L.oggi()) : []).filter((r) => r.data >= limite).map((r) => el('div', { className: 'scheda scaduta' },
    el('span', {}, `${r.descrizione}, ${L.euro(L.centesimi(r.importo))}`, el('small', { textContent: `Ricorrente del ${r.data.split('-').reverse().join('/')}` })),
    el('button', { type: 'button', className: 'secondario', textContent: 'Registra', onclick: () => esegui({ op: 'aggiungi', righe: [r] }) }))));
}
let scelta = false;   // vero se la categoria l'ha scelta la persona
$('categoria').addEventListener('change', () => { scelta = true; });
$('descrizione').addEventListener('input', () => {
  const s = genere() === 'spesa' && !scelta ? L.suggerisci($('descrizione').value, negozi, righe()) : '';
  if (s) $('categoria').value = s;
});
const genere = () => document.querySelector('[name=genere]:checked').value;
function rigaQuota() {
  $('quote').append(el('div', { className: 'quota' },
    el('label', { className: 'campo' }, 'Chi', el('input', { maxLength: 40, className: 'q-chi' })),
    el('label', { className: 'campo' }, 'Mi deve', el('input', { inputMode: 'decimal', className: 'q-quanto', placeholder: '0,00' }))));
  $('quote').lastChild.querySelector('.q-chi').setAttribute('list', 'persone');
}
function leggiQuote() {
  return [...document.querySelectorAll('.quota')].map((q) => ({ persona: q.querySelector('.q-chi').value.trim(), testo: q.querySelector('.q-quanto').value.trim() }))
    .filter((q) => q.persona || q.testo).map((q) => ({ persona: q.persona, importo: L.centesimi(q.testo) }));
}
function aggiornaModulo() {
  const g = genere(), ripete = g !== 'prestito' && $('ripeti').value, d = g === 'spesa' && !ripete ? $('divisione').value : '';
  $('c-ripeti').hidden = g === 'prestito';
  $('et-data').textContent = ripete ? 'A partire dal' : 'Data';
  $('descrizione').placeholder = ripete ? 'Nome, es. Palestra' : 'Facoltativa';
  $('c-azione').hidden = $('c-persona').hidden = g !== 'prestito';
  $('c-categoria').hidden = g === 'prestito'; $('categoria').required = g !== 'prestito';
  $('c-divisione').hidden = g !== 'spesa' || !!ripete;
  $('quote').hidden = $('altra-quota').hidden = d !== 'quote';
  $('c-pagatoda').hidden = d !== 'altro'; $('c-metodo').hidden = d === 'altro';
  $('et-importo').textContent = d === 'quote' ? 'Totale pagato' : d === 'altro' ? 'La mia parte' : d === 'reso' ? 'Importo rimborsato' : 'Importo';
  if (d === 'quote' && !$('quote').children.length) rigaQuota();
  if (g !== 'prestito') opzioni($('categoria'), g);
  disegnaScadute();
  $('persone').replaceChildren(...L.saldi(righe()).map((s) => el('option', { value: s.persona })));
  const tot = L.centesimi($('importo').value), q = leggiQuote();
  $('mia-parte').textContent = d === 'quote' && tot > 0 && q.length && q.every((x) => x.importo > 0)
    ? `La tua spesa: ${L.euro(tot - q.reduce((t, x) => t + x.importo, 0))}` : '';
}
$('modulo').addEventListener('input', aggiornaModulo);
$('altra-quota').onclick = rigaQuota;
$('modulo').onsubmit = (e) => {
  e.preventDefault();
  if (!cfg) { avviso('Prima collega l\'app a GitHub.'); return vai('impostazioni'); }
  const g = genere(), ripete = g !== 'prestito' && $('ripeti').value, d = g === 'spesa' && !ripete ? $('divisione').value : '';
  let importo = L.centesimi($('importo').value);
  if (!(importo > 0)) return avviso('Importo non valido. Esempio: 12,50');
  if (ripete) return salvaFissa(g, importo, ripete);
  if ($('data').value > L.oggi()) return avviso('La data è nel futuro.');
  const quote = d === 'quote' ? leggiQuote() : [];
  if (d === 'quote' && (!quote.length || quote.some((q) => !q.persona || !(q.importo > 0)))) return avviso('Completa nome e importo di chi ti deve soldi.');
  if (d === 'altro' && !$('pagatoda').value.trim()) return avviso('Scrivi chi ha pagato.');
  if (g === 'prestito' && !$('persona').value.trim()) return avviso('Scrivi il nome della persona.');
  if (d === 'reso') importo = -importo;
  try {
    const nuove = L.creaRighe({
      data: $('data').value, tipo: g === 'prestito' ? $('azione').value : g, importo, categoria: $('categoria').value,
      descrizione: $('descrizione').value, metodo: $('metodo').value, persona: $('persona').value, quote, pagatoDa: d === 'altro' ? $('pagatoda').value : '',
    });
    esegui({ op: 'aggiungi', righe: nuove });
  } catch (x) { return avviso(x.message); }
  avviso(`Registrato: ${L.euro(importo)}`);
  svuota();
};
function svuota() {
  for (const id of ['importo', 'descrizione', 'persona', 'pagatoda', 'divisione', 'categoria', 'ripeti']) $(id).value = '';
  $('data').value = L.oggi();
  $('quote').replaceChildren(); scelta = false; aggiornaModulo();
}
const attive = () => fisse().filter((f) => !f.fine || f.fine > L.oggi());
function salvaFissa(tipo, importo, ogniMesi) {
  const f = L.creaFissa({ data: $('data').value, tipo, importo, categoria: $('categoria').value, descrizione: $('descrizione').value, metodo: $('metodo').value, ogniMesi });
  if (!f.nome) return avviso('Scrivi un nome nella descrizione, es. Palestra.');
  if (attive().some((x) => x.nome.toLowerCase() === f.nome.toLowerCase())) return avviso(`"${f.nome}" è già tra le spese fisse.`);
  const dovute = L.scadenze([f], righe(), L.oggi());
  esegui(dovute.length ? { op: 'aggiungi', righe: dovute } : null, { op: 'aggiungi', righe: [f] });
  avviso(`${f.nome} si ripeterà. Scadenze già registrate: ${dovute.length}.`);
  svuota();
}
function disegnaFisse() {
  const ogni = (n) => (n === '1' ? 'ogni mese' : n === '12' ? 'ogni anno' : `ogni ${n} mesi`), data = (g) => g.split('-').reverse().join('/');
  $('fisse').replaceChildren(...(cfg && attive().length ? [el('h2', { className: 'titolo-fisse', textContent: 'Spese ed entrate fisse' })] : []), ...(cfg ? attive() : []).map((f) => el('div', { className: 'scheda scaduta' },
    el('span', {}, `${f.nome}, ${L.euro(L.centesimi(f.importo))}`, el('small', { textContent: `Il ${f.giorno}, ${ogni(f.ogni_mesi)}${f.inizio > L.oggi() ? `, dal ${data(f.inizio)}` : ''}${f.fine ? `, fino al ${data(f.fine)}` : ''}` })),
    el('button', { type: 'button', className: 'secondario', textContent: 'Interrompi', onclick: () => {
      if (confirm(`Interrompere ${f.nome}? I movimenti già registrati restano.`)) esegui(null, { op: 'modifica', id: f.id, campi: { fine: L.oggi() } });
    } }))));
}

// Riepilogo
for (const r of document.querySelectorAll('[name=periodo]')) r.onchange = () => { const oggi = L.oggi(); per = L.periodo(r.value, per.da <= oggi && oggi <= per.a ? oggi : per.da < impostazione('inizio') ? impostazione('inizio') : per.da); disegnaRiepilogo(); };
$('indietro').onclick = () => { per = L.precedente(per); disegnaRiepilogo(); };
$('filtro').onchange = () => disegnaRiepilogo();
$('vai-data').onchange = () => { const g = $('vai-data').value; if (g) { per = L.periodo(per.tipo, g > L.oggi() ? L.oggi() : g < impostazione('inizio') ? impostazione('inizio') : g); disegnaRiepilogo(); } };
$('avanti').onclick = () => { per = L.successivo(per); disegnaRiepilogo(); };
const segno = (c) => (c > 0 ? '+' : '') + L.euro(c);
function tabella(t, testata, corpo) {
  t.replaceChildren(el('thead', {}, el('tr', {}, ...testata.map((x) => el('th', { textContent: x, scope: 'col' })))),
    el('tbody', {}, ...corpo.map((r) => el('tr', {}, ...r.map((x, i) => el(i ? 'td' : 'th', { textContent: x }))))));
}
function disegnaRiepilogo() {
  if (per.a < impostazione('inizio')) per = L.periodo(per.tipo, impostazione('inizio'));
  opzioniFiltro($('filtro'));
  const cat1 = $('filtro').value, tutte = filtra(righe(), cat1), oggi = L.oggi(), c = L.confronto(per, oggi), ora = L.totali(tutte, per), prima = L.totali(tutte, c);
  $('nome-periodo').textContent = L.nomePeriodo(per);
  $('avanti').disabled = per.a >= oggi;
  $('indietro').disabled = per.da <= impostazione('inizio');
  const confrontabile = c.da >= impostazione('confronti_da');
  const numero = (nome, k) => el('div', {}, el('span', { textContent: nome }), el('b', { textContent: L.euro(ora[k]) }), el('small', { hidden: !confrontabile, textContent: `${segno(ora[k] - prima[k])} sul precedente` }));
  const soloEntrate = categorie.some((c) => c.nome === cat1 && c.tipo === 'entrata');
  const serieMostrate = cat1 ? [soloEntrate ? 'entrate' : 'spese'] : ['spese', 'entrate'];
  $('numeri').replaceChildren(...(cat1 ? [numero(cat1, serieMostrate[0])] : [numero('Spese', 'spese'), numero('Entrate', 'entrate'), numero('Risparmio', 'risparmio')]));
  $('s-barre').hidden = !!cat1; $('legenda').hidden = !!cat1;
  const mese = (g) => L.nomePeriodo(L.periodo('mese', g));
  $('confronto-categorie').hidden = !confrontabile;
  $('nota-confronto').textContent = !confrontabile ? `Nessun confronto: prima di ${mese(impostazione('confronti_da'))} mancano le spese in contanti.` : `Confronto con ${L.nomePeriodo(c)}${c.parziale ? ', a parità di giorni trascorsi' : ''}.`;

  const cat = Object.entries(ora.categorie).filter(([, v]) => v).sort((a, b) => b[1] - a[1]), max = Math.max(...cat.map(([, v]) => v), 1);
  $('barre').replaceChildren(...cat.map(([nome, v]) => {
    const i = el('i', { hidden: v < 0 }); i.style.width = `${Math.max(v, 0) / max * 100}%`;
    return el('button', { type: 'button', className: 'barra', onclick: () => { $('filtro').value = nome; disegnaRiepilogo(); scrollTo(0, 0); }, title: `${nome}: ${L.euro(v)}, ${(v / ora.spese * 100).toFixed(0)}% delle spese` }, el('span', {}, el('span', { textContent: nome }), el('span', { textContent: L.euro(v) })), i);
  }));
  if (!cat.length) $('barre').append(el('p', { className: 'nota', textContent: 'Nessuna spesa in questo periodo.' }));
  const nomi = [...new Set([...cat.map(([n]) => n), ...Object.keys(prima.categorie)])];
  tabella($('tab-categorie'), ['Categoria', 'Ora', 'Prima', 'Differenza'], nomi.map((n) => { const a = ora.categorie[n] ?? 0, b = prima.categorie[n] ?? 0; return [n, L.euro(a), L.euro(b), segno(a - b)]; }));

  const serie = []; for (let p = per; serie.length < 6 && p.a >= impostazione('inizio'); p = L.precedente(p)) serie.unshift({ p, ...L.totali(tutte, p) });
  disegnaGrafico(serie, serieMostrate);
  const colonne = cat1 ? serieMostrate : ['spese', 'entrate', 'risparmio'];
  tabella($('tab-andamento'), ['Periodo', ...colonne.map((c) => c[0].toUpperCase() + c.slice(1))], serie.map((s) => [L.nomePeriodo(s.p), ...colonne.map((c) => L.euro(s[c]))]));
  elencoMovimenti($('elenco-periodo'), tutte.filter((r) => r.data >= per.da && r.data <= per.a), 'Nessun movimento in questo periodo.');
}
function disegnaGrafico(serie, mostrate) {
  const W = 360, H = 190, sx = 46, base = 160, alto = 145;
  const max = Math.max(...serie.flatMap((s) => mostrate.map((k) => s[k]))) / 100 || 100;
  const pot = 10 ** Math.floor(Math.log10(max / 3)), passo = [1, 2, 2.5, 5, 10].map((x) => x * pot).find((x) => x * 3 >= max);
  const svg = (t, a, testo) => { const n = document.createElementNS('http://www.w3.org/2000/svg', t); for (const k in a) n.setAttribute(k, a[k]); if (testo) n.textContent = testo; return n; };
  const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': 'Spese ed entrate degli ultimi sei periodi' });
  const y = (v) => base - v / (passo * 3) * alto;
  const cifre = { maximumFractionDigits: passo < 1 ? 2 : passo % 1 ? 1 : 0 };
  for (let i = 0; i <= 3; i++) {
    g.append(svg('line', { x1: sx, x2: W, y1: y(i * passo), y2: y(i * passo), class: i ? 'g' : 'a' }),
      svg('text', { x: sx - 6, y: y(i * passo) + 4, 'text-anchor': 'end' }, new Intl.NumberFormat('it-IT', { ...cifre, notation: passo * 3 >= 10000 ? 'compact' : 'standard' }).format(i * passo)));
  }
  const sugg = el('div', { id: 'suggerimento' }), banda = (W - sx) / serie.length;
  const colonna = (x, v, cl) => { const h = Math.max(v, 0) / 100 / (passo * 3) * alto, r = Math.min(4, h); return svg('path', { class: cl, d: `M${x},${base}v${-(h - r)}q0,${-r} ${r},${-r}h${14 - 2 * r}q${r},0 ${r},${r}v${h - r}z` }); };
  serie.forEach((s, i) => {
    const m = sx + banda * (i + .5);
    mostrate.forEach((k, n) => { if (s[k] > 0) g.append(colonna(mostrate.length > 1 ? m - 15 + n * 16 : m - 7, s[k], k === 'spese' ? 'f1' : 'f2')); });
    g.append(svg('text', { x: m, y: H - 10, 'text-anchor': 'middle' }, L.nomePeriodo(s.p, true)));
    const testo = `${L.nomePeriodo(s.p)}: ${mostrate.map((k) => `${k} ${L.euro(s[k])}`).join(', ')}`;
    const z = svg('rect', { class: 'zona', x: sx + banda * i, y: 0, width: banda, height: H, tabindex: 0, role: 'img', 'aria-label': testo });
    const mostra = () => { sugg.textContent = testo; for (const a of g.querySelectorAll('.scelta-ora')) a.classList.remove('scelta-ora'); z.classList.add('scelta-ora'); };
    for (const ev of ['pointerenter', 'click', 'focus']) z.addEventListener(ev, mostra);
    g.append(z);
  });
  sugg.textContent = 'Tocca un periodo per vedere gli importi.';
  $('grafico').replaceChildren(g, sugg);
}

// Movimenti
$('cerca').oninput = $('filtro-mov').onchange = () => disegnaMovimenti();
function disegnaMovimenti() {
  opzioniFiltro($('filtro-mov'));
  const t = $('cerca').value.toLowerCase();
  elencoMovimenti($('elenco'), filtra(righe(), $('filtro-mov').value).filter((r) => [r.descrizione, r.categoria, r.persona, r.metodo, L.TIPI[r.tipo]].join(' ').toLowerCase().includes(t)), 'Nessun movimento trovato.');
}
function elencoMovimenti(dove, elenco, vuoto, limite = 100) {
  const trovati = elenco.map((r, i) => ({ r, i })).sort((a, b) => b.r.data.localeCompare(a.r.data) || b.i - a.i).map((x) => x.r);
  const gruppi = Map.groupBy ? Map.groupBy(trovati.slice(0, limite), (r) => r.data) : trovati.slice(0, limite).reduce((m, r) => m.set(r.data, [...(m.get(r.data) ?? []), r]), new Map());
  dove.replaceChildren(...[...gruppi].map(([data, rr]) => el('div', {},
    el('h2', { className: 'giorno', textContent: new Date(data + 'T12:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) }),
    ...rr.map((r) => el('button', { className: 'mov', type: 'button', disabled: !!FISSI, onclick: () => apri(r) },
      el('span', {}, r.descrizione || r.categoria || L.TIPI[r.tipo], el('small', { textContent: [r.persona ? `${L.TIPI[r.tipo]}: ${r.persona}` : r.categoria, r.metodo].filter(Boolean).join(' · ') })),
      el('b', { textContent: (r.tipo === 'entrata' ? '+' : '') + L.euro(L.centesimi(r.importo)) }))))));
  if (!trovati.length) dove.append(el('p', { className: 'nota', textContent: vuoto }));
  if (trovati.length > limite) dove.append(el('button', { className: 'secondario largo', type: 'button', textContent: 'Mostra altri', onclick: () => elencoMovimenti(dove, elenco, vuoto, limite + 100) }));
}
function apri(r) {
  ultimo = r;
  const legati = righe().filter((x) => x.legato_a === r.id || (r.legato_a && x.id === r.legato_a));
  $('m-tipo').textContent = L.TIPI[r.tipo] + (r.persona ? `: ${r.persona}` : '');
  $('m-importo').value = r.importo; $('m-importo').disabled = legati.length > 0;
  $('mc-categoria').hidden = !r.categoria; if (r.categoria) opzioni($('m-categoria'), r.tipo, r.categoria);
  $('m-descrizione').value = r.descrizione; $('m-data').value = r.data;
  $('m-nota').textContent = legati.length ? 'Fa parte di una spesa divisa: per cambiare l\'importo, elimina la spesa e reinseriscila.' : '';
  $('dettaglio').showModal();
}
$('m-chiudi').onclick = () => $('dettaglio').close();
$('modifica').onsubmit = (e) => {
  e.preventDefault();
  const c = L.centesimi($('m-importo').value);
  if (!c || (c < 0 && ultimo.tipo !== 'spesa')) return avviso('Importo non valido.');
  if ($('m-data').value > L.oggi()) return avviso('La data è nel futuro.');
  if (ultimo.categoria && !$('m-categoria').value) return avviso('Scegli una categoria.');
  esegui({ op: 'modifica', id: ultimo.id, campi: { importo: L.importoCsv(c), data: $('m-data').value, descrizione: L.pulito($('m-descrizione').value), ...(ultimo.categoria && { categoria: $('m-categoria').value }) } });
  $('dettaglio').close();
};
$('m-elimina').onclick = () => {
  const via = righe().filter((x) => x.id === ultimo.id || x.legato_a === ultimo.id);
  if (!confirm(via.length > 1 ? `Eliminare questa spesa e ${via.length - 1} debiti o crediti collegati?` : 'Eliminare questo movimento?')) return;
  // Una scadenza fissa eliminata va segnata come saltata, altrimenti verrebbe riproposta.
  const f = fisse().find((x) => ultimo.id.slice(0, -8) === `R-${x.id}`);
  esegui({ op: 'elimina', ids: via.map((x) => x.id) }, f && { op: 'modifica', id: f.id, campi: { saltate: `${f.saltate} ${ultimo.id.slice(-7)}`.trim() } });
  $('dettaglio').close();
};

// Debiti
function disegnaDebiti() {
  const s = L.saldi(righe()).filter((x) => x.saldo);
  const somma = (f) => L.euro(Math.abs(s.filter(f).reduce((t, x) => t + x.saldo, 0)));
  $('saldi').replaceChildren(
    el('div', { className: 'scheda coppia' },
      el('div', { className: 'persona' }, el('span', {}, el('small', { textContent: 'Mi devono' }), el('b', { textContent: somma((x) => x.saldo > 0) }))),
      el('div', { className: 'persona' }, el('span', {}, el('small', { textContent: 'Devo' }), el('b', { textContent: somma((x) => x.saldo < 0) })))),
    ...s.map((x) => el('div', { className: 'scheda persona' },
      el('span', {}, x.persona, el('small', { textContent: (x.saldo > 0 ? 'mi deve ' : 'devo ') + L.euro(Math.abs(x.saldo)) })),
      el('button', { className: 'secondario', type: 'button', textContent: 'Saldato', hidden: !!FISSI, onclick: () => {
        const n = Math.abs(x.saldo);
        if (!confirm(x.saldo > 0 ? `${x.persona} ti ha restituito ${L.euro(n)}?` : `Hai restituito ${L.euro(n)} a ${x.persona}?`)) return;
        esegui({ op: 'aggiungi', righe: L.creaRighe({ data: L.oggi(), tipo: x.saldo > 0 ? 'incassato' : 'restituito', importo: n, persona: x.persona, descrizione: 'Saldo' }) });
      } }))),
    s.length ? el('p', { className: 'nota', textContent: FISSI ? '' : 'Per una restituzione parziale usa Aggiungi, poi Prestito.' }) : el('p', { className: 'nota', textContent: 'Nessun debito o credito aperto.' }));
}

// Impostazioni
$('cfg-owner').value = cfg?.owner ?? (location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '');
$('cfg-repo').value = cfg?.repo ?? 'bank';
$('collega').onsubmit = async (e) => {
  e.preventDefault();
  cfg = { owner: $('cfg-owner').value.trim(), repo: $('cfg-repo').value.trim(), token: $('cfg-token').value.trim() };
  await sincronizza();
  if (errore) { avviso(errore); return; }
  memoria.scrivi('cfg', cfg); $('cfg-token').value = '';
  navigator.storage?.persist?.();
  avviso('Collegata.'); vai('aggiungi');
};
$('scarica').onclick = () => {
  const a = el('a', { href: URL.createObjectURL(new Blob([L.scriviCsv(righe())], { type: 'text/csv' })), download: `spese-${L.oggi()}.csv` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('scollega').onclick = () => {
  if (!confirm(inAttesa() ? `Ci sono ${inAttesa()} modifiche non ancora inviate: andranno perse. Continuare?` : 'Rimuovere chiave e dati da questo telefono? Su GitHub resta tutto.')) return;
  for (const k of ['cfg', 'righe', 'coda', 'codaFisse', 'categorie', 'ricorrenti', 'negozi', 'impostazioni']) localStorage.removeItem('spese.' + k);
  location.reload();
};

for (const b of document.querySelectorAll('nav button')) b.onclick = () => vai(b.dataset.vai);
$('stato').disabled = !!FISSI;
$('stato').onclick = () => (cfg ? sincronizza() : vai('impostazioni'));
$('data').value = L.oggi();
addEventListener('online', sincronizza);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizza(); });
if (!FISSI && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
$('vai-data').max = L.oggi();
if (FISSI) {
  for (const v of ['aggiungi', 'impostazioni']) document.querySelector(`[data-vai=${v}]`).hidden = true;
  // Quando Claude aggiorna la pagina aperta, si resta dove si era.
  const hot = globalThis.claude?.hot, campi = ['filtro', 'filtro-mov', 'cerca'];
  hot?.snapshot?.(() => ({ vista, per, valori: campi.map((c) => $(c).value) }));
  const avvia = (d) => {
    opzioniFiltro($('filtro')); opzioniFiltro($('filtro-mov'));
    d?.valori?.forEach((v, i) => { $(campi[i]).value = v; });
    if (d?.per) { per = d.per; document.querySelector(`[name=periodo][value=${per.tipo}]`).checked = true; }
    vai(d?.vista ?? 'riepilogo');
  };
  if (hot?.ready) hot.ready(avvia); else avvia(hot?.data);
} else {
  vai(cfg ? 'aggiungi' : 'impostazioni');
  sincronizza();
}
