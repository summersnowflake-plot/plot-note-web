import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  buildCharacterFileName,
  buildSafeFileName,
  characterToExportText,
  effectiveIntroMessages,
  entryToExportText,
  exportCharacterJson,
  exportEntryJson,
  formatIntroScript,
  parseCharacterImport,
  parseIntroScript,
} from './codec';
import {
  ExportDialog,
  Modal,
  copyText,
  dragOverIndex,
  downloadTextFile,
  readFileText,
  shareOrCopy,
  suppressFlushIds,
} from './components';
import {
  CharLimits,
  INTRO_MAX_CHARACTERS,
  INTRO_MAX_MESSAGES,
  LOREBOOK_MAX_ITEMS,
  PLOT_MAX_CHARACTERS,
  PLOT_MAX_INTROS,
  PLOT_MAX_SITUATION_EXAMPLES,
  PLOT_MAX_TALK_PROFILES,
  PlotEntry,
  PlotIntro,
  TemplateCollections,
  TemplateKind,
  TextTemplate,
  Role,
  SituationExample,
  SituationMessage,
  blankCharacter,
  blankIntroCharacter,
  blankLorebookItem,
  blankMessage,
  blankPlotIntro,
  blankSituationExample,
  blankTalkProfile,
  characterFileCharacter,
  isCharacterFile,
  newDocId,
  withCharacterFileCharacter,
  parsedKeywords,
} from './types';
import {
  IconBack,
  IconCheckCircle,
  IconChevronUp,
  IconClose,
  IconCode,
  IconCopy,
  IconDotsVertical,
  IconDragDots,
  IconEdit,
  IconExport,
  IconLink,
  IconList,
  IconQuote,
  IconSave,
  IconSearch,
  IconSend,
  IconTrash,
} from './icons';
import { registerBackHandler } from './back';
import { loadTemplates, saveTemplates } from './store';
import {
  parseMarkdown,
  type MdBlock,
  type MdInline,
} from './markdown';

const CATEGORY_META: Record<string, { color: string; title: string }> = {
  PLOT: { color: '#5B56C6', title: 'プロット' },
  LOREBOOK: { color: '#0F766E', title: '設定集' },
  PROFILE: { color: '#C95C3F', title: 'トークプロフィール' },
  INTRO: { color: '#8B5CF6', title: 'ユーザーイントロ' },
};

interface EditorProps {
  entry: PlotEntry;
  limits: CharLimits;
  onSave: (entry: PlotEntry) => Promise<void>;
  onBack: () => void;
  onOpenEntryLimits: () => void;
  onRequestDelete: (entry: PlotEntry) => void;
  onToast: (message: string) => void;
}

function count(s: string): number {
  return s.length;
}

export function plotTotalChars(entry: PlotEntry): number {
  return (
    count(entry.description) +
    count(entry.narrator) +
    entry.characters.reduce((sum, c) => sum + count(c.name) + count(c.detail), 0) +
    entry.talkProfiles.reduce(
      (sum, t) => sum + count(t.name) + count(t.shortIntro) + count(t.description),
      0,
    )
  );
}

export function publicIntroTotalChars(entry: PlotEntry): number {
  return (
    count(entry.publicIntro) +
    entry.characters.reduce((sum, c) => sum + count(c.publicIntro), 0)
  );
}

export function charLimitWarnings(entry: PlotEntry, limits: CharLimits): string[] {
  // キャラクターファイルは字数制限なし
  if (isCharacterFile(entry)) return [];
  const warnings: string[] = [];
  const over = (label: string, value: number, max: number) => {
    if (value > max) warnings.push(`${label}が上限を超えています（${value} / ${max}文字）`);
  };
  if (entry.category === 'PLOT') {
    over('題名', count(entry.title), limits.plotTitleMax);
    over('プロット全体', plotTotalChars(entry), limits.plotTotalMax);
    entry.characters.forEach((c, i) =>
      over(`キャラ${i + 1}の名前`, count(c.name), limits.plotCharNameMax),
    );
    over('紹介文全体', publicIntroTotalChars(entry), limits.plotPublicIntroMax);
    const situationTotal = entry.situationExamples.reduce(
      (sum, ex) => sum + ex.messages.reduce((s, m) => s + count(m.text), 0),
      0,
    );
    over('状況例全体', situationTotal, limits.situationTotalMax);
    entry.plotIntros.forEach((intro, i) => {
      over(`イントロ${i + 1}の題名`, count(intro.title), limits.plotIntroTitleMax);
      over(`イントロ${i + 1}の紹介文`, count(intro.summary), limits.plotIntroSummaryMax);
      over(
        `イントロ${i + 1}の本文`,
        intro.messages.reduce((sum, m) => sum + count(m.text), 0),
        limits.plotIntroTotalMax,
      );
    });
    entry.talkProfiles.forEach((t, i) => {
      over(`トークプロフィール${i + 1}の名前`, count(t.name), limits.talkProfileNameMax);
      over(
        `トークプロフィール${i + 1}の簡単な紹介`,
        count(t.shortIntro),
        limits.talkProfileShortIntroMax,
      );
      over(
        `トークプロフィール${i + 1}の説明`,
        count(t.description),
        limits.talkProfileDescMax,
      );
    });
  } else if (entry.category === 'LOREBOOK') {
    over('題名', count(entry.title), limits.lorebookTitleMax);
    over('簡単な紹介', count(entry.description), limits.lorebookDescMax);
    entry.lorebookItems.forEach((item, i) => {
      over(`項目${i + 1}のタイトル`, count(item.title), limits.lorebookItemTitleMax);
      over(`項目${i + 1}の内容`, count(item.content), limits.lorebookItemContentMax);
      const kws = parsedKeywords(item);
      if (kws.length > limits.lorebookKeywordMaxCount) {
        warnings.push(
          `項目${i + 1}のキーワードが上限を超えています（${kws.length} / ${limits.lorebookKeywordMaxCount}件）`,
        );
      }
      if (kws.some((k) => k.length > limits.lorebookKeywordMaxLength)) {
        warnings.push(
          `項目${i + 1}のキーワードに${limits.lorebookKeywordMaxLength}文字を超えるものがあります`,
        );
      }
    });
  } else if (entry.category === 'INTRO') {
    const total = effectiveIntroMessages(entry).reduce(
      (sum, m) => sum + count(m.text),
      0,
    );
    over('イントロ全体', total, limits.standaloneIntroMax);
  } else if (entry.category === 'PROFILE') {
    over('本文', count(entry.content), limits.talkProfileDescMax);
  }
  return warnings;
}

const fmt = (n: number) => n.toLocaleString('en-US');

/**
 * IME未確定文字の確定待ち。
 * 書式・挿入ボタンを押すと、未確定文字を含んだ値へReact側で文字列を
 * 差し替えた後、IMEが未確定文字を再確定して重複することがある。
 * そのため composition 中は一度 blur して compositionend を待ち、
 * 確定済みの値と未確定だった範囲を使ってから挿入処理を行う。
 */
interface CompositionState {
  composing: boolean;
  start: number;
  end: number;
  data: string;
  waiters: Set<() => void>;
}

type TextInputElement = HTMLInputElement | HTMLTextAreaElement;

/** テンプレート挿入先（最後にフォーカスされたテキストボックス） */
interface TemplateTarget {
  el: TextInputElement;
  setValue: (v: string) => void;
}

const compositionStates = new WeakMap<TextInputElement, CompositionState>();

function getCompositionState(el: TextInputElement): CompositionState {
  let state = compositionStates.get(el);
  if (!state) {
    state = {
      composing: false,
      start: el.selectionStart ?? el.value.length,
      end: el.selectionEnd ?? el.value.length,
      data: '',
      waiters: new Set(),
    };
    compositionStates.set(el, state);
  }
  return state;
}

function inferCompositionRange(
  el: TextInputElement,
  data: string,
  fallbackStart: number,
): { start: number; end: number } {
  const selStart = el.selectionStart ?? el.value.length;
  const selEnd = el.selectionEnd ?? selStart;
  if (selEnd > selStart) return { start: selStart, end: selEnd };
  if (data && el.value.slice(Math.max(0, selStart - data.length), selStart) === data) {
    return { start: selStart - data.length, end: selStart };
  }
  const start = Math.min(fallbackStart, el.value.length);
  return { start, end: Math.min(el.value.length, start + data.length) };
}

function compositionHandlers() {
  return {
    onCompositionStart: (e: React.CompositionEvent<TextInputElement>) => {
      const el = e.currentTarget;
      const state = getCompositionState(el);
      const data = e.data ?? '';
      const range = inferCompositionRange(
        el,
        data,
        el.selectionStart ?? el.value.length,
      );
      state.composing = true;
      state.start = range.start;
      state.end = range.end;
      state.data = data;
    },
    onCompositionUpdate: (e: React.CompositionEvent<TextInputElement>) => {
      const el = e.currentTarget;
      const state = getCompositionState(el);
      const data = e.data ?? '';
      const range = inferCompositionRange(el, data, state.start);
      state.composing = true;
      state.start = range.start;
      state.end = range.end;
      state.data = data;
    },
    onCompositionEnd: (e: React.CompositionEvent<TextInputElement>) => {
      const el = e.currentTarget;
      const state = getCompositionState(el);
      const data = e.data ?? state.data;
      const range = inferCompositionRange(el, data, state.start);
      state.composing = false;
      state.start = range.start;
      state.end = range.end;
      state.data = data;
      const waiters = [...state.waiters];
      state.waiters.clear();
      waiters.forEach((resolve) => resolve());
    },
  };
}

interface CommittedTextState {
  value: string;
  selectionStart: number;
  selectionEnd: number;
  compositionStart: number;
  compositionEnd: number;
  wasComposing: boolean;
}

async function commitComposition(
  el: TextInputElement,
): Promise<CommittedTextState> {
  const state = compositionStates.get(el);
  const selectionStart = el.selectionStart ?? el.value.length;
  const selectionEnd = el.selectionEnd ?? selectionStart;
  if (!state?.composing) {
    return {
      value: el.value,
      selectionStart,
      selectionEnd,
      compositionStart: selectionStart,
      compositionEnd: selectionEnd,
      wasComposing: false,
    };
  }

  // 選択範囲が未確定範囲そのものを指しているブラウザではそちらを優先する。
  let compositionStart = state.start;
  let compositionEnd = state.end;
  if (selectionEnd > selectionStart) {
    compositionStart = selectionStart;
    compositionEnd = selectionEnd;
  }

  const ended = new Promise<void>((resolve) => {
    state.waiters.add(resolve);
  });
  // blur によりIMEへ確定を促す。compositionend が来ない環境でも
  // ボタン処理が永久に止まらないようタイムアウトを設ける。
  el.blur();
  await Promise.race([
    ended,
    new Promise<void>((resolve) => window.setTimeout(resolve, 400)),
  ]);
  // compositionend の直後に来る最終 input / React の再描画を待つ。
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => window.setTimeout(resolve, 0));
  });

  const value = el.value;
  compositionStart = Math.max(0, Math.min(compositionStart, value.length));
  compositionEnd = Math.max(
    compositionStart,
    Math.min(
      state.composing ? compositionEnd : state.end,
      value.length,
    ),
  );
  return {
    value,
    selectionStart: Math.min(selectionStart, value.length),
    selectionEnd: Math.min(selectionEnd, value.length),
    compositionStart,
    compositionEnd,
    wasComposing: true,
  };
}

function focusTextSelection(
  el: TextInputElement,
  start: number,
  end: number,
) {
  requestAnimationFrame(() => {
    el.focus({ preventScroll: true });
    try {
      el.setSelectionRange(start, end);
    } catch {
      /* noop */
    }
  });
}

const textEditQueues = new WeakMap<TextInputElement, Promise<void>>();

/** 同じ入力欄への挿入処理を直列化し、連打時の上書きを防ぐ */
function queueTextEdit(
  el: TextInputElement,
  task: () => Promise<void>,
): Promise<void> {
  const previous = textEditQueues.get(el) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  textEditQueues.set(el, next);
  void next.finally(() => {
    if (textEditQueues.get(el) === next) textEditQueues.delete(el);
  });
  return next;
}

interface FieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  placeholder?: string;
  limit?: number;
  counterText?: string;
  counterOver?: boolean;
  note?: string;
  error?: string;
  onCopy?: () => void;
  /** フォーカス時にテンプレート挿入先として登録する */
  onTextFocus?: (target: TemplateTarget) => void;
}

function Field({
  label,
  value,
  onChange,
  rows,
  placeholder,
  limit,
  counterText,
  counterOver,
  note,
  error,
  onCopy,
  onTextFocus,
}: FieldProps) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const handleFocus = (el: TextInputElement) => {
    onTextFocus?.({ el, setValue: (v) => onChangeRef.current(v) });
  };
  const over = counterOver ?? (limit !== undefined && value.length > limit);
  const counter =
    counterText ?? (limit !== undefined ? `${value.length}/${limit}` : undefined);
  return (
    <label className={error ? 'field field-error' : 'field'}>
      <span className="field-label">
        <span>
          {label}
        </span>
        <span className="field-label-actions">
          {onCopy && (
            <button
              type="button"
              className="icon-button field-copy"
              aria-label={`「${label}」をコピー`}
              onClick={(e) => {
                e.preventDefault();
                onCopy();
              }}
            >
              <IconCopy size={17} />
            </button>
          )}
        </span>
      </span>
      <span className="field-box">
        {rows && rows > 1 ? (
          <textarea
            value={value}
            rows={rows}
            placeholder={placeholder}
            {...compositionHandlers()}
            onChange={(e) => onChange(e.target.value)}
            onFocus={(e) => handleFocus(e.currentTarget)}
          />
        ) : (
          <input
            type="text"
            value={value}
            placeholder={placeholder}
            {...compositionHandlers()}
            onChange={(e) => onChange(e.target.value)}
            onFocus={(e) => handleFocus(e.currentTarget)}
          />
        )}
        {(counter || note) && (
          <span className="field-foot">
            {note && <span className="field-note">{note}</span>}
            {counter && (
              <span className={over ? 'char-count over' : 'char-count'}>{counter}</span>
            )}
          </span>
        )}
      </span>
      {error && <span className="field-error-text">{error}</span>}
    </label>
  );
}

interface SpeakerOption {
  key: string;
  role: Role;
  speakerId: string;
  name: string;
}

const narratorSpeaker: SpeakerOption = {
  key: 'NARRATOR',
  role: 'NARRATOR',
  speakerId: '',
  name: 'ナレーター',
};
const userSpeaker: SpeakerOption = {
  key: 'USER',
  role: 'USER',
  speakerId: '',
  name: 'ユーザー',
};

/** キーボード表示分だけ下端を持ち上げるためのオフセット（visualViewport追従） */
function useKeyboardInset(enabled: boolean): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    if (!enabled) {
      setInset(0);
      return;
    }
    const vv = window.visualViewport;
    const update = () => {
      setInset(
        vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0,
      );
    };
    update();
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [enabled]);
  return inset;
}

/**
 * キーボード表示時に visual viewport がずれた分（offsetTop/offsetLeft）だけ
 * 要素を translate し、常に見えている画面の上部に留める。
 * position: fixed / sticky はレイアウトビューポート基準のため、キーボードで
 * 画面がパンされると上部UIが画面外へ寄ってしまう。ずれがないときは
 * transform を外し、通常時の見た目・レイアウトを一切変えない
 * （transform があると fixed な子要素の基準が変わるため）。
 * スクロール中も再描画なしで直接スタイルを更新する。
 */
function useVisualViewportFollow(
  ref: React.RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = ref.current;
        if (!el) return;
        el.style.transform =
          vv.offsetTop > 0.5 || vv.offsetLeft > 0.5
            ? `translate3d(${vv.offsetLeft}px, ${vv.offsetTop}px, 0)`
            : '';
      });
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      cancelAnimationFrame(raf);
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      if (ref.current) ref.current.style.transform = '';
    };
  }, [ref]);
}

/** *テキスト* を斜体＋薄字で表示する（表示のみ変換、元テキストは保持） */
function renderBubbleText(text: string): ReactNode {
  const parts: ReactNode[] = [];
  const re = /\*([^*\n]+(?:\n[^*\n]+)*)\*/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    parts.push(
      <em className="bubble-em" key={key++}>
        {match[1]}
      </em>,
    );
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts.length > 0 ? parts : text;
}

interface MessageChatHandle {
  /** 入力欄の未送信下書きを反映したメッセージ一覧を返す */
  flush: () => SituationMessage[];
}

/**
 * 状況例・プロット内イントロ・単体イントロ共通のチャット編集。
 * フキダシ長押しコピー、編集/削除ボタン（削除は確認あり）、
 * ドラッグハンドルでの並び替え、話者タブ＋{{user}}/*挿入＋送信の下部パネル。
 * Enterは改行（送信は↑ボタンのみ）。
 */
const MessageChat = forwardRef<
  MessageChatHandle,
  {
    messages: SituationMessage[];
    speakers: SpeakerOption[];
    maxMessages?: number;
    headerExtra?: ReactNode;
    inline?: boolean;
    onChange: (messages: SituationMessage[]) => void;
    onToast: (message: string) => void;
    /** 入力中下書きによる文字数の増減（カウント表示用） */
    onDraftDelta?: (delta: number) => void;
    /** standalone: 単体イントロ用パネル（チップ列＋追加/編集固定、注意書き） */
    variant?: 'default' | 'standalone';
    selectedSpeakerKey?: string;
    onSelectSpeaker?: (key: string) => void;
    onAddCharacter?: () => void;
    onEditCharacters?: () => void;
    canAddCharacter?: boolean;
    emptyText?: string;
  }
