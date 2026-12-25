/**
 * zeta の紹介文プレビュー用 Markdown パーサ（自前実装）。
 *
 * zeta は CommonMark 準拠で読み取るため、特に強調（* / _）は
 * CommonMark の flanking rules（記号の内側・外側の文字で開閉可否が
 * 決まる規則）どおりに判定する。日本語の「」や！？、カッコと
 * 組み合わせたときに効かなくなるケースもそのまま再現する。
 *
 * zeta で使えない記法（リンク・画像・表・チェックボックス・HTML）も
 * zeta での見え方に合わせて処理する。
 */

export type MdInline =
  | { type: 'text'; text: string }
  | { type: 'break' }
  | { type: 'code'; text: string }
  | { type: 'strong'; children: MdInline[] }
  | { type: 'em'; children: MdInline[] }
  | { type: 'strike'; children: MdInline[] };

export type MdBlock =
  | { type: 'heading'; level: 1 | 2 | 3; children: MdInline[] }
  | { type: 'paragraph'; children: MdInline[] }
  | { type: 'quote'; children: MdBlock[] }
  | { type: 'list'; ordered: boolean; start: number; items: MdBlock[][] }
  | { type: 'codeBlock'; text: string }
  | { type: 'hr' };

/* ------------------------------------------------------------------ */
/* インライン解析                                                      */
/* ------------------------------------------------------------------ */

const ASCII_PUNCT = /[!-/:-@\[-`{-~]/;
const UNICODE_WS = /\s/;
const UNICODE_PUNCT = /[\p{P}\p{S}]/u;

function isWs(ch: string | undefined): boolean {
  return ch === undefined || UNICODE_WS.test(ch);
}

function isPunct(ch: string | undefined): boolean {
  return ch !== undefined && UNICODE_PUNCT.test(ch);
}

/** CommonMark の left-flanking / right-flanking 判定 */
function flanking(
  before: string | undefined,
  after: string | undefined,
): { left: boolean; right: boolean } {
  const beforeWs = isWs(before);
  const afterWs = isWs(after);
  const beforePunct = isPunct(before);
  const afterPunct = isPunct(after);
  return {
    left: !afterWs && (!afterPunct || beforeWs || beforePunct),
    right: !beforeWs && (!beforePunct || afterWs || afterPunct),
  };
}

type InlineNode =
  | { kind: 'node'; node: MdInline }
  | {
      kind: 'delim';
      char: '*' | '_' | '~';
      length: number;
      canOpen: boolean;
      canClose: boolean;
      active: boolean;
    };

function textNode(text: string): InlineNode {
  return { kind: 'node', node: { type: 'text', text } };
}

/**
 * リンク・画像の終端（](...) 部分）を探す。
 * 見つかれば全体の終端位置を返す。
 */
function scanLinkDestination(
  text: string,
  bracketEnd: number,
): number | null {
  // bracketEnd は ']' の位置
  let i = bracketEnd + 1;
  if (text[i] !== '(') return null;
  i += 1;
  while (i < text.length && /[ \t\n]/.test(text[i])) i += 1;
  if (text[i] === '<') {
    const gt = text.indexOf('>', i + 1);
    if (gt === -1) return null;
    i = gt + 1;
  } else {
    let depth = 0;
    while (i < text.length) {
      const ch = text[i];
      if (ch === '\\' && ASCII_PUNCT.test(text[i + 1] ?? '')) {
        i += 2;
        continue;
      }
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        if (depth === 0) break;
        depth -= 1;
      } else if (/[ \t\n]/.test(ch)) break;
      i += 1;
    }
  }
  while (i < text.length && /[ \t\n]/.test(text[i])) i += 1;
  // 任意のタイトル "..." / '...' / (...)
  const quote = text[i];
  if (quote === '"' || quote === "'" || quote === '(') {
    const close = quote === '(' ? ')' : quote;
    const end = text.indexOf(close, i + 1);
    if (end === -1) return null;
    i = end + 1;
    while (i < text.length && /[ \t\n]/.test(text[i])) i += 1;
  }
  if (text[i] !== ')') return null;
  return i + 1;
}

/** '[' に対応する ']' の位置を探す（入れ子・コード・エスケープ考慮） */
function scanBracketEnd(text: string, start: number): number | null {
  let depth = 0;
  let i = start;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\' && ASCII_PUNCT.test(text[i + 1] ?? '')) {
      i += 2;
      continue;
    }
    if (ch === '`') {
      let run = 0;
      while (text[i + run] === '`') run += 1;
      const close = findCodeSpanClose(text, i + run, run);
      i = close === null ? i + run : close + run;
      continue;
    }
    if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return null;
}

