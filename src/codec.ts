// Android版 IntroScriptCodec / AppBackupCodec / EntryExportImportCodec /
// PlotEntry.toExportText と互換のコーデック群。

import {
  Category,
  CharLimits,
  DEFAULT_CHAR_LIMITS,
  INTRO_MAX_CHARACTERS,
  INTRO_MAX_MESSAGES,
  IntroCharacter,
  LOREBOOK_MAX_ITEMS,
  MAX_ENTRY_CONTENT_LENGTH,
  MAX_ENTRY_TITLE_LENGTH,
  PLOT_MAX_CHARACTERS,
  PLOT_MAX_INTROS,
  PLOT_MAX_SITUATION_EXAMPLES,
  PLOT_MAX_TALK_PROFILES,
  PlotCharacter,
  PlotEntry,
  PlotFolder,
  Role,
  SituationMessage,
  TemplateCollections,
  TemplateKind,
  TextTemplate,
  blankCharacter,
  blankIntroCharacter,
  blankTalkProfile,
  categoryFromName,
  characterFileCharacter,
  isCharacterFile,
  emptyEntry,
  isValidDocId,
  newCharacterId,
  newDocId,
  newIntroCharId,
  newLorebookItemId,
  newMessageId,
  newPlotIntroId,
  newSituationExampleId,
  newTalkProfileId,
  normalizeCharLimits,
  parsedKeywords,
} from './types';

// types.ts に無い定数の補完（Android: LOREBOOK_ITEM_MAX_CONTENT_LENGTH = 500,
// LOREBOOK_ITEM_MAX_TITLE_LENGTH = 20, PLOT_CHAR_MAX_NAME_LENGTH = 10,
// LOREBOOK_MAX_TITLE_LENGTH = 20, PLOT_MAX_TITLE_LENGTH = 20）
const LOREBOOK_ITEM_MAX_TITLE_LENGTH = 20;
const LOREBOOK_ITEM_MAX_CONTENT_LENGTH = 500;
const PLOT_CHAR_MAX_NAME_LENGTH = 10;
const LOREBOOK_MAX_TITLE_LENGTH = 20;
const PLOT_MAX_TITLE_LENGTH = 20;

// ---------- 汎用ヘルパー ----------
type Obj = Record<string, unknown>;

function asObj(v: unknown): Obj | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null;
}
function asArr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}
function str(v: unknown, max = MAX_ENTRY_CONTENT_LENGTH): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}
function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}
function bool(v: unknown): boolean {
  return v === true;
}
function roleOf(v: unknown): Role {
  return v === 'NARRATOR' || v === 'USER' ? v : 'CHARACTER';
}

// ---------- イントロ台本形式（@名前: ） ----------
const HEADER_RE = /^@([^:\n]*): ?(.*)$/;

export function formatIntroScript(
  messages: SituationMessage[],
  characters: IntroCharacter[],
): string {
  const byId = new Map(characters.map((c) => [c.id, c]));
  return messages
    .map((msg) => {
      if (msg.role === 'NARRATOR') return `@: ${msg.text}`;
      const resolved =
        byId.get(msg.speakerId)?.name.trim() || msg.speakerName.trim() || 'キャラ';
      return `@${resolved}: ${msg.text}`;
    })
    .join('\n\n');
}

export function parseIntroScript(
  script: string,
  characters: IntroCharacter[],
  existingMessages: SituationMessage[] = [],
): SituationMessage[] {
  if (!script) return [];
  const byName = new Map(
    characters.filter((c) => c.name.trim()).map((c) => [c.name.trim(), c]),
  );
  const blocks: { role: Role; name: string; body: string }[] = [];
  let cur: { role: Role; name: string; body: string } | null = null;
  for (const line of script.split('\n')) {
    const m = HEADER_RE.exec(line);
    if (m) {
      if (cur) blocks.push(cur);
      const rawName = m[1].trim();
      cur = {
        role: rawName === '' ? 'NARRATOR' : 'CHARACTER',
        name: rawName,
        body: m[2],
      };
    } else if (cur) {
      cur.body += `\n${line}`;
    } else if (line.trim()) {
      cur = { role: 'NARRATOR', name: '', body: line };
    }
  }
  if (cur) blocks.push(cur);
  return blocks.map((b, idx) => {
    const matched = b.role === 'CHARACTER' ? byName.get(b.name) : undefined;
    const reused = existingMessages[idx];
    return {
      id: reused && reused.role === b.role && reused.id ? reused.id : newMessageId(),
      role: b.role,
      speakerId: matched?.id ?? '',
      speakerName: b.role === 'CHARACTER' ? (matched?.name ?? b.name) : '',
      text: b.body.replace(/\n+$/, ''),
    };
  });
}

