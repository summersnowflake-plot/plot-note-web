// ブラウザの戻る操作（スマホのバックキー）用ハンドラ登録。
// App が History API のダミー状態で popstate を受け、まずここに登録された
// ハンドラ（編集画面のダイアログ・サブ画面など）を新しい順に試し、
// どれも処理しなければ App 側の画面遷移、最後に「閉じる確認」へ進む。
export type BackHandler = () => boolean;

const handlers: BackHandler[] = [];

export function registerBackHandler(handler: BackHandler): () => void {
  handlers.push(handler);
  return () => {
    const i = handlers.indexOf(handler);
    if (i >= 0) handlers.splice(i, 1);
  };
}

// 登録ハンドラを新しい順に実行し、処理できたら true
export function runBackHandlers(): boolean {
  for (let i = handlers.length - 1; i >= 0; i -= 1) {
    if (handlers[i]()) return true;
  }
  return false;
}
