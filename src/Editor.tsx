import { useEffect, useMemo, useRef, useState } from 'react';
import {
  effectiveIntroMessages,
  formatIntroScript,
  parseIntroScript,
} from './codec';
import {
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
  Role,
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
  IconCopy,
  IconDotsVertical,
  IconSave,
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
}

function count(s: string): number {
  return s.length;
}

export function charLimitWarnings(entry: PlotEntry, limits: CharLimits): string[] {
  const warnings: string[] = [];
  const over = (label: string, value: number, max: number) => {
    if (value > max) warnings.push(`${label}が上限を超えています（${value} / ${max}文字）`);
  };
  if (entry.category === 'PLOT') {
    over('題名', count(entry.title), limits.plotTitleMax);
    const total =
      count(entry.subtitle) +
      count(entry.description) +
      count(entry.narrator) +
      entry.characters.reduce(
        (sum, c) => sum + count(c.name) + count(c.shortIntro) + count(c.detail),
        0,
      ) +
      entry.talkProfiles.reduce(
        (sum, t) => sum + count(t.name) + count(t.shortIntro) + count(t.description),
        0,
      );
    over('プロット全体', total, limits.plotTotalMax);
    entry.characters.forEach((c, i) =>
      over(`キャラ${i + 1}の名前`, count(c.name), limits.plotCharNameMax),
    );
    const publicIntroTotal =
      count(entry.publicIntro) +
      entry.characters.reduce((sum, c) => sum + count(c.publicIntro), 0);
    over('紹介文全体', publicIntroTotal, limits.plotPublicIntroMax);
    entry.situationExamples.forEach((ex, i) =>
      over(
        `状況例${i + 1}`,
        ex.messages.reduce((sum, m) => sum + count(m.text), 0),
        limits.situationTotalMax,
      ),
    );
    entry.plotIntros.forEach((intro, i) => {
      over(`イントロ${i + 1}の題名`, count(intro.title), limits.plotIntroTitleMax);
      over(
        `イントロ${i + 1}の紹介文`,
        count(intro.summary),
        limits.plotIntroSummaryMax,
      );
      over(
        `イントロ${i + 1}`,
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
  }
  return warnings;
}

interface FieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  placeholder?: string;
  limit?: number;
  required?: boolean;
  tip?: string;
  counterText?: string;
}

function Field({
  label,
  value,
  onChange,
  rows,
  placeholder,
  limit,
  required,
  tip,
  counterText,
}: FieldProps) {
  const over = limit !== undefined && value.length > limit;
  const counter =
    counterText ??
    (limit !== undefined ? `${value.length}/${limit}` : undefined);
  return (
    <label className="field">
      <span className="field-label">
        <span>
          {required && <span className="required-mark">* </span>}
          {label}
        </span>
        {tip && (
          <span className="field-tip" title={tip}>
            ? Tip
          </span>
        )}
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
        {counter && (
          <span className={over ? 'char-count over' : 'char-count'}>
            {counter}
          </span>
        )}
      </span>
    </label>
  );
}

interface SpeakerOption {
  id: string;
  name: string;
}

interface MessageListProps {
  messages: SituationMessage[];
  speakers: SpeakerOption[];
  allowUser: boolean;
  maxMessages?: number;
  onChange: (messages: SituationMessage[]) => void;
}

function MessageList({
  messages,
  speakers,
  allowUser,
  maxMessages,
  onChange,
}: MessageListProps) {
  const update = (idx: number, patch: Partial<SituationMessage>) => {
    onChange(messages.map((m, i) => (i === idx ? { ...m, ...patch } : m)));
  };
  const move = (idx: number, dir: -1 | 1) => {
    const next = [...messages];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    onChange(next);
  };
  const roleValue = (m: SituationMessage): string =>
    m.role === 'CHARACTER' ? `char:${m.speakerId}` : m.role;
  const onRoleChange = (idx: number, value: string) => {
    if (value === 'NARRATOR') {
      update(idx, { role: 'NARRATOR', speakerId: '', speakerName: '' });
    } else if (value === 'USER') {
      update(idx, { role: 'USER', speakerId: '', speakerName: '' });
    } else {
      const id = value.slice('char:'.length);
      const speaker = speakers.find((s) => s.id === id);
      update(idx, {
        role: 'CHARACTER',
        speakerId: id,
        speakerName: speaker?.name ?? '',
      });
    }
  };
  return (
    <div className="message-list">
      {messages.map((m, idx) => (
        <div className="message-row" key={m.id}>
          <div className="message-head">
            <select
              aria-label="話者"
              value={roleValue(m)}
              onChange={(e) => onRoleChange(idx, e.target.value)}
            >
              <option value="NARRATOR">ナレーター</option>
              {allowUser && <option value="USER">ユーザー</option>}
              {speakers.map((s, i) => (
                <option key={s.id} value={`char:${s.id}`}>
                  {s.name.trim() || `キャラ${i + 1}`}
                </option>
              ))}
              {m.role === 'CHARACTER' &&
                !speakers.some((s) => s.id === m.speakerId) && (
                  <option value={`char:${m.speakerId}`}>
                    {m.speakerName.trim() || 'キャラ'}
                  </option>
                )}
            </select>
            <span className="message-actions">
              <button type="button" onClick={() => move(idx, -1)} disabled={idx === 0}>
                ↑
              </button>
              <button
                type="button"
                onClick={() => move(idx, 1)}
                disabled={idx === messages.length - 1}
              >
                ↓
              </button>
              <button
                type="button"
                onClick={() => onChange(messages.filter((_, i) => i !== idx))}
              >
                削除
              </button>
            </span>
          </div>
          <textarea
            value={m.text}
            rows={3}
            placeholder="セリフ・地の文"
            onChange={(e) => update(idx, { text: e.target.value })}
          />
        </div>
      ))}
      <div className="add-row">
        <button
          type="button"
          disabled={maxMessages !== undefined && messages.length >= maxMessages}
          onClick={() => onChange([...messages, blankMessage('NARRATOR')])}
        >
          ＋ ナレーター
        </button>
        {allowUser && (
          <button
            type="button"
            disabled={maxMessages !== undefined && messages.length >= maxMessages}
            onClick={() => onChange([...messages, blankMessage('USER')])}
          >
            ＋ ユーザー
          </button>
        )}
        <button
          type="button"
          disabled={
            (maxMessages !== undefined && messages.length >= maxMessages) ||
            speakers.length === 0
          }
          onClick={() => {
            const first = speakers[0];
            onChange([
              ...messages,
              {
                ...blankMessage('CHARACTER'),
                speakerId: first?.id ?? '',
                speakerName: first?.name ?? '',
              },
            ]);
          }}
        >
          ＋ キャラ発言
        </button>
        {maxMessages !== undefined && (
          <span className="hint">
            {messages.length} / {maxMessages}件
          </span>
        )}
      </div>
    </div>
  );
}

function Section({
  title,
  children,
  note,
}: {
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
  note?: string;
}) {
  return (
    <section className="section">
      {title && <h2 className="section-title">{title}</h2>}
      {note && <p className="section-note">{note}</p>}
      <div className="section-body">{children}</div>
    </section>
  );
}

/** Android版の項目カード: ヘッダー（^ 題名）＋ゴミ箱、折りたたみ可能 */
function SubCard({
  title,
  onDelete,
  children,
}: {
  title: string;
  onDelete: () => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <div className="sub-card">
      <div className="sub-card-head">
        <button
          type="button"
          className="sub-card-toggle"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <IconChevronUp size={19} className={open ? '' : 'chev-closed'} />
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
      {open && <div className="sub-card-body">{children}</div>}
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
}: EditorProps) {
  const [draft, setDraft] = useState<PlotEntry>(() => ({
    ...entry,
    introMessages: effectiveIntroMessages(entry),
  }));
  const [saveStatus, setSaveStatus] = useState('保存済み');
  const [introMode, setIntroMode] = useState<'chat' | 'text'>('chat');
  const [menuOpen, setMenuOpen] = useState(false);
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

  const persist = async (value: PlotEntry) => {
    dirtyRef.current = false;
    const toSave: PlotEntry = {
      ...value,
      title: value.title.trim() || '（無題）',
      updatedAtMs: Date.now(),
    };
    if (toSave.category === 'INTRO') {
      toSave.content =
        toSave.introMessages.length > 0
          ? formatIntroScript(toSave.introMessages, toSave.introCharacters)
          : toSave.content;
    }
    if (toSave.category === 'LOREBOOK') {
      // Android版は簡単な紹介を description に保持する。一覧プレビュー用に subtitle へも同期する。
      toSave.subtitle = toSave.description.slice(0, 500);
    }
    try {
      await onSave(toSave);
      const now = new Date();
      setSaveStatus(
        `保存済み ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`,
      );
    } catch {
      setSaveStatus('保存に失敗しました');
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
    setSaveStatus('編集中…');
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      void persistRef.current(draftRef.current);
    }, 700);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [draft]);

  // 画面を離れる時に未保存分をフラッシュする
  useEffect(() => {
    return () => {
      // 未保存の変更がある場合のみ保存する（削除・復元直後の復活防止）
      if (dirtyRef.current) {
        void persistRef.current(draftRef.current);
      }
    };
  }, []);

  const patch = (p: Partial<PlotEntry>) => setDraft((d) => ({ ...d, ...p }));

  const plotSpeakers: SpeakerOption[] = draft.characters.map((c) => ({
    id: c.id,
    name: c.name,
  }));
  const introSpeakers: SpeakerOption[] = draft.introCharacters.map((c) => ({
    id: c.id,
    name: c.name,
  }));

  const meta = CATEGORY_META[draft.category];
  const plainText =
    draft.category === 'PROFILE'
      ? draft.content
      : introMode === 'text'
        ? script
        : draft.introMessages.map((m) => m.text).join('\n');
  const plainLines =
    draft.category === 'INTRO' && introMode === 'chat'
      ? draft.introMessages.length
      : plainText === ''
        ? 0
        : plainText.split('\n').length;

  return (
    <div
      className="editor"
      style={{ '--cat': meta.color } as React.CSSProperties}
    >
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
          <span
            className={
              saveStatus.startsWith('保存済') || saveStatus === '保存済み'
                ? 'save-status saved'
                : 'save-status'
            }
          >
            <IconCheckCircle size={14} />
            {saveStatus.replace(/^保存済み/, '保存済')}
          </span>
        </div>
        <span className="spacer" />
        <button
          type="button"
          className="icon-button head-icon accent-icon"
          aria-label="今すぐ保存"
          title="今すぐ保存"
          onClick={() => void persist(draftRef.current)}
        >
          <IconSave size={21} />
        </button>
        <button
          type="button"
          className="icon-button head-icon"
          aria-label="本文をコピー"
          title="本文をコピー"
          onClick={() => {
            const text =
              draft.category === 'PROFILE' || draft.category === 'INTRO'
                ? plainText
                : draft.description || draft.content;
            void navigator.clipboard?.writeText(text).catch(() => undefined);
            setSaveStatus('コピーしました');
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
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenEntryLimits();
                  }}
                >
                  文字数制限（このファイル）
                </button>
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
          <Section title="" defaultOpen>
            <div className="form-card">
            <Field
              label="題名"
              value={draft.title}
              limit={limits.plotTitleMax}
              onChange={(v) => patch({ title: v })}
            />
            <Field
              label="簡単な紹介"
              value={draft.subtitle}
              rows={2}
              onChange={(v) => patch({ subtitle: v })}
            />
            <Field
              label="説明"
              value={draft.description}
              rows={8}
              placeholder="物語のあらすじ、展開、イベント、会話の方向性などをメモ…"
              onChange={(v) => patch({ description: v })}
            />
            <Field
              label="ナレーター"
              value={draft.narrator}
              rows={4}
              onChange={(v) => patch({ narrator: v })}
            />
            <Field
              label="メモ"
              value={draft.memo}
              rows={4}
              onChange={(v) => patch({ memo: v })}
            />
            </div>
          </Section>

          <Section
            title={`キャラクター（${draft.characters.length}/${PLOT_MAX_CHARACTERS}）`}
          >
            {draft.characters.map((ch, idx) => (
              <SubCard key={ch.id} title={ch.name.trim() || `キャラクター ${idx + 1}`} onDelete={() => patch({ characters: draft.characters.filter((_, i) => i !== idx) })}>
                <Field
                  label="名前"
                  value={ch.name}
                  limit={limits.plotCharNameMax}
                  onChange={(v) =>
                    patch({
                      characters: draft.characters.map((c, i) =>
                        i === idx ? { ...c, name: v } : c,
                      ),
                    })
                  }
                />
                <Field
                  label="簡単な紹介"
                  value={ch.shortIntro}
                  rows={2}
                  onChange={(v) =>
                    patch({
                      characters: draft.characters.map((c, i) =>
                        i === idx ? { ...c, shortIntro: v } : c,
                      ),
                    })
                  }
                />
                <Field
                  label="詳細"
                  value={ch.detail}
                  rows={6}
                  onChange={(v) =>
                    patch({
                      characters: draft.characters.map((c, i) =>
                        i === idx ? { ...c, detail: v } : c,
                      ),
                    })
                  }
                />
                <Field
                  label="紹介文"
                  value={ch.publicIntro}
                  rows={4}
                  onChange={(v) =>
                    patch({
                      characters: draft.characters.map((c, i) =>
                        i === idx ? { ...c, publicIntro: v } : c,
                      ),
                    })
                  }
                />
              </SubCard>
            ))}
            <AddBand
              label={`キャラクター追加(${draft.characters.length}/${PLOT_MAX_CHARACTERS})`}
              disabled={draft.characters.length >= PLOT_MAX_CHARACTERS}
              onClick={() => patch({ characters: [...draft.characters, blankCharacter()] })}
            />
          </Section>

          <Section
            title={`トークプロフィール（${draft.talkProfiles.length}/${PLOT_MAX_TALK_PROFILES}）`}
          >
            {draft.talkProfiles.map((tp, idx) => (
              <SubCard key={tp.id} title={tp.name.trim() || (tp.usePlayerName ? 'ユーザー名を使用' : `トークプロフィール ${idx + 1}`)} onDelete={() => patch({ talkProfiles: draft.talkProfiles.filter((_, i) => i !== idx) })}>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={tp.usePlayerName}
                    onChange={(e) =>
                      patch({
                        talkProfiles: draft.talkProfiles.map((t, i) =>
                          i === idx ? { ...t, usePlayerName: e.target.checked } : t,
                        ),
                      })
                    }
                  />
                  プレイするユーザーの名前を使用
                </label>
                <Field
                  label="名前"
                  value={tp.name}
                  limit={limits.talkProfileNameMax}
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
              label={`トークプロフィール追加(${draft.talkProfiles.length}/${PLOT_MAX_TALK_PROFILES})`}
              disabled={draft.talkProfiles.length >= PLOT_MAX_TALK_PROFILES}
              onClick={() => patch({ talkProfiles: [...draft.talkProfiles, blankTalkProfile()] })}
            />
          </Section>

          <Section
            title={`状況例（${draft.situationExamples.length}/${PLOT_MAX_SITUATION_EXAMPLES}）`}
          >
            {draft.situationExamples.map((ex, idx) => (
              <SubCard key={ex.id} title={`状況例 ${idx + 1}`} onDelete={() => patch({ situationExamples: draft.situationExamples.filter((_, i) => i !== idx) })}>
                <MessageList
                  messages={ex.messages}
                  speakers={plotSpeakers}
                  allowUser
                  onChange={(messages) =>
                    patch({
                      situationExamples: draft.situationExamples.map((s, i) =>
                        i === idx ? { ...s, messages } : s,
                      ),
                    })
                  }
                />
              </SubCard>
            ))}
            <AddBand
              label={`状況例追加(${draft.situationExamples.length}/${PLOT_MAX_SITUATION_EXAMPLES})`}
              disabled={draft.situationExamples.length >= PLOT_MAX_SITUATION_EXAMPLES}
              onClick={() => patch({
                  situationExamples: [
                    ...draft.situationExamples,
                    blankSituationExample(),
                  ],
                })}
            />
          </Section>

          <Section title={`イントロ（${draft.plotIntros.length}/${PLOT_MAX_INTROS}）`}>
            {draft.plotIntros.map((intro, idx) => (
              <SubCard key={intro.id} title={intro.title.trim() || `イントロ ${idx + 1}`} onDelete={() => patch({ plotIntros: draft.plotIntros.filter((_, i) => i !== idx) })}>
                <Field
                  label="題名"
                  value={intro.title}
                  limit={limits.plotIntroTitleMax}
                  onChange={(v) =>
                    patch({
                      plotIntros: draft.plotIntros.map((p, i) =>
                        i === idx ? { ...p, title: v } : p,
                      ),
                    })
                  }
                />
                <Field
                  label="紹介文"
                  value={intro.summary}
                  rows={2}
                  limit={limits.plotIntroSummaryMax}
                  onChange={(v) =>
                    patch({
                      plotIntros: draft.plotIntros.map((p, i) =>
                        i === idx ? { ...p, summary: v } : p,
                      ),
                    })
                  }
                />
                <MessageList
                  messages={intro.messages}
                  speakers={plotSpeakers}
                  allowUser
                  onChange={(messages) =>
                    patch({
                      plotIntros: draft.plotIntros.map((p, i) =>
                        i === idx ? { ...p, messages } : p,
                      ),
                    })
                  }
                />
              </SubCard>
            ))}
            <AddBand
              label={`イントロ追加(${draft.plotIntros.length}/${PLOT_MAX_INTROS})`}
              disabled={draft.plotIntros.length >= PLOT_MAX_INTROS}
              onClick={() => patch({ plotIntros: [...draft.plotIntros, blankPlotIntro()] })}
            />
          </Section>

          <Section title="紹介文">
            <Field
              label="紹介文"
              value={draft.publicIntro}
              rows={8}
              limit={limits.plotPublicIntroMax}
              onChange={(v) => patch({ publicIntro: v })}
            />
            <p className="hint">
              キャラごとの紹介文は「キャラクター」内の各キャラで編集できます。
            </p>
          </Section>
        </>
      )}

      {draft.category === 'LOREBOOK' && (
        <>
          <Section
            title="紹介文"
            note="紹介文はAIに伝達されません。設定集の管理用として活用ください。"
            defaultOpen
          >
            <div className="form-card">
            <Field
              required
              label="設定集題名"
              value={draft.title}
              limit={limits.lorebookTitleMax}
              placeholder="設定集1"
              onChange={(v) => patch({ title: v })}
            />
            <Field
              label="簡単な紹介"
              value={draft.description}
              rows={3}
              limit={limits.lorebookDescMax}
              placeholder="設定集の簡単な紹介（任意）"
              onChange={(v) => patch({ description: v })}
            />
            </div>
          </Section>
          <Section
            title="ロアブック"
            defaultOpen
          >
            {draft.lorebookItems.map((item, idx) => (
              <SubCard key={item.id} title={item.title.trim() ? (parsedKeywords(item).length ? `${item.title.trim()} - ${parsedKeywords(item).join(', ')}` : item.title.trim()) : '（無題の項目）'} onDelete={() => patch({ lorebookItems: draft.lorebookItems.filter((_, i) => i !== idx) })}>
                <Field
                  label="題名"
                  value={item.title}
                  limit={limits.lorebookItemTitleMax}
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
                  tip="キーワードは「、」や「,」で区切って入力します。"
                  counterText={`各${LOREBOOK_ITEM_MAX_KEYWORD_LENGTH}字以内、${parsedKeywords(item).length}/${LOREBOOK_ITEM_MAX_KEYWORDS}個`}
                  label="キーワード"
                  value={item.keywords}
                  rows={3}
                  placeholder="A、 B、 C"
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
              onClick={() => patch({ lorebookItems: [...draft.lorebookItems, blankLorebookItem()] })}
            />
          </Section>
        </>
      )}

      {draft.category === 'PROFILE' && (
        <div className="plain-editor">
          <label className="plain-memo-label" htmlFor="plain-title">
            メモ（一覧に表示する名前）
          </label>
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
            placeholder="トークプロフィールの内容を入力（一覧に1行目が表示されます）…"
            aria-label="内容"
            onChange={(e) => patch({ content: e.target.value })}
          />
          <div className="plain-bottom-bar">
            <span>
              {plainText.length} 文字・{plainLines} 行
            </span>
            <span className="spacer" />
            <button
              type="button"
              className="icon-button"
              aria-label="開いた時点に戻す"
              title="開いた時点に戻す"
              onClick={() => {
                if (initialRef.current) setDraft(initialRef.current);
              }}
            >
              <IconUndo size={21} />
            </button>
            <button
              type="button"
              className="icon-button accent-icon"
              aria-label="今すぐ保存"
              title="今すぐ保存"
              onClick={() => void persist(draftRef.current)}
            >
              <IconSave size={21} />
            </button>
          </div>
        </div>
      )}

      {draft.category === 'INTRO' && (
        <>
          <div className="plain-head">
            <label className="plain-memo-label" htmlFor="plain-title">
              メモ（一覧に表示する名前）
            </label>
            <input
              id="plain-title"
              type="text"
              className="plain-title"
              value={draft.title}
              placeholder="例：ユーザーが決めたメモ"
              onChange={(e) => patch({ title: e.target.value })}
            />
            <div className="mode-toggle" role="tablist" aria-label="編集形式">
              <button
                type="button"
                className={introMode === 'chat' ? 'active' : ''}
                onClick={() => setIntroMode('chat')}
              >
                会話形式
              </button>
              <button
                type="button"
                className={introMode === 'text' ? 'active' : ''}
                onClick={() => {
                  setScript(
                    formatIntroScript(draft.introMessages, draft.introCharacters),
                  );
                  setIntroMode('text');
                }}
              >
                テキスト形式
              </button>
            </div>
          </div>

          <Section
            title={`キャラクター（${draft.introCharacters.length}/${INTRO_MAX_CHARACTERS}）`}
            defaultOpen
          >
            {draft.introCharacters.map((ch, idx) => (
              <div className="inline-row" key={ch.id}>
                <input
                  type="text"
                  value={ch.name}
                  placeholder={`キャラ${idx + 1}`}
                  aria-label={`キャラクター${idx + 1}の名前`}
                  onChange={(e) => {
                    const name = e.target.value;
                    patch({
                      introCharacters: draft.introCharacters.map((c, i) =>
                        i === idx ? { ...c, name } : c,
                      ),
                      introMessages: draft.introMessages.map((m) =>
                        m.speakerId === ch.id ? { ...m, speakerName: name } : m,
                      ),
                    });
                  }}
                />
                <button
                  type="button"
                  onClick={() =>
                    patch({
                      introCharacters: draft.introCharacters.filter(
                        (_, i) => i !== idx,
                      ),
                    })
                  }
                >
                  削除
                </button>
              </div>
            ))}
            <AddBand
              label={`キャラクター追加(${draft.introCharacters.length}/${INTRO_MAX_CHARACTERS})`}
              disabled={draft.introCharacters.length >= INTRO_MAX_CHARACTERS}
              onClick={() =>
                patch({
                  introCharacters: [
                    ...draft.introCharacters,
                    blankIntroCharacter(),
                  ],
                })
              }
            />
          </Section>

          <Section title="" defaultOpen>
            {introMode === 'chat' ? (
              <MessageList
                messages={draft.introMessages}
                speakers={introSpeakers}
                allowUser={false}
                maxMessages={INTRO_MAX_MESSAGES}
                onChange={(messages) => patch({ introMessages: messages })}
              />
            ) : (
              <>
                <p className="hint">
                  1行目を「@名前: セリフ」の形式で書きます。ナレーターは「@:
                  地の文」です。空行で次の発言に切り替わります。
                </p>
                <textarea
                  className="script-area"
                  value={script}
                  rows={18}
                  onChange={(e) => {
                    setScript(e.target.value);
                    patch({
                      introMessages: parseIntroScript(
                        e.target.value,
                        draft.introCharacters,
                        draft.introMessages,
                      ).slice(0, INTRO_MAX_MESSAGES),
                      content: e.target.value,
                    });
                  }}
                />
              </>
            )}
          </Section>
          <div className="plain-bottom-bar">
            <span>
              {plainText.length} 文字・{plainLines} 行
            </span>
            <span className="spacer" />
            <button
              type="button"
              className="icon-button"
              aria-label="開いた時点に戻す"
              title="開いた時点に戻す"
              onClick={() => {
                if (initialRef.current) {
                  setDraft(initialRef.current);
                  setScript(
                    formatIntroScript(
                      initialRef.current.introMessages,
                      initialRef.current.introCharacters,
                    ),
                  );
                }
              }}
            >
              <IconUndo size={21} />
            </button>
            <button
              type="button"
              className="icon-button accent-icon"
              aria-label="今すぐ保存"
              title="今すぐ保存"
              onClick={() => void persist(draftRef.current)}
            >
              <IconSave size={21} />
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export type { Role };