>(function MessageChat(
  {
    messages: rawMessages,
    speakers,
    maxMessages,
    headerExtra,
    inline,
    onChange,
    onToast,
    onDraftDelta,
    variant = 'default',
    selectedSpeakerKey,
    onSelectSpeaker,
    onAddCharacter,
    onEditCharacters,
    canAddCharacter = true,
    emptyText,
  },
  ref,
) {
  // 空テキストのメッセージは表示しない（旧データの空フキダシ対策）
  const messages = rawMessages.filter((m) => m.text.trim());
  const [innerSpeakerKey, setInnerSpeakerKey] = useState<string>(
    speakers.find((s) => s.role === 'CHARACTER')?.key ??
      speakers[0]?.key ??
      'NARRATOR',
  );
  const speakerKey = selectedSpeakerKey ?? innerSpeakerKey;
  const setSpeakerKey = (key: string) => {
    setInnerSpeakerKey(key);
    onSelectSpeaker?.(key);
    // 話者を手動で切り替えたら、編集中メッセージの話者保持は解除
    setEditKeepSpeaker(false);
  };
  // 話者チップに無い話者（USERや削除済みキャラ）の編集時は元の話者を保持
  const [editKeepSpeaker, setEditKeepSpeaker] = useState(false);
  const [input, setInput] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [deleteIndex, setDeleteIndex] = useState<number | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesRef = useRef<HTMLDivElement | null>(null);

  const speaker =
    speakers.find((s) => s.key === speakerKey) ?? speakers[0] ?? narratorSpeaker;

  // 編集中に選択話者（キャラ）が削除されたら元の話者を保持する
  useEffect(() => {
    if (
      editingIndex !== null &&
      !speakers.some((s) => s.key === speakerKey)
    ) {
      setEditKeepSpeaker(true);
    }
  }, [speakers, speakerKey, editingIndex]);
  const atMax = maxMessages !== undefined && messages.length >= maxMessages;

  const inputDelta =
    editingIndex !== null && messages[editingIndex]
      ? input.length - messages[editingIndex].text.length
      : input.length;
  const draftDeltaRef = useRef(onDraftDelta);
  draftDeltaRef.current = onDraftDelta;
  useEffect(() => {
    draftDeltaRef.current?.(inputDelta);
  }, [inputDelta]);
  useEffect(
    () => () => {
      draftDeltaRef.current?.(0);
    },
    [],
  );

  const prevMessageCountRef = useRef(messages.length);
  useEffect(() => {
    const el = messagesRef.current;
    // 開いた直後は先頭（タイトル等）を見せ、メッセージ追加時のみ最下部へ
    if (el && !inline && messages.length > prevMessageCountRef.current) {
      el.scrollTop = el.scrollHeight;
    }
    prevMessageCountRef.current = messages.length;
  }, [messages.length, inline]);

  const focusInput = (atEnd = true) => {
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      if (atEnd) {
        const pos = el.value.length;
        try {
          el.setSelectionRange(pos, pos);
        } catch {
          /* noop */
        }
      }
    });
  };

  const insertAtCursorCommitted = async (text: string) => {
    const el = inputRef.current;
    if (!el) {
      setInput(input + text);
      return;
    }
    const committed = await commitComposition(el);
    // 未確定文字があった場合は、それを消さず確定済みテキストの直後へ挿入する。
    const start = committed.wasComposing
      ? committed.compositionEnd
      : committed.selectionStart;
    const end = committed.wasComposing
      ? committed.compositionEnd
      : committed.selectionEnd;
    setInput(
      committed.value.slice(0, start) + text + committed.value.slice(end),
    );
    focusTextSelection(el, start + text.length, start + text.length);
  };

  const insertAtCursor = (text: string) => {
    const el = inputRef.current;
    if (!el) return insertAtCursorCommitted(text);
    return queueTextEdit(el, () => insertAtCursorCommitted(text));
  };

  const buildMessage = (
    base?: SituationMessage,
    text = input,
  ): SituationMessage => {
    if (base && editKeepSpeaker) {
      return { ...base, text: text.trim() };
    }
    return {
      ...(base ?? blankMessage(speaker.role)),
      role: speaker.role,
      speakerId: speaker.speakerId,
      speakerName: speaker.role === 'CHARACTER' ? speaker.name : '',
      text: text.trim(),
    };
  };

  const appliedMessages = (text = input): SituationMessage[] => {
    if (!text.trim()) return messages;
    if (editingIndex !== null && messages[editingIndex]) {
      return messages.map((m, i) =>
        i === editingIndex ? buildMessage(m, text) : m,
      );
    }
    if (atMax) return messages;
    return [...messages, buildMessage(undefined, text)];
  };

  useImperativeHandle(ref, () => ({
    flush: () => {
      const next = appliedMessages();
      setInput('');
      setEditingIndex(null);
      setEditKeepSpeaker(false);
      return next;
    },
  }));

  const sendCommitted = async () => {
    const el = inputRef.current;
    const committed = el ? await commitComposition(el) : null;
    const text = committed?.value ?? input;
    if (!text.trim()) return;
    if (editingIndex === null && atMax) return;
    onChange(appliedMessages(text));
    setEditingIndex(null);
    setEditKeepSpeaker(false);
    setInput('');
    focusInput();
  };

  const send = () => {
    const el = inputRef.current;
    if (!el) return sendCommitted();
    return queueTextEdit(el, sendCommitted);
  };

  const startEdit = (idx: number) => {
    const m = messages[idx];
    if (!m) return;
    const match =
      m.role === 'CHARACTER'
        ? (speakers.find(
            (s) =>
              s.role === 'CHARACTER' &&
              s.speakerId &&
              s.speakerId === m.speakerId,
          ) ??
          speakers.find(
            (s) => s.role === 'CHARACTER' && s.name === m.speakerName.trim(),
          ))
        : speakers.find((s) => s.role === m.role);
    if (match) {
      setInnerSpeakerKey(match.key);
      onSelectSpeaker?.(match.key);
      setEditKeepSpeaker(false);
    } else {
      // USER発言や削除済みキャラ等、チップに無い話者はそのまま保持
      setEditKeepSpeaker(true);
    }
    setEditingIndex(idx);
    setInput(m.text);
    focusInput();
  };

  const cancelEdit = () => {
    setEditingIndex(null);
    setEditKeepSpeaker(false);
    setInput('');
    focusInput();
  };

  const confirmDelete = () => {
    if (deleteIndex === null) return;
    onChange(messages.filter((_, i) => i !== deleteIndex));
    if (editingIndex === deleteIndex) {
      setEditingIndex(null);
      setEditKeepSpeaker(false);
      setInput('');
    } else if (editingIndex !== null && editingIndex > deleteIndex) {
      setEditingIndex(editingIndex - 1);
    }
    setDeleteIndex(null);
  };

  // フキダシ長押しコピー
  const longPressTimer = useRef<number | null>(null);
  const longPressStart = useRef<{ x: number; y: number } | null>(null);
  const lastCopyAt = useRef(0);
  const copyMessage = (text: string) => {
    const now = Date.now();
    if (now - lastCopyAt.current < 800) return;
    lastCopyAt.current = now;
    void copyText(text).then((ok) =>
      onToast(ok ? 'メッセージをコピーしました' : 'コピーできませんでした'),
    );
  };
  const clearLongPress = () => {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    longPressStart.current = null;
  };
  const longPressHandlers = (text: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== undefined && e.button !== 0) return;
      clearLongPress();
      longPressStart.current = { x: e.clientX, y: e.clientY };
      longPressTimer.current = window.setTimeout(() => {
        longPressTimer.current = null;
        copyMessage(text);
      }, 550);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const start = longPressStart.current;
      if (!start) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) {
        clearLongPress();
      }
    },
    onPointerUp: clearLongPress,
    onPointerLeave: clearLongPress,
    onPointerCancel: clearLongPress,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      clearLongPress();
      copyMessage(text);
    },
  });

  // ドラッグハンドルでの並び替え（Pointer Events、タッチ/マウス両対応）
  const [drag, setDrag] = useState<{
    from: number;
    over: number;
    dy: number;
    startY: number;
    pointerId: number;
  } | null>(null);

  const dragHandlers = (idx: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({
        from: idx,
        over: idx,
        dy: 0,
        startY: e.clientY,
        pointerId: e.pointerId,
      });
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (!drag || drag.pointerId !== e.pointerId) return;
      const container = messagesRef.current;
      let over = drag.from;
      if (container) {
        // 端付近では自動スクロール（スクロール後の位置で判定する）
        const cRect = container.getBoundingClientRect();
        if (e.clientY < cRect.top + 48) container.scrollTop -= 12;
        else if (e.clientY > cRect.bottom - 48) container.scrollTop += 12;
        over = dragOverIndex(container, '[data-msg-index]', 'msgIndex', drag.from, e.clientY);
      }
      setDrag({ ...drag, over, dy: e.clientY - drag.startY });
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      if (!drag || drag.pointerId !== e.pointerId) return;
      const { from } = drag;
      const container = messagesRef.current;
      const over = container
        ? dragOverIndex(container, '[data-msg-index]', 'msgIndex', from, e.clientY)
        : drag.over;
      setDrag(null);
      if (over !== from) {
        const next = [...messages];
        const [moved] = next.splice(from, 1);
        next.splice(over, 0, moved);
        onChange(next);
        if (editingIndex !== null) {
          if (editingIndex === from) setEditingIndex(over);
          else if (from < editingIndex && over >= editingIndex)
            setEditingIndex(editingIndex - 1);
          else if (from > editingIndex && over <= editingIndex)
            setEditingIndex(editingIndex + 1);
        }
      }
    },
    onPointerCancel: () => setDrag(null),
  });

  const speakerLabel = (m: SituationMessage): string => {
    if (m.role === 'CHARACTER') {
      const match = speakers.find(
        (s) =>
          s.role === 'CHARACTER' &&
          ((s.speakerId && s.speakerId === m.speakerId) ||
            s.name === m.speakerName.trim()),
      );
      return match?.name ?? (m.speakerName.trim() || 'キャラクター1');
    }
    return m.role === 'USER' ? 'ユーザー' : 'ナレーター';
  };

  return (
    <>
      <div
        className={
          inline ? 'situation-messages inline' : 'situation-messages'
        }
        ref={messagesRef}
      >
        {headerExtra}
        {messages.length === 0 ? (
          <p className="chat-empty">
            {emptyText ?? '下の入力欄からメッセージを追加できます'}
          </p>
        ) : (
          messages.map((m, idx) => {
            const isUser = m.role === 'USER';
            const isDragging = drag?.from === idx;
            const isOver = drag !== null && drag.over === idx && drag.from !== idx;
            const actions = (
              <span className="situation-actions">
                <button
                  type="button"
                  className="situation-action-button"
                  aria-label="メッセージを編集"
                  title="編集"
                  onClick={() => startEdit(idx)}
                >
                  <IconEdit size={19} />
                </button>
                <button
                  type="button"
                  className="situation-action-button"
                  aria-label="メッセージを削除"
                  title="削除"
                  onClick={() => setDeleteIndex(idx)}
                >
                  <IconTrash size={19} />
                </button>
              </span>
            );
            return (
              <div
                className={`situation-row role-${m.role.toLowerCase()}${
                  editingIndex === idx ? ' editing' : ''
                }${isDragging ? ' dragging' : ''}${isOver ? ' drag-over' : ''}`}
                key={m.id}
                data-msg-index={idx}
                style={
                  isDragging
                    ? { transform: `translateY(${drag.dy}px)` }
                    : undefined
                }
              >
                <span
                  className="situation-drag"
                  role="button"
                  aria-label="ドラッグして並び替え"
                  title="ドラッグして並び替え"
                  {...dragHandlers(idx)}
                >
                  <IconDragDots size={20} />
                </span>
                {isUser && actions}
                <span className="situation-bubble-wrap">
                  {m.role === 'CHARACTER' && (
                    <span className="situation-speaker-label">
                      {speakerLabel(m)}
                    </span>
                  )}
                  <span
                    className="situation-bubble"
                    title="長押しでコピー"
                    {...longPressHandlers(m.text)}
                  >
                    {m.role === 'NARRATOR' && (
                      <span
                        className="situation-narrator-mark"
                        aria-hidden="true"
                      >
                        ≡
                      </span>
                    )}
                    <span className="situation-bubble-text">
                      {renderBubbleText(m.text)}
                    </span>
                  </span>
                </span>
                {!isUser && actions}
              </div>
            );
          })
        )}
      </div>

      <div
        className={
          variant === 'standalone'
            ? 'situation-input-panel standalone-panel'
            : 'situation-input-panel'
        }
      >
        {variant === 'standalone' ? (
          <div className="standalone-chip-bar">
            <div
              className="standalone-chip-scroll"
              role="tablist"
              aria-label="話者"
            >
              {speakers.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  role="tab"
                  aria-selected={speaker.key === s.key && !editKeepSpeaker}
                  className={
                    speaker.key === s.key && !editKeepSpeaker
                      ? 'standalone-speaker-chip active'
                      : 'standalone-speaker-chip'
                  }
                  ref={(el) => {
                    if (el && speaker.key === s.key && !editKeepSpeaker) {
                      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                    }
                  }}
                  onClick={() => setSpeakerKey(s.key)}
                >
                  {s.role === 'NARRATOR' && (
                    <span className="situation-narrator-mark" aria-hidden="true">
                      ≡
                    </span>
                  )}
                  {s.name}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="standalone-chip-action"
              disabled={!canAddCharacter}
              onClick={onAddCharacter}
            >
              ＋ 追加
            </button>
            <button
              type="button"
              className="standalone-chip-action"
              onClick={onEditCharacters}
            >
              <span className="standalone-edit-mark" aria-hidden="true">
                ≡
              </span>
              編集
            </button>
          </div>
        ) : (
          <div className="situation-speaker-tabs" role="tablist" aria-label="話者">
            {speakers.map((s) => (
              <button
                key={s.key}
                type="button"
                role="tab"
                aria-selected={speaker.key === s.key}
                className={
                  speaker.key === s.key
                    ? 'situation-speaker-tab active'
                    : 'situation-speaker-tab'
                }
                onClick={() => setSpeakerKey(s.key)}
              >
                {s.role === 'NARRATOR' && (
                  <span className="situation-narrator-mark" aria-hidden="true">
                    ≡
                  </span>
                )}
                {s.name}
              </button>
            ))}
          </div>
        )}
        {editingIndex !== null && (
          <div className="situation-editing-bar">
            <span>メッセージを編集中</span>
            <button type="button" onClick={cancelEdit}>
              キャンセル
            </button>
          </div>
        )}
        <textarea
          ref={inputRef}
          className="situation-input"
          value={input}
          rows={Math.min(4, Math.max(1, input.split('\n').length))}
          placeholder={`${
            editKeepSpeaker && editingIndex !== null && messages[editingIndex]
              ? speakerLabel(messages[editingIndex])
              : speaker.name
          }のメッセージを入力`}
          aria-label="メッセージ入力"
          {...compositionHandlers()}
          onChange={(e) => setInput(e.target.value)}
        />
        <div className="situation-input-actions">
          {variant === 'standalone' ? (
            <p className="standalone-user-note">
              ※{'{{user}}'}関数は反映されないため、
              <br />
              「追加」からuserの名前を追加してください。
            </p>
          ) : (
            <button
              type="button"
              className="situation-user-chip"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void insertAtCursor('{{user}}')}
            >
              {'{{user}}'}
            </button>
          )}
          <span className="spacer" />
          <button
            type="button"
            className="situation-asterisk"
            aria-label="アスタリスクを入力"
            title="アスタリスクを入力"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void insertAtCursor('*')}
          >
            *
          </button>
          <button
            type="button"
            className="situation-send"
            aria-label={editingIndex !== null ? '編集を反映' : '送信'}
            title={editingIndex !== null ? '編集を反映' : '送信'}
            disabled={!input.trim() || (editingIndex === null && atMax)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void send()}
          >
            <IconSend size={21} />
          </button>
        </div>
        {maxMessages !== undefined && variant !== 'standalone' && (
          <p className="hint situation-max-note">
            {messages.length} / {maxMessages}件
          </p>
        )}
      </div>

      {deleteIndex !== null && (
        <Modal title="削除しますか？" onClose={() => setDeleteIndex(null)}>
          <p>このメッセージを削除します。</p>
          <div className="modal-actions">
            <button type="button" onClick={() => setDeleteIndex(null)}>
              いいえ
            </button>
            <button
              type="button"
              className="primary danger"
              onClick={confirmDelete}
            >
              はい
            </button>
          </div>
        </Modal>
      )}
    </>
  );
});

/**
 * 状況例の全画面編集（アプリ版仕様）。
 * 文字数は状況例1〜5の合算（otherTotal＋編集中の下書き含む）。
 */
function SituationEditor({
  title,
  example,
  otherTotal,
  limit,
  speakers,
  onChange,
  onClose,
  onConfirm,
  onToast,
}: {
  title: string;
  example: SituationExample;
  /** 他の状況例の文字数合計 */
  otherTotal: number;
  limit: number;
  speakers: SpeakerOption[];
  onChange: (example: SituationExample) => void;
  onClose: () => void;
  onConfirm: (example: SituationExample) => void;
  onToast: (message: string) => void;
}) {
  const chatRef = useRef<MessageChatHandle | null>(null);
  const [draftDelta, setDraftDelta] = useState(0);
  const keyboardInset = useKeyboardInset(true);
  const messagesTotal = example.messages
    .filter((m) => m.text.trim())
    .reduce((sum, m) => sum + m.text.length, 0);
  const totalChars = otherTotal + messagesTotal + draftDelta;

  return (
    <div
      className="fullscreen-editor situation-editor"
      role="dialog"
      aria-label="状況例編集"
      style={{ bottom: keyboardInset }}
    >
      <div className="situation-head">
        <div className="situation-head-row">
          <button
            type="button"
            className="icon-button"
            aria-label="閉じる"
            onClick={onClose}
          >
            <IconClose size={21} />
          </button>
          <strong>{title}</strong>
          <button
            type="button"
            className="situation-confirm"
            onClick={() =>
              onConfirm({
                ...example,
                messages: chatRef.current?.flush() ?? example.messages,
              })
            }
          >
            確認
          </button>
        </div>
        <div className="situation-head-meta">
          <p className="situation-head-note">フキダシを長押しでコピー</p>
          <p
            className={
              totalChars > limit
                ? 'situation-head-count over'
                : 'situation-head-count'
            }
          >
            {fmt(totalChars)}/{fmt(limit)}字
          </p>
        </div>
      </div>

      <MessageChat
        ref={chatRef}
        messages={example.messages}
        speakers={speakers}
        onChange={(messages) => onChange({ ...example, messages })}
        onToast={onToast}
        onDraftDelta={setDraftDelta}
      />
    </div>
  );
}

