// Regole di calcolo, senza interfaccia né rete. Stesse regole di strumenti/spese.py.
export const COLONNE = ['id', 'data', 'tipo', 'importo', 'categoria', 'descrizione', 'metodo', 'persona', 'legato_a'];
export const COL_RICORRENTI = ['id', 'nome', 'tipo', 'importo', 'categoria', 'giorno', 'ogni_mesi', 'inizio', 'fine', 'metodo', 'saltate'];
export const TIPI = {
  spesa: 'Spesa',
  entrata: 'Entrata',
  prestato: 'Ho prestato',
  preso_in_prestito: 'Mi hanno prestato',
  incassato: 'Mi hanno restituito',
  restituito: 'Ho restituito',
};
// Effetto sul saldo con la persona: positivo = mi deve soldi, negativo = glieli devo io.
const SEGNO = { prestato: 1, restituito: 1, preso_in_prestito: -1, incassato: -1 };

export function centesimi(testo) {
  let t = String(testo).replace(/[€\s]/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}
export const importoCsv = (c) => (c / 100).toFixed(2).replace('.', ',');
const EURO = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
export const euro = (c) => EURO.format(c / 100);

function campi(testo) {
  const righe = [];
  let riga = [], campo = '', dentro = false;
  for (let i = 0; i < testo.length; i++) {
    const ch = testo[i];
    if (dentro) {
      if (ch !== '"') campo += ch;
      else if (testo[i + 1] === '"') { campo += '"'; i++; }
      else dentro = false;
    } else if (ch === '"') dentro = true;
    else if (ch === ';') { riga.push(campo); campo = ''; }
    else if (ch === '\n') { riga.push(campo); righe.push(riga); riga = []; campo = ''; }
    else if (ch !== '\r') campo += ch;
  }
  if (campo || riga.length) { riga.push(campo); righe.push(riga); }
  return righe.filter((r) => r.length > 1 || r[0]);
}
export function leggiCsv(testo, colonne = COLONNE) {
  const [testata, ...resto] = campi(testo.replace(/^\uFEFF/, ''));
  if (!testata || testata.join() !== colonne.join()) throw new Error('Il file dei dati non ha il formato atteso: non lo modifico.');
  return resto.map((r) => {
    if (r.length !== colonne.length) throw new Error(`Riga non valida nel file dei dati: ${r.join(';')}`);
    return Object.fromEntries(colonne.map((c, i) => [c, r[i]]));
  });
}
export function scriviCsv(righe, colonne = COLONNE) {
  const cella = (v) => (/[";\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return '\uFEFF' + [colonne, ...righe.map((r) => colonne.map((c) => cella(r[c] ?? '')))].map((r) => r.join(';') + '\n').join('');
}

// Toglie anche i segni iniziali che Excel interpreterebbe come una formula.
export const pulito = (t) => String(t ?? '').replace(/\s+/g, ' ').replace(/^[\s=+\-@]+/, '').trim();
export function nuovoId(data) {
  const b = crypto.getRandomValues(new Uint8Array(3));
  return data.replaceAll('-', '') + '-' + [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}
// Da un solo inserimento alle righe del file: la mia spesa più i debiti e crediti collegati.
export function creaRighe({ data, tipo, importo, categoria = '', descrizione = '', metodo = '', persona = '', quote = [], pagatoDa = '' }) {
  const riga = (altro) => ({
    id: nuovoId(data), data, tipo, importo: '', categoria: '', descrizione: pulito(descrizione), metodo, persona: '', legato_a: '', ...altro,
  });
  if (tipo !== 'spesa') {
    return [riga({ importo: importoCsv(importo), categoria: tipo === 'entrata' ? categoria : '', persona: tipo === 'entrata' ? '' : pulito(persona) })];
  }
  if (pagatoDa) {
    const s = riga({ importo: importoCsv(importo), categoria, metodo: 'anticipata' });
    return [s, riga({ tipo: 'preso_in_prestito', importo: importoCsv(importo), metodo: '', persona: pulito(pagatoDa), legato_a: s.id })];
  }
  const mia = importo - quote.reduce((t, q) => t + q.importo, 0);
  if (quote.length && mia < 0) throw new Error('Le quote degli altri superano il totale.');
  const righe = mia !== 0 ? [riga({ importo: importoCsv(mia), categoria })] : [];
  for (const q of quote) {
    righe.push(riga({ tipo: 'prestato', importo: importoCsv(q.importo), persona: pulito(q.persona), legato_a: righe[0]?.id ?? '' }));
  }
  return righe;
}

// Una spesa o entrata che si ripete ogni tot mesi, a partire da una data.
export function creaFissa({ data, tipo, importo, categoria, descrizione, metodo = '', ogniMesi }) {
  const nome = pulito(descrizione);
  const base = nome.normalize('NFD').toLowerCase().replace(/[^a-z0-9 ]/g, '').trim().replace(/ +/g, '-').slice(0, 20) || 'fissa';
  return { id: `${base}-${nuovoId(data).slice(-6)}`, nome, tipo, importo: importoCsv(importo), categoria, giorno: String(Number(data.slice(8))), ogni_mesi: String(ogniMesi), inizio: data, fine: '', metodo, saltate: '' };
}

// Le operazioni si possono riapplicare senza creare doppioni.
export function applica(righe, operazioni) {
  let r = righe.slice();
  for (const o of operazioni) {
    if (o.op === 'aggiungi') r.push(...o.righe.filter((n) => !r.some((x) => x.id === n.id)));
    if (o.op === 'elimina') r = r.filter((x) => !o.ids.includes(x.id));
    if (o.op === 'modifica') r = r.map((x) => (x.id === o.id ? { ...x, ...o.campi } : x));
  }
  return r;
}

const giorno = (iso) => new Date(iso + 'T00:00:00Z');
const iso = (d) => d.toISOString().slice(0, 10);
export const piuGiorni = (g, n) => { const d = giorno(g); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const giorniTra = (a, b) => Math.round((giorno(b) - giorno(a)) / 864e5);
export function oggi() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const MESI = { settimana: 0, mese: 1, trimestre: 3, anno: 12 };
export function periodo(tipo, g) {
  if (tipo === 'settimana') {
    const da = piuGiorni(g, -((giorno(g).getUTCDay() + 6) % 7));
    return { tipo, da, a: piuGiorni(da, 6) };
  }
  const n = MESI[tipo], d = giorno(g), m = Math.floor(d.getUTCMonth() / n) * n;
  return { tipo, da: iso(new Date(Date.UTC(d.getUTCFullYear(), m, 1))), a: iso(new Date(Date.UTC(d.getUTCFullYear(), m + n, 0))) };
}
export const precedente = (p) => periodo(p.tipo, piuGiorni(p.da, -1));
export const successivo = (p) => periodo(p.tipo, piuGiorni(p.a, 1));
export function nomePeriodo(p, corto = false) {
  const f = (g, o) => new Intl.DateTimeFormat('it-IT', { timeZone: 'UTC', ...o }).format(giorno(g));
  const anno = p.da.slice(0, 4);
  if (p.tipo === 'settimana') return corto ? f(p.da, { day: 'numeric', month: 'numeric' }) : `${f(p.da, { day: 'numeric', month: 'short' })} – ${f(p.a, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  if (p.tipo === 'mese') return corto ? f(p.da, { month: 'short' }) : f(p.da, { month: 'long', year: 'numeric' });
  if (p.tipo === 'trimestre') { const t = 'T' + (Math.floor(giorno(p.da).getUTCMonth() / 3) + 1); return corto ? `${t} ${anno.slice(2)}` : `${t} ${anno}`; }
  return anno;
}
// Se il periodo è in corso, il confronto usa lo stesso numero di giorni del periodo prima.
export function confronto(p, adesso) {
  const prima = precedente(p);
  if (adesso < p.da || adesso >= p.a) return { ...prima, parziale: false };
  const fine = piuGiorni(prima.da, giorniTra(p.da, adesso));
  return { ...prima, a: fine < prima.a ? fine : prima.a, parziale: true };
}

// Spese ed entrate fisse già scadute e non ancora registrate. L'id fisso impedisce i doppioni.
export function scadenze(ricorrenti, righe, adesso) {
  const fatte = new Set(righe.map((r) => r.id)), dovute = [];
  for (const f of ricorrenti) {
    const [anno, mese] = f.inizio.split('-').map(Number), saltate = f.saltate.split(' ');
    for (let m = mese - 1; ; m += Number(f.ogni_mesi)) {
      const ultimo = new Date(Date.UTC(anno, m + 1, 0));
      ultimo.setUTCDate(Math.min(Number(f.giorno), ultimo.getUTCDate()));
      const data = iso(ultimo), id = `R-${f.id}-${data.slice(0, 7)}`;
      if (data > adesso || (f.fine && data > f.fine)) break;
      const aMano = righe.some((r) => !r.id.startsWith('R-') && r.tipo === f.tipo && r.categoria === f.categoria
        && centesimi(r.importo) === centesimi(f.importo) && Math.abs(giorniTra(r.data, data)) <= 7 && r.descrizione.toLowerCase().includes(f.nome.toLowerCase()));
      if (data < f.inizio || fatte.has(id) || saltate.includes(data.slice(0, 7)) || aMano) continue;
      dovute.push({ id, data, tipo: f.tipo, importo: f.importo, categoria: f.categoria, descrizione: f.nome, metodo: f.metodo, persona: '', legato_a: '' });
    }
  }
  return dovute.sort((a, b) => a.data.localeCompare(b.data));
}
// Categoria suggerita: prima i negozi imparati, poi l'ultima spesa con la stessa descrizione.
export function suggerisci(descrizione, negozi, righe) {
  const d = pulito(descrizione).toLowerCase();
  if (!d) return '';
  const n = negozi.filter((x) => d.includes(x.testo.toLowerCase())).sort((a, b) => b.testo.length - a.testo.length)[0];
  return n?.categoria ?? righe.findLast((r) => r.tipo === 'spesa' && r.descrizione.toLowerCase() === d)?.categoria ?? '';
}

export function totali(righe, p) {
  const t = { spese: 0, entrate: 0, categorie: {} };
  for (const r of righe) {
    if (r.data < p.da || r.data > p.a) continue;
    const c = centesimi(r.importo);
    if (r.tipo === 'entrata') t.entrate += c;
    if (r.tipo === 'spesa') { t.spese += c; t.categorie[r.categoria] = (t.categorie[r.categoria] ?? 0) + c; }
  }
  return { ...t, risparmio: t.entrate - t.spese };
}
export function saldi(righe) {
  const m = new Map();
  for (const r of righe) {
    if (!(r.tipo in SEGNO)) continue;
    const k = r.persona.toLowerCase();
    const s = m.get(k) ?? { persona: r.persona, saldo: 0 };
    s.saldo += SEGNO[r.tipo] * centesimi(r.importo);
    m.set(k, s);
  }
  return [...m.values()].sort((a, b) => b.saldo - a.saldo);
}
