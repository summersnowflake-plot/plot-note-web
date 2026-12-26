// Android版 PlotEntry.kt / CharLimits.kt / EntryCategory.kt と互換のデータモデル。

export type Category = 'PLOT' | 'LOREBOOK' | 'PROFILE' | 'INTRO';

export const CATEGORIES: { key: Category; label: string; fullTitle: string }[] = [
  { key: 'PLOT', label: 'プロット', fullTitle: 'プロット' },
  { key: 'LOREBOOK', label: '設定集', fullTitle: '設定集' },
  { key: 'PROFILE', label: 'トークプロフィール', fullTitle: 'トークプロフィール' },
  { key: 'INTRO', label: 'イントロ', fullTitle: 'ユーザーイントロ' },
];

export function categoryFromName(raw: unknown): Category {
  return raw === 'LOREBOOK' || raw === 'PROFILE' || raw === 'INTRO' ? raw : 'PLOT';
}

export type Role = 'NARRATOR' | 'USER' | 'CHARACTER';

export interface LorebookItem {
  id: string;
  title: string;
  keywords: string;
  content: string;
}

export interface PlotCharacter {
  id: string;
  name: string;
  shortIntro: string;
  detail: string;
  publicIntro: string;
}

export interface PlotTalkProfile {
  id: string;
  name: string;
  usePlayerName: boolean;
  shortIntro: string;
  description: string;
}

export interface SituationMessage {
  id: string;
  role: Role;
  speakerId: string;
  speakerName: string;
  text: string;
}

export interface SituationExample {
  id: string;
  messages: SituationMessage[];
}

export interface PlotIntro {
  id: string;
  title: string;
  summary: string;
  messages: SituationMessage[];
}

export interface IntroCharacter {
  id: string;
  name: string;
}