function findCodeSpanClose(
  text: string,
  from: number,
  runLength: number,
): number | null {
  let i = from;
  while (i < text.length) {
    if (text[i] === '`') {
      let run = 0;
      while (text[i + run] === '`') run += 1;
      if (run === runLength) return i;
      i += run;
    } else {
      i += 1;
    }
  }
  return null;
}

function tokenizeInline(text: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let buf = '';
  const flush = () => {
    if (buf) {
      nodes.push(textNode(buf));
      buf = '';
    }
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];

    // エスケープ: \* などは記号そのまま
    if (ch === '\\' && ASCII_PUNCT.test(text[i + 1] ?? '')) {
      buf += text[i + 1];
      i += 2;
      continue;
    }

    // 改行はそのまま改行
    if (ch === '\n') {
      flush();
      nodes.push({ kind: 'node', node: { type: 'break' } });
      i += 1;
      continue;
    }

    // インラインコード
    if (ch === '`') {
      let run = 0;
      while (text[i + run] === '`') run += 1;
      const close = findCodeSpanClose(text, i + run, run);
      if (close === null) {
        buf += '`'.repeat(run);
        i += run;
        continue;
      }
      flush();
      let content = text.slice(i + run, close).replace(/\n/g, ' ');
      if (
        content.length >= 2 &&
        content.startsWith(' ') &&
        content.endsWith(' ') &&
        content.trim() !== ''
      ) {
        content = content.slice(1, -1);
      }
      nodes.push({ kind: 'node', node: { type: 'code', text: content } });
      i = close + run;
      continue;
    }

    // 画像 ![説明](URL) は消える / リンク [文字](URL) は文字だけ残る
    if (ch === '!' && text[i + 1] === '[') {
      const bracketEnd = scanBracketEnd(text, i + 1);
      const destEnd =
        bracketEnd === null ? null : scanLinkDestination(text, bracketEnd);
      if (destEnd !== null) {
        i = destEnd;
        continue;
      }
      buf += ch;
      i += 1;
      continue;
    }
    if (ch === '[') {
      const bracketEnd = scanBracketEnd(text, i);
      const destEnd =
        bracketEnd === null ? null : scanLinkDestination(text, bracketEnd);
      if (destEnd !== null && bracketEnd !== null) {
        flush();
        const inner = parseInline(text.slice(i + 1, bracketEnd));
        for (const node of inner) nodes.push({ kind: 'node', node });
        i = destEnd;
        continue;
      }
      buf += ch;
      i += 1;
      continue;
    }

    // 強調・取り消し線の区切り記号
    if (ch === '*' || ch === '_' || ch === '~') {
      let run = 0;
      while (text[i + run] === ch) run += 1;
      const before = i > 0 ? text[i - 1] : undefined;
      const after = i + run < text.length ? text[i + run] : undefined;
      const { left, right } = flanking(before, after);
      let canOpen: boolean;
      let canClose: boolean;
      if (ch === '_') {
        canOpen = left && (!right || isPunct(before));
        canClose = right && (!left || isPunct(after));
      } else {
        canOpen = left;
        canClose = right;
      }
      flush();
      nodes.push({
        kind: 'delim',
        char: ch,
        length: run,
        canOpen,
        canClose,
        active: true,
      });
      i += run;
      continue;
    }

    buf += ch;
    i += 1;
  }
  flush();
  return nodes;
}

function nodesToInline(nodes: InlineNode[]): MdInline[] {
  const out: MdInline[] = [];
  for (const n of nodes) {
    if (n.kind === 'delim') {
      if (n.length > 0) out.push({ type: 'text', text: n.char.repeat(n.length) });
    } else {
      out.push(n.node);
    }
  }
  // 隣り合うテキストを結合
  const merged: MdInline[] = [];
  for (const node of out) {
    const prev = merged[merged.length - 1];
    if (node.type === 'text' && prev?.type === 'text') {
      prev.text += node.text;
    } else if (node.type !== 'text' || node.text !== '') {
      merged.push(node);
    }
  }
  return merged;
}

