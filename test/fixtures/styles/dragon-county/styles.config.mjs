// Style Dictionary build: src/kit/styles.tokens.json (W3C design tokens 2025.10) -> src/kit/tokens.css.
//
//   npm run styles      writes src/kit/tokens.css (built output: never edit it by hand; tests/stylesFile.test.ts
//                       fails when it differs from a fresh build)
//
// buildStyles(tokens?) returns the CSS without writing; slotOf(token, groups) reads a token's fixed/open mark.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import StyleDictionary from 'style-dictionary';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = path.join(ROOT, 'src', 'kit', 'styles.tokens.json');
const OUT = path.join(ROOT, 'src', 'kit', 'tokens.css');
const BASE = path.join(ROOT, 'src', 'kit', 'tokens.base.css');
const PALETTES = 'palette';

/** A token's mark: its own $extensions.dc.slot, else the nearest group's (groups listed outermost first). */
export function slotOf(token, groups) {
  for (const node of [token, ...[...groups].reverse()]) {
    const slot = node?.$extensions?.dc?.slot;
    if (slot !== undefined) {
      if (slot !== 'open' && slot !== 'fixed') throw new Error(`slot "${slot}" is neither open nor fixed`);
      return slot;
    }
  }
  throw new Error('a token with no fixed/open mark on it or its groups');
}

const isRef = v => typeof v === 'string' && /^\{[^}]+\}$/.test(v);
const varOf = ref => `var(--dc-${ref.slice(1, -1).split('.').at(-1)})`;

function color(c) {
  if (typeof c === 'string') return isRef(c) ? varOf(c) : c;
  if (c.colorSpace !== 'srgb') throw new Error(`colour space ${c.colorSpace}: only srgb is built`);
  const rgb = c.components.map(x => Math.round(x * 255));
  const hex = '#' + rgb.map(x => x.toString(16).padStart(2, '0')).join('');
  if (c.hex && c.hex.toLowerCase() !== hex) throw new Error(`colour ${c.hex} does not match its components (${hex})`);
  return c.alpha === undefined || c.alpha === 1 ? hex : `rgb(${rgb.join(' ')} / ${c.alpha})`;
}
// 2025.10 dimensions are px or rem; --dc-role-track's em is the one value outside it, so em is let through too.
function dimension(d) {
  if (isRef(d)) return varOf(d);
  if (!['px', 'rem', 'em'].includes(d.unit)) throw new Error(`dimension unit ${d.unit}`);
  return d.value === 0 ? '0' : `${d.value}${d.unit}`;
}
function shadow(s) {
  return (Array.isArray(s) ? s : [s]).map(l => [
    dimension(l.offsetX), dimension(l.offsetY), dimension(l.blur),
    ...(l.spread && l.spread.value !== 0 ? [dimension(l.spread)] : []),
    color(l.color), ...(l.inset ? ['inset'] : []),
  ].join(' ')).join(', ');
}
const PRINT = {
  color,
  dimension,
  shadow,
  duration: d => `${d.value}${d.unit}`,
  cubicBezier: b => `cubic-bezier(${b.join(', ')})`,
  number: n => String(n),
  fontFamily: f => (Array.isArray(f) ? f : [f]).map(n => (/\s/.test(n) ? `'${n}'` : n)).join(', '),
};
/** A DTCG value as CSS; a reference becomes var(--dc-<name>), so a theme's slot reaches every alias of it. */
function css(value, type) {
  if (isRef(value)) return varOf(value);
  const print = PRINT[type];
  if (!print) throw new Error(`no CSS for $type ${type}`);
  return print(value);
}

/** Walks the styles file: each token with its CSS name, group chain and the comment heading its group. */
function* tokensOf(node, groups = [], at = []) {
  for (const [key, child] of Object.entries(node)) {
    if (key.startsWith('$') || typeof child !== 'object' || child === null) continue;
    if ('$value' in child) yield { key, token: child, groups: [...groups, node], path: [...at, key] };
    else if (!(groups.length === 0 && key === PALETTES)) yield* tokensOf(child, [...groups, node], [...at, key]);
  }
}