/** 旧形式データの正規化（effective* 相当） */
export function effectiveIntroMessages(entry: PlotEntry): SituationMessage[] {
  if (entry.introMessages.length > 0) return entry.introMessages;
  if (entry.category === 'INTRO' && entry.content.trim()) {
    return parseIntroScript(entry.content, entry.introCharacters);
  }
  return [];
}

// ---------- TXTエクスポート（toExportText 相当） ----------
function charHeaderLabel(name: string, index: number): string {
  return name.trim() || `キャラクター ${index + 1}`;
}
function talkHeaderLabel(
  tp: { name: string; usePlayerName: boolean },
  index: number,
): string {
  if (tp.name.trim()) return tp.name.trim();
  if (tp.usePlayerName) return 'ユーザー名を使用';
  return `トークプロフィール ${index + 1}`;
}
function messageLine(msg: SituationMessage): string {
  if (msg.role === 'NARRATOR') return msg.text;
  if (msg.role === 'USER') return `ユーザー：${msg.text}`;
  return `${msg.speakerName.trim() || 'キャラ'}：${msg.text}`;
}
function lorebookHeaderTitle(item: PlotEntry['lorebookItems'][number]): string {
  const title = item.title.trim();
  const kw = parsedKeywords(item).join(', ');
  if (title && kw) return `${title} - ${kw}`;
  if (title) return title;
  if (kw) return kw;
  return '（無題の項目）';
}

export function entryToExportText(entry: PlotEntry): string {
  // キャラクターファイルはキャラ単体TXTとして書き出す
  if (isCharacterFile(entry)) {
    return characterToExportText(characterFileCharacter(entry));
  }
  const lines: string[] = [];
  if (entry.category === 'PLOT') {
    lines.push(`【題名】${entry.title}`);
    const desc = entry.description.trim() ? entry.description : entry.content;
    if (desc.trim()) lines.push('', '■ 説明', desc);
    if (entry.narrator.trim()) lines.push('', '■ ナレーター', entry.narrator);
    if (entry.characters.length > 0) {
      lines.push('', `■ キャラクター（${entry.characters.length}/${PLOT_MAX_CHARACTERS}）`);
      entry.characters.forEach((ch, i) => {
        lines.push('', `${i + 1}. ${charHeaderLabel(ch.name, i)}`);
        if (ch.detail.trim()) lines.push(ch.detail);
      });
    }
    if (entry.talkProfiles.length > 0) {
      lines.push(
        '',
        `■ トークプロフィール（${entry.talkProfiles.length}/${PLOT_MAX_TALK_PROFILES}）`,
      );
      entry.talkProfiles.forEach((tp, i) => {
        lines.push('', `${i + 1}. ${talkHeaderLabel(tp, i)}`);
        if (tp.shortIntro.trim()) lines.push(`簡単な紹介：${tp.shortIntro}`);
        if (tp.description.trim()) lines.push(tp.description);
      });
    }
    if (entry.situationExamples.length > 0) {
      lines.push(
        '',
        `■ 状況例（${entry.situationExamples.length}/${PLOT_MAX_SITUATION_EXAMPLES}）`,
      );
      entry.situationExamples.forEach((ex, i) => {
        lines.push('', `【状況例 ${i + 1}】`);
        ex.messages.forEach((m) => lines.push(messageLine(m)));
      });
    }
    if (entry.plotIntros.length > 0) {
      lines.push('', `■ イントロ（${entry.plotIntros.length}/${PLOT_MAX_INTROS}）`);
      entry.plotIntros.forEach((intro, i) => {
        lines.push('', `【${intro.title.trim() || `イントロ ${i + 1}`}】`);
        if (intro.summary.trim()) lines.push(`紹介文：${intro.summary}`);
        intro.messages.forEach((m) => lines.push(messageLine(m)));
      });
    }
    const hasPublicIntro =
      entry.publicIntro.trim() !== '' ||
      entry.characters.some((c) => c.publicIntro.trim() !== '');
    if (hasPublicIntro) {
      lines.push('', '■ 紹介文');
      if (entry.publicIntro.trim()) lines.push(entry.publicIntro.replace(/\s+$/, ''));
      entry.characters.forEach((ch, i) => {
        if (ch.publicIntro.trim()) {
          lines.push('', ch.name.trim() || `キャラ${i + 1}`, ch.publicIntro.replace(/\s+$/, ''));
        }
      });
    }
    if (entry.memo.trim()) lines.push('', '■ メモ', entry.memo.replace(/\s+$/, ''));
  } else if (entry.category === 'LOREBOOK') {
    lines.push(`【設定集題名】${entry.title}`);
    if (entry.description.trim()) lines.push(`【簡単な紹介】${entry.description}`);
    if (entry.lorebookItems.length > 0) {
      lines.push('', `■ ロアブック（${entry.lorebookItems.length}/${LOREBOOK_MAX_ITEMS}）`);
      entry.lorebookItems.forEach((item, i) => {
        lines.push('', `${i + 1}. ${lorebookHeaderTitle(item)}`);
        if (item.content.trim()) lines.push(item.content);
      });
    }
  } else if (entry.category === 'INTRO') {
    lines.push(`【${entry.title}】`);
    const body =
      entry.introMessages.length > 0
        ? formatIntroScript(entry.introMessages, entry.introCharacters)
        : entry.content;
    if (body.trim()) lines.push('', body);
  } else {
    lines.push(`【${entry.title}】`);
    if (entry.content.trim()) lines.push('', entry.content);
  }
  return lines.join('\n').replace(/\s+$/, '');
}

