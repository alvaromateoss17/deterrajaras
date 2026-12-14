#!/usr/bin/env node
/**
 * Genera el JSON-LD de todas las páginas: un único bloque @graph por página.
 *
 *   node scripts/datos-estructurados.mjs              escribe los archivos
 *   node scripts/datos-estructurados.mjs --comprobar  no escribe; falla si algo no está al día
 *
 * De dónde sale cada dato:
 *   - negocio, persona y jerarquías ........ scripts/negocio.json
 *   - nombre, descripción, URL e imagen .... <title>, meta description, canonical, og:image
 *   - migas, firma, FAQ y listados ......... lo que se VE en la página
 *   - fechas, imagen, about y keywords de un artículo: su JSON-LD actual
 *
 * Para un artículo nuevo basta con que traiga un Article o BlogPosting con
 * datePublished y dateModified: el resto se normaliza aquí.
 * Se puede ejecutar las veces que haga falta (el resultado no cambia).
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { medirImagen } from './medir-imagen.mjs';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONF = JSON.parse(readFileSync(join(RAIZ, 'scripts', 'negocio.json'), 'utf8'));
const BASE = CONF.base;
const COMPROBAR = process.argv.includes('--comprobar');
const WEBSITE = `${BASE}/#website`;
const NEGOCIO = CONF.negocio['@id'];
const PERSONA = CONF.persona['@id'];

// ── HTML: árbol mínimo, solo para leer lo que se ve ──────────────────────
const VACIOS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const TROZOS = /<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1\s*>|<!DOCTYPE[^>]*>|<\/?[a-zA-Z](?:"[^"]*"|'[^']*'|[^'">])*>|[^<]+|</gi;
const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsaquo: '›', lsaquo: '‹', euro: '€', hellip: '…', middot: '·' };
const desescapar = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (todo, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1));
  return ENTIDADES[e] ?? todo;
});
const atributos = (etiqueta) => Object.fromEntries(
  [...etiqueta.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => [m[1].toLowerCase(), desescapar(m[2] ?? m[3])]),
);

function arbol(html) {
  const raiz = { tag: '#', attrs: {}, hijos: [] };
  const pila = [raiz];
  for (const [t, ignorado] of html.matchAll(TROZOS)) {
    if (ignorado || t.startsWith('<!')) continue;
    const nombre = /^<\/?([a-zA-Z][\w-]*)/.exec(t)?.[1].toLowerCase();
    const padre = pila[pila.length - 1];
    if (!nombre) { padre.hijos.push(t); continue; }
    if (t.startsWith('</')) {
      const i = pila.map((n) => n.tag).lastIndexOf(nombre);
      if (i > 0) pila.length = i;
      continue;
    }
    const nodo = { tag: nombre, attrs: atributos(t), hijos: [] };
    padre.hijos.push(nodo);
    if (!VACIOS.has(nombre) && !t.endsWith('/>')) pila.push(nodo);
  }
  return raiz;
}

const EN_BLOQUE = new Set(['p', 'div', 'li', 'ul', 'ol', 'br', 'h2', 'h3', 'h4', 'table', 'tr', 'td', 'th']);
const crudo = (n) => (typeof n === 'string' ? n : n.tag === 'svg' ? '' : (EN_BLOQUE.has(n.tag) ? ` ${n.hijos.map(crudo).join('')} ` : n.hijos.map(crudo).join('')));
const texto = (n) => (n ? desescapar(crudo(n)).replace(/\s+/g, ' ').trim() : '');
const clases = (n) => (n.attrs?.class ?? '').split(/\s+/);
function buscar(n, cumple, salida = []) {
  for (const h of n.hijos) {
    if (typeof h === 'string') continue;
    if (cumple(h)) salida.push(h);
    buscar(h, cumple, salida);
  }
  return salida;
}
const primero = (n, cumple) => buscar(n, cumple)[0];

// ── Lectura de lo visible ────────────────────────────────────────────────
/** Pares pregunta/respuesta visibles, en los cuatro formatos que usa la web. */
function preguntas(dom) {
  const pares = [];
  const vistos = new Set();
  const anadir = (q, a) => {
    if (q && a && !vistos.has(q)) { vistos.add(q); pares.push([q, a]); }
  };
  const contenedores = buscar(dom, (n) => clases(n).some((c) => ['faq', 'faq-section', 'faq-list', 'camadas-faq'].includes(c)));
  for (const c of contenedores) {
    for (const d of buscar(c, (n) => n.tag === 'details')) {
      anadir(texto(primero(d, (n) => n.tag === 'summary')), texto({ tag: 'div', attrs: {}, hijos: d.hijos.filter((h) => h.tag !== 'summary') }));
    }
    for (const item of buscar(c, (n) => clases(n).includes('faq-item'))) {
      anadir(texto(primero(item, (n) => n.tag === 'button')), texto(primero(item, (n) => clases(n).some((k) => k === 'faq-a' || k === 'faq-body'))));
    }
    for (const padre of [c, ...buscar(c, () => true)]) {
      let pregunta = '';
      let respuesta = [];
      for (const h of padre.hijos) {
        if (typeof h === 'string') continue;
        if (/^h[234]$/.test(h.tag)) {
          anadir(pregunta, respuesta.join(' '));
          pregunta = h.tag === 'h2' ? '' : texto(h);
          respuesta = [];
        } else if (pregunta && ['p', 'ul', 'ol'].includes(h.tag)) {
          respuesta.push(texto(h));
        }
      }
      anadir(pregunta, respuesta.join(' '));
    }
  }
  return pares;
}