/**
 * プロット内イントロの全画面編集（アプリ版仕様）。
 * 上部チップ（6点ハンドルのドラッグで並び替え、×は確認あり）、
 * タイトル/紹介文カード、文字数は各イントロ毎（合算しない）。
 */
function PlotIntroEditor({
  intros,
  selectedId,
  limits,
  speakers,
  onChange,
  onClose,
  onConfirm,
  onToast,
  copyField,
}: {
  intros: PlotIntro[];
  selectedId: string;
  limits: CharLimits;
  speakers: SpeakerOption[];
  onChange: (intros: PlotIntro[], selectedId: string) => void;
  onClose: () => void;
  onConfirm: (intros: PlotIntro[]) => void;
  onToast: (message: string) => void;
  copyField: (label: string, value: string) => void;
}) {
  const chatRef = useRef<MessageChatHandle | null>(null);
  const chipRowRef = useRef<HTMLDivElement | null>(null);
  const [draftDelta, setDraftDelta] = useState(0);
  const [deleteChipId, setDeleteChipId] = useState<string | null>(null);
  const keyboardInset = useKeyboardInset(true);

  const selected = intros.find((i) => i.id === selectedId) ?? intros[0];
  if (!selected) return null;

  const flushSelected = (list: PlotIntro[]): PlotIntro[] => {
    const flushed = chatRef.current?.flush();
    if (!flushed) return list;
    return list.map((i) =>
      i.id === selected.id ? { ...i, messages: flushed } : i,
    );
  };

  const updateSelected = (p: Partial<PlotIntro>) =>
    onChange(
      intros.map((i) => (i.id === selected.id ? { ...i, ...p } : i)),
      selected.id,
    );

  const switchTo = (id: string) => {
    if (id === selected.id) return;
    onChange(flushSelected(intros), id);
  };

  const addIntro = () => {
    if (intros.length >= PLOT_MAX_INTROS) return;
    const blank = blankPlotIntro();
    onChange([...flushSelected(intros), blank], blank.id);
  };

  const confirmDeleteChip = () => {
    if (!deleteChipId) return;
    const idx = intros.findIndex((i) => i.id === deleteChipId);
    const next = intros.filter((i) => i.id !== deleteChipId);
    setDeleteChipId(null);
    if (next.length === 0) {
      onConfirm([]);
      return;
    }
    const nextSelected =
      deleteChipId === selected.id
        ? next[Math.min(idx, next.length - 1)].id
        : selected.id;
    onChange(
      deleteChipId === selected.id ? next : flushSelected(next),
      nextSelected,
    );
  };

  // チップの6点ハンドルをドラッグして並び替え
  const [chipDrag, setChipDrag] = useState<{
    from: number;
    over: number;
    dx: number;
    startX: number;
    pointerId: number;
  } | null>(null);

  const chipDragHandlers = (idx: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setChipDrag({
        from: idx,
        over: idx,
        dx: 0,
        startX: e.clientX,
        pointerId: e.pointerId,
      });
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (!chipDrag || chipDrag.pointerId !== e.pointerId) return;
      const row = chipRowRef.current;
      let over = chipDrag.from;
      if (row) {
        // 端付近では横スクロール（スクロール後の位置で判定する）
        const rRect = row.getBoundingClientRect();
        if (e.clientX < rRect.left + 40) row.scrollLeft -= 12;
        else if (e.clientX > rRect.right - 40) row.scrollLeft += 12;
        over = dragOverIndex(row, '[data-chip-index]', 'chipIndex', chipDrag.from, e.clientX, true);
      }
      setChipDrag({ ...chipDrag, over, dx: e.clientX - chipDrag.startX });
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      if (!chipDrag || chipDrag.pointerId !== e.pointerId) return;
      const { from } = chipDrag;
      const row = chipRowRef.current;
      const over = row
        ? dragOverIndex(row, '[data-chip-index]', 'chipIndex', from, e.clientX, true)
        : chipDrag.over;
      setChipDrag(null);
      if (over !== from) {
        const flushed = flushSelected(intros);
        const next = [...flushed];
        const [moved] = next.splice(from, 1);
        next.splice(over, 0, moved);
        onChange(next, selected.id);
      }
    },
    onPointerCancel: () => setChipDrag(null),
  });

  const messagesTotal = selected.messages
    .filter((m) => m.text.trim())
    .reduce((sum, m) => sum + m.text.length, 0);
  const totalChars = messagesTotal + draftDelta;
  const limit = limits.plotIntroTotalMax;

  const headerExtra = (
    <>
      <div className="plot-intro-card">
        <label className="plot-intro-field">
          <span className="field-label">
            <span>
              タイトル
            </span>
          </span>
          <span className="plot-intro-title-box">
            <input
              type="text"
              value={selected.title}
              aria-label="タイトル"
              onChange={(e) => updateSelected({ title: e.target.value })}
            />
            <span
              className={
                selected.title.length > limits.plotIntroTitleMax
                  ? 'char-count over'
                  : 'char-count'
              }
            >
              {selected.title.length}/{limits.plotIntroTitleMax}
            </span>
            <button
              type="button"
              className="icon-button field-copy"
              aria-label="「タイトル」をコピー"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => copyField('タイトル', selected.title)}
            >
              <IconCopy size={19} />
            </button>
          </span>
        </label>
        <label className="plot-intro-field">
          <span className="field-label">
            <span>紹介文</span>
          </span>
          <span className="plot-intro-summary-box">
            <textarea
              value={selected.summary}
              rows={4}
              aria-label="紹介文"
              onChange={(e) => updateSelected({ summary: e.target.value })}
            />
            <span className="plot-intro-summary-foot">
              <button
                type="button"
                className="icon-button field-copy"
                aria-label="「紹介文」をコピー"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => copyField('紹介文', selected.summary)}
              >
                <IconCopy size={19} />
              </button>
              <span
                className={
                  selected.summary.length > limits.plotIntroSummaryMax
                    ? 'char-count over'
                    : 'char-count'
                }
              >
                {selected.summary.length}/{limits.plotIntroSummaryMax}
              </span>
            </span>
          </span>
        </label>
      </div>
      <div className="situation-head-meta plot-intro-meta">
        <p className="situation-head-note">フキダシを長押しでコピー</p>
        <p
          className={
            totalChars > limit
              ? 'situation-head-count over'
              : 'situation-head-count'
          }
        >
          {fmt(totalChars)}/{fmt(limit)}字
        </p>
      </div>
    </>
  );

  return (
    <div
      className="fullscreen-editor situation-editor"
      role="dialog"
      aria-label="イントロ編集"
      style={{ bottom: keyboardInset }}
    >
      <div className="situation-head plot-intro-head">
        <div className="situation-head-row">
          <button
            type="button"
            className="icon-button"
            aria-label="閉じる"
            onClick={onClose}
          >
            <IconClose size={21} />
          </button>
          <strong>イントロ</strong>
          <button
            type="button"
            className="situation-confirm"
            onClick={() => onConfirm(flushSelected(intros))}
          >
            確認
          </button>
        </div>
        <div
          className={chipDrag ? 'intro-chip-row dragging' : 'intro-chip-row'}
          ref={chipRowRef}
        >
          {intros.map((intro, i) => {
            const isDragging = chipDrag?.from === i;
            const isOver =
              chipDrag !== null && chipDrag.over === i && chipDrag.from !== i;
            return (
              <span
                key={intro.id}
                data-chip-index={i}
                className={`intro-chip${
                  intro.id === selected.id ? ' active' : ''
                }${isDragging ? ' dragging' : ''}${isOver ? ' drag-over' : ''}`}
                style={
                  isDragging
                    ? { transform: `translateX(${chipDrag.dx}px)` }
                    : undefined
                }
              >
                <span
                  className="chip-drag"
                  role="button"
                  aria-label="ドラッグして並び替え"
                  title="ドラッグして並び替え"
                  {...chipDragHandlers(i)}
                >
                  <IconDragDots size={16} />
                </span>
                <button
                  type="button"
                  className="chip-main"
                  onClick={() => switchTo(intro.id)}
                >
                  {intro.title.trim() || `イントロ${i + 1}`}
                </button>
                <button
                  type="button"
                  className="chip-remove"
                  aria-label={`イントロ${i + 1}を削除`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => setDeleteChipId(intro.id)}
                >
                  ×
                </button>
              </span>
            );
          })}
          <button
            type="button"
            className="intro-chip add"
            disabled={intros.length >= PLOT_MAX_INTROS}
            onClick={addIntro}
          >
            ＋ {intros.length}/{PLOT_MAX_INTROS}
          </button>
        </div>
      </div>

      <MessageChat
        key={selected.id}
        ref={chatRef}
        messages={selected.messages}
        speakers={speakers}
        headerExtra={headerExtra}
        onChange={(messages) => updateSelected({ messages })}
        onToast={onToast}
        onDraftDelta={setDraftDelta}
      />

      {deleteChipId !== null && (
        <Modal title="削除しますか？" onClose={() => setDeleteChipId(null)}>
          <p>このイントロを削除します。</p>
          <div className="modal-actions">
            <button type="button" onClick={() => setDeleteChipId(null)}>
              いいえ
            </button>
            <button
              type="button"
              className="primary danger"
              onClick={confirmDeleteChip}
            >
              はい
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** 紹介文タブ用: 書式設定メニューの対象テキストエリア */
interface FormatTarget {
  el: HTMLTextAreaElement;
  setValue: (v: string) => void;
}

type FormatAction =
  | 'user'
  | 'bold'
  | 'strike'
  | 'italic'
  | 'link'
  | 'bullet'
  | 'quote'
  | 'code'
  | 'h1'
  | 'h2'
  | 'h3';

async function applyFormatCommitted(target: FormatTarget, action: FormatAction) {
  const { el, setValue } = target;
  const committed = await commitComposition(el);
  const value = committed.value;
  // 未確定文字がある場合はまず確定させ、確定した文字は範囲選択も
  // 囲みもせずそのまま残す。Markdown記号は確定文字の直後へ挿入し、
  // 太字・斜体等ではカーソルを記号の中央へ合わせる（wrap参照）。
  // 未確定文字が無い場合のみ、通常の選択範囲を囲む。
  const start = committed.wasComposing
    ? committed.compositionEnd
    : committed.selectionStart;
  const end = committed.wasComposing
    ? committed.compositionEnd
    : committed.selectionEnd;
  const selected = value.slice(start, end);
  let insert = '';
  let selStart = start;
  let selEnd = start;
  const wrap = (mark: string) => {
    insert = `${mark}${selected}${mark}`;
    selStart = start + mark.length;
    selEnd = selStart + selected.length;
  };
  const plain = (text: string) => {
    insert = text;
    selStart = start + text.length;
    selEnd = selStart;
  };
  switch (action) {
    case 'user':
      plain('{{user}}');
      break;
    case 'bold':
      wrap('**');
      break;
    case 'strike':
      wrap('~~');
      break;
    case 'italic':
      wrap('*');
      break;
    case 'code':
      wrap('`');
      break;
    case 'link': {
      insert = `[${selected}](url)`;
      selStart = start + selected.length + 3;
      selEnd = selStart + 3;
      break;
    }
    case 'bullet':
      plain('- ');
      break;
    case 'quote':
      plain('> ');
      break;
    case 'h1':
      plain('# ');
      break;
    case 'h2':
      plain('## ');
      break;
    case 'h3':
      plain('### ');
      break;
  }
  setValue(value.slice(0, start) + insert + value.slice(end));
  focusTextSelection(el, selStart, selEnd);
}

function applyFormat(target: FormatTarget, action: FormatAction) {
  return queueTextEdit(target.el, () => applyFormatCommitted(target, action));
}

/** 紹介文タブの大きなテキストエリア（枠なし＋左下コピー＋右下文字数） */
function IntroTextArea({
  label,
  value,
  minHeight,
  onChange,
  onCopy,
  onFocusTarget,
  onBlurTarget,
}: {
  label: string;
  value: string;
  minHeight: number;
  onChange: (v: string) => void;
  onCopy: () => void;
  onFocusTarget: (target: FormatTarget) => void;
  onBlurTarget: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  return (
    <div className="intro-textarea-wrap">
      <textarea
        ref={ref}
        className="intro-textarea"
        style={{ minHeight }}
        value={value}
        aria-label={label}
        {...compositionHandlers()}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => {
          if (ref.current) {
            onFocusTarget({
              el: ref.current,
              setValue: (v) => onChangeRef.current(v),
            });
          }
        }}
        onBlur={onBlurTarget}
      />
      <div className="intro-textarea-foot">
        <button
          type="button"
          className="icon-button intro-copy"
          aria-label={`「${label}」をコピー`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onCopy}
        >
          <IconCopy size={22} />
        </button>
        <span className="intro-char-count">{fmt(value.length)}文字</span>
      </div>
    </div>
  );
}


/** Markdown AST の描画（zeta仕様・CommonMark準拠のパーサは markdown.ts） */
function renderMdInline(nodes: MdInline[], keyPrefix: string): ReactNode[] {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case 'text':
        return node.text;
      case 'break':
        return <br key={key} />;
      case 'code':
        return <code key={key}>{node.text}</code>;
      case 'strong':
        return <strong key={key}>{renderMdInline(node.children, key)}</strong>;
      case 'em':
        return <em key={key}>{renderMdInline(node.children, key)}</em>;
      case 'strike':
        return <s key={key}>{renderMdInline(node.children, key)}</s>;
    }
  });
}

function renderMdBlocks(blocks: MdBlock[], keyPrefix: string): ReactNode[] {
  return blocks.map((block, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (block.type) {
      case 'heading': {
        const content = renderMdInline(block.children, key);
        return block.level === 1 ? (
          <h1 key={key}>{content}</h1>
        ) : block.level === 2 ? (
          <h2 key={key}>{content}</h2>
        ) : (
          <h3 key={key}>{content}</h3>
        );
      }
      case 'paragraph':
        return <p key={key}>{renderMdInline(block.children, key)}</p>;
      case 'quote':
        return (
          <blockquote key={key}>
            {renderMdBlocks(block.children, key)}
          </blockquote>
        );
      case 'list': {
        const items = block.items.map((item, itemIdx) => (
          <li key={itemIdx}>{renderMdBlocks(item, `${key}-${itemIdx}`)}</li>
        ));
        return block.ordered ? (
          <ol key={key} start={block.start}>
            {items}
          </ol>
        ) : (
          <ul key={key}>{items}</ul>
        );
      }
      case 'codeBlock':
        return (
          <pre key={key}>
            <code>{block.text}</code>
          </pre>
        );
      case 'hr':
        return <hr key={key} />;
    }
  });
}

function MarkdownView({ text }: { text: string }) {
  if (!text.trim()) return <p className="md-empty">（未入力）</p>;
  return <div className="md-body">{renderMdBlocks(parseMarkdown(text), 'md')}</div>;
}

/**
 * 紹介文プレビューボタン（編集ヘッダー直下の右上に常時表示）。
 * キーボード表示時の visual viewport のずれは共通フックで補正し、
 * 上部UIとの相対位置を保つ。
 */
function PreviewFloatButton({ onClick }: { onClick: () => void }) {
  const ref = useRef<HTMLButtonElement | null>(null);
  useVisualViewportFollow(ref);

  return (
    <button
      ref={ref}
      type="button"
      className="preview-float-button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      プレビュー
    </button>
  );
}

/** 紹介文プレビュー（全画面・表示確認用。編集不可） */
function PublicIntroPreview({
  intro,
  characters,
  onClose,
}: {
  intro: string;
  characters: { id: string; name: string; publicIntro: string }[];
  onClose: () => void;
}) {
  return (
    <div className="intro-preview" role="dialog" aria-modal="true" aria-label="紹介文プレビュー">
      <div className="intro-preview-head">
        <strong>プレビュー</strong>
        <button
          type="button"
          className="icon-button"
          aria-label="プレビューを閉じる"
          onClick={onClose}
        >
          <IconClose size={22} />
        </button>
      </div>
      <div className="intro-preview-body">
        <section className="intro-preview-frame">
          <h2 className="intro-preview-frame-title">紹介文</h2>
          <MarkdownView text={intro} />
        </section>
        {characters.map((ch, idx) => (
          <section className="intro-preview-frame" key={ch.id}>
            <h2 className="intro-preview-frame-title">
              {ch.name.trim() || `キャラ${idx + 1}`}
            </h2>
            <MarkdownView text={ch.publicIntro} />
          </section>
        ))}
      </div>
    </div>
  );
}