/**
 * CommonMark の delimiter stack アルゴリズムで強調・取り消し線を解決する。
 */
function processDelimiters(nodes: InlineNode[]): MdInline[] {
  let list = nodes;
  let closerIdx = 0;
  while (closerIdx < list.length) {
    const closer = list[closerIdx];
    if (
      closer.kind !== 'delim' ||
      !closer.active ||
      !closer.canClose ||
      closer.length === 0
    ) {
      closerIdx += 1;
      continue;
    }

    // 対応する opener を後ろから探す
    let openerIdx = -1;
    for (let j = closerIdx - 1; j >= 0; j -= 1) {
      const cand = list[j];
      if (
        cand.kind !== 'delim' ||
        !cand.active ||
        !cand.canOpen ||
        cand.length === 0 ||
        cand.char !== closer.char
      ) {
        continue;
      }
      if (closer.char !== '~') {
        // CommonMark の 3 の倍数ルール
        const bothCan =
          (cand.canClose || closer.canOpen) &&
          (cand.length + closer.length) % 3 === 0 &&
          !(cand.length % 3 === 0 && closer.length % 3 === 0);
        if (bothCan) continue;
      }
      openerIdx = j;
      break;
    }

    if (openerIdx === -1) {
      // opener が無い closer は、開くこともできないなら以降の候補から外す
      if (!closer.canOpen) closer.active = false;
      closerIdx += 1;
      continue;
    }

    const opener = list[openerIdx];
    if (opener.kind !== 'delim') {
      closerIdx += 1;
      continue;
    }

    let use: number;
    let wrapType: 'strong' | 'em' | 'strike';
    if (closer.char === '~') {
      use = opener.length >= 2 && closer.length >= 2 ? 2 : 1;
      wrapType = 'strike';
    } else if (opener.length >= 2 && closer.length >= 2) {
      use = 2;
      wrapType = 'strong';
    } else {
      use = 1;
      wrapType = 'em';
    }

    const inner = nodesToInline(list.slice(openerIdx + 1, closerIdx));
    const wrapped: InlineNode = {
      kind: 'node',
      node: { type: wrapType, children: inner },
    };
    opener.length -= use;
    closer.length -= use;

    const next: InlineNode[] = [
      ...list.slice(0, openerIdx + 1),
      wrapped,
      ...list.slice(closerIdx),
    ];
    list = next;
    // closer の位置を再計算（wrapped の次）
    closerIdx = openerIdx + 2;
    if (closer.length === 0) {
      // 使い切った closer を取り除いて次へ
      list.splice(closerIdx, 1);
    }
    // opener が残っていれば同じ closer で再度マッチを試みる
    // （*** のような場合は strong のあと em が外側に付く）
  }
  return nodesToInline(list);
}

export function parseInline(text: string): MdInline[] {
  return processDelimiters(tokenizeInline(text));
}

/* ------------------------------------------------------------------ */
/* ブロック解析                                                        */
/* ------------------------------------------------------------------ */

const BLANK = /^[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const ATX_HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?[ \t]*$/;
const THEMATIC_BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const SETEXT_1 = /^ {0,3}=+[ \t]*$/;
const SETEXT_2 = /^ {0,3}-+[ \t]*$/;
const BLOCKQUOTE = /^ {0,3}>[ \t]?/;
const LIST_ITEM =
  /^( {0,3})([-+*]|\d{1,9}[.)])(?:([ \t]+)(.*)|[ \t]*)$/;
const TABLE_DELIM =
  /^ {0,3}\|?[ \t]*:?-{1,}:?[ \t]*(\|[ \t]*:?-{1,}:?[ \t]*)*\|?[ \t]*$/;

interface ListMarker {
  indent: number;
  ordered: boolean;
  bulletChar: string;
  delimiter: string;
  start: number;
  contentIndent: number;
  content: string;
}