export interface PlotEntry {
  id: string;
  category: Category;
  title: string;
  subtitle: string;
  description: string;
  narrator: string;
  publicIntro: string;
  memo: string;
  content: string;
  lorebookItems: LorebookItem[];
  characters: PlotCharacter[];
  talkProfiles: PlotTalkProfile[];
  situationExamples: SituationExample[];
  plotIntros: PlotIntro[];
  introCharacters: IntroCharacter[];
  introMessages: SituationMessage[];
  folderId: string;
  sortOrder: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PlotFolder {
  id: string;
  category: Category;
  name: string;
  sortOrder: number;
  createdAtMs: number;
  updatedAtMs: number;
}

// --- 上限（PlotEntry.kt の定数） ---
export const MAX_ENTRY_TITLE_LENGTH = 120;
export const MAX_ENTRY_CONTENT_LENGTH = 100_000;
export const LOREBOOK_MAX_ITEMS = 50;
export const PLOT_MAX_CHARACTERS = 10;
export const PLOT_MAX_TALK_PROFILES = 5;
export const PLOT_MAX_SITUATION_EXAMPLES = 5;
export const PLOT_MAX_INTROS = 5;
export const INTRO_MAX_CHARACTERS = 20;
export const INTRO_MAX_MESSAGES = 200;
export const FOLDER_MAX_NAME_LENGTH = 50;

// --- 文字数制限（CharLimits.kt。デフォルトはAndroid実値） ---
export interface CharLimits {
  plotTotalMax: number;
  plotTitleMax: number;
  plotCharNameMax: number;
  plotPublicIntroMax: number;
  situationTotalMax: number;
  plotIntroTitleMax: number;
  plotIntroSummaryMax: number;
  plotIntroTotalMax: number;
  talkProfileNameMax: number;
  talkProfileShortIntroMax: number;
  talkProfileDescMax: number;
  lorebookTitleMax: number;
  lorebookDescMax: number;
  lorebookItemTitleMax: number;
  lorebookItemContentMax: number;
  // Web版追加項目（既存JSONに無い場合はデフォルト補完。Android版は未知項目を無視する想定）
  lorebookKeywordMaxLength: number;
  lorebookKeywordMaxCount: number;
  standaloneIntroMax: number;
}

export const DEFAULT_CHAR_LIMITS: CharLimits = {
  plotTotalMax: 2400,
  plotTitleMax: 20,
  plotCharNameMax: 10,
  plotPublicIntroMax: 10_000,
  situationTotalMax: 2000,
  plotIntroTitleMax: 20,
  plotIntroSummaryMax: 50,
  plotIntroTotalMax: 1500,
  talkProfileNameMax: 20,
  talkProfileShortIntroMax: 50,
  talkProfileDescMax: 1000,
  lorebookTitleMax: 20,
  lorebookDescMax: 50,
  lorebookItemTitleMax: 20,
  lorebookItemContentMax: 500,
  lorebookKeywordMaxLength: 20,
  lorebookKeywordMaxCount: 5,
  standaloneIntroMax: 5000,
};

const LIMIT_RANGES: Record<keyof CharLimits, [number, number]> = {
  plotTotalMax: [1, 100_000],
  plotTitleMax: [1, 500],
  plotCharNameMax: [1, 500],
  plotPublicIntroMax: [1, 100_000],
  situationTotalMax: [1, 100_000],
  plotIntroTitleMax: [1, 500],
  plotIntroSummaryMax: [1, 100_000],
  plotIntroTotalMax: [1, 100_000],
  talkProfileNameMax: [1, 500],
  talkProfileShortIntroMax: [1, 100_000],
  talkProfileDescMax: [1, 100_000],
  lorebookTitleMax: [1, 500],
  lorebookDescMax: [1, 100_000],
  lorebookItemTitleMax: [1, 500],
  lorebookItemContentMax: [1, 100_000],
  lorebookKeywordMaxLength: [1, 500],
  lorebookKeywordMaxCount: [1, 100],
  standaloneIntroMax: [1, 100_000],
};

export function normalizeCharLimits(
  raw: Partial<CharLimits> | null | undefined,
  fallback: CharLimits = DEFAULT_CHAR_LIMITS,
): CharLimits {
  // fallbackに新項目が無い旧データでもデフォルトで補完する
  const out = { ...DEFAULT_CHAR_LIMITS, ...fallback };
  if (raw && typeof raw === 'object') {
    (Object.keys(DEFAULT_CHAR_LIMITS) as (keyof CharLimits)[]).forEach((key) => {
      const v = raw[key];
      if (typeof v === 'number' && Number.isFinite(v)) {
        const [min, max] = LIMIT_RANGES[key];
        out[key] = Math.min(max, Math.max(min, Math.trunc(v)));
      }
    });
  }
  return out;
}

export const CHAR_LIMIT_LABELS: { key: keyof CharLimits; label: string; categories: Category[] }[] = [
  { key: 'plotTotalMax', label: 'プロット全体の文字数上限', categories: ['PLOT'] },
  { key: 'plotTitleMax', label: 'プロット題名の文字数上限', categories: ['PLOT'] },
  { key: 'plotCharNameMax', label: 'キャラ名の文字数上限', categories: ['PLOT'] },
  { key: 'plotPublicIntroMax', label: '紹介文全体の文字数上限', categories: ['PLOT'] },
  { key: 'situationTotalMax', label: '状況例1件の文字数上限', categories: ['PLOT'] },
  { key: 'plotIntroTitleMax', label: 'イントロ題名の文字数上限', categories: ['PLOT'] },
  { key: 'plotIntroSummaryMax', label: 'イントロ紹介文の文字数上限', categories: ['PLOT'] },
  { key: 'plotIntroTotalMax', label: 'イントロ1件の文字数上限', categories: ['PLOT'] },
  { key: 'talkProfileNameMax', label: 'トークプロフィール名の文字数上限', categories: ['PLOT'] },
  { key: 'talkProfileShortIntroMax', label: 'トークプロフィール簡単な紹介の文字数上限', categories: ['PLOT'] },
  { key: 'talkProfileDescMax', label: 'トークプロフィール説明の文字数上限', categories: ['PLOT'] },
  { key: 'lorebookTitleMax', label: '設定集題名の文字数上限', categories: ['LOREBOOK'] },
  { key: 'lorebookDescMax', label: '設定集の簡単な紹介の文字数上限', categories: ['LOREBOOK'] },
  { key: 'lorebookItemTitleMax', label: '設定集項目タイトルの文字数上限', categories: ['LOREBOOK'] },
  { key: 'lorebookItemContentMax', label: '設定集項目内容の文字数上限', categories: ['LOREBOOK'] },
  { key: 'lorebookKeywordMaxLength', label: '設定集キーワード1個の文字数上限', categories: ['LOREBOOK'] },
  { key: 'lorebookKeywordMaxCount', label: '設定集キーワードの個数上限', categories: ['LOREBOOK'] },
  { key: 'standaloneIntroMax', label: 'イントロ全体の文字数上限', categories: ['INTRO'] },
];

// --- ID生成（Android版の接頭辞方式に合わせる） ---
function randomSuffix(): string {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 12);
}
export const newLorebookItemId = () => `lb_${randomSuffix()}`;
export const newCharacterId = () => `ch_${randomSuffix()}`;
export const newTalkProfileId = () => `tp_${randomSuffix()}`;
export const newMessageId = () => `sm_${randomSuffix()}`;
export const newSituationExampleId = () => `se_${randomSuffix()}`;
export const newPlotIntroId = () => `pi_${randomSuffix()}`;
export const newIntroCharId = () => `ic_${randomSuffix()}`;

