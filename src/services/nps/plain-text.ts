/**
 * @fileoverview Convert NPS prose to plain text, keeping literal non-markup content intact.
 * @module services/nps/plain-text
 */
/** The character references NPS emits, and the character each denotes. */
const HTML_ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
  '&colon;': ':',
  '&Tab;': '\t',
  '&NewLine;': '\n',
};

const HTML_ENTITY = /&(?:nbsp|amp|lt|gt|quot|apos|colon|Tab|NewLine|#\d+|#[xX][\da-fA-F]+);/g;

function decode(value: string): string {
  if (!value.includes('&')) return value;
  return value.replace(HTML_ENTITY, (ref) => {
    if (ref[1] !== '#') return HTML_ENTITIES[ref] ?? ref;
    const hex = ref[2]?.toLowerCase() === 'x';
    const n = Number.parseInt(ref.slice(hex ? 3 : 2, -1), hex ? 16 : 10);
    return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : ref;
  });
}

interface Tag {
  end: number;
  start: number;
}

/**
 * Collect disjoint markup spans before interpreting any tag. When an outer
 * tag closes, discard its interior spans in constant time. A literal less-than
 * sign cancels pending openers without discarding already complete tags.
 */
function markup(value: string): Tag[] {
  const tags: Tag[] = [];
  const open: { start: number; count: number }[] = [];
  const quoted = /=\s*(?:"[^"<]*"|'[^'<]*')/y;
  let commentsClosed = true;
  for (let i = value.indexOf('<'); i >= 0 && i < value.length; i++) {
    const ch = value[i];
    if (ch === '<') {
      if (commentsClosed && value.startsWith('<!--', i)) {
        const end = value.indexOf('-->', i + 4);
        if (end !== -1) {
          tags.push({ start: i, end: end + 3 });
          i = end + 2;
          continue;
        }
        commentsClosed = false;
      }
      if (/[A-Za-z/!?]/.test(value.charAt(i + 1))) open.push({ start: i, count: tags.length });
      else open.length = 0;
    } else if (ch === '=' && open.length) {
      quoted.lastIndex = i;
      if (quoted.test(value)) i = quoted.lastIndex - 1;
    } else if (ch === '>') {
      const opener = open.pop();
      if (opener) {
        tags.length = opener.count;
        tags.push({ start: opener.start, end: i + 1 });
      }
    }
  }
  return tags;
}

/** Match whole attributes so titles and data attributes cannot supply a link. */
function attributes(source: string): Map<string, string> {
  const fields = new Map<string, string>();
  const attribute = /\s+([^\s="'/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/gy;
  for (const match of source.matchAll(attribute)) {
    const key = match[1]?.toLowerCase();
    if ((key === 'href' || key === 'src' || key === 'alt') && !fields.has(key)) {
      fields.set(key, decode(match[2] ?? match[3] ?? match[4] ?? '').trim());
    }
  }
  return fields;
}

function address(fields: Map<string, string>, key: 'href' | 'src'): string | undefined {
  const raw = fields.get(key);
  if (!raw) return;
  const url = URL.parse(raw, 'https://www.nps.gov/');
  if (!url) return;
  if (key === 'href' && (url.protocol === 'mailto:' || url.protocol === 'tel:')) return raw;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  return /^https?:\/\//i.test(raw) ? raw : url.href;
}

/** Text that stays attached to a preceding address. Anything else needs a space. */
const ATTACHED = /^[\s.,;:!?%)\]}'"’”…/–—-]/;

const BLOCK = /^(?:p|br|hr|h[1-6]|li|ul|ol|div|section|article|blockquote|tr|table)$/;

/** Convert NPS HTML to prose. Decode references once, after recognizing markup. */
export function plainText(value: string | undefined | null): string {
  if (!value) return '';
  if (!value.includes('>')) return decode(value);
  const tags = markup(value);
  if (!tags.length) return decode(value);

  const out: string[] = [];
  let itemPending = false;
  let afterAddress = false;
  function append(text: string) {
    if (!text) return;
    if (itemPending && text.trim()) itemPending = false;
    if (afterAddress && !ATTACHED.test(text)) out.push(' ');
    afterAddress = false;
    out.push(text.replace(/\s+/g, ' '));
  }

  let anchor: { index: number; target: string } | undefined;
  function finishLink() {
    if (!anchor) return;
    const label = out.slice(anchor.index).join('').trim();
    if (!label) append(anchor.target);
    else if (label !== anchor.target) out.push(` (${anchor.target})`);
    afterAddress = true;
    anchor = undefined;
  }

  let cursor = 0;
  for (const { start, end } of tags) {
    append(decode(value.slice(cursor, start)));
    cursor = end;
    const tag = value.slice(start + 1, end - 1);
    const closing = tag.startsWith('/');
    const name = /^\/?([a-z0-9]+)(?=[\s/]|$)/i.exec(tag)?.[1]?.toLowerCase();
    if (name === 'a') {
      finishLink();
      if (!closing) {
        const target = address(attributes(tag.slice(1)), 'href');
        if (target) anchor = { index: out.length, target };
      }
    } else if (name === 'img' && !closing) {
      const fields = attributes(tag.slice(3));
      const alt = fields.get('alt');
      const source = address(fields, 'src');
      append(alt || source || '');
      if (alt && source && alt !== source) append(` (${source})`);
      if (source) afterAddress = true;
    } else if (name && BLOCK.test(name)) {
      if (!itemPending || name === 'li') out.push('\n');
      if (name === 'li') {
        itemPending = !closing;
        if (itemPending) out.push('- ');
      }
    } else if (!name || name === 'td' || name === 'th') {
      out.push(' ');
    }
  }
  append(decode(value.slice(cursor)));
  finishLink();
  return out
    .join('')
    .replace(/\s+/g, (space) => (space.includes('\n') ? '\n' : ' '))
    .trim();
}