function render(file, dictionary) {
  const built = new Map(dictionary.allTokens.map(t => [t.path.join('.'), t]));
  const valueOf = (pathKey, type) => {
    const t = built.get(pathKey);
    if (!t) throw new Error(`Style Dictionary dropped ${pathKey}`);
    return isRef(t.original.$value) || (type === 'shadow' && JSON.stringify(t.original.$value).includes('{'))
      ? css(t.original.$value, type) : t.$value;
  };
  const blocks = file.$extensions.dc.blocks;
  const decls = new Map(blocks.map(b => [b.name, []]));
  const open = new Map();
  const names = new Set();
  let lastGroup;
  for (const { key, token, groups, path: p } of tokensOf(file)) {
    if (names.has(key)) throw new Error(`two tokens named --dc-${key}`);
    names.add(key);
    const type = token.$type;
    const slot = slotOf(token, groups);
    if (slot === 'open') {
      if (type !== 'color') throw new Error(`--dc-${key} is open but not a colour: only colours are open in Dragon County`);
      open.set(key, type);
    }
    const group = groups.at(-1);
    const block = group.$extensions?.dc?.block ?? 'root';
    const lines = decls.get(block);
    if (!lines) throw new Error(`--dc-${key}: no block ${block}`);
    if (group !== lastGroup && group.$description && block === 'root') lines.push('', `/* ${group.$description} */`);
    lastGroup = group;
    if (token.$description) lines.push(`/* ${token.$description} */`);
    lines.push(`--dc-${key}: ${valueOf(p.join('.'), type)};`);
    for (const [b, v] of Object.entries(token.$extensions?.dc?.at ?? {})) {
      if (!decls.has(b)) throw new Error(`--dc-${key}: no block ${b}`);
      decls.get(b).push(`--dc-${key}: ${css(v, type)};`);
    }
  }

  const out = ['/*', ' * Built by `npm run styles` (styles.config.mjs) from src/kit/styles.tokens.json, then src/kit/tokens.base.css.', ' * Do not edit: change the styles file and build again.', ' */'];
  const rule = (selector, lines, indent) => {
    const pad = ' '.repeat(indent);
    const body = lines[0] === '' ? lines.slice(1) : lines;
    return [`${pad}${selector} {`, ...body.map(l => (l ? `${pad}  ${l}` : '')), `${pad}}`];
  };
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!decls.get(b.name).length) throw new Error(`block ${b.name} has no values`);
    out.push('');
    if (b.$description) out.push(`/* ${b.$description} */`);
    if (!b.at) { out.push(...rule(b.selector, decls.get(b.name), 0)); continue; }
    out.push(`${b.at} {`);
    for (; i < blocks.length && blocks[i].at === b.at; i++) {
      if (blocks[i] !== b && blocks[i].$description) out.push(`  /* ${blocks[i].$description} */`);
      out.push(...rule(blocks[i].selector, decls.get(blocks[i].name), 2));
    }
    i--;
    out.push('}');
  }

  const want = [...open.keys()].sort().join(',');
  for (const [name, palette] of Object.entries(file[PALETTES])) {
    if (name.startsWith('$')) continue;
    const fills = Object.keys(palette).filter(k => !k.startsWith('$'));
    if ([...fills].sort().join(',') !== want) {
      const missing = [...open.keys()].filter(k => !fills.includes(k));
      const extra = fills.filter(k => !open.has(k));
      throw new Error(`theme ${name} must fill every open slot and nothing else (missing: ${missing.join(' ')}; not open: ${extra.join(' ')})`);
    }
    const lines = fills.map(k => {
      if (palette[k].$type !== open.get(k)) throw new Error(`theme ${name}: --dc-${k} is a ${palette[k].$type}, its slot a ${open.get(k)}`);
      return `--dc-${k}: ${valueOf(`${PALETTES}.${name}.${k}`, open.get(k))};`;
    });
    out.push('');
    if (palette.$description) out.push(`/* ${palette.$description} */`);
    out.push(...rule(file.$extensions.dc.paletteSelector.replace('{palette}', name), lines, 0));
  }
  return out.join('\n') + '\n';
}

/** The built tokens.css for a styles file (the one in src/kit unless given), without writing it. */
export async function buildStyles(tokens = JSON.parse(readFileSync(SOURCE, 'utf8'))) {
  const sd = new StyleDictionary({
    tokens,
    usesDtcg: true,
    log: { verbosity: 'silent', warnings: 'error', errors: { brokenReferences: 'throw' } },
    hooks: {
      transforms: {
        'dc/name': { type: 'name', transform: t => (t.path[0] === PALETTES ? t.path.join('-') : `dc-${t.path.at(-1)}`) },
        'dc/css': { type: 'value', transitive: true, filter: t => t.$type in PRINT, transform: t => css(t.$value, t.$type) },
      },
      formats: { 'dc/tokens.css': ({ dictionary }) => render(tokens, dictionary) },
    },
    platforms: { css: { transforms: ['dc/name', 'dc/css'], files: [{ destination: 'tokens.css', format: 'dc/tokens.css' }] } },
  });
  const [file] = await sd.formatPlatform('css');
  return `${file.output}\n${readFileSync(BASE, 'utf8')}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(OUT, await buildStyles());
  console.log(`styles: wrote ${path.relative(process.cwd(), OUT)}`);
}