// ---------- エントリーの正規化（Firestore / JSON / IndexedDB 共通） ----------
function sanitizeMessages(raw: unknown, keepIds: boolean): SituationMessage[] {
  return asArr(raw)
    .map(asObj)
    .filter((o): o is Obj => o !== null)
    .map((o) => ({
      id: keepIds && typeof o.id === 'string' && o.id ? o.id : newMessageId(),
      role: roleOf(o.role),
      speakerId: str(o.speakerId, 128),
      speakerName: str(o.speakerName, 500),
      text: str(o.text),
    }));
}

export function sanitizeEntry(raw: unknown, fallbackId = ''): PlotEntry | null {
  const o = asObj(raw);
  if (!o) return null;
  const category = categoryFromName(o.category);
  const entry = emptyEntry(category);
  entry.id =
    typeof o.id === 'string' && o.id ? o.id : fallbackId || entry.id;
  entry.title = str(o.title, 500);
  entry.subtitle = str(o.subtitle, 500);
  entry.description = str(o.description);
  entry.narrator = str(o.narrator);
  entry.publicIntro = str(o.publicIntro);
  entry.memo = str(o.memo);
  entry.content = str(o.content);
  entry.folderId = str(o.folderId, 128);
  entry.sortOrder = Math.trunc(num(o.sortOrder, 0));
  entry.createdAtMs = num(o.createdAtMs, 0);
  entry.updatedAtMs = num(o.updatedAtMs, 0);
  entry.lorebookItems = asArr(o.lorebookItems)
    .slice(0, LOREBOOK_MAX_ITEMS)
    .map(asObj)
    .filter((x): x is Obj => x !== null)
    .map((x) => ({
      id: typeof x.id === 'string' && x.id ? x.id : newLorebookItemId(),
      title: str(x.title, 500),
      keywords: str(x.keywords, 1000),
      content: str(x.content),
    }));
  entry.characters = asArr(o.characters)
    .slice(0, PLOT_MAX_CHARACTERS)
    .map(asObj)
    .filter((x): x is Obj => x !== null)
    .map((x) => ({
      id: typeof x.id === 'string' && x.id ? x.id : newCharacterId(),
      name: str(x.name, 500),
      shortIntro: str(x.shortIntro),
      detail: str(x.detail),
      publicIntro: str(x.publicIntro),
    }));
  entry.talkProfiles = asArr(o.talkProfiles)
    .slice(0, PLOT_MAX_TALK_PROFILES)
    .map(asObj)
    .filter((x): x is Obj => x !== null)
    .map((x) => ({
      id: typeof x.id === 'string' && x.id ? x.id : newTalkProfileId(),
      name: str(x.name, 500),
      usePlayerName: bool(x.usePlayerName),
      shortIntro: str(x.shortIntro),
      description: str(x.description),
    }));
  entry.situationExamples = asArr(o.situationExamples)
    .slice(0, PLOT_MAX_SITUATION_EXAMPLES)
    .map(asObj)
    .filter((x): x is Obj => x !== null)
    .map((x) => ({
      id: typeof x.id === 'string' && x.id ? x.id : newSituationExampleId(),
      messages: sanitizeMessages(x.messages, true),
    }));
  entry.plotIntros = asArr(o.plotIntros)
    .slice(0, PLOT_MAX_INTROS)
    .map(asObj)
    .filter((x): x is Obj => x !== null)
    .map((x) => ({
      id: typeof x.id === 'string' && x.id ? x.id : newPlotIntroId(),
      title: str(x.title, 500),
      summary: str(x.summary),
      messages: sanitizeMessages(x.messages, true),
    }));
  entry.introCharacters = asArr(o.introCharacters)
    .slice(0, INTRO_MAX_CHARACTERS)
    .map(asObj)
    .filter((x): x is Obj => x !== null)
    .map((x) => ({
      id: typeof x.id === 'string' && x.id ? x.id : newIntroCharId(),
      name: str(x.name, 500),
    }))
    .filter((c) => c.name.trim() !== '');
  entry.introMessages = sanitizeMessages(o.introMessages, true).slice(
    0,
    INTRO_MAX_MESSAGES,
  );
  return entry;
}