/** Migas visibles: [[nombre, url]] sin "Inicio". */
function migasVisibles(dom, url) {
  const caja = primero(dom, (n) => clases(n).some((c) => /^(cat-)?(breadcrumb(-inner)?|migas)$/.test(c)));
  if (!caja) return null;
  const interior = primero(caja, (n) => clases(n).some((c) => c.endsWith('breadcrumb-inner'))) ?? caja;
  const enlaces = buscar(interior, (n) => n.tag === 'a');
  const actual = primero(interior, (n) => clases(n).includes('current') || n.attrs['aria-current'] === 'page')
    ?? interior.hijos.filter((h) => typeof h !== 'string' && h.tag !== 'a' && !clases(h).includes('sep')).pop();
  const migas = enlaces.map((a) => [texto(a), new URL(a.attrs.href, url).href]).filter(([, u]) => u !== `${BASE}/`);
  const ultimo = actual ? texto(actual) : interior.hijos.filter((h) => typeof h === 'string').join('').split(/[›/]/).pop().trim();
  if (!ultimo) return null;
  return [...migas, [desescapar(ultimo), url]];
}

/** URLs de las tarjetas visibles de un listado. */
function tarjetas(dom, url) {
  const enlaces = buscar(dom, (n) => clases(n).includes('camada-card'));
  for (const t of buscar(dom, (n) => clases(n).includes('article-card'))) {
    const a = primero(t, (n) => n.tag === 'a' && clases(n).includes('card-link')) ?? primero(t, (n) => n.tag === 'a');
    if (a) enlaces.push(a);
  }
  return [...new Set(enlaces.map((a) => new URL(a.attrs.href, url).href))];
}

// ── Construcción del grafo ───────────────────────────────────────────────
function imagen(ruta, extra = {}) {
  const url = /^https?:/.test(ruta) ? ruta : `${BASE}/${ruta.replace(/^\//, '')}`;
  const m = url.startsWith(`${BASE}/`) ? medirImagen(join(RAIZ, decodeURI(url.slice(BASE.length + 1)))) : null;
  return { '@type': 'ImageObject', url, contentUrl: url, ...(m && { width: m.w, height: m.h }), ...extra };
}

const ref = (id) => ({ '@id': id });
/** Google pide hora y zona. A una fecha sin hora se le pone la convención de la
 *  web (mediodía en Madrid); el día no cambia. */
const DESFASE = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Madrid', timeZoneName: 'longOffset' });
const fecha = (f) => (/^\d{4}-\d\d-\d\d$/.test(f ?? '')
  ? `${f}T12:00:00${DESFASE.formatToParts(new Date(`${f}T12:00:00Z`)).find((p) => p.type === 'timeZoneName').value.slice(3)}`
  : f);
const sinVacios = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)));
const esTipo = (n, ...tipos) => [n['@type']].flat().some((t) => tipos.includes(t));