function matchListItem(line: string): ListMarker | null {
  const m = LIST_ITEM.exec(line);
  if (!m) return null;
  const indent = m[1].length;
  const marker = m[2];
  const ordered = /\d/.test(marker[0]);
  // 区切り線（--- など）はリストではない
  if (!ordered && THEMATIC_BREAK.test(line)) return null;
  const spaces = m[3] ?? '';
  const content = m[4] ?? '';
  const contentIndent =
    spaces.length >= 1 && spaces.length <= 4
      ? indent + marker.length + spaces.length
      : indent + marker.length + 1;
  return {
    indent,
    ordered,
    bulletChar: ordered ? '' : marker,
    delimiter: ordered ? marker.slice(-1) : '',
    start: ordered ? parseInt(marker, 10) : 1,
    contentIndent,
    content: spaces.length > 4 ? ' '.repeat(spaces.length - 1) + content : content,
  };
}

function sameList(a: ListMarker, b: ListMarker): boolean {
  if (a.ordered !== b.ordered) return false;
  return a.ordered
    ? a.delimiter === b.delimiter
    : a.bulletChar === b.bulletChar;
}

function isBlockStart(line: string): boolean {
  return (
    FENCE.test(line) ||
    ATX_HEADING.test(line) ||
    BLOCKQUOTE.test(line) ||
    THEMATIC_BREAK.test(line) ||
    matchListItem(line) !== null
  );
}

/** 表の行からセルを取り出す */
function tableCells(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s
    .split(/(?<!\\)\|/)
    .map((c) => c.replace(/\\\|/g, '|').trim())
    .filter((c) => c !== '');
}

function parseList(
  lines: string[],
  startIdx: number,
): { block: MdBlock; next: number } {
  const first = matchListItem(lines[startIdx])!;
  const items: MdBlock[][] = [];
  let i = startIdx;

  while (i < lines.length) {
    const marker = matchListItem(lines[i]);
    if (!marker || !sameList(first, marker) || marker.indent > first.indent + 1) {
      break;
    }
    // チェックボックスは四角が消えてただの箇条書き
    const firstContent = marker.content.replace(/^\[[ xX]\][ \t]+/, '');
    const itemLines: string[] = [firstContent];
    i += 1;

    while (i < lines.length) {
      const line = lines[i];
      if (BLANK.test(line)) {
        // 空行の先が同じ項目の続き（字下げ）か次の項目なら取り込む
        let j = i + 1;
        while (j < lines.length && BLANK.test(lines[j])) j += 1;
        if (j >= lines.length) {
          i = j;
          break;
        }
        const nextMarker = matchListItem(lines[j]);
        const nextIndent = /^ */.exec(lines[j])![0].length;
        if (
          nextIndent >= marker.contentIndent ||
          (nextMarker &&
            sameList(first, nextMarker) &&
            nextMarker.indent <= first.indent + 1)
        ) {
          itemLines.push('');
          i += 1;
          continue;
        }
        i = j;
        break;
      }
      const indent = /^ */.exec(line)![0].length;
      const nextMarker = matchListItem(line);
      if (
        nextMarker &&
        sameList(first, nextMarker) &&
        nextMarker.indent <= first.indent + 1 &&
        indent < marker.contentIndent
      ) {
        break;
      }
      if (indent >= marker.contentIndent) {
        itemLines.push(line.slice(marker.contentIndent));
        i += 1;
        continue;
      }
      // 段落の継続行（lazy continuation）
      if (!isBlockStart(line)) {
        itemLines.push(line);
        i += 1;
        continue;
      }
      break;
    }

    items.push(parseBlocks(itemLines));
  }

  return {
    block: {
      type: 'list',
      ordered: first.ordered,
      start: first.start,
      items,
    },
    next: i,
  };
}