export function sanitizeFolder(raw: unknown, fallbackId = ''): PlotFolder | null {
  const o = asObj(raw);
  if (!o) return null;
  const name = str(o.name, 50).trim();
  if (!name) return null;
  return {
    id: typeof o.id === 'string' && o.id ? o.id : fallbackId || newDocId(),
    category: categoryFromName(o.category),
    name,
    sortOrder: Math.trunc(num(o.sortOrder, 0)),
    createdAtMs: num(o.createdAtMs, 0),
    updatedAtMs: num(o.updatedAtMs, 0),
  };
}

// ---------- 全体バックアップ（appBackupVersion: 1） ----------
export interface AppBackupData {
  defaultCharLimits: CharLimits;
  perEntryCharLimits: Record<string, CharLimits>;
  folders: PlotFolder[];
  entries: PlotEntry[];
  /**
   * テンプレート（プロット／トークプロフィール別）。
   * バックアップJSONでは未知項目 `templates` として追加する形にし、
   * 既存項目は変更しないためAndroid版の読み込みを壊さない。
   * テンプレートを含まない旧バックアップでは undefined になる。
   */
  templates?: TemplateCollections;
}

function sanitizeTemplate(raw: unknown, fallbackId: string): TextTemplate | null {
  const o = asObj(raw);
  if (!o) return null;
  return {
    id: typeof o.id === 'string' && o.id ? o.id.slice(0, 128) : fallbackId,
    title: str(o.title, 500),
    content: str(o.content, 100_000),
  };
}

function sanitizeTemplateList(raw: unknown, kind: TemplateKind): TextTemplate[] {
  const seen = new Set<string>();
  const list: TextTemplate[] = [];
  asArr(raw).forEach((item, idx) => {
    const t = sanitizeTemplate(item, `${kind.toLowerCase()}-template-${idx}`);
    if (!t || seen.has(t.id)) return;
    seen.add(t.id);
    list.push(t);
  });
  return list;
}

/** 保存記録／バックアップ内のテンプレートを検証して取り出す */
export function sanitizeTemplateCollections(raw: unknown): TemplateCollections {
  const o = asObj(raw);
  return {
    PLOT: sanitizeTemplateList(o?.PLOT, 'PLOT'),
    PROFILE: sanitizeTemplateList(o?.PROFILE, 'PROFILE'),
  };
}

export function buildBackupFileName(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `プロットノート_${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}.json`;
}

function entryToBackupJson(entry: PlotEntry): Obj {
  return {
    id: entry.id,
    category: entry.category,
    title: entry.title,
    subtitle: entry.subtitle,
    description: entry.description,
    narrator: entry.narrator,
    publicIntro: entry.publicIntro,
    memo: entry.memo,
    content: entry.content,
    folderId: entry.folderId,
    sortOrder: entry.sortOrder,
    createdAtMs: entry.createdAtMs || 0,
    updatedAtMs: entry.updatedAtMs || 0,
    lorebookItems: entry.lorebookItems,
    characters: entry.characters,
    talkProfiles: entry.talkProfiles,
    situationExamples: entry.situationExamples,
    plotIntros: entry.plotIntros,
    introCharacters: entry.introCharacters,
    introMessages: entry.introMessages,
  };
}

export function exportBackupJson(data: AppBackupData): string {
  const root = {
    appBackupVersion: 1,
    appName: 'Plot note',
    exportedAtMs: Date.now(),
    defaultCharLimits: data.defaultCharLimits,
    perEntryCharLimits: data.perEntryCharLimits,
    folders: data.folders.map((f) => ({
      id: f.id,
      category: f.category,
      name: f.name,
      sortOrder: f.sortOrder,
      createdAtMs: f.createdAtMs || 0,
      updatedAtMs: f.updatedAtMs || 0,
    })),
    entries: data.entries.map(entryToBackupJson),
    ...(data.templates
      ? {
          templates: {
            PLOT: data.templates.PLOT.map((t) => ({
              id: t.id,
              title: t.title,
              content: t.content,
            })),
            PROFILE: data.templates.PROFILE.map((t) => ({
              id: t.id,
              title: t.title,
              content: t.content,
            })),
          },
        }
      : {}),
  };
  return JSON.stringify(root, null, 2);
}