/** FirestoreのドキュメントIDとして使える形式（セキュリティルールの isValidId 準拠） */
export function isValidDocId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

export function newDocId(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

// --- 空のサブモデル ---
export const blankLorebookItem = (): LorebookItem => ({
  id: newLorebookItemId(),
  title: '',
  keywords: '',
  content: '',
});
export const blankCharacter = (name = ''): PlotCharacter => ({
  id: newCharacterId(),
  name,
  shortIntro: '',
  detail: '',
  publicIntro: '',
});
export const blankTalkProfile = (): PlotTalkProfile => ({
  id: newTalkProfileId(),
  name: '',
  usePlayerName: false,
  shortIntro: '',
  description: '',
});
export const blankMessage = (role: Role = 'CHARACTER'): SituationMessage => ({
  id: newMessageId(),
  role,
  speakerId: '',
  speakerName: '',
  text: '',
});
export const blankSituationExample = (): SituationExample => ({
  id: newSituationExampleId(),
  messages: [],
});
export const blankPlotIntro = (): PlotIntro => ({
  id: newPlotIntroId(),
  title: '',
  summary: '',
  messages: [],
});
export const blankIntroCharacter = (name = ''): IntroCharacter => ({
  id: newIntroCharId(),
  name,
});

/**
 * キャラクターファイルの識別子。
 * 新カテゴリを作るとFirestoreの許可キー／Android版のカテゴリ判定を壊す恐れが
 * あるため、既存カテゴリ PLOT のエントリーとして保存し、memo 欄のこの値で
 * 識別する。名前は title、紹介は characters[0].detail（content/descriptionにも
 * 同期）として保持するため、Android版では「キャラクター1人が登録された
 * プロット」として表示される（memoに識別子が見える）。
 */
export const CHARACTER_FILE_MEMO_MARKER = 'plotnote:character-file:v1';

export function isCharacterFile(entry: PlotEntry): boolean {
  return entry.category === 'PLOT' && entry.memo.trim() === CHARACTER_FILE_MEMO_MARKER;
}

/** キャラクターファイルが保持するキャラクター（無ければ題名・本文から合成） */
export function characterFileCharacter(entry: PlotEntry): PlotCharacter {
  const ch = entry.characters[0];
  if (ch) return ch;
  return {
    id: newCharacterId(),
    name: entry.title,
    shortIntro: entry.subtitle,
    detail: entry.content || entry.description,
    publicIntro: entry.publicIntro,
  };
}

/** キャラクター内容をエントリー各欄へ同期したコピーを返す */
export function withCharacterFileCharacter(
  entry: PlotEntry,
  character: PlotCharacter,
): PlotEntry {
  return {
    ...entry,
    title: character.name,
    subtitle: character.shortIntro.slice(0, 500),
    description: character.detail,
    content: character.detail,
    publicIntro: character.publicIntro,
    memo: CHARACTER_FILE_MEMO_MARKER,
    characters: [character],
  };
}

export function makeCharacterFileEntry(
  character: PlotCharacter,
  sortOrder = 0,
  folderId = '',
): PlotEntry {
  const entry = emptyEntry('PLOT', sortOrder);
  entry.folderId = folderId;
  return withCharacterFileCharacter(entry, character);
}

export function emptyEntry(category: Category, sortOrder = 0): PlotEntry {
  const now = Date.now();
  return {
    id: newDocId(),
    category,
    title: '',
    subtitle: '',
    description: '',
    narrator: '',
    publicIntro: '',
    memo: '',
    content: '',
    lorebookItems: [],
    characters: [],
    talkProfiles: [],
    situationExamples: [],
    plotIntros: [],
    introCharacters: [],
    introMessages: [],
    folderId: '',
    sortOrder,
    createdAtMs: now,
    updatedAtMs: now,
  };
}

// EntryCategory.kt のテンプレート
export const CATEGORY_TEMPLATES: Record<Category, string> = {
  PLOT: '【ジャンル・雰囲気】\n\n\n【あらすじ】\n\n\n【主な展開・イベント】\n・導入：\n・転機：\n・見せ場：\n\n【会話メモ】\n',
  LOREBOOK:
    '項目名：\n\n・年齢 / 立場：\n・外見：\n・性格：\n・一人称 / 呼び方：\n・口調・セリフ例：\n\n【補足・ルール】\n',
  PROFILE: '名前：\n年齢 / 立場：\n性格・雰囲気：\n相手との関係性：\n補足メモ：\n',
  INTRO: '*状況や情景の描写をここに記入*\n\n「最初のセリフをここに記入」\n',
};

// --- テンプレート（プロット／トークプロフィールで別個に管理） ---
export type TemplateKind = 'PLOT' | 'PROFILE';

export interface TextTemplate {
  id: string;
  title: string;
  content: string;
}

export type TemplateCollections = Record<TemplateKind, TextTemplate[]>;

/** 初回のみ登録される初期テンプレート（削除後は復活しない） */
export function defaultTemplateCollections(): TemplateCollections {
  return {
    PLOT: [
      {
        id: 'seed-plot-example',
        title: 'テンプレート例',
        content: [
          '名前:',
          '読み:',
          '年齢:',
          '職業:',
          '容姿:',
          '性格:',
          '好き:',
          '嫌い:',
        ].join('\n'),
      },
    ],
    PROFILE: [
      {
        id: 'seed-profile-default',
        title: 'テンプレート例',
        content: CATEGORY_TEMPLATES.PROFILE,
      },
    ],
  };
}

export const CATEGORY_FALLBACK_PREVIEW: Record<Category, string> = {
  PLOT: 'キャラ未設定',
  LOREBOOK: '項目未設定',
  PROFILE: '内容未入力',
  INTRO: '内容未入力',
};

export function parsedKeywords(item: LorebookItem): string[] {
  return item.keywords
    .split(/[、,，\n]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function firstNonBlankLine(text: string): string {
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (t) return t;
  }
  return '';
}

/** 一覧カードの2行目プレビュー（PlotEntry.cardPreviewLine 相当） */
export function cardPreviewLine(entry: PlotEntry): string {
  if (isCharacterFile(entry)) {
    const ch = characterFileCharacter(entry);
    return firstNonBlankLine(ch.detail) || '紹介未入力';
  }
  switch (entry.category) {
    case 'PLOT': {
      const joined = entry.characters
        .map((c) => c.name.trim())
        .filter(Boolean)
        .join('、');
      return (
        joined ||
        entry.subtitle.trim() ||
        firstNonBlankLine(entry.content) ||
        CATEGORY_FALLBACK_PREVIEW.PLOT
      );
    }
    case 'LOREBOOK': {
      const first = entry.lorebookItems[0];
      if (first && first.title.trim()) return first.title.trim();
      if (first && parsedKeywords(first).length > 0) return parsedKeywords(first).join('、');
      return (
        entry.subtitle.trim() ||
        entry.description.trim() ||
        firstNonBlankLine(entry.content) ||
        CATEGORY_FALLBACK_PREVIEW.LOREBOOK
      );
    }
    default:
      return firstNonBlankLine(entry.content) || CATEGORY_FALLBACK_PREVIEW[entry.category];
  }
}
