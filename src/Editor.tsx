import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildSafeFileName,
  effectiveIntroMessages,
  entryToExportText,
  exportEntryJson,
  formatIntroScript,
  parseIntroScript,
} from './codec';
import {
  ExportDialog,
  Modal,
  copyText,
  downloadTextFile,
  shareOrCopy,
  suppressFlushIds,
} from './components';
import {
  CATEGORY_TEMPLATES,
  CharLimits,
  INTRO_MAX_CHARACTERS,
  INTRO_MAX_MESSAGES,
  LOREBOOK_ITEM_MAX_KEYWORDS,
  LOREBOOK_ITEM_MAX_KEYWORD_LENGTH,
  LOREBOOK_MAX_ITEMS,
  PLOT_MAX_CHARACTERS,
  PLOT_MAX_INTROS,
  PLOT_MAX_SITUATION_EXAMPLES,
  PLOT_MAX_TALK_PROFILES,
  PlotEntry,
  PlotIntro,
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
  IconSend,
  IconTrash,
  IconUndo,
} from './icons';

const CATEGORY_META: Record<string, { color: string; title: string }> = {
  PLOT: { color: '#5B56C6', title: 'プロット' },
  LOREBOOK: { color: '#0F766E', title: '設定集' },
  PROFILE: { color: '#C95C3F', title: 'トークプロフィール' },
  INTRO: { color: '#8B5CF6', title: 'イントロ' },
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
      if (kws.length > LOREBOOK_ITEM_MAX_KEYWORDS) {
        warnings.push(
          `項目${i + 1}のキーワードが上限を超えています（${kws.length} / ${LOREBOOK_ITEM_MAX_KEYWORDS}件）`,
        );
      }
      if (kws.some((k) => k.length > LOREBOOK_ITEM_MAX_KEYWORD_LENGTH)) {
        warnings.push(
          `項目${i + 1}のキーワードに${LOREBOOK_ITEM_MAX_KEYWORD_LENGTH}文字を超えるものがあります`,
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

interface FieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  placeholder?: string;
  limit?: number;
  required?: boolean;
  counterText?: string;
  note?: string;
  onCopy?: () => void;
  onTip?: () => void;
}

function Field({
  label,
  value,
  onChange,
  rows,
  placeholder,
  limit,
  required,
  counterText,
  note,
  onCopy,
  onTip,
}: FieldProps) {
  const over = limit !== undefined && value.length > limit;
  const counter =
    counterText ?? (limit !== undefined ? `${value.length}/${limit}` : undefined);
  return (
    <label className="field">
      <span className="field-label">
        <span>
          {required && <span className="required-mark">＊</span>}
          {label}
        </span>
        <span className="field-label-actions">
          {onTip && (
            <button
              type="button"
              className="field-tip"
              onClick={(e) => {
                e.preventDefault();
                onTip();
              }}
            >
              ? Tip
            </button>
          )}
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
            onChange={(e) => onChange(e.target.value)}
          />
        ) : (
          <input
            type="text"
            value={value}
            placeholder={placeholder}
            onChange={(e) => onChange(e.target.value)}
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

/** 状況例・イントロ共通のチャット形式編集（話者タブ＋入力欄＋送信） */
function ChatComposer({
  messages,
  speakers,
  maxMessages,
  onChange,
}: {
  messages: SituationMessage[];
  speakers: SpeakerOption[];
  maxMessages?: number;
  onChange: (messages: SituationMessage[]) => void;
}) {
  const [speakerKey, setSpeakerKey] = useState<string>(
    speakers.find((s) => s.role === 'CHARACTER')?.key ?? speakers[0]?.key ?? 'NARRATOR',
  );
  const [input, setInput] = useState('');
  const speaker =
    speakers.find((s) => s.key === speakerKey) ?? speakers[0] ?? narratorSpeaker;
  const atMax = maxMessages !== undefined && messages.length >= maxMessages;

  const send = () => {
    const text = input.trim();
    if (!text || atMax) return;
    onChange([
      ...messages,
      {
        ...blankMessage(speaker.role),
        speakerId: speaker.speakerId,
        speakerName: speaker.role === 'CHARACTER' ? speaker.name : '',
        text,
      },
    ]);
    setInput('');
  };

  return (
    <div className="chat-composer">
      <div className="chat-messages">
        {messages.length === 0 ? (
          <p className="chat-empty">下の入力欄からメッセージを追加できます</p>
        ) : (
          messages.map((m, idx) => (
            <div
              className={`chat-row role-${m.role.toLowerCase()}`}
              key={m.id}
            >
              <span className="chat-speaker">
                {m.role === 'NARRATOR'
                  ? 'ナレーター'
                  : m.role === 'USER'
                    ? 'ユーザー'
                    : m.speakerName.trim() || 'キャラクター'}
              </span>
              <span className="chat-bubble">
                <textarea
                  value={m.text}
                  rows={Math.min(6, Math.max(1, m.text.split('\n').length))}
                  aria-label="メッセージ"
                  onChange={(e) =>
                    onChange(
                      messages.map((mm, i) =>
                        i === idx ? { ...mm, text: e.target.value } : mm,
                      ),
                    )
                  }
                />
                <button
                  type="button"
                  className="icon-button chat-delete"
                  aria-label="メッセージを削除"
                  onClick={() => onChange(messages.filter((_, i) => i !== idx))}
                >
                  <IconClose size={15} />
                </button>
              </span>
            </div>
          ))
        )}
      </div>
      <div className="speaker-tabs" role="tablist" aria-label="話者">
        {speakers.map((s) => (
          <button
            key={s.key}
            type="button"
            role="tab"
            aria-selected={speaker.key === s.key}
            className={speaker.key === s.key ? 'speaker-tab active' : 'speaker-tab'}
            onClick={() => setSpeakerKey(s.key)}
          >
            {s.name}
          </button>
        ))}
      </div>
      <div className="chat-input-row">
        <input
          type="text"
          value={input}
          placeholder={`${speaker.name}のメッセージを入力`}
          aria-label="メッセージ入力"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) send();
          }}
        />
        <button
          type="button"
          className="insert-chip"
          onClick={() => setInput((v) => `${v}{{user}}`)}
        >
          {'{{user}}'}
        </button>
        <button
          type="button"
          className="insert-chip"
          aria-label="アスタリスクで囲む"
          onClick={() =>
            setInput((v) => (v.trim() ? `*${v.replace(/^\*+|\*+$/g, '')}*` : '*'))
          }
        >
          *
        </button>
        <button
          type="button"
          className="send-button"
          aria-label="送信"
          disabled={!input.trim() || atMax}
          onClick={send}
        >
          <IconSend size={19} />
        </button>
      </div>
      {maxMessages !== undefined && (
        <p className="hint">
          {messages.length} / {maxMessages}件
        </p>
      )}
    </div>
  );
}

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
 * 状況例の全画面編集（アプリ版仕様）。
 * フキダシ長押しコピー、編集/削除ボタン（削除は確認あり）、
 * 話者タブ＋{{user}}/*挿入＋送信の下部パネル。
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
  // 空テキストのメッセージは表示しない（旧データの空フキダシ対策）
  const messages = example.messages.filter((m) => m.text.trim());
  const [speakerKey, setSpeakerKey] = useState<string>(
    speakers.find((s) => s.role === 'CHARACTER')?.key ??
      speakers[0]?.key ??
      'NARRATOR',
  );
  const [input, setInput] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [deleteIndex, setDeleteIndex] = useState<number | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const keyboardInset = useKeyboardInset(true);

  const speaker =
    speakers.find((s) => s.key === speakerKey) ?? speakers[0] ?? narratorSpeaker;

  const messagesTotal = messages.reduce((sum, m) => sum + m.text.length, 0);
  const inputDelta =
    editingIndex !== null && messages[editingIndex]
      ? input.length - messages[editingIndex].text.length
      : input.length;
  const totalChars = otherTotal + messagesTotal + inputDelta;

  useEffect(() => {
    const el = messagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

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

  const insertAtCursor = (text: string) => {
    const el = inputRef.current;
    const start = el?.selectionStart ?? input.length;
    const end = el?.selectionEnd ?? start;
    setInput(input.slice(0, start) + text + input.slice(end));
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const pos = start + text.length;
      try {
        el.setSelectionRange(pos, pos);
      } catch {
        /* noop */
      }
    });
  };

  const buildMessage = (base?: SituationMessage): SituationMessage => ({
    ...(base ?? blankMessage(speaker.role)),
    role: speaker.role,
    speakerId: speaker.speakerId,
    speakerName: speaker.role === 'CHARACTER' ? speaker.name : '',
    text: input.trim(),
  });

  const send = () => {
    if (!input.trim()) return;
    if (editingIndex !== null && messages[editingIndex]) {
      onChange({
        ...example,
        messages: messages.map((m, i) =>
          i === editingIndex ? buildMessage(m) : m,
        ),
      });
      setEditingIndex(null);
    } else {
      onChange({ ...example, messages: [...messages, buildMessage()] });
    }
    setInput('');
    focusInput();
  };

  const startEdit = (idx: number) => {
    const m = messages[idx];
    if (!m) return;
    const match =
      m.role === 'CHARACTER'
        ? (speakers.find(
            (s) => s.role === 'CHARACTER' && s.speakerId && s.speakerId === m.speakerId,
          ) ??
          speakers.find(
            (s) => s.role === 'CHARACTER' && s.name === m.speakerName.trim(),
          ) ??
          speakers.find((s) => s.role === 'CHARACTER'))
        : speakers.find((s) => s.role === m.role);
    if (match) setSpeakerKey(match.key);
    setEditingIndex(idx);
    setInput(m.text);
    focusInput();
  };

  const cancelEdit = () => {
    setEditingIndex(null);
    setInput('');
    focusInput();
  };

  const confirmDelete = () => {
    if (deleteIndex === null) return;
    onChange({
      ...example,
      messages: messages.filter((_, i) => i !== deleteIndex),
    });
    if (editingIndex === deleteIndex) {
      setEditingIndex(null);
      setInput('');
    } else if (editingIndex !== null && editingIndex > deleteIndex) {
      setEditingIndex(editingIndex - 1);
    }
    setDeleteIndex(null);
  };

  const handleConfirm = () => {
    // 入力欄に未送信の下書きがあれば反映してから確定する
    if (input.trim()) {
      if (editingIndex !== null && messages[editingIndex]) {
        onConfirm({
          ...example,
          messages: messages.map((m, i) =>
            i === editingIndex ? buildMessage(m) : m,
          ),
        });
        return;
      }
      onConfirm({ ...example, messages: [...messages, buildMessage()] });
      return;
    }
    onConfirm(example);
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
            <IconClose size={26} />
          </button>
          <strong>{title}</strong>
          <button
            type="button"
            className="situation-confirm"
            onClick={handleConfirm}
          >
            確認
          </button>
        </div>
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

      <div className="situation-messages" ref={messagesRef}>
        {messages.length === 0 ? (
          <p className="chat-empty">下の入力欄からメッセージを追加できます</p>
        ) : (
          messages.map((m, idx) => {
            const isUser = m.role === 'USER';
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
                }`}
                key={m.id}
              >
                <span className="situation-drag" aria-hidden="true">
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
                      <span className="situation-narrator-mark" aria-hidden="true">
                        ≡
                      </span>
                    )}
                    <span className="situation-bubble-text">{m.text}</span>
                  </span>
                </span>
                {!isUser && actions}
              </div>
            );
          })
        )}
      </div>

      <div className="situation-input-panel">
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
          placeholder={`${speaker.name}のメッセージを入力`}
          aria-label="メッセージ入力"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        <div className="situation-input-actions">
          <button
            type="button"
            className="situation-user-chip"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertAtCursor('{{user}}')}
          >
            {'{{user}}'}
          </button>
          <span className="spacer" />
          <button
            type="button"
            className="situation-asterisk"
            aria-label="アスタリスクを入力"
            title="アスタリスクを入力"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertAtCursor('*')}
          >
            *
          </button>
          <button
            type="button"
            className="situation-send"
            aria-label={editingIndex !== null ? '編集を反映' : '送信'}
            title={editingIndex !== null ? '編集を反映' : '送信'}
            disabled={!input.trim()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={send}
          >
            <IconSend size={21} />
          </button>
        </div>
      </div>

      {deleteIndex !== null && (
        <Modal title="削除しますか？" onClose={() => setDeleteIndex(null)}>
          <p>このメッセージを削除します。</p>
          <div className="modal-actions">
            <button type="button" onClick={() => setDeleteIndex(null)}>
              いいえ
            </button>
            <button type="button" className="primary danger" onClick={confirmDelete}>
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

function applyFormat(target: FormatTarget, action: FormatAction) {
  const { el, setValue } = target;
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? start;
  const value = el.value;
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
  requestAnimationFrame(() => {
    el.focus();
    try {
      el.setSelectionRange(selStart, selEnd);
    } catch {
      /* noop */
    }
  });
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
    if (targetRef.current) applyFormat(targetRef.current, action);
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
  onDelete,
  open,
  onToggle,
  children,
}: {
  title: string;
  onDelete: () => void;
  open?: boolean;
  onToggle?: () => void;
  children: React.ReactNode;
}) {
  const [localOpen, setLocalOpen] = useState(true);
  const isOpen = open ?? localOpen;
  const toggle = onToggle ?? (() => setLocalOpen(!localOpen));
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
        <button
          type="button"
          className="icon-button trash-button"
          aria-label={`${title}を削除`}
          onClick={onDelete}
        >
          <IconTrash size={19} />
        </button>
      </div>
      {isOpen && <div className="sub-card-body">{children}</div>}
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

export default function Editor({
  entry,
  limits,
  onSave,
  onBack,
  onOpenEntryLimits,
  onRequestDelete,
  onToast,
}: EditorProps) {
  const [draft, setDraft] = useState<PlotEntry>(() => ({
    ...entry,
    introMessages: effectiveIntroMessages(entry),
  }));
  const [saveStatus, setSaveStatus] = useState('保存済');
  const [plotTab, setPlotTab] = useState<'plot' | 'publicIntro'>('plot');
  const [introMode, setIntroMode] = useState<'chat' | 'text'>('chat');
  const [menuOpen, setMenuOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [tipOpen, setTipOpen] = useState(false);
  const [clearConfirm, setClearConfirm] = useState(false);
  const [loreOpenMap, setLoreOpenMap] = useState<Record<string, boolean>>({});
  const [introCharOpenMap, setIntroCharOpenMap] = useState<
    Record<string, boolean>
  >({});
  const formatTargetRef = useRef<FormatTarget | null>(null);
  const [formatBarVisible, setFormatBarVisible] = useState(false);
  const [situationEdit, setSituationEdit] = useState<{
    index: number | null;
    example: SituationExample;
  } | null>(null);
  const [introEdit, setIntroEdit] = useState<{
    intros: PlotIntro[];
    selectedId: string;
  } | null>(null);
  const initialRef = useRef<PlotEntry | null>(null);
  if (initialRef.current === null) {
    initialRef.current = {
      ...entry,
      introMessages: effectiveIntroMessages(entry),
    };
  }
  const [script, setScript] = useState('');
  const draftRef = useRef(draft);
  draftRef.current = draft;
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

  const meta = CATEGORY_META[draft.category];
  const isPlain = draft.category === 'PROFILE' || draft.category === 'INTRO';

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

  const plainBodyText =
    draft.category === 'PROFILE'
      ? draft.content
      : introMode === 'text'
        ? script
        : draft.introMessages.map((m) => m.text).join('\n');
  const introTotalChars = draft.introMessages.reduce(
    (sum, m) => sum + m.text.length,
    0,
  );

  const insertTemplate = () => {
    if (draft.category === 'PROFILE') {
      patch({
        content: draft.content.trim()
          ? `${draft.content.replace(/\n+$/, '')}\n\n${CATEGORY_TEMPLATES.PROFILE}`
          : CATEGORY_TEMPLATES.PROFILE,
      });
    } else if (draft.category === 'INTRO') {
      const messages = parseIntroScript(
        CATEGORY_TEMPLATES.INTRO,
        draft.introCharacters,
      );
      patch({
        introMessages: [...draft.introMessages, ...messages].slice(
          0,
          INTRO_MAX_MESSAGES,
        ),
      });
      if (introMode === 'text') {
        setScript(
          formatIntroScript(
            [...draft.introMessages, ...messages],
            draft.introCharacters,
          ),
        );
      }
    }
    onToast('テンプレートを挿入しました');
  };

  const clearBody = () => {
    if (draft.category === 'PROFILE') patch({ content: '' });
    else if (draft.category === 'INTRO') {
      patch({ introMessages: [], content: '' });
      setScript('');
    }
  };

  const bodyEmpty =
    draft.category === 'PROFILE'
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
    if (draft.category === 'PLOT') return [share, limitsItem, deleteItem];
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
    return [
      { label: 'テンプレートを挿入', action: insertTemplate },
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

  const introCharacters =
    draft.introCharacters.length > 0
      ? draft.introCharacters
      : [{ id: '', name: 'キャラクター1' }];
  const introSpeakers: SpeakerOption[] = [
    narratorSpeaker,
    ...introCharacters.map((c, i) => ({
      key: `char:${c.id || `default${i}`}`,
      role: 'CHARACTER' as Role,
      speakerId: c.id,
      name: c.name.trim() || `キャラクター${i + 1}`,
    })),
    userSpeaker,
  ];

  const undo = () => {
    if (!initialRef.current) return;
    setDraft(initialRef.current);
    setScript(
      formatIntroScript(
        initialRef.current.introMessages,
        initialRef.current.introCharacters,
      ),
    );
  };
  const isDirtyFromInitial =
    JSON.stringify(draft) !== JSON.stringify(initialRef.current);

  return (
    <div className="editor" style={{ '--cat': meta.color } as React.CSSProperties}>
      <div className="editor-head">
        <button
          type="button"
          className="icon-button back-button"
          aria-label="一覧へ戻る"
          onClick={onBack}
        >
          <IconBack size={23} />
        </button>
        <div className="editor-head-title">
          <span className="editor-cat">
            <span className="cat-dot" style={{ background: meta.color }} />
            {meta.title}
          </span>
          {!isPlain && (
            <span
              className={saveStatus === '保存済' ? 'save-status saved' : 'save-status'}
            >
              <IconCheckCircle size={14} />
              {saveStatus}
            </span>
          )}
        </div>
        <span className="spacer" />
        {!isPlain && (
          <button
            type="button"
            className="icon-button head-icon accent-icon"
            aria-label="今すぐ保存"
            title="今すぐ保存"
            onClick={() => void persist(draftRef.current, true)}
          >
            <IconSave size={21} />
          </button>
        )}
        <button
          type="button"
          className="icon-button head-icon"
          aria-label="エクスポート"
          title="エクスポート"
          onClick={() => setExportOpen(true)}
        >
          <IconExport size={21} />
        </button>
        <button
          type="button"
          className="icon-button head-icon"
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

      {draft.category === 'PLOT' && (
        <>
          <div className="editor-tabs" role="tablist" aria-label="プロット編集タブ">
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
                    required
                    label="題名"
                    value={draft.title}
                    limit={limits.plotTitleMax}
                    onCopy={() => copyField('題名', draft.title)}
                    onChange={(v) => patch({ title: v })}
                  />
                  <Field
                    label="説明"
                    value={draft.description}
                    rows={8}
                    counterText={`${fmt(draft.description.length)}文字`}
                    onCopy={() => copyField('説明', draft.description)}
                    onChange={(v) => patch({ description: v })}
                  />
                  <Field
                    label="ナレーター"
                    value={draft.narrator}
                    rows={4}
                    counterText={`${fmt(draft.narrator.length)}文字`}
                    onCopy={() => copyField('ナレーター', draft.narrator)}
                    onChange={(v) => patch({ narrator: v })}
                  />
                </div>
              </Section>

              <Section title="キャラクター">
                {draft.characters.map((ch, idx) => (
                  <SubCard
                    key={ch.id}
                    title={ch.name.trim() || `キャラクター${idx + 1}`}
                    onDelete={() =>
                      patch({
                        characters: draft.characters.filter((_, i) => i !== idx),
                      })
                    }
                  >
                    <Field
                      required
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
                  onClick={() =>
                    patch({ characters: [...draft.characters, blankCharacter()] })
                  }
                />
              </Section>

              <Section title="トークプロフィール">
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
                      required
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
                {draft.situationExamples.map((ex, idx) => (
                  <div className="list-row-card" key={ex.id}>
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
                        patch({
                          situationExamples: draft.situationExamples.filter(
                            (_, i) => i !== idx,
                          ),
                        })
                      }
                    >
                      <IconTrash size={19} />
                    </button>
                  </div>
                ))}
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
                {draft.plotIntros.map((intro, idx) => (
                  <div className="list-row-card" key={intro.id}>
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
                        patch({
                          plotIntros: draft.plotIntros.filter((_, i) => i !== idx),
                        })
                      }
                    >
                      <IconTrash size={19} />
                    </button>
                  </div>
                ))}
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
          <Section
            title="紹介文"
            note="紹介文はAIに伝達されません。設定集の管理用として活用ください。各タイトル長押しで並び替え可能"
          >
            <div className="form-card">
              <Field
                required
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
          <Section title="ロアブック">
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
                <Field
                  required
                  label="キーワード"
                  value={item.keywords}
                  rows={3}
                  placeholder="キーワードを入力（例: A、B、C）"
                  note={`各${LOREBOOK_ITEM_MAX_KEYWORD_LENGTH}字以内、最大${LOREBOOK_ITEM_MAX_KEYWORDS}個まで`}
                  counterText={`${parsedKeywords(item).length}/${LOREBOOK_ITEM_MAX_KEYWORDS}個`}
                  onCopy={() => copyField('キーワード', item.keywords)}
                  onTip={() => setTipOpen(true)}
                  onChange={(v) =>
                    patch({
                      lorebookItems: draft.lorebookItems.map((it, i) =>
                        i === idx ? { ...it, keywords: v } : it,
                      ),
                    })
                  }
                />
                <Field
                  required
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
            onChange={(e) => patch({ title: e.target.value })}
          />
          <textarea
            className="plain-body"
            value={draft.content}
            placeholder="トークプロフィールの内容を入力（一覧に1行目が表示されます）"
            aria-label="内容"
            onChange={(e) => patch({ content: e.target.value })}
          />
          {draft.content.trim() === '' && (
            <button type="button" className="template-button" onClick={insertTemplate}>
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
              className="icon-button"
              aria-label="元に戻す"
              title="元に戻す"
              disabled={!isDirtyFromInitial}
              onClick={undo}
            >
              <IconUndo size={21} />
            </button>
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
        <div className="plain-editor">
          <div className="mode-toggle intro-mode-toggle" role="tablist" aria-label="編集形式">
            <button
              type="button"
              role="tab"
              aria-selected={introMode === 'chat'}
              className={introMode === 'chat' ? 'active' : ''}
              onClick={() => {
                if (introMode === 'text') {
                  patch({
                    introMessages: parseIntroScript(
                      script,
                      draft.introCharacters,
                      draft.introMessages,
                    ).slice(0, INTRO_MAX_MESSAGES),
                  });
                }
                setIntroMode('chat');
              }}
            >
              トーク形式
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={introMode === 'text'}
              className={introMode === 'text' ? 'active' : ''}
              onClick={() => {
                setScript(
                  draft.introMessages.length > 0
                    ? formatIntroScript(draft.introMessages, draft.introCharacters)
                    : '',
                );
                setIntroMode('text');
              }}
            >
              テキスト
            </button>
          </div>
          <div className="plain-memo-row">
            <label className="plain-memo-label" htmlFor="plain-title">
              メモ（一覧に表示する名前）
            </label>
            <span className="char-count">{draft.title.length}/20</span>
          </div>
          <input
            id="plain-title"
            type="text"
            className="plain-title"
            value={draft.title}
            placeholder="例：ユーザーが決めたメモ"
            onChange={(e) => patch({ title: e.target.value })}
          />
          {introMode === 'chat' ? (
            <>
              <p className="section-note">チップを長押しで並び替え可能</p>
              <div className="speaker-chip-row">
                {introSpeakers.map((s) => (
                  <span className="speaker-chip" key={s.key}>
                    {s.name}
                  </span>
                ))}
                <button
                  type="button"
                  className="speaker-chip add"
                  disabled={draft.introCharacters.length >= INTRO_MAX_CHARACTERS}
                  onClick={() => {
                    const base =
                      draft.introCharacters.length > 0
                        ? draft.introCharacters
                        : [blankIntroCharacter('キャラクター1')];
                    patch({
                      introCharacters: [
                        ...base,
                        blankIntroCharacter(`キャラクター${base.length + 1}`),
                      ],
                    });
                  }}
                >
                  ＋話者
                </button>
              </div>
              <ChatComposer
                messages={draft.introMessages}
                speakers={introSpeakers}
                maxMessages={INTRO_MAX_MESSAGES}
                onChange={(messages) => {
                  const needsCharacter =
                    draft.introCharacters.length === 0 &&
                    messages.some((m) => m.role === 'CHARACTER');
                  patch({
                    introMessages: messages,
                    ...(needsCharacter
                      ? {
                          introCharacters: [
                            blankIntroCharacter('キャラクター1'),
                          ],
                        }
                      : {}),
                  });
                }}
              />
            </>
          ) : (
            <textarea
              className="script-area plain-body"
              value={script}
              placeholder={'@: *情景の描写*\n\nキャラクター1: 「セリフ」\n\n{{user}}: 「セリフ」'}
              aria-label="イントロ本文"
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
          )}
          <div className="plain-bottom-bar">
            <span
              className={introTotalChars > limits.standaloneIntroMax ? 'over' : ''}
            >
              {fmt(introTotalChars)}/{fmt(limits.standaloneIntroMax)}字
              {introMode === 'text' &&
                `（${script === '' ? 0 : script.split('\n').length}行）`}
            </span>
            <span className="spacer" />
            <button
              type="button"
              className="icon-button"
              aria-label="元に戻す"
              title="元に戻す"
              disabled={!isDirtyFromInitial}
              onClick={undo}
            >
              <IconUndo size={21} />
            </button>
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

      {introEdit &&
        (() => {
          const selected =
            introEdit.intros.find((i) => i.id === introEdit.selectedId) ??
            introEdit.intros[0];
          if (!selected) return null;
          const updateSelected = (p: Partial<PlotIntro>) =>
            setIntroEdit({
              ...introEdit,
              intros: introEdit.intros.map((i) =>
                i.id === selected.id ? { ...i, ...p } : i,
              ),
            });
          return (
            <div className="fullscreen-editor" role="dialog" aria-label="イントロ編集">
              <div className="fullscreen-head">
                <button
                  type="button"
                  className="icon-button"
                  aria-label="閉じる"
                  onClick={() => setIntroEdit(null)}
                >
                  <IconClose size={22} />
                </button>
                <strong>イントロ</strong>
                <span className="spacer" />
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    const kept = introEdit.intros.filter(
                      (i) =>
                        i.title.trim() ||
                        i.summary.trim() ||
                        i.messages.some((m) => m.text.trim()),
                    );
                    patch({ plotIntros: kept.slice(0, PLOT_MAX_INTROS) });
                    setIntroEdit(null);
                  }}
                >
                  確認
                </button>
              </div>
              <div className="speaker-chip-row">
                {introEdit.intros.map((intro, i) => (
                  <span
                    key={intro.id}
                    className={
                      intro.id === selected.id
                        ? 'speaker-chip active'
                        : 'speaker-chip'
                    }
                  >
                    <button
                      type="button"
                      className="chip-main"
                      onClick={() =>
                        setIntroEdit({ ...introEdit, selectedId: intro.id })
                      }
                    >
                      {intro.title.trim() || `イントロ${i + 1}`}
                    </button>
                    <button
                      type="button"
                      className="chip-remove"
                      aria-label={`イントロ${i + 1}を削除`}
                      onClick={() => {
                        const next = introEdit.intros.filter(
                          (x) => x.id !== intro.id,
                        );
                        if (next.length === 0) {
                          setIntroEdit(null);
                          return;
                        }
                        setIntroEdit({
                          intros: next,
                          selectedId:
                            introEdit.selectedId === intro.id
                              ? next[0].id
                              : introEdit.selectedId,
                        });
                      }}
                    >
                      ×
                    </button>
                  </span>
                ))}
                <button
                  type="button"
                  className="speaker-chip add"
                  disabled={introEdit.intros.length >= PLOT_MAX_INTROS}
                  onClick={() => {
                    const blank = blankPlotIntro();
                    setIntroEdit({
                      intros: [...introEdit.intros, blank],
                      selectedId: blank.id,
                    });
                  }}
                >
                  ＋ {introEdit.intros.length}/{PLOT_MAX_INTROS}
                </button>
              </div>
              <p className="section-note">長押しで並び替え</p>
              <Field
                required
                label="タイトル"
                value={selected.title}
                limit={limits.plotIntroTitleMax}
                onChange={(v) => updateSelected({ title: v })}
              />
              <Field
                label="紹介文"
                value={selected.summary}
                rows={2}
                limit={limits.plotIntroSummaryMax}
                onChange={(v) => updateSelected({ summary: v })}
              />
              <div className="total-counter">
                <span>
                  {fmt(selected.messages.reduce((s, m) => s + m.text.length, 0))}/
                  {fmt(limits.plotIntroTotalMax)}字
                </span>
              </div>
              <ChatComposer
                messages={selected.messages}
                speakers={plotSpeakers}
                onChange={(messages) => updateSelected({ messages })}
              />
            </div>
          );
        })()}

      {exportOpen && (
        <ExportDialog
          onSelect={handleExportSelect}
          onClose={() => setExportOpen(false)}
        />
      )}
      {tipOpen && (
        <Modal title="キーワードのコツ" onClose={() => setTipOpen(false)}>
          <p>
            「、」または「,」で区切って最大{LOREBOOK_ITEM_MAX_KEYWORDS}
            個まで入力できます。
            <br />
            各キーワードは{LOREBOOK_ITEM_MAX_KEYWORD_LENGTH}文字以内にしてください。
            <br />
            会話中に登場しやすい呼び名や固有名詞を入れると管理しやすくなります。
          </p>
          <div className="modal-actions">
            <button type="button" className="primary" onClick={() => setTipOpen(false)}>
              OK
            </button>
          </div>
        </Modal>
      )}
      {clearConfirm && (
        <Modal title="本文をクリアしますか？" onClose={() => setClearConfirm(false)}>
          <p>本文を空にします（「元に戻す」で復元できます）。</p>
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