export function parseBackup(rawText: string): AppBackupData | null {
  const trimmed = rawText.trimStart();
  if (!trimmed.startsWith('{')) return null;
  let root: Obj | null;
  try {
    root = asObj(JSON.parse(trimmed));
  } catch {
    return null;
  }
  if (!root || !('appBackupVersion' in root)) return null;
  const defaultCharLimits = normalizeCharLimits(
    asObj(root.defaultCharLimits) as Partial<CharLimits> | null,
  );
  const perEntryCharLimits: Record<string, CharLimits> = {};
  const perObj = asObj(root.perEntryCharLimits);
  if (perObj) {
    for (const [id, v] of Object.entries(perObj)) {
      const child = asObj(v);
      if (child) {
        perEntryCharLimits[id] = normalizeCharLimits(
          child as Partial<CharLimits>,
          defaultCharLimits,
        );
      }
    }
  }
  const folders = asArr(root.folders)
    .map((f) => sanitizeFolder(f))
    .filter((f): f is PlotFolder => f !== null);
  const entries = asArr(root.entries)
    .map((e) => sanitizeEntry(e))
    .filter((e): e is PlotEntry => e !== null && e.title.trim() !== '');
  // テンプレートを含まない旧バックアップでは templates を付けず、
  // 復元側で現在のテンプレートをそのまま残せるようにする
  const templates =
    'templates' in root ? sanitizeTemplateCollections(root.templates) : undefined;
  return { defaultCharLimits, perEntryCharLimits, folders, entries, templates };
}

// ---------- 単一エントリー（plotNoteVersion: 1） ----------
function messagesToSingleJson(
  messages: SituationMessage[],
  charIdxById: Map<string, number> = new Map(),
): Obj[] {
  return messages.map((msg) => {
    const o: Obj = { role: msg.role, speakerName: msg.speakerName, text: msg.text };
    const idx = charIdxById.get(msg.speakerId);
    if (idx !== undefined) o.charIndex = idx;
    return o;
  });
}

export function exportEntryJson(entry: PlotEntry): string {
  // キャラクターファイルはキャラ単体JSONとして書き出す
  if (isCharacterFile(entry)) {
    return exportCharacterJson(characterFileCharacter(entry));
  }
  const charIdxById = new Map<string, number>();
  entry.introCharacters.forEach((ic, idx) => charIdxById.set(ic.id, idx));
  const root = {
    plotNoteVersion: 1,
    category: entry.category,
    title: entry.title,
    subtitle: entry.subtitle,
    description: entry.description,
    narrator: entry.narrator,
    publicIntro: entry.publicIntro,
    memo: entry.memo,
    content: entry.content,
    lorebookItems: entry.lorebookItems.map((i) => ({
      title: i.title,
      keywords: i.keywords,
      content: i.content,
    })),
    characters: entry.characters.map((c) => ({
      name: c.name,
      shortIntro: c.shortIntro,
      detail: c.detail,
      publicIntro: c.publicIntro,
    })),
    talkProfiles: entry.talkProfiles.map((t) => ({
      name: t.name,
      usePlayerName: t.usePlayerName,
      shortIntro: t.shortIntro,
      description: t.description,
    })),
    situationExamples: entry.situationExamples.map((ex) => ({
      messages: messagesToSingleJson(ex.messages),
    })),
    plotIntros: entry.plotIntros.map((pi) => ({
      title: pi.title,
      summary: pi.summary,
      messages: messagesToSingleJson(pi.messages),
    })),
    introCharacters: entry.introCharacters.map((ic) => ({ name: ic.name })),
    introMessages: messagesToSingleJson(effectiveIntroMessages(entry), charIdxById),
  };
  return JSON.stringify(root, null, 2);
}

function parseSingleMessages(
  raw: unknown,
  introChars: IntroCharacter[] = [],
): SituationMessage[] {
  return asArr(raw)
    .map(asObj)
    .filter((o): o is Obj => o !== null)
    .map((o) => {
      const charIdx = typeof o.charIndex === 'number' ? o.charIndex : -1;
      const matched = introChars[charIdx];
      return {
        id: newMessageId(),
        role: roleOf(o.role),
        speakerId: matched?.id ?? '',
        speakerName: matched?.name ?? str(o.speakerName, 500),
        text: str(o.text),
      };
    });
}

