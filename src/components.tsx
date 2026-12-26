import { useState } from 'react';
import {
  Category,
  CharLimits,
  DEFAULT_CHAR_LIMITS,
  normalizeCharLimits,
} from './types';

export function downloadTextFile(fileName: string, text: string, mime = 'application/json') {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function readFileText(file: File): Promise<string> {
  return file.text();
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** 共有シートが使えれば共有、使えなければクリップボードへコピーする */
export async function shareOrCopy(
  title: string,
  text: string,
  showToast: (message: string) => void,
): Promise<void> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text });
      return;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
    }
  }
  showToast((await copyText(text)) ? 'コピーしました' : 'コピーできませんでした');
}

export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="閉じる">
            ×
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

interface LimitsFormProps {
  title: string;
  initial: CharLimits;
  /** 指定時はそのカテゴリに関連する項目のみ表示（個別設定） */
  category?: Category;
  /** デフォルト設定用: 「過去に作成したデータにも適用する」チェックを表示 */
  showApplyToPast?: boolean;
  /** 個別設定用: 「デフォルトに戻す」を表示 */
  onResetToDefault?: () => void;
  onSave: (limits: CharLimits, applyToPast: boolean) => void;
  onClose: () => void;
  /** キャンセル時の挙動（未指定時は onClose）。デフォルト設定では設定ごと閉じる */
  onCancel?: () => void;
}

// Android版の文字数制限サブ画面のグループ・項目・初期値（behavior-notes 実測）
const LIMIT_GROUPS: {
  title: string;
  categories: Category[];
  fields: { key: keyof CharLimits; label: string }[];
}[] = [
  {
    title: 'プロット',
    categories: ['PLOT'],
    fields: [
      { key: 'plotTotalMax', label: 'プロット全体' },
      { key: 'plotTitleMax', label: '題名' },
      { key: 'plotCharNameMax', label: 'キャラクター名' },
    ],
  },
  {
    title: '紹介文タブ',
    categories: ['PLOT'],
    fields: [{ key: 'plotPublicIntroMax', label: '紹介文全体' }],
  },
  {
    title: '状況例',
    categories: ['PLOT'],
    fields: [{ key: 'situationTotalMax', label: '状況例全体' }],
  },
  {
    title: 'プロット内イントロ',
    categories: ['PLOT'],
    fields: [
      { key: 'plotIntroTitleMax', label: 'タイトル' },
      { key: 'plotIntroSummaryMax', label: '紹介文' },
      { key: 'plotIntroTotalMax', label: '本文' },
    ],
  },
  {
    title: 'イントロ（単体）',
    categories: ['INTRO', 'PROFILE'],
    fields: [{ key: 'standaloneIntroMax', label: '本文' }],
  },
  {
    title: 'トークプロフィール',
    categories: ['PLOT', 'PROFILE'],
    fields: [
      { key: 'talkProfileNameMax', label: '名前' },
      { key: 'talkProfileShortIntroMax', label: '簡単な紹介' },
      { key: 'talkProfileDescMax', label: '説明' },
    ],
  },
  {
    title: '設定集',
    categories: ['LOREBOOK'],
    fields: [
      { key: 'lorebookTitleMax', label: '題名' },
      { key: 'lorebookDescMax', label: '簡単な説明' },
      { key: 'lorebookItemTitleMax', label: '各項目の題名' },
      { key: 'lorebookItemContentMax', label: '各項目の内容' },
      { key: 'lorebookKeywordMaxLength', label: 'キーワード1個の文字数' },
      { key: 'lorebookKeywordMaxCount', label: 'キーワードの個数上限' },
    ],
  },
];

const ALL_LIMIT_KEYS = LIMIT_GROUPS.flatMap((g) => g.fields.map((f) => f.key));