function negocio() {
  return { ...CONF.negocio, logo: imagen(CONF.logo), image: CONF.fotosNegocio.map((f) => imagen(f)) };
}

function generar(html) {
  const meta = (re) => desescapar(re.exec(html)?.[1] ?? '').trim();
  const url = meta(/<link rel="canonical"[^>]*href="([^"]*)"/);
  if (!url.startsWith(`${BASE}/`)) return null;
  if (/<meta name="robots" content="[^"]*noindex/.test(html)) return null;
  const ruta = url.slice(BASE.length) || '/';
  const conf = CONF.paginas[ruta] ?? {};
  if (conf.sinMarcado) return null;

  const anteriores = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .flatMap((m) => [JSON.parse(m[1])].flat())
    .flatMap((n) => n['@graph'] ?? [n]);
  const dom = arbol(html);
  const h1 = texto(primero(dom, (n) => n.tag === 'h1'));
  const descripcion = meta(/<meta name="description" content="([^"]*)"/);
  const og = meta(/<meta property="og:image" content="([^"]*)"/);
  const idPagina = `${url}#webpage`;

  const articulo = anteriores.find((n) => esTipo(n, 'Article', 'BlogPosting'));
  const coleccion = conf.tipo === 'CollectionPage' || ruta.startsWith('/blog/categoria/');

  // Solo se declaran migas donde la página las muestra.
  const migas = ruta === '/' ? null : migasVisibles(dom, url);

  const pagina = {
    '@type': coleccion ? 'CollectionPage' : 'WebPage',
    '@id': idPagina,
    url,
    name: meta(/<title>([\s\S]*?)<\/title>/),
    description: descripcion,
    inLanguage: 'es-ES',
    isPartOf: ref(WEBSITE),
  };
  if (conf.sobreNegocio || ruta.startsWith('/camadas/')) pagina.about = ref(NEGOCIO);
  if (og && !og.endsWith('/favicon.png')) {
    const alt = meta(/<meta property="og:image:alt" content="([^"]*)"/);
    pagina.primaryImageOfPage = imagen(og, alt ? { caption: alt } : {});
  }
  if (conf.imagenes) pagina.image = conf.imagenes.map((i) => imagen(i.ruta, { caption: i.caption }));
  if (migas) pagina.breadcrumb = ref(`${url}#breadcrumb`);
  if (coleccion) {
    const urls = tarjetas(dom, url);
    if (urls.length) {
      pagina.mainEntity = {
        '@type': 'ItemList',
        numberOfItems: urls.length,
        itemListElement: urls.map((u, i) => ({ '@type': 'ListItem', position: i + 1, url: u })),
      };
    }
  }

  const grafo = [
    { '@type': 'WebSite', '@id': WEBSITE, url: `${BASE}/`, name: 'Deterrajaras', inLanguage: 'es-ES', publisher: ref(NEGOCIO) },
    negocio(),
    pagina,
  ];
  // La ficha de Juanra solo va en las páginas que le nombran.
  if (/\bJuanra\b/.test(texto(dom))) grafo.splice(2, 0, CONF.persona);

  if (migas) {
    grafo.push({
      '@type': 'BreadcrumbList',
      '@id': `${url}#breadcrumb`,
      itemListElement: [['Inicio', `${BASE}/`], ...migas].map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })),
    });
  }

  if (articulo) {
    const previa = [articulo.image].flat()[0];
    const foto = (typeof previa === 'string' ? previa : previa?.url) ?? (og && !og.endsWith('/favicon.png') ? og : null);
    // La autoría es la que firma la página: si pone "Juanra", la persona; si no, el criadero.
    const firma = texto(primero(dom, (n) => clases(n).includes('article-meta')));
    grafo.push(sinVacios({
      '@type': 'BlogPosting',
      '@id': `${url}#article`,
      headline: h1,
      description: descripcion,
      image: foto ? imagen(foto, previa?.caption ? { caption: previa.caption } : {}) : undefined,
      datePublished: fecha(articulo.datePublished),
      dateModified: fecha(articulo.dateModified),
      author: ref(/\bJuanra\b/.test(firma) ? PERSONA : NEGOCIO),
      publisher: ref(NEGOCIO),
      mainEntityOfPage: ref(idPagina),
      about: [articulo.about ?? []].flat().map((a) => (typeof a === 'string' ? { '@type': 'Thing', name: a } : a)),
      keywords: articulo.keywords,
      inLanguage: 'es-ES',
    }));
  }

  if (anteriores.some((n) => esTipo(n, 'FAQPage'))) {
    const pares = preguntas(dom);
    if (!pares.length) throw new Error('declara FAQPage pero no se encuentran preguntas visibles');
    grafo.push({
      '@type': 'FAQPage',
      '@id': `${url}#faq`,
      isPartOf: ref(idPagina),
      mainEntity: pares.map(([name, respuesta]) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text: respuesta } })),
    });
  }
  return grafo;
}