function parseSingleJson(
  jsonText: string,
  fallbackCategory: Category,
): PlotEntry | null {
  let obj: Obj | null;
  try {
    obj = asObj(JSON.parse(jsonText));
  } catch {
    return null;
  }
  if (!obj) return null;
  // 旧形式キー zetaNoteVersion も読込互換
  if (!('plotNoteVersion' in obj) && !('zetaNoteVersion' in obj)) return null;
  const category =
    'category' in obj ? categoryFromName(obj.category) : fallbackCategory;
  const entry = emptyEntry(category);
  entry.title = str(obj.title, 500).trim() || 'インポート';
  entry.subtitle = str(obj.subtitle, 500);
  entry.description = str(obj.description);
  entry.narrator = str(obj.narrator);
  entry.publicIntro = str(obj.publicIntro);
  entry.memo = str(obj.memo);
  entry.lorebookItems = asArr(obj.lorebookItems)
    .slice(0, LOREBOOK_MAX_ITEMS)
    .map(asObj)
    .filter((x): x is Obj => x !== null)
    .map((x) => ({
      id: newLorebookItemId(),
      title: str(x.title, 500),
      keywords: str(x.keywords, 1000),
      content: str(x.content),
    }));
  entry.characters = asArr(obj.characters)
    .slice(0, PLOT_MAX_CHARACTERS)
    .map(asObj)
    .filter((x): x is Obj => x !== null)
    .map((x) => ({
      id: newCharacterId(),
      name: str(x.name, 500),
      shortIntro: str(x.shortIntro),
      detail: str(x.detail),
      publicIntro: str(x.publicIntro),
    }));
  entry.talkProfiles = asArr(obj.talkProfiles)
    .slice(0, PLOT_MAX_TALK_PROFILES)
    .map(asObj)
    .filter((x): x is Obj => x !== null)
    .map((x) => ({
      id: newTalkProfileId(),
      name: str(x.name, 500),
      usePlayerName: bool(x.usePlayerName),
      shortIntro: str(x.shortIntro),
      description: str(x.description),
    }));
  entry.situationExamples = asArr(obj.situationExamples)
    .slice(0, PLOT_MAX_SITUATION_EXAMPLES)
    .map(asObj)
    .filter((x): x is Obj => x !== null)
    .map((x) => ({
      id: newSituationExampleId(),
      messages: parseSingleMessages(x.messages),
    }));
  entry.plotIntros = asArr(obj.plotIntros)
    .slice(0, PLOT_MAX_INTROS)
    .map(asObj)
    .filter((x): x is Obj => x !== null)
    .map((x) => ({
      id: newPlotIntroId(),
      title: str(x.title, 500),
      summary: str(x.summary),
      messages: parseSingleMessages(x.messages),
    }));
  entry.introCharacters = asArr(obj.introCharacters)
    .slice(0, INTRO_MAX_CHARACTERS)
    .map(asObj)
    .filter((x): x is Obj => x !== null)
    .map((x) => str(x.name, 500).trim())
    .filter((n) => n !== '')
    .map((n) => blankIntroCharacter(n.slice(0, 10)));
  entry.introMessages = parseSingleMessages(
    obj.introMessages,
    entry.introCharacters,
  ).slice(0, INTRO_MAX_MESSAGES);
  entry.content =
    category === 'INTRO'
      ? entry.introMessages.length > 0
        ? formatIntroScript(entry.introMessages, entry.introCharacters)
        : str(obj.content)
      : category === 'PLOT'
        ? ''
        : str(obj.content);
  return entry;
}

function titleLimitFor(category: Category): number {
  if (category === 'PLOT') return PLOT_MAX_TITLE_LENGTH;
  if (category === 'LOREBOOK') return LOREBOOK_MAX_TITLE_LENGTH;
  return MAX_ENTRY_TITLE_LENGTH;
}

function parsePlainText(
  rawText: string,
  suggestedFileName: string,
  targetCategory: Category,
): PlotEntry {
  const baseName = (
    suggestedFileName.replace(/\.[^.]*$/, '').trim() || 'インポート'
  ).slice(0, titleLimitFor(targetCategory));
  const body = rawText.replace(/\r\n/g, '\n').slice(0, MAX_ENTRY_CONTENT_LENGTH);
  const entry = emptyEntry(targetCategory);
  entry.title = baseName;
  if (targetCategory === 'PLOT') {
    entry.description = body;
    entry.characters = [blankCharacter()];
    entry.talkProfiles = [blankTalkProfile()];
  } else if (targetCategory === 'LOREBOOK') {
    const chunks: string[] = [];
    for (
      let i = 0;
      i < body.length && chunks.length < LOREBOOK_MAX_ITEMS;
      i += LOREBOOK_ITEM_MAX_CONTENT_LENGTH
    ) {
      chunks.push(body.slice(i, i + LOREBOOK_ITEM_MAX_CONTENT_LENGTH));
    }
    if (chunks.length === 0) chunks.push('');
    entry.lorebookItems = chunks.map((chunk, idx) => ({
      id: newLorebookItemId(),
      title:
        chunks.length > 1
          ? `項目${idx + 1}`
          : baseName.slice(0, LOREBOOK_ITEM_MAX_TITLE_LENGTH),
      keywords: '',
      content: chunk,
    }));
  } else if (targetCategory === 'PROFILE') {
    entry.content = body;
  } else {
    const parsed = parseIntroScript(body, []).slice(0, INTRO_MAX_MESSAGES);
    const names = [
      ...new Set(
        parsed
          .filter((m) => m.role === 'CHARACTER' && m.speakerName.trim())
          .map((m) => m.speakerName.trim()),
      ),
    ].slice(0, INTRO_MAX_CHARACTERS);
    entry.introCharacters = names.map((n) => blankIntroCharacter(n.slice(0, 10)));
    const idByName = new Map(entry.introCharacters.map((c) => [c.name, c.id]));
    entry.introMessages = parsed.map((m) =>
      m.role === 'CHARACTER'
        ? { ...m, speakerId: idByName.get(m.speakerName.trim()) ?? '' }
        : m,
    );
    entry.content = body;
  }
  return entry;
}

