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
}

function Field({ label, value, onChange, rows, placeholder, limit }: FieldProps) {
  const over = limit !== undefined && value.length > limit;
  return (
    <label className="field">
      <span className="field-label">
        {label}
        <span className={over ? 'char-count over' : 'char-count'}>
          {value.length}
          {limit !== undefined ? ` / ${limit}` : ''}文字
        </span>
      </span>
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
  defaultOpen = false,
}: {
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details className="section" open={defaultOpen}>
      <summary>{title}</summary>
      <div className="section-body">{children}</div>
    </details>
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

  return (
    <div className="editor">
      <div className="editor-head">
        <button type="button" className="back-button" onClick={onBack}>
          ← 一覧
        </button>
        <span className="save-status">{saveStatus}</span>
        <button type="button" onClick={onOpenEntryLimits}>
          文字数制限
        </button>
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
          <Section title="基本" defaultOpen>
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
          </Section>

          <Section
            title={`キャラクター（${draft.characters.length}/${PLOT_MAX_CHARACTERS}）`}
          >
            {draft.characters.map((ch, idx) => (
              <div className="sub-card" key={ch.id}>
                <div className="sub-card-head">
                  <strong>{ch.name.trim() || `キャラクター ${idx + 1}`}</strong>
                  <button
                    type="button"
                    onClick={() =>
                      patch({
                        characters: draft.characters.filter((_, i) => i !== idx),
                      })
                    }
                  >
                    削除
                  </button>
                </div>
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
              </div>
            ))}
            <button
              type="button"
              disabled={draft.characters.length >= PLOT_MAX_CHARACTERS}
              onClick={() =>
                patch({ characters: [...draft.characters, blankCharacter()] })
              }
            >
              ＋ キャラクターを追加
            </button>
          </Section>

          <Section
            title={`トークプロフィール（${draft.talkProfiles.length}/${PLOT_MAX_TALK_PROFILES}）`}
          >
            {draft.talkProfiles.map((tp, idx) => (
              <div className="sub-card" key={tp.id}>
                <div className="sub-card-head">
                  <strong>
                    {tp.name.trim() ||
                      (tp.usePlayerName
                        ? 'ユーザー名を使用'
                        : `トークプロフィール ${idx + 1}`)}
                  </strong>
                  <button
                    type="button"
                    onClick={() =>
                      patch({
                        talkProfiles: draft.talkProfiles.filter((_, i) => i !== idx),
                      })
                    }
                  >
                    削除
                  </button>
                </div>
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
              </div>
            ))}
            <button
              type="button"
              disabled={draft.talkProfiles.length >= PLOT_MAX_TALK_PROFILES}
              onClick={() =>
                patch({ talkProfiles: [...draft.talkProfiles, blankTalkProfile()] })
              }
            >
              ＋ トークプロフィールを追加
            </button>
          </Section>

          <Section
            title={`状況例（${draft.situationExamples.length}/${PLOT_MAX_SITUATION_EXAMPLES}）`}
          >
            {draft.situationExamples.map((ex, idx) => (
              <div className="sub-card" key={ex.id}>
                <div className="sub-card-head">
                  <strong>状況例 {idx + 1}</strong>
                  <button
                    type="button"
                    onClick={() =>
                      patch({
                        situationExamples: draft.situationExamples.filter(
                          (_, i) => i !== idx,
                        ),
                      })
                    }
                  >
                    削除
                  </button>
                </div>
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
              </div>
            ))}
            <button
              type="button"
              disabled={draft.situationExamples.length >= PLOT_MAX_SITUATION_EXAMPLES}
              onClick={() =>
                patch({
                  situationExamples: [
                    ...draft.situationExamples,
                    blankSituationExample(),
                  ],
                })
              }
            >
              ＋ 状況例を追加
            </button>
          </Section>

          <Section title={`イントロ（${draft.plotIntros.length}/${PLOT_MAX_INTROS}）`}>
            {draft.plotIntros.map((intro, idx) => (
              <div className="sub-card" key={intro.id}>
                <div className="sub-card-head">
                  <strong>{intro.title.trim() || `イントロ ${idx + 1}`}</strong>
                  <button
                    type="button"
                    onClick={() =>
                      patch({
                        plotIntros: draft.plotIntros.filter((_, i) => i !== idx),
                      })
                    }
                  >
                    削除
                  </button>
                </div>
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
              </div>
            ))}
            <button
              type="button"
              disabled={draft.plotIntros.length >= PLOT_MAX_INTROS}
              onClick={() =>
                patch({ plotIntros: [...draft.plotIntros, blankPlotIntro()] })
              }
            >
              ＋ イントロを追加
            </button>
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
          <Section title="基本" defaultOpen>
            <Field
              label="設定集題名"
              value={draft.title}
              limit={limits.lorebookTitleMax}
              placeholder="設定集1"
              onChange={(v) => patch({ title: v })}
            />
            <Field
              label="簡単な紹介（任意）"
              value={draft.description}
              rows={2}
              limit={limits.lorebookDescMax}
              placeholder="設定集の簡単な紹介"
              onChange={(v) => patch({ description: v })}
            />
          </Section>
          <Section
            title={`ロアブック項目（${draft.lorebookItems.length}/${LOREBOOK_MAX_ITEMS}）`}
            defaultOpen
          >
            {draft.lorebookItems.map((item, idx) => (
              <div className="sub-card" key={item.id}>
                <div className="sub-card-head">
                  <strong>{item.title.trim() || `項目 ${idx + 1}`}</strong>
                  <button
                    type="button"
                    onClick={() =>
                      patch({
                        lorebookItems: draft.lorebookItems.filter((_, i) => i !== idx),
                      })
                    }
                  >
                    削除
                  </button>
                </div>
                <Field
                  label="タイトル"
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
                  label={`キーワード（最大${LOREBOOK_ITEM_MAX_KEYWORDS}件・「、」区切り）`}
                  value={item.keywords}
                  rows={2}
                  onChange={(v) =>
                    patch({
                      lorebookItems: draft.lorebookItems.map((it, i) =>
                        i === idx ? { ...it, keywords: v } : it,
                      ),
                    })
                  }
                />
                <Field
                  label="内容"
                  value={item.content}
                  rows={6}
                  limit={limits.lorebookItemContentMax}
                  placeholder="項目名、キャラクター設定、世界観、口調、ルールなどをメモ…"
                  onChange={(v) =>
                    patch({
                      lorebookItems: draft.lorebookItems.map((it, i) =>
                        i === idx ? { ...it, content: v } : it,
                      ),
                    })
                  }
                />
              </div>
            ))}
            <button
              type="button"
              disabled={draft.lorebookItems.length >= LOREBOOK_MAX_ITEMS}
              onClick={() =>
                patch({ lorebookItems: [...draft.lorebookItems, blankLorebookItem()] })
              }
            >
              ＋ 項目を追加
            </button>
          </Section>
        </>
      )}

      {draft.category === 'PROFILE' && (
        <Section title="トークプロフィール" defaultOpen>
          <Field
            label="メモ（一覧に表示する名前）"
            value={draft.title}
            onChange={(v) => patch({ title: v })}
          />
          <Field
            label="内容"
            value={draft.content}
            rows={16}
            placeholder="トークプロフィールの内容を入力（一覧に1行目が表示されます）…"
            onChange={(v) => patch({ content: v })}
          />
        </Section>
      )}

      {draft.category === 'INTRO' && (
        <>
          <Section title="基本" defaultOpen>
            <Field
              label="メモ（一覧に表示する名前）"
              value={draft.title}
              placeholder="例：ユーザーが決めたメモ"
              onChange={(v) => patch({ title: v })}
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
          </Section>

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
            <button
              type="button"
              disabled={draft.introCharacters.length >= INTRO_MAX_CHARACTERS}
              onClick={() =>
                patch({
                  introCharacters: [
                    ...draft.introCharacters,
                    blankIntroCharacter(),
                  ],
                })
              }
            >
              ＋ キャラクターを追加
            </button>
          </Section>

          <Section title="イントロ本文" defaultOpen>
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
        </>
      )}
    </div>
  );
}

export type { Role };
