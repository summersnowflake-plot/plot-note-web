import { useState } from 'react';
import {
  CHAR_LIMIT_LABELS,
  Category,
  CharLimits,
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
}

export function LimitsForm({
  title,
  initial,
  category,
  showApplyToPast = false,
  onResetToDefault,
  onSave,
  onClose,
}: LimitsFormProps) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      CHAR_LIMIT_LABELS.map(({ key }) => [key, String(initial[key])]),
    ),
  );
  const [applyToPast, setApplyToPast] = useState(false);
  const [confirming, setConfirming] = useState<null | 'apply' | 'reset'>(null);

  const fields = CHAR_LIMIT_LABELS.filter(
    (f) => !category || f.categories.includes(category),
  );

  const buildLimits = (): CharLimits => {
    const partial: Partial<CharLimits> = { ...initial };
    for (const { key } of fields) {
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
      <div className="limits-fields">
        {fields.map(({ key, label }) => (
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
      <p className="hint">
        上限を超えても保存はブロックされず、編集画面に赤字で警告が表示されます。
      </p>
      <div className="modal-actions">
        {onResetToDefault && (
          <button type="button" onClick={() => setConfirming('reset')}>
            デフォルトに戻す
          </button>
        )}
        <span className="spacer" />
        <button type="button" onClick={onClose}>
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