export function parseImport(
  rawText: string,
  suggestedFileName: string,
  fallbackCategory: Category,
): PlotEntry {
  const trimmed = rawText.trimStart();
  if (trimmed.startsWith('{')) {
    const parsed = parseSingleJson(trimmed, fallbackCategory);
    if (parsed) return parsed;
  }
  return parsePlainText(rawText, suggestedFileName, fallbackCategory);
}

// ---------- キャラクター単体（plotNoteCharacterVersion: 1） ----------
function characterToJson(ch: PlotCharacter): Obj {
  return {
    name: ch.name,
    shortIntro: ch.shortIntro,
    detail: ch.detail,
    publicIntro: ch.publicIntro,
  };
}

export function exportCharacterJson(ch: PlotCharacter): string {
  return JSON.stringify(
    { plotNoteCharacterVersion: 1, character: characterToJson(ch) },
    null,
    2,
  );
}

/**
 * キャラ単体TXT。見出し行で区切るため、そのまま再インポートできる。
 * 形式:
 *   【キャラクター】名前
 *   【簡単な紹介】（ある場合のみ）
 *   【プロフィール】
 *   【紹介文】（ある場合のみ）
 */
export function characterToExportText(ch: PlotCharacter): string {
  const lines: string[] = [`【キャラクター】${ch.name.trim()}`];
  if (ch.shortIntro.trim()) {
    lines.push('', '【簡単な紹介】', ch.shortIntro.replace(/\s+$/, ''));
  }
  lines.push('', '【プロフィール】');
  if (ch.detail.trim()) lines.push(ch.detail.replace(/\s+$/, ''));
  if (ch.publicIntro.trim()) {
    lines.push('', '【紹介文】', ch.publicIntro.replace(/\s+$/, ''));
  }
  return lines.join('\n').replace(/\s+$/, '');
}

export function buildCharacterFileName(
  ch: PlotCharacter,
  extension: string,
  index = 0,
): string {
  const base =
    ch.name.replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 40) ||
    `キャラクター${index + 1}`;
  return `${base}.${extension}`;
}

function sanitizeCharacter(raw: unknown): PlotCharacter | null {
  const o = asObj(raw);
  if (!o) return null;
  const hasField = ['name', 'shortIntro', 'detail', 'publicIntro'].some(
    (k) => typeof o[k] === 'string',
  );
  if (!hasField) return null;
  return {
    id: newCharacterId(),
    name: str(o.name, 500),
    shortIntro: str(o.shortIntro),
    detail: str(o.detail),
    publicIntro: str(o.publicIntro),
  };
}

function charactersFromJson(obj: Obj): PlotCharacter[] | null {
  if ('plotNoteCharacterVersion' in obj) {
    if (Array.isArray(obj.characters)) {
      const list = obj.characters
        .map(sanitizeCharacter)
        .filter((c): c is PlotCharacter => c !== null);
      return list.length > 0 ? list : null;
    }
    const single = sanitizeCharacter(obj.character);
    return single ? [single] : null;
  }
  // エントリー全体JSON（現行・旧キー）からは characters を取り込む
  if ('plotNoteVersion' in obj || 'zetaNoteVersion' in obj) {
    const list = asArr(obj.characters)
      .map(sanitizeCharacter)
      .filter((c): c is PlotCharacter => c !== null);
    return list.length > 0 ? list : null;
  }
  // 全体バックアップからは全エントリーのキャラクターを取り込む
  if ('appBackupVersion' in obj) {
    const list: PlotCharacter[] = [];
    for (const e of asArr(obj.entries)) {
      const entry = asObj(e);
      if (!entry) continue;
      for (const c of asArr(entry.characters)) {
        const ch = sanitizeCharacter(c);
        if (ch) list.push(ch);
      }
    }
    return list.length > 0 ? list : null;
  }
  return null;
}