// ── Escritura ────────────────────────────────────────────────────────────
const ABRE = '<!-- datos:estructurados (generado por scripts/datos-estructurados.mjs) -->';
const CIERRA = '<!-- /datos:estructurados -->';

function aplicar(html, grafo) {
  // Un nodo por línea; "<" escapado para que ningún texto pueda cerrar el <script>.
  const json = `{"@context":"https://schema.org","@graph":[\n${grafo.map((n) => JSON.stringify(n).replace(/</g, '\\u003c')).join(',\n')}\n]}`;
  const bloque = `${ABRE}\n<script type="application/ld+json">\n${json}\n</script>\n${CIERRA}`;
  // Se quita tanto el bloque generado como cualquier JSON-LD suelto (ya leído
  // por generar()), y queda uno solo donde estaba el primero.
  const viejos = /(?:<!-- datos:estructurados[\s\S]*?<!-- \/datos:estructurados -->|[ \t]*<script type="application\/ld\+json">[\s\S]*?<\/script>[ \t]*)\n?/g;
  let puesto = false;
  const salida = html.replace(viejos, () => {
    if (puesto) return '';
    puesto = true;
    return `${bloque}\n`;
  });
  return puesto ? salida : html.replace('</head>', () => `${bloque}\n</head>`);
}

// Avisa (sin tumbar el build) si las medidas declaradas para compartir no son
// las del archivo.
function revisarMedidasOg(archivo, html) {
  const valor = (p) => new RegExp(`<meta property="${p}" content="([^"]*)"`).exec(html)?.[1];
  const [og, w, h] = ['og:image', 'og:image:width', 'og:image:height'].map(valor);
  if (!og || !w || !h) return;
  const real = imagen(og);
  if (real.width && (real.width !== Number(w) || real.height !== Number(h))) {
    console.warn(`[datos] ${archivo}: og:image declara ${w}x${h} y la imagen mide ${real.width}x${real.height}`);
  }
}

function paginas() {
  const lista = (dir) => readdirSync(join(RAIZ, dir), { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.html'))
    .map((e) => (dir === '.' ? e.name : `${dir}/${e.name}`));
  return ['.', 'blog', 'blog/categoria', 'camadas'].flatMap(lista)
    .filter((f) => !['camada-detalle.html', 'vista-previa.html', '404.html'].includes(f) && !f.startsWith('google'));
}

let cambiadas = 0;
let fallos = 0;
for (const archivo of paginas()) {
  try {
    const bytes = readFileSync(join(RAIZ, archivo));
    const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
    const original = bytes.toString('utf8', bom ? 3 : 0);
    const crlf = original.includes('\r\n');
    const html = original.replace(/\r\n/g, '\n');
    revisarMedidasOg(archivo, html);
    const grafo = generar(html);
    if (!grafo) continue;
    const nuevo = aplicar(html, grafo);
    if (nuevo === html) continue;
    cambiadas++;
    if (COMPROBAR) { console.log(`[datos] desactualizada: ${archivo}`); continue; }
    writeFileSync(join(RAIZ, archivo), (bom ? '﻿' : '') + (crlf ? nuevo.replace(/\n/g, '\r\n') : nuevo));
  } catch (e) {
    // Una página con problemas se publica como está: nunca tumba la web.
    fallos++;
    console.warn(`[datos] ${archivo}: ${e.message}`);
  }
}
console.log(`[datos] ${cambiadas} páginas ${COMPROBAR ? 'desactualizadas' : 'actualizadas'}, ${fallos} con error`);
if (COMPROBAR && (cambiadas || fallos)) process.exit(1);