/** 画面最下部の書式設定メニュー（横スクロール、キーボード追従） */
function FormatBar({
  targetRef,
  visible,
}: {
  targetRef: React.MutableRefObject<FormatTarget | null>;
  visible: boolean;
}) {
  const [bottom, setBottom] = useState(0);

  useEffect(() => {
    if (!visible) return;
    const vv = window.visualViewport;
    const update = () => {
      if (vv) {
        setBottom(
          Math.max(0, window.innerHeight - vv.height - vv.offsetTop),
        );
      } else {
        setBottom(0);
      }
    };
    update();
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [visible]);

  if (!visible) return null;

  const run = (action: FormatAction) => {
    if (targetRef.current) void applyFormat(targetRef.current, action);
  };
  const btn = (
    action: FormatAction,
    label: string,
    content: React.ReactNode,
    className = '',
  ) => (
    <button
      key={action}
      type="button"
      className={`format-button ${className}`}
      aria-label={label}
      title={label}
      onMouseDown={(e) => e.preventDefault()}
      tabIndex={-1}
      onClick={() => run(action)}
    >
      {content}
    </button>
  );

  return (
    <div
      className="format-bar"
      style={{ bottom }}
      role="toolbar"
      aria-label="書式設定"
    >
      {btn('user', '{{user}}を入力', '{{user}}', 'format-user')}
      {btn('bold', '太字', 'B', 'format-bold')}
      {btn('strike', '打ち消し線', 'S', 'format-strike')}
      {btn('italic', '斜体', 'I', 'format-italic')}
      {btn('link', '埋め込みURL', <IconLink size={21} />)}
      {btn('bullet', '箇条書き', <IconList size={21} />)}
      {btn('quote', '引用', <IconQuote size={21} />)}
      {btn('code', 'インラインコード', <IconCode size={21} />)}
      {btn('h1', '題名大', '題名大', 'format-heading')}
      {btn('h2', '題名中', '題名中', 'format-heading')}
      {btn('h3', '題名小', '題名小', 'format-heading')}
    </div>
  );
}

function Section({
  title,
  children,
  note,
  right,
}: {
  title: string;
  children: React.ReactNode;
  note?: string;
  right?: React.ReactNode;
}) {
  return (
    <section className="section">
      {title && (
        <div className="section-head">
          <h2 className="section-title">{title}</h2>
          {right}
        </div>
      )}
      {note && <p className="section-note">{note}</p>}
      <div className="section-body">{children}</div>
    </section>
  );
}

/** Android版の項目カード: ヘッダー（^ 題名）＋ゴミ箱、折りたたみ可能 */
function SubCard({
  title,
  deleteName,
  onDelete,
  onExport,
  open,
  onToggle,
  children,
}: {
  title: string;
  /** 削除確認ダイアログに表示する対象名（省略時は title） */
  deleteName?: string;
  onDelete: () => void;
  /** 名前の行の端に置くエクスポートボタン（キャラクター用） */
  onExport?: () => void;
  open?: boolean;
  onToggle?: () => void;
  children: React.ReactNode;
}) {
  const [localOpen, setLocalOpen] = useState(true);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const isOpen = open ?? localOpen;
  const toggle = onToggle ?? (() => setLocalOpen(!localOpen));
  // 戻る操作では削除確認だけを閉じる（削除しない）
  useEffect(() => {
    if (!deleteConfirmOpen) return;
    return registerBackHandler(() => {
      setDeleteConfirmOpen(false);
      return true;
    });
  }, [deleteConfirmOpen]);
  return (
    <div className="sub-card">
      <div className="sub-card-head">
        <button
          type="button"
          className="sub-card-toggle"
          aria-expanded={isOpen}
          onClick={toggle}
        >
          <IconChevronUp size={19} className={isOpen ? '' : 'chev-closed'} />
          <strong>{title}</strong>
        </button>
        {onExport && (
          <button
            type="button"
            className="icon-button sub-card-export"
            aria-label={`${title}をエクスポート`}
            title="キャラのみエクスポート"
            onClick={onExport}
          >
            <IconExport size={19} />
          </button>
        )}
        <button
          type="button"
          className="icon-button trash-button"
          aria-label={`${title}を削除`}
          onClick={() => setDeleteConfirmOpen(true)}
        >
          <IconTrash size={19} />
        </button>
      </div>
      {isOpen && <div className="sub-card-body">{children}</div>}
      {deleteConfirmOpen && (
        <Modal title="削除しますか？" onClose={() => setDeleteConfirmOpen(false)}>
          <p>
            「{deleteName ?? title}」を削除します。
            この操作は取り消せません。
          </p>
          <div className="modal-actions">
            <button type="button" onClick={() => setDeleteConfirmOpen(false)}>
              いいえ
            </button>
            <button
              type="button"
              className="primary danger"
              onClick={() => {
                setDeleteConfirmOpen(false);
                onDelete();
              }}
            >
              はい
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function AddBand({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="add-band" disabled={disabled} onClick={onClick}>
      ＋ {label}
    </button>
  );
}

/** 配列の要素を from から over の位置へ移動した新しい配列を返す */
function moveItem<T>(arr: T[], from: number, over: number): T[] {
  const next = [...arr];
  const [moved] = next.splice(from, 1);
  next.splice(over, 0, moved);
  return next;
}

interface ListDragState {
  from: number;
  over: number;
  dy: number;
  startY: number;
  pointerId: number;
}

/**
 * 6点トグルを掴んで上下スライドで並び替える共通ドラッグ。
 * 長押し不要、上下移動のみ、移動先は破線枠（.drag-over）、端付近で自動スクロール。
 * 行要素には data-drag-index を付けること。
 */
function useListDrag(onDrop: (from: number, over: number) => void) {
  const [drag, setDrag] = useState<ListDragState | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const handlers = (idx: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ from: idx, over: idx, dy: 0, startY: e.clientY, pointerId: e.pointerId });
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (!drag || drag.pointerId !== e.pointerId) return;
      const container = containerRef.current;
      let over = drag.from;
      if (container) {
        // 端付近では自動スクロール（ポップアップ内はコンテナ、画面内はウィンドウ）
        // スクロール後の位置で判定する
        if (container.scrollHeight > container.clientHeight + 4) {
          const cRect = container.getBoundingClientRect();
          if (e.clientY < cRect.top + 48) container.scrollTop -= 12;
          else if (e.clientY > cRect.bottom - 48) container.scrollTop += 12;
        } else if (e.clientY < 72) {
          window.scrollBy(0, -12);
        } else if (e.clientY > window.innerHeight - 72) {
          window.scrollBy(0, 12);
        }
        over = dragOverIndex(container, '[data-drag-index]', 'dragIndex', drag.from, e.clientY);
      }
      setDrag({ ...drag, over, dy: e.clientY - drag.startY });
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      if (!drag || drag.pointerId !== e.pointerId) return;
      const { from } = drag;
      const container = containerRef.current;
      const over = container
        ? dragOverIndex(container, '[data-drag-index]', 'dragIndex', from, e.clientY)
        : drag.over;
      setDrag(null);
      if (over !== from) onDrop(from, over);
    },
    onPointerCancel: () => setDrag(null),
  });
  return { drag, containerRef, handlers };
}

/** 設定集と同方式の並び替えポップアップ（左端6点トグル、上下スライド） */
function ReorderModal({
  title,
  items,
  emptyText,
  onReorder,
  onClose,
}: {
  title: string;
  items: { id: string; label: string }[];
  emptyText: string;
  onReorder: (from: number, over: number) => void;
  onClose: () => void;
}) {
  const { drag, containerRef, handlers } = useListDrag(onReorder);
  return (
    <Modal title={title} onClose={onClose}>
      {items.length === 0 ? (
        <p className="hint">{emptyText}</p>
      ) : (
        <div className="intro-char-list lore-reorder-list" ref={containerRef}>
          {items.map((item, idx) => {
            const isDragging = drag?.from === idx;
            const isOver = drag !== null && drag.over === idx && drag.from !== idx;
            return (
              <div
                key={item.id}
                data-drag-index={idx}
                className={`intro-char-row${isDragging ? ' dragging' : ''}${
                  isOver ? ' drag-over' : ''
                }`}
                style={
                  isDragging ? { transform: `translateY(${drag.dy}px)` } : undefined
                }
              >
                <span
                  className="intro-char-drag"
                  role="button"
                  aria-label="ドラッグして並び替え"
                  title="ドラッグして並び替え"
                  {...handlers(idx)}
                >
                  <IconDragDots size={20} />
                </span>
                <span className="intro-char-name">{item.label}</span>
              </div>
            );
          })}
        </div>
      )}
      <div className="modal-actions">
        <button type="button" className="primary" onClick={onClose}>
          閉じる
        </button>
      </div>
    </Modal>
  );
}

/**
 * テンプレート一覧ポップアップ（プロット／トークプロフィール別）。
 * タップで挿入、6点リーダーで並び替え、編集・削除・追加・検索ができる。
 */
function TemplateModal({
  templates,
  onChange,
  onInsert,
  onClose,
  onToast,
}: {
  templates: TextTemplate[];
  onChange: (list: TextTemplate[]) => void;
  onInsert: (template: TextTemplate) => void;
  onClose: () => void;
  onToast: (message: string) => void;
}) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<{
    id: string | null;
    title: string;
    content: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TextTemplate | null>(null);
  const { drag, containerRef, handlers } = useListDrag((from, over) =>
    onChange(moveItem(templates, from, over)),
  );

  // 戻る操作: 削除確認 → 編集画面 → 検索 → 一覧 の順に閉じる
  const backRef = useRef<() => boolean>(() => false);
  backRef.current = () => {
    if (deleteTarget) {
      setDeleteTarget(null);
      return true;
    }
    if (editing) {
      setEditing(null);
      return true;
    }
    if (searchOpen) {
      setSearchOpen(false);
      setQuery('');
      return true;
    }
    onClose();
    return true;
  };
  useEffect(() => registerBackHandler(() => backRef.current()), []);

  const normalizedQuery = query.trim().toLowerCase();
  const visible = templates
    .map((template, index) => ({ template, index }))
    .filter(
      ({ template }) =>
        !normalizedQuery ||
        template.title.toLowerCase().includes(normalizedQuery) ||
        template.content.toLowerCase().includes(normalizedQuery),
    );

  const saveEditing = () => {
    if (!editing) return;
    const saved: TextTemplate = {
      id: editing.id ?? newDocId(),
      title: editing.title.trim(),
      content: editing.content,
    };
    onChange(
      editing.id
        ? templates.map((t) => (t.id === editing.id ? saved : t))
        : [...templates, saved],
    );
    setEditing(null);
    onToast(editing.id ? 'テンプレートを保存しました' : 'テンプレートを追加しました');
  };

  return (
    <Modal title="テンプレートを挿入" onClose={onClose}>
      <div className="template-toolbar">
        {searchOpen ? (
          <div className="template-search-row">
            <IconSearch size={18} />
            <input
              type="search"
              value={query}
              placeholder="タイトル・本文で検索"
              aria-label="テンプレートを検索"
              autoFocus
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              type="button"
              className="icon-button"
              aria-label="検索をキャンセル"
              onClick={() => {
                setSearchOpen(false);
                setQuery('');
              }}
            >
              <IconClose size={18} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="template-search-button"
            aria-expanded={searchOpen}
            onClick={() => setSearchOpen(true)}
          >
            <IconSearch size={17} />
            検索
          </button>
        )}
      </div>

      {templates.length === 0 ? (
        <p className="template-empty">まだテンプレートがありません</p>
      ) : visible.length === 0 ? (
        <p className="template-empty">該当するテンプレートがありません</p>
      ) : (
        <div className="template-list" ref={containerRef}>
          {visible.map(({ template, index }) => {
            const isDragging = drag?.from === index;
            const isOver =
              drag !== null && drag.over === index && drag.from !== index;
            const preview =
              template.content.replace(/\s+/g, ' ').trim() || '（本文なし）';
            return (
              <div
                key={template.id}
                data-drag-index={index}
                className={`template-row${isDragging ? ' dragging' : ''}${
                  isOver ? ' drag-over' : ''
                }`}
                style={
                  isDragging
                    ? { transform: `translateY(${drag.dy}px)` }
                    : undefined
                }
              >
                <span
                  className="template-drag"
                  role="button"
                  aria-label="ドラッグして並び替え"
                  title="ドラッグして並び替え"
                  {...handlers(index)}
                >
                  <IconDragDots size={20} />
                </span>
                <button
                  type="button"
                  className="template-main"
                  onClick={() => onInsert(template)}
                >
                  <span className="template-title">
                    {template.title.trim() || '（無題）'}
                  </span>
                  <span className="template-preview">{preview}</span>
                </button>
                <button
                  type="button"
                  className="template-action"
                  aria-label={`「${template.title.trim() || '（無題）'}」を編集`}
                  onClick={() =>
                    setEditing({
                      id: template.id,
                      title: template.title,
                      content: template.content,
                    })
                  }
                >
                  <IconEdit size={19} />
                  <span>編集</span>
                </button>
                <button
                  type="button"
                  className="template-action template-delete"
                  aria-label={`「${template.title.trim() || '（無題）'}」を削除`}
                  onClick={() => setDeleteTarget(template)}
                >
                  <IconTrash size={19} />
                  <span>削除</span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      <button
        type="button"
        className="template-add-button"
        onClick={() => setEditing({ id: null, title: '', content: '' })}
      >
        +追加
      </button>

      {editing && (
        <Modal
          title={editing.id ? 'テンプレートを編集' : 'テンプレートを追加'}
          onClose={() => setEditing(null)}
        >
          <label className="dialog-field">
            タイトル
            <input
              type="text"
              value={editing.title}
              placeholder="テンプレートのタイトル"
              autoFocus
              onChange={(e) =>
                setEditing({ ...editing, title: e.target.value })
              }
            />
          </label>
          <div className="dialog-field template-content-field">
            <span>内容</span>
            <span className="template-content-box">
              <textarea
                value={editing.content}
                rows={10}
                placeholder="テンプレートの内容"
                aria-label="テンプレートの内容"
                onChange={(e) =>
                  setEditing({ ...editing, content: e.target.value })
                }
              />
              <button
                type="button"
                className="icon-button template-content-copy"
                aria-label="内容をコピー"
                onClick={() => {
                  if (!editing.content) {
                    onToast('内容が空のためコピーできません');
                    return;
                  }
                  void copyText(editing.content).then((ok) =>
                    onToast(ok ? '内容をコピーしました' : 'コピーできませんでした'),
                  );
                }}
              >
                <IconCopy size={19} />
              </button>
              <span className="template-content-count">
                {fmt(editing.content.length)}文字
              </span>
            </span>
          </div>
          <div className="modal-actions">
            <span className="spacer" />
            <button type="button" onClick={() => setEditing(null)}>
              キャンセル
            </button>
            <button type="button" className="primary" onClick={saveEditing}>
              保存
            </button>
          </div>
        </Modal>
      )}

      {deleteTarget && (
        <Modal title="削除しますか？" onClose={() => setDeleteTarget(null)}>
          <p>
            「{deleteTarget.title.trim() || '（無題）'}」を削除します。
            この操作は取り消せません。
          </p>
          <div className="modal-actions">
            <button type="button" onClick={() => setDeleteTarget(null)}>
              いいえ
            </button>
            <button
              type="button"
              className="primary danger"
              onClick={() => {
                onChange(templates.filter((t) => t.id !== deleteTarget.id));
                setDeleteTarget(null);
                onToast('テンプレートを削除しました');
              }}
            >
              はい
            </button>
          </div>
        </Modal>
      )}
    </Modal>
  );
}

export default function Editor({
  entry,
  limits,
  onSave,
  onBack,
  onOpenEntryLimits,
  onRequestDelete,
  onToast,
}: EditorProps) {
  const [draft, setDraft] = useState<PlotEntry>(() =>
    isCharacterFile(entry)
      ? withCharacterFileCharacter(entry, characterFileCharacter(entry))
      : { ...entry, introMessages: effectiveIntroMessages(entry) },
  );
  const isCharFile = isCharacterFile(draft);
  const charFileChar = characterFileCharacter(draft);
  const [saveStatus, setSaveStatus] = useState('保存済');
  const [plotTab, setPlotTab] = useState<'plot' | 'publicIntro'>('plot');
  const [introMode, setIntroMode] = useState<'chat' | 'text'>('chat');
  const [introSpeakerKey, setIntroSpeakerKey] = useState<string>(() =>
    entry.introCharacters[0]
      ? `char:${entry.introCharacters[0].id}`
      : 'NARRATOR',
  );
  const [introDraftDelta, setIntroDraftDelta] = useState(0);
  const [memoRenameOpen, setMemoRenameOpen] = useState(false);
  const [memoInput, setMemoInput] = useState('');
  const [addCharOpen, setAddCharOpen] = useState(false);
  const [addCharName, setAddCharName] = useState('');
  const [editCharsOpen, setEditCharsOpen] = useState(false);
  const [editingCharId, setEditingCharId] = useState<string | null>(null);
  const [editingCharName, setEditingCharName] = useState('');
  const [deleteCharId, setDeleteCharId] = useState<string | null>(null);
  const [charDrag, setCharDrag] = useState<{
    from: number;
    over: number;
    dy: number;
    startY: number;
    pointerId: number;
  } | null>(null);
  const introChatRef = useRef<MessageChatHandle | null>(null);
  const scriptRef = useRef<HTMLTextAreaElement | null>(null);
  const charListRef = useRef<HTMLDivElement | null>(null);
  const introKeyboardInset = useKeyboardInset(entry.category === 'INTRO');
  const [menuOpen, setMenuOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  // キャラクター単位インポート／エクスポート
  const [plotCharAddOpen, setPlotCharAddOpen] = useState(false);
  const [charPickOpen, setCharPickOpen] = useState(false);
  const [charExportIndex, setCharExportIndex] = useState<number | null>(null);
  const charImportInputRef = useRef<HTMLInputElement | null>(null);
  const [clearConfirm, setClearConfirm] = useState(false);
  // 状況例／イントロ行のゴミ箱削除確認
  const [rowDelete, setRowDelete] = useState<{
    kind: 'situation' | 'intro';
    index: number;
    label: string;
  } | null>(null);
  const [loreOpenMap, setLoreOpenMap] = useState<Record<string, boolean>>({});
  const [loreReorderOpen, setLoreReorderOpen] = useState(false);
  const [plotCharReorderOpen, setPlotCharReorderOpen] = useState(false);
  const [talkProfileReorderOpen, setTalkProfileReorderOpen] = useState(false);
  const [loreDrag, setLoreDrag] = useState<{
    from: number;
    over: number;
    dy: number;
    startY: number;
    pointerId: number;
  } | null>(null);
  const loreListRef = useRef<HTMLDivElement | null>(null);
  const [introCharOpenMap, setIntroCharOpenMap] = useState<
    Record<string, boolean>
  >({});
  const formatTargetRef = useRef<FormatTarget | null>(null);
  // テンプレート: 最後にフォーカスされたテキストボックスと一覧データ
  const templateTargetRef = useRef<TemplateTarget | null>(null);
  const plainBodyRef = useRef<HTMLTextAreaElement | null>(null);
  const [templates, setTemplates] = useState<TemplateCollections | null>(null);
  const templatesRef = useRef<TemplateCollections | null>(null);
  const [templateOpen, setTemplateOpen] = useState(false);
  const templateInsertingRef = useRef(false);
  const editorHeadRef = useRef<HTMLDivElement | null>(null);
  useVisualViewportFollow(editorHeadRef);
  const [formatBarVisible, setFormatBarVisible] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewOpeningRef = useRef(false);
  // プレビューを開く前にIME未確定文字を確定させ、フォーカスを外して
  // キーボードを閉じる（開いたまま入力が反映されるのを防ぐ）。
  // 確定した文字は setValue で draft へ反映してからプレビューを開く。
  const openPreview = async () => {
    if (previewOpeningRef.current) return;
    previewOpeningRef.current = true;
    try {
      const target = formatTargetRef.current;
      const active = document.activeElement;
      const el =
        target?.el ??
        (active instanceof HTMLTextAreaElement ? active : null);
      if (el) {
        const committed = await commitComposition(el);
        if (target && target.el === el && committed.value !== el.value) {
          target.setValue(committed.value);
        } else if (target && target.el === el && committed.wasComposing) {
          target.setValue(committed.value);
        }
        el.blur();
      }
      setFormatBarVisible(false);
      // 確定文字の draft 反映（再描画）を待ってから開く
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => window.setTimeout(resolve, 0));
      });
      setPreviewOpen(true);
    } finally {
      previewOpeningRef.current = false;
    }
  };
  const [situationEdit, setSituationEdit] = useState<{
    index: number | null;
    example: SituationExample;
  } | null>(null);
  const [introEdit, setIntroEdit] = useState<{
    intros: PlotIntro[];
    selectedId: string;
  } | null>(null);
  const [script, setScript] = useState('');
  const draftRef = useRef(draft);
  draftRef.current = draft;
  // 一覧の「名前を変更」等で外部から題名／メモが変わった場合、下書き側で
  // 題名を編集していないときに限り追随する（古い題名で上書き保存しないため）
  const prevEntryTitleRef = useRef(entry.title);
  useEffect(() => {
    const prev = prevEntryTitleRef.current;
    prevEntryTitleRef.current = entry.title;
    if (entry.title !== prev && draftRef.current.title === prev) {
      setDraft((d) => {
        if (d.title !== prev) return d;
        return isCharacterFile(d)
          ? withCharacterFileCharacter(d, {
              ...characterFileCharacter(d),
              name: entry.title,
            })
          : { ...d, title: entry.title };
      });
    }
  }, [entry.title]);
  // 「プロットに複製」等で外部からキャラクターが追加された場合、下書き側で
  // キャラクターを編集していないときに限り追随する（上書きで消さないため）
  const prevEntryCharsRef = useRef(JSON.stringify(entry.characters));
  useEffect(() => {
    const prev = prevEntryCharsRef.current;
    const next = JSON.stringify(entry.characters);
    prevEntryCharsRef.current = next;
    if (next !== prev && JSON.stringify(draftRef.current.characters) === prev) {
      setDraft((d) =>
        JSON.stringify(d.characters) === prev
          ? { ...d, characters: entry.characters }
          : d,
      );
    }
  }, [entry.characters]);
  const firstRender = useRef(true);
  const dirtyRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const warnings = useMemo(
    () => charLimitWarnings(draft, limits),
    [draft, limits],
  );

  const persist = async (value: PlotEntry, manual = false) => {
    dirtyRef.current = false;
    if (manual) setSaveStatus('保存中…');
    const toSave: PlotEntry = {
      ...value,
      title: value.title.trim() || '（無題）',
      updatedAtMs: Date.now(),
    };
    if (toSave.category === 'INTRO') {
      toSave.content =
        toSave.introMessages.length > 0
          ? formatIntroScript(toSave.introMessages, toSave.introCharacters)
          : '';
    }
    if (isCharacterFile(toSave)) {
      const synced = withCharacterFileCharacter(
        toSave,
        characterFileCharacter(toSave),
      );
      Object.assign(toSave, synced);
      toSave.title = synced.title.trim() || '（無題）';
    }
    if (toSave.category === 'LOREBOOK') {
      toSave.subtitle = toSave.description.slice(0, 500);
    }
    try {
      await onSave(toSave);
      setSaveStatus('保存済');
      if (manual) onToast('保存しました');
    } catch {
      setSaveStatus('保存エラー');
      if (manual) onToast('保存に失敗しました。通信環境をご確認ください。');
    }
  };
  const persistRef = useRef(persist);
  persistRef.current = persist;

  useEffect(() => {
    if (entry.category !== 'PLOT' && entry.category !== 'PROFILE') return;
    let cancelled = false;
    void loadTemplates().then((data) => {
      if (!cancelled) {
        templatesRef.current = data;
        setTemplates(data);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [entry.category]);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    dirtyRef.current = true;
    setSaveStatus('未保存');
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setSaveStatus('保存中…');
      void persistRef.current(draftRef.current);
    }, 700);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [draft]);

  useEffect(() => {
    return () => {
      if (dirtyRef.current && !suppressFlushIds.has(draftRef.current.id)) {
        void persistRef.current(draftRef.current);
      }
    };
  }, []);

  const patch = (p: Partial<PlotEntry>) => setDraft((d) => ({ ...d, ...p }));

  // キャラクターファイル: 名前／紹介の変更をエントリー各欄へ同期する
  const patchCharacterFile = (p: Partial<ReturnType<typeof characterFileCharacter>>) =>
    setDraft((d) =>
      withCharacterFileCharacter(d, { ...characterFileCharacter(d), ...p }),
    );

  // 状況例・プロット内イントロ: 行左端の6点トグルで直接並び替え
  // （イントロは同じ plotIntros 配列を参照するため、編集画面のチップ順にも連動する）
  const situationDrag = useListDrag((from, over) =>
    setDraft((d) => ({
      ...d,
      situationExamples: moveItem(d.situationExamples, from, over),
    })),
  );
  const plotIntroDrag = useListDrag((from, over) =>
    setDraft((d) => ({ ...d, plotIntros: moveItem(d.plotIntros, from, over) })),
  );

  const meta = isCharFile
    ? { color: CATEGORY_META.PLOT.color, title: 'キャラクター' }
    : CATEGORY_META[draft.category];
  const isPlain =
    draft.category === 'PROFILE' || draft.category === 'INTRO' || isCharFile;
  const isIntro = draft.category === 'INTRO';

  const copyField = (label: string, value: string) => {
    if (!value.trim()) {
      onToast(`「${label}」は空のためコピーできません`);
      return;
    }
    void copyText(value).then((ok) =>
      onToast(ok ? `「${label}」をコピーしました` : 'コピーできませんでした'),
    );
  };

  const exportText = () => entryToExportText(draftRef.current);
  const handleExportSelect = (format: 'json' | 'txt') => {
    setExportOpen(false);
    const current = draftRef.current;
    if (isCharacterFile(current)) {
      const ch = characterFileCharacter(current);
      if (format === 'json') {
        downloadTextFile(buildCharacterFileName(ch, 'json'), exportCharacterJson(ch));
      } else {
        downloadTextFile(
          buildCharacterFileName(ch, 'txt'),
          characterToExportText(ch),
          'text/plain',
        );
      }
      onToast('キャラクターをエクスポートしました');
      return;
    }
    if (format === 'json') {
      downloadTextFile(buildSafeFileName(current, 'json'), exportEntryJson(current));
    } else {
      downloadTextFile(
        buildSafeFileName(current, 'txt'),
        entryToExportText(current),
        'text/plain',
      );
    }
  };

  // --- キャラクター単位エクスポート ---
  const openCharacterOnlyExport = () => {
    setExportOpen(false);
    const chars = draftRef.current.characters;
    if (chars.length === 0) {
      onToast('キャラクターが登録されていません');
      return;
    }
    if (chars.length === 1) {
      setCharExportIndex(0);
      return;
    }
    setCharPickOpen(true);
  };

  const handleCharacterExportSelect = (format: 'json' | 'txt') => {
    const idx = charExportIndex;
    setCharExportIndex(null);
    if (idx === null) return;
    const ch = draftRef.current.characters[idx];
    if (!ch) return;
    if (format === 'json') {
      downloadTextFile(
        buildCharacterFileName(ch, 'json', idx),
        exportCharacterJson(ch),
      );
    } else {
      downloadTextFile(
        buildCharacterFileName(ch, 'txt', idx),
        characterToExportText(ch),
        'text/plain',
      );
    }
    onToast('キャラクターをエクスポートしました');
  };

  // --- キャラクター単位インポート ---
  const handleCharacterImportFile = async (file: File) => {
    let imported: ReturnType<typeof parseCharacterImport> = null;
    try {
      imported = parseCharacterImport(await readFileText(file));
    } catch {
      imported = null;
    }
    if (!imported || imported.length === 0) {
      onToast('キャラクターを読み込めませんでした。ファイル形式をご確認ください。');
      return;
    }
    const current = draftRef.current.characters;
    const capacity = PLOT_MAX_CHARACTERS - current.length;
    if (capacity <= 0) {
      onToast(`キャラクターは最大${PLOT_MAX_CHARACTERS}件までです`);
      return;
    }
    const accepted = imported.slice(0, capacity);
    patch({ characters: [...current, ...accepted] });
    if (imported.length > accepted.length) {
      onToast(
        `キャラクターを${accepted.length}件追加しました（上限のため${imported.length - accepted.length}件は取り込めませんでした）`,
      );
    } else {
      onToast(
        accepted.length === 1
          ? 'キャラクターを追加しました'
          : `キャラクターを${accepted.length}件追加しました`,
      );
    }
  };

  const plainBodyText = isCharFile
    ? charFileChar.detail
    : draft.category === 'PROFILE'
      ? draft.content
      : introMode === 'text'
        ? script
        : formatIntroScript(draft.introMessages, draft.introCharacters);
  const introTotalChars = draft.introMessages.reduce(
    (sum, m) => sum + m.text.length,
    0,
  );

  const templateKind: TemplateKind | null =
    draft.category === 'PLOT'
      ? 'PLOT'
      : draft.category === 'PROFILE'
        ? 'PROFILE'
        : null;

  const openTemplates = async () => {
    if (!templatesRef.current) {
      const data = await loadTemplates();
      templatesRef.current = data;
      setTemplates(data);
    }
    setTemplateOpen(true);
  };

  const updateTemplates = (kind: TemplateKind, list: TextTemplate[]) => {
    const current = templatesRef.current;
    if (!current) return;
    const next: TemplateCollections = { ...current, [kind]: list };
    templatesRef.current = next;
    setTemplates(next);
    void saveTemplates(next).catch(() =>
      onToast('テンプレートの保存に失敗しました'),
    );
  };

  const insertTemplateContent = (template: TextTemplate) => {
    if (templateInsertingRef.current) return;
    let target = templateTargetRef.current;
    let insertAtStart = false;
    if (!target || !target.el.isConnected) {
      target = null;
      // トークプロフィールは本文欄が挿入先（未選択なら本文の最初へ）
      if (
        (draft.category === 'PROFILE' || isCharFile) &&
        plainBodyRef.current
      ) {
        target = {
          el: plainBodyRef.current,
          setValue: (v) =>
            isCharFile
              ? patchCharacterFile({ detail: v })
              : patch({ content: v }),
        };
        insertAtStart = true;
      }
    }
    if (!target) {
      onToast('挿入したい位置に\nカーソルを合わせてください');
      return;
    }
    const { el, setValue } = target;
    const hadCursor = el.selectionStart !== null;
    templateInsertingRef.current = true;
    void queueTextEdit(el, async () => {
      try {
        const committed = await commitComposition(el);
        let start: number;
        let end: number;
        if (committed.wasComposing) {
          // 未確定文字を確定させ、その直後へ挿入する
          start = committed.compositionEnd;
          end = committed.compositionEnd;
        } else if (insertAtStart || !hadCursor) {
          start = 0;
          end = 0;
        } else {
          start = committed.selectionStart;
          end = committed.selectionEnd;
        }
        const next =
          committed.value.slice(0, start) +
          template.content +
          committed.value.slice(end);
        setValue(next);
        setTemplateOpen(false);
        focusTextSelection(
          el,
          start + template.content.length,
          start + template.content.length,
        );
        onToast('テンプレートを挿入しました');
      } finally {
        templateInsertingRef.current = false;
      }
    });
  };

  const clearBody = () => {
    if (isCharFile) patchCharacterFile({ detail: '' });
    else if (draft.category === 'PROFILE') patch({ content: '' });
    else if (draft.category === 'INTRO') {
      patch({ introMessages: [], content: '' });
      setScript('');
    }
  };

  const bodyEmpty = isCharFile
    ? charFileChar.detail.trim() === ''
    : draft.category === 'PROFILE'
      ? draft.content.trim() === ''
      : draft.introMessages.length === 0;

  const menuItems: {
    label: string;
    danger?: boolean;
    disabled?: boolean;
    action: () => void;
  }[] = (() => {
    const share = {
      label: '共有',
      action: () => void shareOrCopy(draft.title, exportText(), onToast),
    };
    const limitsItem = {
      label: 'このファイルの文字数制限を変更',
      action: onOpenEntryLimits,
    };
    const deleteItem = {
      label: '削除',
      danger: true,
      action: () => {
        suppressFlushIds.add(draft.id);
        onRequestDelete(draftRef.current);
      },
    };
    if (isCharFile) {
      return [
        {
          label: '名前を変更',
          action: () => {
            setMemoInput(characterFileCharacter(draftRef.current).name);
            setMemoRenameOpen(true);
          },
        },
        { label: 'テンプレートを挿入', action: () => void openTemplates() },
        {
          label: 'タイトルごとコピー',
          action: () =>
            void copyText(exportText()).then((ok) =>
              onToast(ok ? '全体をコピーしました' : 'コピーできませんでした'),
            ),
        },
        share,
        {
          label: '本文をクリア',
          disabled: bodyEmpty,
          action: () => setClearConfirm(true),
        },
        deleteItem,
      ];
    }
    if (draft.category === 'PLOT') {
      return [
        { label: 'テンプレートを挿入', action: () => void openTemplates() },
        share,
        limitsItem,
        deleteItem,
      ];
    }
    if (draft.category === 'LOREBOOK') {
      return [
        share,
        {
          label: 'すべて折りたたむ',
          action: () =>
            setLoreOpenMap(
              Object.fromEntries(draft.lorebookItems.map((i) => [i.id, false])),
            ),
        },
        {
          label: 'すべて展開する',
          action: () =>
            setLoreOpenMap(
              Object.fromEntries(draft.lorebookItems.map((i) => [i.id, true])),
            ),
        },
        limitsItem,
        deleteItem,
      ];
    }
    const plainItems = [
      ...(draft.category === 'PROFILE'
        ? [{ label: 'テンプレートを挿入', action: () => void openTemplates() }]
        : []),
      {
        label: 'タイトルごとコピー',
        action: () =>
          void copyText(exportText()).then((ok) =>
            onToast(ok ? '全体をコピーしました' : 'コピーできませんでした'),
          ),
      },
      share,
      {
        label: '本文をクリア',
        disabled: bodyEmpty,
        action: () => setClearConfirm(true),
      },
      limitsItem,
      deleteItem,
    ];
    if (draft.category === 'INTRO') {
      return [
        {
          label: 'メモ名を変更',
          action: () => {
            setMemoInput(draftRef.current.title);
            setMemoRenameOpen(true);
          },
        },
        ...plainItems,
      ];
    }
    return plainItems;
  })();

  const plotSpeakers: SpeakerOption[] = [
    narratorSpeaker,
    userSpeaker,
    ...draft.characters.map((c, i) => ({
      key: `char:${c.id}`,
      role: 'CHARACTER' as Role,
      speakerId: c.id,
      name: c.name.trim() || `キャラクター${i + 1}`,
    })),
  ];
  if (draft.characters.length === 0) {
    plotSpeakers.push({
      key: 'char:default',
      role: 'CHARACTER',
      speakerId: '',
      name: 'キャラクター1',
    });
  }

  const introSpeakers: SpeakerOption[] = [
    narratorSpeaker,
    ...draft.introCharacters.map((c, i) => ({
      key: `char:${c.id}`,
      role: 'CHARACTER' as Role,
      speakerId: c.id,
      name: c.name.trim() || `キャラクター${i + 1}`,
    })),
  ];

  // --- 単体イントロ: キャラクター追加・編集（両モード共通） ---
  const addIntroCharacter = (name: string) => {
    const trimmed = name.trim().slice(0, 10);
    if (!trimmed || draft.introCharacters.length >= INTRO_MAX_CHARACTERS) {
      return;
    }
    const created = blankIntroCharacter(trimmed);
    patch({ introCharacters: [...draft.introCharacters, created] });
    setIntroSpeakerKey(`char:${created.id}`);
  };

  const renameIntroCharacter = (id: string, name: string) => {
    const trimmed = name.trim().slice(0, 10);
    if (!trimmed) return;
    const oldName =
      draft.introCharacters.find((c) => c.id === id)?.name.trim() ?? '';
    patch({
      introCharacters: draft.introCharacters.map((c) =>
        c.id === id ? { ...c, name: trimmed } : c,
      ),
      introMessages: draft.introMessages.map((m) =>
        m.speakerId === id ? { ...m, speakerName: trimmed } : m,
      ),
    });
    if (introMode === 'text' && oldName && oldName !== trimmed) {
      const escaped = oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      setScript((s) =>
        s.replace(new RegExp(`^@${escaped}:`, 'gm'), `@${trimmed}:`),
      );
    }
  };

  const deleteIntroCharacter = (id: string) => {
    // メッセージは保持し、話者名表示は元の名前のまま残す
    patch({
      introCharacters: draft.introCharacters.filter((c) => c.id !== id),
    });
    if (introSpeakerKey === `char:${id}`) setIntroSpeakerKey('NARRATOR');
  };

  // 設定集項目の並び替え（ポップアップ内、Pointer Events・上下移動のみ）
  const loreDragHandlers = (idx: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setLoreDrag({
        from: idx,
        over: idx,
        dy: 0,
        startY: e.clientY,
        pointerId: e.pointerId,
      });
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (!loreDrag || loreDrag.pointerId !== e.pointerId) return;
      const container = loreListRef.current;
      let over = loreDrag.from;
      if (container) {
        // 端付近では自動スクロール（スクロール後の位置で判定する）
        const cRect = container.getBoundingClientRect();
        if (e.clientY < cRect.top + 48) container.scrollTop -= 12;
        else if (e.clientY > cRect.bottom - 48) container.scrollTop += 12;
        over = dragOverIndex(container, '[data-lore-index]', 'loreIndex', loreDrag.from, e.clientY);
      }
      setLoreDrag({ ...loreDrag, over, dy: e.clientY - loreDrag.startY });
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      if (!loreDrag || loreDrag.pointerId !== e.pointerId) return;
      const { from } = loreDrag;
      const container = loreListRef.current;
      const over = container
        ? dragOverIndex(container, '[data-lore-index]', 'loreIndex', from, e.clientY)
        : loreDrag.over;
      setLoreDrag(null);
      if (over !== from) {
        const next = [...draft.lorebookItems];
        const [moved] = next.splice(from, 1);
        next.splice(over, 0, moved);
        patch({ lorebookItems: next });
      }
    },
    onPointerCancel: () => setLoreDrag(null),
  });

  const charDragHandlers = (idx: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setCharDrag({
        from: idx,
        over: idx,
        dy: 0,
        startY: e.clientY,
        pointerId: e.pointerId,
      });
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (!charDrag || charDrag.pointerId !== e.pointerId) return;
      const container = charListRef.current;
      let over = charDrag.from;
      if (container) {
        over = dragOverIndex(container, '[data-char-index]', 'charIndex', charDrag.from, e.clientY);
      }
      setCharDrag({ ...charDrag, over, dy: e.clientY - charDrag.startY });
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      if (!charDrag || charDrag.pointerId !== e.pointerId) return;
      const { from } = charDrag;
      const container = charListRef.current;
      const over = container
        ? dragOverIndex(container, '[data-char-index]', 'charIndex', from, e.clientY)
        : charDrag.over;
      setCharDrag(null);
      if (over !== from) {
        const next = [...draft.introCharacters];
        const [moved] = next.splice(from, 1);
        next.splice(over, 0, moved);
        patch({ introCharacters: next });
      }
    },
    onPointerCancel: () => setCharDrag(null),
  });

  // トーク風⇔テキスト切替（双方向同期）
  const switchIntroMode = (mode: 'chat' | 'text') => {
    if (mode === introMode) return;
    if (mode === 'text') {
      const flushed =
        introChatRef.current?.flush() ?? draft.introMessages;
      patch({ introMessages: flushed });
      setScript(formatIntroScript(flushed, draft.introCharacters));
    } else {
      patch({
        introMessages: parseIntroScript(
          script,
          draft.introCharacters,
          draft.introMessages,
        ).slice(0, INTRO_MAX_MESSAGES),
      });
    }
    setIntroMode(mode);
  };

  // テキスト形式: カーソル位置へトーク挿入
  const insertScriptTokenCommitted = async (token: string) => {
    const el = scriptRef.current;
    if (!el) return;
    const committed = await commitComposition(el);
    // 未確定文字があった場合は、それを消さず確定済みテキストの直後へ挿入する。
    const start = committed.wasComposing
      ? committed.compositionEnd
      : committed.selectionStart;
    const end = committed.wasComposing
      ? committed.compositionEnd
      : committed.selectionEnd;
    const next =
      committed.value.slice(0, start) + token + committed.value.slice(end);
    setScript(next);
    patch({
      introMessages: parseIntroScript(
        next,
        draft.introCharacters,
        draft.introMessages,
      ).slice(0, INTRO_MAX_MESSAGES),
    });
    focusTextSelection(el, start + token.length, start + token.length);
  };

  const insertScriptToken = (token: string) => {
    const el = scriptRef.current;
    if (!el) return Promise.resolve();
    return queueTextEdit(el, () => insertScriptTokenCommitted(token));
  };

  // ブラウザの戻る操作: ダイアログ・サブ画面が開いていればまずそれを閉じる
  const backHandlerRef = useRef<() => boolean>(() => false);
  backHandlerRef.current = () => {
    if (previewOpen) { setPreviewOpen(false); return true; }
    if (loreReorderOpen) { setLoreReorderOpen(false); return true; }
    if (plotCharReorderOpen) { setPlotCharReorderOpen(false); return true; }
    if (talkProfileReorderOpen) { setTalkProfileReorderOpen(false); return true; }
    if (deleteCharId) { setDeleteCharId(null); return true; }
    if (editCharsOpen) { setEditCharsOpen(false); setEditingCharId(null); return true; }
    if (addCharOpen) { setAddCharOpen(false); return true; }
    if (memoRenameOpen) { setMemoRenameOpen(false); return true; }
    if (rowDelete) { setRowDelete(null); return true; }
    if (clearConfirm) { setClearConfirm(false); return true; }
    if (charExportIndex !== null) { setCharExportIndex(null); return true; }
    if (charPickOpen) { setCharPickOpen(false); return true; }
    if (plotCharAddOpen) { setPlotCharAddOpen(false); return true; }
    if (exportOpen) { setExportOpen(false); return true; }
    if (menuOpen) { setMenuOpen(false); return true; }
    if (situationEdit) { setSituationEdit(null); return true; }
    if (introEdit) { setIntroEdit(null); return true; }
    return false;
  };
  useEffect(
    () => registerBackHandler(() => backHandlerRef.current()),
    [],
  );

  return (
    <div
      className={isIntro ? 'editor intro-editor' : 'editor'}
      style={{ '--cat': meta.color } as React.CSSProperties}
    >
      <div className="editor-head" ref={editorHeadRef}>
        <button
          type="button"
          className="icon-button back-button"
          aria-label="一覧へ戻る"
          onClick={onBack}
        >
          <IconBack size={23} />
        </button>
        <div className="editor-head-title">
          <span className="editor-cat">{meta.title}</span>
          {(!isPlain || isIntro) && (
            <span
              className={`save-status${saveStatus === '保存済' ? ' saved' : ''}`}
            >
              <IconCheckCircle size={14} />
              {saveStatus}
            </span>
          )}
        </div>
        <span className="spacer" />
        {(!isPlain || isIntro) && (
          <button
            type="button"
            className="icon-button head-icon accent-icon head-action"
            aria-label="今すぐ保存"
            title="今すぐ保存"
            onClick={() => void persist(draftRef.current, true)}
          >
            <IconSave size={21} />
            <span className="head-action-label">保存</span>
          </button>
        )}
        <button
          type="button"
          className="icon-button head-icon head-action"
          aria-label="エクスポート"
          title="エクスポート"
          onClick={() => setExportOpen(true)}
        >
          <IconExport size={21} />
          <span className="head-action-label">エクスポート</span>
        </button>
        <button
          type="button"
          className="icon-button head-icon head-action"
          aria-label="本文をコピー"
          title="本文をコピー"
          onClick={() => {
            const text = isPlain ? plainBodyText : exportText();
            if (!text.trim()) {
              onToast('コピーする内容がありません');
              return;
            }
            void copyText(text).then((ok) =>
              onToast(ok ? '本文をコピーしました' : 'コピーできませんでした'),
            );
          }}
        >
          <IconCopy size={20} />
          <span className="head-action-label">コピー</span>
        </button>
        <div className="card-menu-wrap">
          <button
            type="button"
            className="icon-button head-icon"
            aria-label="編集メニュー"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <IconDotsVertical size={21} />
          </button>
          {menuOpen && (
            <>
              <div className="menu-backdrop" onClick={() => setMenuOpen(false)} />
              <div className="card-menu" role="menu">
                {menuItems.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    role="menuitem"
                    className={item.danger ? 'danger' : ''}
                    disabled={item.disabled}
                    onClick={() => {
                      setMenuOpen(false);
                      item.action();
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      {warnings.length > 0 && (
        <div className="warning-box" role="alert">
          {warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
          <p className="warning-note">上限を超えていても保存はされます。</p>
        </div>
      )}

      {draft.category === 'PLOT' && !isCharFile && (
        <>
          <div
            className={
              plotTab === 'publicIntro'
                ? 'editor-tabs with-preview'
                : 'editor-tabs'
            }
            role="tablist"
            aria-label="プロット編集タブ"
          >
            <button
              type="button"
              role="tab"
              aria-selected={plotTab === 'plot'}
              className={plotTab === 'plot' ? 'editor-tab active' : 'editor-tab'}
              onClick={() => setPlotTab('plot')}
            >
              プロット
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={plotTab === 'publicIntro'}
              className={
                plotTab === 'publicIntro' ? 'editor-tab active' : 'editor-tab'
              }
              onClick={() => setPlotTab('publicIntro')}
            >
              紹介文
            </button>
          </div>
          {plotTab === 'plot' ? (
            <>
              <div className="total-counter band">
                <span
                  className={
                    plotTotalChars(draft) > limits.plotTotalMax ? 'over' : ''
                  }
                >
                  {fmt(plotTotalChars(draft))}/{fmt(limits.plotTotalMax)}字
                </span>
                <span className="progress-track" aria-hidden="true">
                  <span
                    className="progress-fill"
                    style={{
                      width: `${Math.min(100, (plotTotalChars(draft) / Math.max(1, limits.plotTotalMax)) * 100)}%`,
                    }}
                  />
                </span>
              </div>
              <Section title="">
                <div className="form-card">
                  <Field
                        onTextFocus={(target) => {
                          templateTargetRef.current = target;
                        }}
                        label="題名"
                    value={draft.title}
                    limit={limits.plotTitleMax}
                    onCopy={() => copyField('題名', draft.title)}
                    onChange={(v) => patch({ title: v })}
                  />
                  <Field
                    onTextFocus={(target) => {
                      templateTargetRef.current = target;
                    }}
                    label="説明"
                    value={draft.description}
                    rows={8}
                    counterText={`${fmt(draft.description.length)}文字`}
                    onCopy={() => copyField('説明', draft.description)}
                    onChange={(v) => patch({ description: v })}
                  />
                  <Field
                    onTextFocus={(target) => {
                      templateTargetRef.current = target;
                    }}
                    label="ナレーター"
                    value={draft.narrator}
                    rows={4}
                    counterText={`${fmt(draft.narrator.length)}文字`}
                    onCopy={() => copyField('ナレーター', draft.narrator)}
                    onChange={(v) => patch({ narrator: v })}
                  />
                </div>
              </Section>

              <Section
                title="キャラクター"
                right={
                <button
                  type="button"
                  className="section-reorder-button"
                  disabled={draft.characters.length < 2}
                  onClick={() => setPlotCharReorderOpen(true)}
                >
                  並び替え
                </button>
              }
              >
                {draft.characters.map((ch, idx) => (
                  <SubCard
                    key={ch.id}
                    title={ch.name.trim() || `キャラクター${idx + 1}`}
                    onExport={() => setCharExportIndex(idx)}
                    onDelete={() =>
                      patch({
                        characters: draft.characters.filter((_, i) => i !== idx),
                      })
                    }
                  >
                    <Field
                            onTextFocus={(target) => {
                              templateTargetRef.current = target;
                            }}
                            label="名前"
                      value={ch.name}
                      limit={limits.plotCharNameMax}
                      onCopy={() => copyField('名前', ch.name)}
                      onChange={(v) =>
                        patch({
                          characters: draft.characters.map((c, i) =>
                            i === idx ? { ...c, name: v } : c,
                          ),
                        })
                      }
                    />
                    <Field
                      onTextFocus={(target) => {
                        templateTargetRef.current = target;
                      }}
                      label="プロフィール"
                      value={ch.detail}
                      rows={6}
                      counterText={`${fmt(ch.detail.length)}文字`}
                      onCopy={() => copyField('プロフィール', ch.detail)}
                      onChange={(v) =>
                        patch({
                          characters: draft.characters.map((c, i) =>
                            i === idx ? { ...c, detail: v } : c,
                          ),
                        })
                      }
                    />
                  </SubCard>
                ))}
                <AddBand
                  label={`キャラクター追加 ${draft.characters.length}/${PLOT_MAX_CHARACTERS}`}
                  disabled={draft.characters.length >= PLOT_MAX_CHARACTERS}
                  onClick={() => setPlotCharAddOpen(true)}
                />
              </Section>

              <Section
                title="トークプロフィール"
                right={
                <button
                  type="button"
                  className="section-reorder-button"
                  disabled={draft.talkProfiles.length < 2}
                  onClick={() => setTalkProfileReorderOpen(true)}
                >
                  並び替え
                </button>
              }
              >
                {draft.talkProfiles.map((tp, idx) => (
                  <SubCard
                    key={tp.id}
                    title={
                      tp.name.trim() ||
                      (tp.usePlayerName
                        ? 'ユーザー名を使用'
                        : `トークプロフィール${idx + 1}`)
                    }
                    onDelete={() =>
                      patch({
                        talkProfiles: draft.talkProfiles.filter((_, i) => i !== idx),
                      })
                    }
                  >
                    <Field
                            onTextFocus={(target) => {
                              templateTargetRef.current = target;
                            }}
                            label="名前"
                      value={tp.name}
                      limit={limits.talkProfileNameMax}
                      onCopy={() => copyField('名前', tp.name)}
                      onChange={(v) =>
                        patch({
                          talkProfiles: draft.talkProfiles.map((t, i) =>
                            i === idx ? { ...t, name: v } : t,
                          ),
                        })
                      }
                    />
                    <Field
                      onTextFocus={(target) => {
                        templateTargetRef.current = target;
                      }}
                      label="簡単な紹介"
                      value={tp.shortIntro}
                      rows={2}
                      limit={limits.talkProfileShortIntroMax}
                      onCopy={() => copyField('簡単な紹介', tp.shortIntro)}
                      onChange={(v) =>
                        patch({
                          talkProfiles: draft.talkProfiles.map((t, i) =>
                            i === idx ? { ...t, shortIntro: v } : t,
                          ),
                        })
                      }
                    />
                    <Field
                      onTextFocus={(target) => {
                        templateTargetRef.current = target;
                      }}
                      label="説明"
                      value={tp.description}
                      rows={5}
                      limit={limits.talkProfileDescMax}
                      onCopy={() => copyField('説明', tp.description)}
                      onChange={(v) =>
                        patch({
                          talkProfiles: draft.talkProfiles.map((t, i) =>
                            i === idx ? { ...t, description: v } : t,
                          ),
                        })
                      }
                    />
                  </SubCard>
                ))}
                <AddBand
                  label={`トークプロフィール追加 ${draft.talkProfiles.length}/${PLOT_MAX_TALK_PROFILES}`}
                  disabled={draft.talkProfiles.length >= PLOT_MAX_TALK_PROFILES}
                  onClick={() =>
                    patch({
                      talkProfiles: [...draft.talkProfiles, blankTalkProfile()],
                    })
                  }
                />
              </Section>

              <Section
                title="状況例"
                right={
                  <span className="section-right-note">
                    全体の字数制限には含まれません
                    <br />
                    {fmt(
                      draft.situationExamples.reduce(
                        (sum, ex) =>
                          sum + ex.messages.reduce((s, m) => s + m.text.length, 0),
                        0,
                      ),
                    )}
                    /{fmt(limits.situationTotalMax)}字
                  </span>
                }
              >
                <div ref={situationDrag.containerRef}>
                {draft.situationExamples.map((ex, idx) => {
                  const isDragging = situationDrag.drag?.from === idx;
                  const isOver =
                    situationDrag.drag !== null &&
                    situationDrag.drag.over === idx &&
                    situationDrag.drag.from !== idx;
                  return (
                  <div
                    className={`list-row-card${isDragging ? ' dragging' : ''}${
                      isOver ? ' drag-over' : ''
                    }`}
                    data-drag-index={idx}
                    style={
                      isDragging
                        ? { transform: `translateY(${situationDrag.drag?.dy ?? 0}px)` }
                        : undefined
                    }
                    key={ex.id}
                  >
                    <span
                      className="list-row-drag"
                      role="button"
                      aria-label="ドラッグして並び替え"
                      title="ドラッグして並び替え"
                      {...situationDrag.handlers(idx)}
                    >
                      <IconDragDots size={20} />
                    </span>
                    <button
                      type="button"
                      className="list-row-open"
                      onClick={() =>
                        setSituationEdit({
                          index: idx,
                          example: JSON.parse(JSON.stringify(ex)) as SituationExample,
                        })
                      }
                    >
                      <span>状況例 {idx + 1}</span>
                      <span className="hint">
                        {fmt(ex.messages.reduce((s, m) => s + m.text.length, 0))}字
                      </span>
                    </button>
                    <button
                      type="button"
                      className="icon-button trash-button"
                      aria-label={`状況例 ${idx + 1}を削除`}
                      onClick={() =>
                        setRowDelete({
                          kind: 'situation',
                          index: idx,
                          label: `状況例 ${idx + 1}`,
                        })
                      }
                    >
                      <IconTrash size={19} />
                    </button>
                  </div>
                  );
                })}
                </div>
                <AddBand
                  label={`状況例を追加 ${draft.situationExamples.length}/${PLOT_MAX_SITUATION_EXAMPLES}`}
                  disabled={
                    draft.situationExamples.length >= PLOT_MAX_SITUATION_EXAMPLES
                  }
                  onClick={() =>
                    setSituationEdit({
                      index: null,
                      example: blankSituationExample(),
                    })
                  }
                />
              </Section>

              <Section title="イントロ">
                <div ref={plotIntroDrag.containerRef}>
                {draft.plotIntros.map((intro, idx) => {
                  const isDragging = plotIntroDrag.drag?.from === idx;
                  const isOver =
                    plotIntroDrag.drag !== null &&
                    plotIntroDrag.drag.over === idx &&
                    plotIntroDrag.drag.from !== idx;
                  return (
                  <div
                    className={`list-row-card${isDragging ? ' dragging' : ''}${
                      isOver ? ' drag-over' : ''
                    }`}
                    data-drag-index={idx}
                    style={
                      isDragging
                        ? { transform: `translateY(${plotIntroDrag.drag?.dy ?? 0}px)` }
                        : undefined
                    }
                    key={intro.id}
                  >
                    <span
                      className="list-row-drag"
                      role="button"
                      aria-label="ドラッグして並び替え"
                      title="ドラッグして並び替え"
                      {...plotIntroDrag.handlers(idx)}
                    >
                      <IconDragDots size={20} />
                    </span>
                    <button
                      type="button"
                      className="list-row-open"
                      onClick={() =>
                        setIntroEdit({
                          intros: JSON.parse(
                            JSON.stringify(draft.plotIntros),
                          ) as PlotIntro[],
                          selectedId: intro.id,
                        })
                      }
                    >
                      <span>{intro.title.trim() || `イントロ${idx + 1}`}</span>
                      <span className="hint">
                        {fmt(intro.messages.reduce((s, m) => s + m.text.length, 0))}字
                      </span>
                    </button>
                    <button
                      type="button"
                      className="icon-button trash-button"
                      aria-label={`イントロ${idx + 1}を削除`}
                      onClick={() =>
                        setRowDelete({
                          kind: 'intro',
                          index: idx,
                          label: intro.title.trim() || `イントロ${idx + 1}`,
                        })
                      }
                    >
                      <IconTrash size={19} />
                    </button>
                  </div>
                  );
                })}
                </div>
                <AddBand
                  label={`イントロを追加 ${draft.plotIntros.length}/${PLOT_MAX_INTROS}`}
                  disabled={draft.plotIntros.length >= PLOT_MAX_INTROS}
                  onClick={() => {
                    const blank = blankPlotIntro();
                    setIntroEdit({
                      intros: [
                        ...(JSON.parse(
                          JSON.stringify(draft.plotIntros),
                        ) as PlotIntro[]),
                        blank,
                      ],
                      selectedId: blank.id,
                    });
                  }}
                />
              </Section>

              <Section title="">
                <div className="form-card">
                  <Field
                    onTextFocus={(target) => {
                      templateTargetRef.current = target;
                    }}
                    label="メモ"
                    value={draft.memo}
                    rows={4}
                    placeholder="これはメモ欄です。文章スタイルの設定や使用設定集などの記入にお役立てください"
                    onCopy={() => copyField('メモ', draft.memo)}
                    onChange={(v) => patch({ memo: v })}
                  />
                </div>
              </Section>
            </>
          ) : (
            <>
              <div className="total-counter band">
                <span
                  className={
                    publicIntroTotalChars(draft) > limits.plotPublicIntroMax
                      ? 'over'
                      : ''
                  }
                >
                  {fmt(publicIntroTotalChars(draft))} /
                  {fmt(limits.plotPublicIntroMax)}字
                </span>
                <span className="progress-track" aria-hidden="true">
                  <span
                    className="progress-fill"
                    style={{
                      width: `${Math.min(100, (publicIntroTotalChars(draft) / Math.max(1, limits.plotPublicIntroMax)) * 100)}%`,
                    }}
                  />
                </span>
              </div>
              {!previewOpen && (
                <PreviewFloatButton onClick={() => void openPreview()} />
              )}
              <div className="form-card public-intro-card">
                <div className="public-intro-head">
                  <h2>紹介文</h2>
                  <button
                    type="button"
                    className="icon-button intro-copy"
                    aria-label="「紹介文」をコピー"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => copyField('紹介文', draft.publicIntro)}
                  >
                    <IconCopy size={24} />
                  </button>
                </div>
                <IntroTextArea
                  label="紹介文"
                  value={draft.publicIntro}
                  minHeight={300}
                  onChange={(v) => patch({ publicIntro: v })}
                  onCopy={() => copyField('紹介文', draft.publicIntro)}
                  onFocusTarget={(target) => {
                    formatTargetRef.current = target;
                    templateTargetRef.current = target;
                    setFormatBarVisible(true);
                  }}
                  onBlurTarget={() => setFormatBarVisible(false)}
                />
                {draft.characters.length === 0 ? (
                  <p className="hint">
                    キャラクターが登録されていません。プロットタブから追加できます。
                  </p>
                ) : (
                  draft.characters.map((ch, idx) => {
                    const charLabel = ch.name.trim() || `キャラ${idx + 1}`;
                    const isOpen = introCharOpenMap[ch.id] ?? true;
                    return (
                      <div className="public-intro-char" key={ch.id}>
                        <div className="public-intro-char-head">
                          <h3>{charLabel}</h3>
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={`${charLabel}の紹介文を${isOpen ? '折りたたむ' : '展開する'}`}
                            aria-expanded={isOpen}
                            onClick={() =>
                              setIntroCharOpenMap((m) => ({
                                ...m,
                                [ch.id]: !isOpen,
                              }))
                            }
                          >
                            <IconChevronUp
                              size={20}
                              className={isOpen ? '' : 'chev-closed'}
                            />
                          </button>
                        </div>
                        {isOpen && (
                          <IntroTextArea
                            label={`${charLabel}の紹介文`}
                            value={ch.publicIntro}
                            minHeight={220}
                            onChange={(v) =>
                              patch({
                                characters: draft.characters.map((c, i) =>
                                  i === idx ? { ...c, publicIntro: v } : c,
                                ),
                              })
                            }
                            onCopy={() =>
                              copyField(`${charLabel}の紹介文`, ch.publicIntro)
                            }
                            onFocusTarget={(target) => {
                              formatTargetRef.current = target;
                              templateTargetRef.current = target;
                              setFormatBarVisible(true);
                            }}
                            onBlurTarget={() => setFormatBarVisible(false)}
                          />
                        )}
                      </div>
                    );
                  })
                )}
              </div>
              {formatBarVisible && <div className="format-bar-spacer" />}
              <FormatBar
                targetRef={formatTargetRef}
                visible={formatBarVisible}
              />
            </>
          )}
        </>
      )}

      {draft.category === 'LOREBOOK' && (
        <>
          <Section title="紹介文">
            <div className="form-card">
              <Field
                label="設定集題名"
                value={draft.title}
                limit={limits.lorebookTitleMax}
                placeholder="設定集1"
                onCopy={() => copyField('設定集題名', draft.title)}
                onChange={(v) => patch({ title: v })}
              />
              <Field
                label="簡単な紹介"
                value={draft.description}
                rows={3}
                limit={limits.lorebookDescMax}
                placeholder="設定集の簡単な紹介（任意）"
                onCopy={() => copyField('簡単な紹介', draft.description)}
                onChange={(v) => patch({ description: v })}
              />
            </div>
          </Section>
          <Section
            title="設定集"
            right={
              <button
                type="button"
                className="section-reorder-button"
                disabled={draft.lorebookItems.length < 2}
                onClick={() => setLoreReorderOpen(true)}
              >
                並び替え
              </button>
            }
          >
            {draft.lorebookItems.map((item, idx) => (
              <SubCard
                key={item.id}
                title={
                  item.title.trim()
                    ? parsedKeywords(item).length
                      ? `${item.title.trim()} - ${parsedKeywords(item).join(', ')}`
                      : item.title.trim()
                    : '（無題の項目）'
                }
                deleteName={item.title.trim() || '（無題の項目）'}
                open={loreOpenMap[item.id] ?? true}
                onToggle={() =>
                  setLoreOpenMap((m) => ({ ...m, [item.id]: !(m[item.id] ?? true) }))
                }
                onDelete={() =>
                  patch({
                    lorebookItems: draft.lorebookItems.filter((_, i) => i !== idx),
                  })
                }
              >
                <Field
                  label="題名"
                  value={item.title}
                  limit={limits.lorebookItemTitleMax}
                  placeholder="例1"
                  onCopy={() => copyField('題名', item.title)}
                  onChange={(v) =>
                    patch({
                      lorebookItems: draft.lorebookItems.map((it, i) =>
                        i === idx ? { ...it, title: v } : it,
                      ),
                    })
                  }
                />
                {(() => {
                  const kws = parsedKeywords(item);
                  const overLengthCount = kws.filter(
                    (k) => k.length > limits.lorebookKeywordMaxLength,
                  ).length;
                  const overCount = kws.length > limits.lorebookKeywordMaxCount;
                  const error =
                    [
                      overLengthCount > 0
                        ? '文字数制限を超過しているキーワードがあります'
                        : null,
                      overCount
                        ? `キーワードは最大${limits.lorebookKeywordMaxCount}個までです`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' ') || undefined;
                  return (
                <Field
                    label="キーワード"
                  value={item.keywords}
                  rows={3}
                  placeholder="キーワードを入力（例: A、B、C）"
                  note={`各${limits.lorebookKeywordMaxLength}字以内、最大${limits.lorebookKeywordMaxCount}個まで`}
                  counterText={`${kws.length}/${limits.lorebookKeywordMaxCount}個`}
                  counterOver={overCount || overLengthCount > 0}
                  error={error}
                  onCopy={() => copyField('キーワード', item.keywords)}
                  onChange={(v) =>
                    patch({
                      lorebookItems: draft.lorebookItems.map((it, i) =>
                        i === idx ? { ...it, keywords: v } : it,
                      ),
                    })
                  }
                />
                  );
                })()}
                <Field
                    label="内容"
                  value={item.content}
                  rows={6}
                  limit={limits.lorebookItemContentMax}
                  placeholder="500文字以内で内容を入力"
                  onCopy={() => copyField('内容', item.content)}
                  onChange={(v) =>
                    patch({
                      lorebookItems: draft.lorebookItems.map((it, i) =>
                        i === idx ? { ...it, content: v } : it,
                      ),
                    })
                  }
                />
              </SubCard>
            ))}
            <AddBand
              label={`項目追加(${draft.lorebookItems.length}/${LOREBOOK_MAX_ITEMS})`}
              disabled={draft.lorebookItems.length >= LOREBOOK_MAX_ITEMS}
              onClick={() =>
                patch({
                  lorebookItems: [...draft.lorebookItems, blankLorebookItem()],
                })
              }
            />
          </Section>
        </>
      )}

      {isCharFile && (
        <div className="plain-editor character-file-editor">
          <div className="plain-memo-row character-file-label-row">
            <label className="plain-memo-label" htmlFor="character-file-name">
              名前
            </label>
            <button
              type="button"
              className="icon-button field-copy"
              aria-label="「名前」をコピー"
              onClick={() => copyField('名前', charFileChar.name)}
            >
              <IconCopy size={17} />
            </button>
          </div>
          <input
            id="character-file-name"
            type="text"
            className="plain-title"
            value={charFileChar.name}
            placeholder="キャラクター名"
            {...compositionHandlers()}
            onChange={(e) => patchCharacterFile({ name: e.target.value })}
            onFocus={(e) => {
              const el = e.currentTarget;
              templateTargetRef.current = {
                el,
                setValue: (v) => patchCharacterFile({ name: v }),
              };
            }}
          />
          <div className="plain-memo-row character-file-label-row">
            <label className="plain-memo-label" htmlFor="character-file-intro">
              紹介
            </label>
            <button
              type="button"
              className="icon-button field-copy"
              aria-label="「紹介」をコピー"
              onClick={() => copyField('紹介', charFileChar.detail)}
            >
              <IconCopy size={17} />
            </button>
          </div>
          <textarea
            id="character-file-intro"
            ref={plainBodyRef}
            className="plain-body"
            value={charFileChar.detail}
            placeholder="キャラクターのプロフィールを入力"
            aria-label="紹介"
            {...compositionHandlers()}
            onChange={(e) => patchCharacterFile({ detail: e.target.value })}
            onFocus={(e) => {
              const el = e.currentTarget;
              templateTargetRef.current = {
                el,
                setValue: (v) => patchCharacterFile({ detail: v }),
              };
            }}
          />
          <div className="plain-bottom-bar">
            <span>
              {fmt(charFileChar.detail.length)}字（
              {charFileChar.detail === ''
                ? 0
                : charFileChar.detail.split('\n').length}
              行）
            </span>
            <span className="spacer" />
            <button
              type="button"
              className="icon-button cat-save-button"
              style={{ color: meta.color }}
              aria-label="今すぐ保存"
              title="今すぐ保存"
              onClick={() => void persist(draftRef.current, true)}
            >
              <IconSave size={21} />
            </button>
          </div>
        </div>
      )}

      {draft.category === 'PROFILE' && (
        <div className="plain-editor">
          <div className="plain-memo-row">
            <label className="plain-memo-label" htmlFor="plain-title">
              メモ（一覧に表示する名前）
            </label>
            <span className="char-count">
              {draft.title.length}/{limits.talkProfileNameMax}
            </span>
          </div>
          <input
            id="plain-title"
            type="text"
            className="plain-title"
            value={draft.title}
            {...compositionHandlers()}
            onChange={(e) => patch({ title: e.target.value })}
            onFocus={(e) => {
              const el = e.currentTarget;
              templateTargetRef.current = {
                el,
                setValue: (v) => patch({ title: v }),
              };
            }}
          />
          <textarea
            ref={plainBodyRef}
            className="plain-body"
            value={draft.content}
            placeholder="トークプロフィールの内容を入力（一覧に1行目が表示されます）"
            aria-label="内容"
            {...compositionHandlers()}
            onChange={(e) => patch({ content: e.target.value })}
            onFocus={(e) => {
              const el = e.currentTarget;
              templateTargetRef.current = {
                el,
                setValue: (v) => patch({ content: v }),
              };
            }}
          />
          {draft.content.trim() === '' && (
            <button type="button" className="template-button" onClick={() => void openTemplates()}>
              テンプレートを挿入
            </button>
          )}
          <div className="plain-bottom-bar">
            <span
              className={
                draft.content.length > limits.talkProfileDescMax ? 'over' : ''
              }
            >
              {fmt(draft.content.length)}/{fmt(limits.talkProfileDescMax)}字（
              {draft.content === '' ? 0 : draft.content.split('\n').length}行）
            </span>
            <span className="spacer" />
            <button
              type="button"
              className="icon-button cat-save-button"
              style={{ color: meta.color }}
              aria-label="今すぐ保存"
              title="今すぐ保存"
              onClick={() => void persist(draftRef.current, true)}
            >
              <IconSave size={21} />
            </button>
          </div>
        </div>
      )}

      {draft.category === 'INTRO' && (
        <div
          className="standalone-intro"
          style={{ paddingBottom: introKeyboardInset }}
        >
          <p
            className={
              introTotalChars + (introMode === 'chat' ? introDraftDelta : 0) >
              limits.standaloneIntroMax
                ? 'standalone-intro-count over'
                : 'standalone-intro-count'
            }
          >
            {fmt(
              introTotalChars + (introMode === 'chat' ? introDraftDelta : 0),
            )}
            /{fmt(limits.standaloneIntroMax)}文字
          </p>
          {introTotalChars + (introMode === 'chat' ? introDraftDelta : 0) >
            limits.standaloneIntroMax && (
            <p className="standalone-intro-over">
              {fmt(
                introTotalChars +
                  (introMode === 'chat' ? introDraftDelta : 0) -
                  limits.standaloneIntroMax,
              )}
              文字超過しています
            </p>
          )}
          <div
            className="editor-tabs standalone-tabs"
            role="tablist"
            aria-label="編集形式"
          >
            <button
              type="button"
              role="tab"
              aria-selected={introMode === 'chat'}
              className={
                introMode === 'chat' ? 'editor-tab active' : 'editor-tab'
              }
              onClick={() => switchIntroMode('chat')}
            >
              トーク風
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={introMode === 'text'}
              className={
                introMode === 'text' ? 'editor-tab active' : 'editor-tab'
              }
              onClick={() => switchIntroMode('text')}
            >
              テキスト
            </button>
          </div>

          {introMode === 'chat' ? (
            <>
              <p className="standalone-intro-note">フキダシ長押しでコピー</p>
              <MessageChat
                ref={introChatRef}
                variant="standalone"
                messages={draft.introMessages}
                speakers={introSpeakers}
                selectedSpeakerKey={introSpeakerKey}
                onSelectSpeaker={setIntroSpeakerKey}
                maxMessages={INTRO_MAX_MESSAGES}
                emptyText={
                  '下部の入力欄からナレーターやキャラの\nメッセージを追加してください。'
                }
                onToast={onToast}
                onDraftDelta={setIntroDraftDelta}
                canAddCharacter={
                  draft.introCharacters.length < INTRO_MAX_CHARACTERS
                }
                onAddCharacter={() => {
                  setAddCharName('');
                  setAddCharOpen(true);
                }}
                onEditCharacters={() => setEditCharsOpen(true)}
                onChange={(messages) => patch({ introMessages: messages })}
              />
            </>
          ) : (
            <>
              <div className="standalone-script-wrap">
                <textarea
                  ref={scriptRef}
                  className="standalone-script"
                  value={script}
                  placeholder={'@: *情景の描写*\n\n@キャラ1: セリフを入力'}
                  aria-label="イントロ本文"
                  {...compositionHandlers()}
                  onChange={(e) => {
                    setScript(e.target.value);
                    patch({
                      introMessages: parseIntroScript(
                        e.target.value,
                        draft.introCharacters,
                        draft.introMessages,
                      ).slice(0, INTRO_MAX_MESSAGES),
                    });
                  }}
                />
                <button
                  type="button"
                  className="icon-button standalone-script-copy"
                  aria-label="テキストを全文コピー"
                  title="テキストを全文コピー"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => copyField('イントロ本文', script)}
                >
                  <IconCopy size={24} />
                </button>
                <button
                  type="button"
                  className="standalone-script-asterisk"
                  aria-label="アスタリスクを入力"
                  title="アスタリスクを入力"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => void insertScriptToken('*')}
                >
                  *
                </button>
              </div>
              <div className="situation-input-panel standalone-panel standalone-text-panel">
                <div className="standalone-chip-bar">
                  <div
                    className="standalone-chip-scroll"
                    aria-label="話者を挿入"
                  >
                    <button
                      type="button"
                      className="standalone-speaker-chip"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void insertScriptToken('@: ')}
                    >
                      <span
                        className="situation-narrator-mark"
                        aria-hidden="true"
                      >
                        ≡
                      </span>
                      ナレーター
                    </button>
                    {draft.introCharacters.map((c, i) => (
                      <button
                        key={c.id}
                        type="button"
                        className="standalone-speaker-chip"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() =>
                          void insertScriptToken(
                            `@${c.name.trim() || `キャラクター${i + 1}`}: `,
                          )
                        }
                      >
                        {c.name.trim() || `キャラクター${i + 1}`}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="standalone-chip-action"
                    disabled={
                      draft.introCharacters.length >= INTRO_MAX_CHARACTERS
                    }
                    onClick={() => {
                      setAddCharName('');
                      setAddCharOpen(true);
                    }}
                  >
                    ＋ 追加
                  </button>
                  <button
                    type="button"
                    className="standalone-chip-action"
                    onClick={() => setEditCharsOpen(true)}
                  >
                    <span className="standalone-edit-mark" aria-hidden="true">
                      ≡
                    </span>
                    編集
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {situationEdit && (
        <SituationEditor
          title={`状況例 ${(situationEdit.index ?? draft.situationExamples.length) + 1}`}
          example={situationEdit.example}
          otherTotal={draft.situationExamples.reduce(
            (sum, ex, i) =>
              i === situationEdit.index
                ? sum
                : sum + ex.messages.reduce((s, m) => s + m.text.length, 0),
            0,
          )}
          limit={limits.situationTotalMax}
          speakers={plotSpeakers}
          onChange={(example) => setSituationEdit({ ...situationEdit, example })}
          onClose={() => setSituationEdit(null)}
          onToast={onToast}
          onConfirm={(example) => {
            const isEmpty = example.messages.every((m) => !m.text.trim());
            if (!isEmpty) {
              if (situationEdit.index === null) {
                patch({
                  situationExamples: [
                    ...draft.situationExamples,
                    example,
                  ].slice(0, PLOT_MAX_SITUATION_EXAMPLES),
                });
              } else {
                patch({
                  situationExamples: draft.situationExamples.map((s, i) =>
                    i === situationEdit.index ? example : s,
                  ),
                });
              }
            } else if (situationEdit.index !== null) {
              patch({
                situationExamples: draft.situationExamples.filter(
                  (_, i) => i !== situationEdit.index,
                ),
              });
            }
            setSituationEdit(null);
          }}
        />
      )}

      {introEdit && (
        <PlotIntroEditor
          intros={introEdit.intros}
          selectedId={introEdit.selectedId}
          limits={limits}
          speakers={plotSpeakers}
          copyField={copyField}
          onToast={onToast}
          onChange={(intros, selectedId) =>
            setIntroEdit({ intros, selectedId })
          }
          onClose={() => setIntroEdit(null)}
          onConfirm={(intros) => {
            const kept = intros.filter(
              (i) =>
                i.title.trim() ||
                i.summary.trim() ||
                i.messages.some((m) => m.text.trim()),
            );
            patch({ plotIntros: kept.slice(0, PLOT_MAX_INTROS) });
            setIntroEdit(null);
          }}
        />
      )}

      {plotCharReorderOpen && (
        <ReorderModal
          title="キャラクターの並び替え"
          items={draft.characters.map((ch, idx) => ({
            id: ch.id,
            label: ch.name.trim() || `キャラクター${idx + 1}`,
          }))}
          emptyText="キャラクターが登録されていません。"
          onReorder={(from, over) =>
            patch({ characters: moveItem(draft.characters, from, over) })
          }
          onClose={() => setPlotCharReorderOpen(false)}
        />
      )}

      {talkProfileReorderOpen && (
        <ReorderModal
          title="トークプロフィールの並び替え"
          items={draft.talkProfiles.map((tp, idx) => ({
            id: tp.id,
            label:
              tp.name.trim() ||
              (tp.usePlayerName
                ? 'ユーザー名を使用'
                : `トークプロフィール${idx + 1}`),
          }))}
          emptyText="トークプロフィールが登録されていません。"
          onReorder={(from, over) =>
            patch({ talkProfiles: moveItem(draft.talkProfiles, from, over) })
          }
          onClose={() => setTalkProfileReorderOpen(false)}
        />
      )}

      {loreReorderOpen && (
        <Modal title="設定集の並び替え" onClose={() => setLoreReorderOpen(false)}>
          {draft.lorebookItems.length === 0 ? (
            <p className="hint">項目が登録されていません。</p>
          ) : (
            <div className="intro-char-list lore-reorder-list" ref={loreListRef}>
              {draft.lorebookItems.map((item, idx) => {
                const isDragging = loreDrag?.from === idx;
                const isOver =
                  loreDrag !== null &&
                  loreDrag.over === idx &&
                  loreDrag.from !== idx;
                const label = item.title.trim()
                  ? parsedKeywords(item).length
                    ? `${item.title.trim()} - ${parsedKeywords(item).join(', ')}`
                    : item.title.trim()
                  : '（無題の項目）';
                return (
                  <div
                    key={item.id}
                    data-lore-index={idx}
                    className={`intro-char-row${isDragging ? ' dragging' : ''}${
                      isOver ? ' drag-over' : ''
                    }`}
                    style={
                      isDragging
                        ? { transform: `translateY(${loreDrag.dy}px)` }
                        : undefined
                    }
                  >
                    <span
                      className="intro-char-drag"
                      role="button"
                      aria-label="ドラッグして並び替え"
                      title="ドラッグして並び替え"
                      {...loreDragHandlers(idx)}
                    >
                      <IconDragDots size={20} />
                    </span>
                    <span className="intro-char-name">{label}</span>
                  </div>
                );
              })}
            </div>
          )}
          <div className="modal-actions">
            <button
              type="button"
              className="primary"
              onClick={() => setLoreReorderOpen(false)}
            >
              閉じる
            </button>
          </div>
        </Modal>
      )}

      {memoRenameOpen && (
        <Modal title={isCharFile ? '名前を変更' : 'メモ名を変更'} onClose={() => setMemoRenameOpen(false)}>
          <label className="dialog-field">
            <span>{isCharFile ? '名前' : 'メモ（一覧に表示する名前）'}</span>
            <input
              type="text"
              value={memoInput}
              autoFocus
              onChange={(e) => setMemoInput(e.target.value.slice(0, 120))}
            />
            <span className="dialog-field-count">{memoInput.length}/120</span>
          </label>
          <div className="modal-actions">
            <button type="button" onClick={() => setMemoRenameOpen(false)}>
              キャンセル
            </button>
            <button
              type="button"
              className="primary"
              disabled={!memoInput.trim()}
              onClick={() => {
                if (isCharFile) patchCharacterFile({ name: memoInput.trim() });
                else patch({ title: memoInput.trim() });
                setMemoRenameOpen(false);
              }}
            >
              変更
            </button>
          </div>
        </Modal>
      )}

      {addCharOpen && (
        <Modal title="キャラクターを追加" onClose={() => setAddCharOpen(false)}>
          <label className="dialog-field">
            <span>キャラクター名</span>
            <input
              type="text"
              value={addCharName}
              autoFocus
              placeholder="名前を入力"
              onChange={(e) => setAddCharName(e.target.value.slice(0, 10))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && addCharName.trim()) {
                  addIntroCharacter(addCharName);
                  setAddCharOpen(false);
                }
              }}
            />
            <span className="dialog-field-count">{addCharName.length}/10文字</span>
          </label>
          <div className="modal-actions">
            <button type="button" onClick={() => setAddCharOpen(false)}>
              キャンセル
            </button>
            <button
              type="button"
              className="primary"
              disabled={!addCharName.trim()}
              onClick={() => {
                addIntroCharacter(addCharName);
                setAddCharOpen(false);
              }}
            >
              追加
            </button>
          </div>
        </Modal>
      )}

      {editCharsOpen && (
        <Modal
          title="キャラクターを編集"
          onClose={() => {
            setEditCharsOpen(false);
            setEditingCharId(null);
          }}
        >
          {draft.introCharacters.length === 0 ? (
            <p className="hint">キャラクターが登録されていません。</p>
          ) : (
            <div className="intro-char-list" ref={charListRef}>
              {draft.introCharacters.map((c, idx) => {
                const isDragging = charDrag?.from === idx;
                const isOver =
                  charDrag !== null &&
                  charDrag.over === idx &&
                  charDrag.from !== idx;
                return (
                  <div
                    key={c.id}
                    data-char-index={idx}
                    className={`intro-char-row${
                      isDragging ? ' dragging' : ''
                    }${isOver ? ' drag-over' : ''}`}
                    style={
                      isDragging
                        ? { transform: `translateY(${charDrag.dy}px)` }
                        : undefined
                    }
                  >
                    <span
                      className="intro-char-drag"
                      role="button"
                      aria-label="ドラッグして並び替え"
                      title="ドラッグして並び替え"
                      {...charDragHandlers(idx)}
                    >
                      <IconDragDots size={20} />
                    </span>
                    {editingCharId === c.id ? (
                      <>
                        <input
                          type="text"
                          className="intro-char-name-input"
                          value={editingCharName}
                          autoFocus
                          aria-label="キャラクター名"
                          onChange={(e) =>
                            setEditingCharName(e.target.value.slice(0, 10))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && editingCharName.trim()) {
                              renameIntroCharacter(c.id, editingCharName);
                              setEditingCharId(null);
                            }
                          }}
                        />
                        <span className="dialog-field-count inline">
                          {editingCharName.length}/10
                        </span>
                        <button
                          type="button"
                          className="intro-char-confirm"
                          disabled={!editingCharName.trim()}
                          onClick={() => {
                            renameIntroCharacter(c.id, editingCharName);
                            setEditingCharId(null);
                          }}
                        >
                          確定
                        </button>
                        <button
                          type="button"
                          className="intro-char-cancel"
                          onClick={() => setEditingCharId(null)}
                        >
                          キャンセル
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="intro-char-name">
                          {c.name.trim() || `キャラクター${idx + 1}`}
                        </span>
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={`${c.name}を編集`}
                          title="編集"
                          onClick={() => {
                            setEditingCharId(c.id);
                            setEditingCharName(c.name);
                          }}
                        >
                          <IconEdit size={20} />
                        </button>
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={`${c.name}を削除`}
                          title="削除"
                          onClick={() => setDeleteCharId(c.id)}
                        >
                          <IconTrash size={20} />
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <div className="modal-actions">
            <button
              type="button"
              className="primary"
              onClick={() => {
                setEditCharsOpen(false);
                setEditingCharId(null);
              }}
            >
              閉じる
            </button>
          </div>
        </Modal>
      )}

      {deleteCharId !== null && (
        <Modal title="削除しますか？" onClose={() => setDeleteCharId(null)}>
          <p>
            「
            {draft.introCharacters.find((c) => c.id === deleteCharId)?.name}
            」を削除します。メッセージは残ります。
          </p>
          <div className="modal-actions">
            <button type="button" onClick={() => setDeleteCharId(null)}>
              いいえ
            </button>
            <button
              type="button"
              className="primary danger"
              onClick={() => {
                deleteIntroCharacter(deleteCharId);
                setDeleteCharId(null);
              }}
            >
              はい
            </button>
          </div>
        </Modal>
      )}

      {templateOpen && templateKind && templates && (
        <TemplateModal
          templates={templates[templateKind]}
          onChange={(list) => updateTemplates(templateKind, list)}
          onInsert={insertTemplateContent}
          onClose={() => setTemplateOpen(false)}
          onToast={onToast}
        />
      )}
      {previewOpen && draft.category === 'PLOT' && (
        <PublicIntroPreview
          intro={draft.publicIntro}
          characters={draft.characters}
          onClose={() => setPreviewOpen(false)}
        />
      )}
      {exportOpen && (
        <ExportDialog
          onSelect={handleExportSelect}
          onClose={() => setExportOpen(false)}
          onSelectCharacterOnly={
            draft.category === 'PLOT' && !isCharFile
              ? openCharacterOnlyExport
              : undefined
          }
        />
      )}
      {charPickOpen && (
        <Modal
          title="エクスポートするキャラクターを選択"
          onClose={() => setCharPickOpen(false)}
        >
          <div className="move-list">
            {draft.characters.map((ch, idx) => (
              <button
                key={ch.id}
                type="button"
                className="move-row"
                onClick={() => {
                  setCharPickOpen(false);
                  setCharExportIndex(idx);
                }}
              >
                {ch.name.trim() || `キャラクター${idx + 1}`}
              </button>
            ))}
          </div>
          <div className="modal-actions">
            <button type="button" onClick={() => setCharPickOpen(false)}>
              キャンセル
            </button>
          </div>
        </Modal>
      )}
      {charExportIndex !== null && draft.characters[charExportIndex] && (
        <ExportDialog
          title={`「${draft.characters[charExportIndex].name.trim() || `キャラクター${charExportIndex + 1}`}」をエクスポート`}
          onSelect={handleCharacterExportSelect}
          onClose={() => setCharExportIndex(null)}
        />
      )}
      {plotCharAddOpen && (
        <Modal
          title="キャラクター追加"
          onClose={() => setPlotCharAddOpen(false)}
        >
          <div className="export-options">
            <button
              type="button"
              onClick={() => {
                setPlotCharAddOpen(false);
                charImportInputRef.current?.click();
              }}
            >
              <span className="export-option-title">インポート</span>
              <span className="export-option-desc">
                キャラのみエクスポートしたファイル（JSON／TXT）や、プロット全体のJSONからキャラクターを取り込みます。
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPlotCharAddOpen(false);
                if (
                  draftRef.current.characters.length < PLOT_MAX_CHARACTERS
                ) {
                  patch({
                    characters: [
                      ...draftRef.current.characters,
                      blankCharacter(),
                    ],
                  });
                }
              }}
            >
              <span className="export-option-title">新規作成</span>
              <span className="export-option-desc">
                空のキャラクターを追加します。
              </span>
            </button>
          </div>
          <div className="modal-actions">
            <button type="button" onClick={() => setPlotCharAddOpen(false)}>
              キャンセル
            </button>
          </div>
        </Modal>
      )}
      <input
        ref={charImportInputRef}
        type="file"
        accept=".json,.txt,application/json,text/plain"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void handleCharacterImportFile(file);
        }}
      />
      {rowDelete && (
        <Modal title="削除しますか？" onClose={() => setRowDelete(null)}>
          <p>
            「{rowDelete.label}」を削除します。
            この操作は取り消せません。
          </p>
          <div className="modal-actions">
            <button type="button" onClick={() => setRowDelete(null)}>
              いいえ
            </button>
            <button
              type="button"
              className="primary danger"
              onClick={() => {
                if (rowDelete.kind === 'situation') {
                  patch({
                    situationExamples: draft.situationExamples.filter(
                      (_, i) => i !== rowDelete.index,
                    ),
                  });
                } else {
                  patch({
                    plotIntros: draft.plotIntros.filter(
                      (_, i) => i !== rowDelete.index,
                    ),
                  });
                }
                setRowDelete(null);
              }}
            >
              はい
            </button>
          </div>
        </Modal>
      )}
      {clearConfirm && (
        <Modal title="本文をクリアしますか？" onClose={() => setClearConfirm(false)}>
          <p>本文を空にします。この動作は取り消せません。</p>
          <div className="modal-actions">
            <button type="button" onClick={() => setClearConfirm(false)}>
              キャンセル
            </button>
            <button
              type="button"
              className="primary danger"
              onClick={() => {
                setClearConfirm(false);
                clearBody();
              }}
            >
              クリア
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

export type { Role };