export function LimitsForm({
  title,
  initial,
  category,
  showApplyToPast = false,
  onResetToDefault,
  onSave,
  onClose,
  onCancel,
}: LimitsFormProps) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(ALL_LIMIT_KEYS.map((key) => [key, String(initial[key])])),
  );
  const [applyToPast, setApplyToPast] = useState(false);
  const [confirming, setConfirming] = useState<null | 'apply' | 'reset'>(null);

  const groups = LIMIT_GROUPS.filter(
    (g) => !category || g.categories.includes(category),
  );
  const fieldKeys = groups.flatMap((g) => g.fields.map((f) => f.key));

  const buildLimits = (): CharLimits => {
    const partial: Partial<CharLimits> = { ...initial };
    for (const key of fieldKeys) {
      const n = Number.parseInt(values[key], 10);
      if (Number.isFinite(n)) partial[key] = n;
    }
    return normalizeCharLimits(partial, initial);
  };

  const handleSave = () => {
    if (showApplyToPast && applyToPast) {
      setConfirming('apply');
      return;
    }
    onSave(buildLimits(), false);
  };

  const resetToInitialValues = () => {
    setValues(
      Object.fromEntries(
        ALL_LIMIT_KEYS.map((key) => [key, String(DEFAULT_CHAR_LIMITS[key])]),
      ),
    );
  };

  return (
    <Modal title={title} onClose={onClose}>
      {showApplyToPast && (
        <label className="check-row sticky-check">
          <input
            type="checkbox"
            checked={applyToPast}
            onChange={(e) => setApplyToPast(e.target.checked)}
          />
          過去に作成したデータにも適用する
        </label>
      )}
      {groups.map((group) => (
        <section className="limits-group" key={group.title}>
          <h3>{group.title}</h3>
          <div className="limits-fields">
            {group.fields.map(({ key, label }) => (
              <label className="field" key={key}>
                <span className="field-label">{label}</span>
                <input
                  type="number"
                  min={1}
                  inputMode="numeric"
                  value={values[key]}
                  onChange={(e) =>
                    setValues((v) => ({ ...v, [key]: e.target.value }))
                  }
                />
              </label>
            ))}
          </div>
        </section>
      ))}
      <p className="hint">
        上限を超えても保存はブロックされず、編集画面に赤字で警告が表示されます。
      </p>
      <div className="modal-actions">
        {showApplyToPast && (
          <button type="button" onClick={resetToInitialValues}>
            初期値に戻す
          </button>
        )}
        {onResetToDefault && (
          <button type="button" onClick={() => setConfirming('reset')}>
            デフォルトに戻す
          </button>
        )}
        <span className="spacer" />
        <button type="button" onClick={onCancel ?? onClose}>
          キャンセル
        </button>
        <button type="button" className="primary" onClick={handleSave}>
          保存
        </button>
      </div>
      {confirming === 'apply' && (
        <Modal title="確認" onClose={() => setConfirming(null)}>
          <p>
            過去に作成したデータにも適用しますか？
            ファイルごとの個別設定はすべてクリアされ、このデフォルト設定が一括で反映されます。
          </p>
          <div className="modal-actions">
            <button type="button" onClick={() => setConfirming(null)}>
              いいえ
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => onSave(buildLimits(), true)}
            >
              はい
            </button>
          </div>
        </Modal>
      )}
      {confirming === 'reset' && onResetToDefault && (
        <Modal title="確認" onClose={() => setConfirming(null)}>
          <p>このファイルの文字数制限をデフォルトに戻しますか？</p>
          <div className="modal-actions">
            <button type="button" onClick={() => setConfirming(null)}>
              いいえ
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => {
                setConfirming(null);
                onResetToDefault();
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

/** 削除直後の編集画面アンマウント時フラッシュで復活させないための印 */
export const suppressFlushIds = new Set<string>();

export function ExportDialog({
  onSelect,
  onClose,
  onSelectCharacterOnly,
  title = 'エクスポート形式を選択',
}: {
  onSelect: (format: 'json' | 'txt') => void;
  onClose: () => void;
  /** プロット編集用: 「キャラのみエクスポート」への入口 */
  onSelectCharacterOnly?: () => void;
  title?: string;
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <div className="export-options">
        <button type="button" onClick={() => onSelect('json')}>
          <span className="export-option-title">JSON形式（.json）</span>
          <span className="export-option-desc">
            このアプリへの再インポート用。すべてのデータが保持されます。
          </span>
        </button>
        <button type="button" onClick={() => onSelect('txt')}>
          <span className="export-option-title">テキスト形式（.txt）</span>
          <span className="export-option-desc">
            他のアプリで開けるプレーンテキスト形式です。
          </span>
        </button>
        {onSelectCharacterOnly && (
          <button type="button" onClick={onSelectCharacterOnly}>
            <span className="export-option-title">キャラのみエクスポート</span>
            <span className="export-option-desc">
              キャラクター1人分だけを書き出します。「キャラクター追加」のインポートで取り込めます。
            </span>
          </button>
        )}
      </div>
      <div className="modal-actions">
        <button type="button" onClick={onClose}>
          キャンセル
        </button>
      </div>
    </Modal>
  );
}

/**
 * ドラッグ並び替えの移動先インデックス判定。
 * ドラッグ中要素自身（transformでポインターに追従する）は判定から除外する。
 * 旧判定は自身の矩形も含めていたため、掴んだ位置が中心より下だと
 * 上方向ドラッグで移動先が元の位置へ引き戻され、破線ハイライトが出なかった。
 * 閾値は隣の要素の中心ではなく辺（上方向は下辺、下方向は上辺）を使い、
 * 隣の要素の範囲へ入った時点で移動先としてハイライトする。
 */
export function dragOverIndex(
  container: HTMLElement,
  selector: string,
  datasetKey: string,
  from: number,
  pos: number,
  horizontal = false,
): number {
  let over = from;
  container.querySelectorAll<HTMLElement>(selector).forEach((row) => {
    const rowIndex = Number(row.dataset[datasetKey]);
    if (!Number.isFinite(rowIndex) || rowIndex === from) return;
    const rect = row.getBoundingClientRect();
    const start = horizontal ? rect.left : rect.top;
    const end = horizontal ? rect.right : rect.bottom;
    if (rowIndex < from && pos < end && rowIndex < over) over = rowIndex;
    if (rowIndex > from && pos > start && rowIndex > over) over = rowIndex;
  });
  return over;
}
