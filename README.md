# Plot note Web版

Android版 **Plot note** と同じ Firebase Authentication（Googleログイン）＋ Cloud Firestore を共有する、ブラウザ／PWA版です。仕様はリポジトリ直下の `WEB_SYNC_SPEC.md` に準拠しています。

- ログイン中: Firestore の `/users/{uid}/entries`・`/users/{uid}/folders`・`/users/{uid}/settings/preferences` をリアルタイム購読し、Android版と自動同期します。
- 未ログイン（ゲスト）: ブラウザの IndexedDB にのみ保存します。後からログインすると、ローカルデータの移行確認ダイアログが表示されます。
- Firebase 以外の外部サービス・API・CDN・外部フォントは使用しません（自己完結構成）。
- 全体バックアップ（`appBackupVersion: 1`）と単一エントリー JSON（`plotNoteVersion: 1`、旧 `zetaNoteVersion` キーも読込可）／TXT は Android版と互換です。

## セットアップ手順（初回のみ）

### 1. Firebase に Web アプリを登録する

1. Android版と同じ Firebase プロジェクトを開きます。
2. 「プロジェクトの設定」→「マイアプリ」→「アプリを追加（Web `</>`）」から Web アプリを登録します。
3. 発行される `firebaseConfig` の値を控えます（`apiKey` / `authDomain` / `projectId` / `storageBucket` / `messagingSenderId` / `appId`）。
4. Cloud Firestore は名前付きデータベースを使用しているため、Android版と同じ `databaseId` も控えます（`firebase.json` / `firebase_applet_config.xml` の値）。

### 2. 承認済みドメインを追加する

Firebase コンソールで「Authentication」→「Settings」→「承認済みドメイン」に、次を追加します。

- `miyamaakane.github.io`（GitHub Pages 公開用）
- `localhost`（ローカル開発用。既定で含まれている場合があります）

### 3. リポジトリ Variables を設定する

GitHub リポジトリの「Settings」→「Secrets and variables」→「Actions」→「Variables」タブに、次の Repository variables を登録します。ビルド時に `.github/workflows/deploy-web.yml` が読み取ります。

| Variable 名 | 値 |
| --- | --- |
| `VITE_FIREBASE_API_KEY` | firebaseConfig の `apiKey` |
| `VITE_FIREBASE_AUTH_DOMAIN` | firebaseConfig の `authDomain` |
| `VITE_FIREBASE_PROJECT_ID` | firebaseConfig の `projectId` |
| `VITE_FIREBASE_STORAGE_BUCKET` | firebaseConfig の `storageBucket` |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | firebaseConfig の `messagingSenderId` |
| `VITE_FIREBASE_APP_ID` | firebaseConfig の `appId` |
| `VITE_FIREBASE_DATABASE_ID` | Android版と同じ名前付きデータベースの ID |

> これらが未設定の場合でもビルドは成功し、アプリはゲストモードのみで動作します（ログイン不可の旨が画面に表示されます）。

### 4. GitHub Pages を有効化する

1. GitHub リポジトリの「Settings」→「Pages」を開きます。
2. 「Build and deployment」の Source を **GitHub Actions** に設定します。
3. `main` ブランチへ `web/` 配下の変更を push すると、ワークフロー `Deploy Plot note Web to GitHub Pages` が自動でビルド・デプロイします（手動実行も可能です）。
4. 公開URLは `https://miyamaakane.github.io/plot-note/` です。

> 注意: 非公開リポジトリから GitHub Pages を公開すると、サイト自体は URL を知る誰でも開ける状態になります（データは各自のブラウザ／本人の Firestore にのみ保存されます）。また、プランによっては非公開リポジトリの Pages が利用できない場合があります。その場合は Web 版専用の公開リポジトリへ `web/` とワークフローを移してください。

## ローカル開発

```bash
cd web
cp .env.example .env   # VITE_FIREBASE_* を設定（未設定でもゲストモードで起動可）
npm install
npm run dev
```

Vite の `base` は GitHub Pages のプロジェクトサイトに合わせて `/plot-note/` 固定のため、開発サーバーでも `http://localhost:5173/plot-note/` で開きます。

```bash
npm run build   # 型チェック + 本番ビルド（dist/ へ出力）
```

## 構成

- `src/App.tsx` — 起動画面・一覧・フォルダ・検索・並び替え・設定・同期まわり
- `src/Editor.tsx` — カテゴリ別編集画面（自動保存・文字数警告）
- `src/codec.ts` — Android版互換の JSON／TXT／台本形式コーデック
- `src/types.ts` — データモデルと文字数制限（Android実値）
- `src/store.ts` — ゲスト用 IndexedDB 保存
- `src/firebase.ts` — Firebase 初期化（環境変数から設定値を読む）
- `public/manifest.webmanifest` / `public/sw.js` / `public/icon.svg` — PWA 対応