export function parseBlocks(lines: string[]): MdBlock[] {
  const blocks: MdBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (BLANK.test(line)) {
      i += 1;
      continue;
    }

    // コードブロック
    const fence = FENCE.exec(line);
    if (fence && !(fence[1][0] === '`' && fence[2].includes('`'))) {
      const fenceChar = fence[1][0];
      const fenceLen = fence[1].length;
      const body: string[] = [];
      i += 1;
      while (i < lines.length) {
        const close = FENCE.exec(lines[i]);
        if (
          close &&
          close[1][0] === fenceChar &&
          close[1].length >= fenceLen &&
          close[2].trim() === ''
        ) {
          i += 1;
          break;
        }
        body.push(lines[i]);
        i += 1;
      }
      blocks.push({ type: 'codeBlock', text: body.join('\n') });
      continue;
    }

    // 見出し（#〜### のみ。#### から先は # が消えて普通の文字）
    const heading = ATX_HEADING.exec(line);
    if (heading) {
      const level = heading[1].length;
      const content = (heading[2] ?? '').replace(/[ \t]+#+[ \t]*$/, '');
      if (level <= 3) {
        blocks.push({
          type: 'heading',
          level: level as 1 | 2 | 3,
          children: parseInline(content.trim()),
        });
      } else if (content.trim() !== '') {
        blocks.push({
          type: 'paragraph',
          children: parseInline(content.trim()),
        });
      }
      i += 1;
      continue;
    }

    // 区切り線
    if (THEMATIC_BREAK.test(line)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // 引用
    if (BLOCKQUOTE.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length) {
        const l = lines[i];
        if (BLOCKQUOTE.test(l)) {
          quoted.push(l.replace(BLOCKQUOTE, ''));
          i += 1;
          continue;
        }
        // 段落の継続行は引用に含める
        if (
          !BLANK.test(l) &&
          quoted.length > 0 &&
          !BLANK.test(quoted[quoted.length - 1]) &&
          !isBlockStart(l)
        ) {
          quoted.push(l);
          i += 1;
          continue;
        }
        break;
      }
      blocks.push({ type: 'quote', children: parseBlocks(quoted) });
      continue;
    }

    // 表（zeta では表にならず、セルの文字が空白区切りで1行に並ぶ）
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      TABLE_DELIM.test(lines[i + 1]) &&
      lines[i + 1].includes('-')
    ) {
      const cells: string[] = [...tableCells(line)];
      i += 2;
      while (i < lines.length && !BLANK.test(lines[i]) && lines[i].includes('|')) {
        cells.push(...tableCells(lines[i]));
        i += 1;
      }
      blocks.push({
        type: 'paragraph',
        children: parseInline(cells.join(' ')),
      });
      continue;
    }

    // リスト
    if (matchListItem(line)) {
      const { block, next } = parseList(lines, i);
      blocks.push(block);
      i = next;
      continue;
    }

    // 字下げコードブロック
    if (/^ {4}/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && (/^ {4}/.test(lines[i]) || BLANK.test(lines[i]))) {
        body.push(lines[i].replace(/^ {4}/, ''));
        i += 1;
      }
      while (body.length > 0 && BLANK.test(body[body.length - 1])) body.pop();
      blocks.push({ type: 'codeBlock', text: body.join('\n') });
      continue;
    }

    // 段落（setext 見出し・区切り線・他ブロックで中断）
    const para: string[] = [line];
    i += 1;
    let setextLevel: 1 | 2 | null = null;
    while (i < lines.length) {
      const l = lines[i];
      if (BLANK.test(l)) break;
      if (SETEXT_1.test(l)) {
        setextLevel = 1;
        i += 1;
        break;
      }
      if (SETEXT_2.test(l)) {
        setextLevel = 2;
        i += 1;
        break;
      }
      if (FENCE.test(l) || ATX_HEADING.test(l) || BLOCKQUOTE.test(l)) break;
      if (THEMATIC_BREAK.test(l)) break;
      const marker = matchListItem(l);
      if (marker && (!marker.ordered || marker.start === 1)) break;
      if (
        l.includes('|') &&
        i + 1 < lines.length &&
        TABLE_DELIM.test(lines[i + 1])
      ) {
        break;
      }
      para.push(l);
      i += 1;
    }
    const text = para.join('\n');
    // | a | b | 形式の単独行も表としてセルを並べる
    const trimmed = text.trim();
    if (
      para.length === 1 &&
      trimmed.startsWith('|') &&
      trimmed.endsWith('|') &&
      trimmed.length > 1
    ) {
      blocks.push({
        type: 'paragraph',
        children: parseInline(tableCells(trimmed).join(' ')),
      });
    } else if (setextLevel !== null) {
      blocks.push({
        type: 'heading',
        level: setextLevel,
        children: parseInline(text),
      });
    } else {
      blocks.push({ type: 'paragraph', children: parseInline(text) });
    }
  }

  return blocks;
}

export function parseMarkdown(text: string): MdBlock[] {
  return parseBlocks(text.replace(/\r\n?/g, '\n').split('\n'));
}