const CHARACTER_TXT_SECTIONS = ['【簡単な紹介】', '【プロフィール】', '【紹介文】'];

function parseCharacterText(rawText: string): PlotCharacter[] | null {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const firstIdx = lines.findIndex((l) => l.trim() !== '');
  if (firstIdx < 0) return null;
  const head = lines[firstIdx].trim();
  if (!head.startsWith('【キャラクター】')) return null;
  const name = head.slice('【キャラクター】'.length).trim().slice(0, 500);
  const sections: Record<string, string[]> = {};
  let current: string | null = null;
  for (const line of lines.slice(firstIdx + 1)) {
    const t = line.trim();
    if (CHARACTER_TXT_SECTIONS.includes(t)) {
      current = t;
      sections[current] = sections[current] ?? [];
    } else if (current) {
      sections[current].push(line);
    } else if (t) {
      // 見出し前の本文はプロフィールとして扱う
      current = '【プロフィール】';
      sections[current] = [line];
    }
  }
  const body = (key: string) =>
    (sections[key] ?? []).join('\n').trim().slice(0, MAX_ENTRY_CONTENT_LENGTH);
  return [
    {
      id: newCharacterId(),
      name,
      shortIntro: body('【簡単な紹介】'),
      detail: body('【プロフィール】'),
      publicIntro: body('【紹介文】'),
    },
  ];
}

/**
 * キャラクター単位インポートの読み取り。
 * キャラ単体JSON／エントリー全体JSON／全体バックアップ／キャラ単体TXTに対応。
 * 取り込めるキャラクターが無い・形式が不正な場合は null。
 */
export function parseCharacterImport(rawText: string): PlotCharacter[] | null {
  const trimmed = rawText.trimStart();
  if (trimmed.startsWith('{')) {
    let obj: Obj | null;
    try {
      obj = asObj(JSON.parse(trimmed));
    } catch {
      return null;
    }
    if (!obj) return null;
    return charactersFromJson(obj);
  }
  return parseCharacterText(rawText);
}

/**
 * キャラ単体ファイル（plotNoteCharacterVersion JSON／キャラ単体TXT）だけを
 * 読み取る。エントリー全体JSON・全体バックアップは対象外（null）。
 * 一覧のインポートでキャラクターファイルとして取り込む判定に使う。
 */
export function parseCharacterFileImport(rawText: string): PlotCharacter[] | null {
  const trimmed = rawText.trimStart();
  if (trimmed.startsWith('{')) {
    let obj: Obj | null;
    try {
      obj = asObj(JSON.parse(trimmed));
    } catch {
      return null;
    }
    if (!obj || !('plotNoteCharacterVersion' in obj)) return null;
    return charactersFromJson(obj);
  }
  return parseCharacterText(rawText);
}

export function buildSafeFileName(entry: PlotEntry, extension: string): string {
  const sanitized =
    entry.title.replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 40) || 'plotnote';
  return `${sanitized}.${extension}`;
}

/** 復元・移行時にIDを検証し、重複・不正IDを振り直して folderId を付け替える */
export function remapBackupIds(data: AppBackupData): AppBackupData {
  const folderIdMap = new Map<string, string>();
  const usedFolderIds = new Set<string>();
  const folders = data.folders.map((f) => {
    let id = f.id;
    if (!isValidDocId(id) || usedFolderIds.has(id)) id = newDocId();
    usedFolderIds.add(id);
    if (f.id) folderIdMap.set(f.id, id);
    return { ...f, id };
  });
  const usedEntryIds = new Set<string>();
  const perEntryCharLimits: Record<string, CharLimits> = {};
  const entries = data.entries.map((e) => {
    let id = e.id;
    if (!isValidDocId(id) || usedEntryIds.has(id)) id = newDocId();
    usedEntryIds.add(id);
    if (data.perEntryCharLimits[e.id]) {
      perEntryCharLimits[id] = data.perEntryCharLimits[e.id];
    }
    return {
      ...e,
      id,
      folderId: e.folderId ? (folderIdMap.get(e.folderId) ?? '') : '',
    };
  });
  return {
    defaultCharLimits: data.defaultCharLimits ?? DEFAULT_CHAR_LIMITS,
    perEntryCharLimits,
    folders,
    entries,
    // テンプレートIDは端末内でのみ使うため振り直さずそのまま通す
    templates: data.templates,
  };
}

export { PLOT_CHAR_MAX_NAME_LENGTH };
