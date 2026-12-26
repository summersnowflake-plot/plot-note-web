import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import Editor from './Editor';
import { runBackHandlers } from './back';
import {
  IconBack,
  IconBook,
  IconCalendar,
  IconCheckSquare,
  IconClose,
  IconCopy,
  IconDoc,
  IconDotsVertical,
  IconDownload,
  IconDragDots,
  IconEdit,
  IconFeather,
  IconFolder,
  IconGear,
  IconLogin,
  IconPerson,
  IconPlus,
  IconSearch,
  IconSortDown,
  IconTrash,
  IconUpload,
} from './icons';

// Android版カテゴリ色（Color.kt の Tab*Color）と下部ナビ表示
const CATEGORY_META: Record<
  Category,
  { color: string; navLabel: string; icon: (size?: number) => React.ReactNode }
> = {
  PLOT: { color: '#5B56C6', navLabel: 'プロット', icon: (n = 24) => <IconDoc size={n} /> },
  LOREBOOK: { color: '#0F766E', navLabel: '設定集', icon: (n = 24) => <IconBook size={n} /> },
  PROFILE: { color: '#C95C3F', navLabel: 'プロフ', icon: (n = 24) => <IconPerson size={n} /> },
  INTRO: { color: '#8B5CF6', navLabel: 'イントロ', icon: (n = 24) => <IconFeather size={n} /> },
};
import {
  ExportDialog,
  LimitsForm,
  Modal,
  downloadTextFile,
  dragOverIndex,
  readFileText,
  suppressFlushIds,
} from './components';
import {
  AppBackupData,
  buildBackupFileName,
  buildSafeFileName,
  entryToExportText,
  exportBackupJson,
  exportEntryJson,
  parseBackup,
  parseCharacterFileImport,
  parseImport,
  remapBackupIds,
  sanitizeEntry,
  sanitizeFolder,
} from './codec';
import { firebaseConfigured, getFirebase } from './firebase';
import {
  EMPTY_GUEST_DATA,
  GuestData,
  clearGuestData,
  guestDataToBackup,
  loadGuestData,
  loadTemplates,
  saveGuestData,
  saveTemplates,
} from './store';
import {
  CATEGORIES,
  Category,
  CharLimits,
  DEFAULT_CHAR_LIMITS,
  FOLDER_MAX_NAME_LENGTH,
  PlotEntry,
  PlotFolder,
  blankCharacter,
  blankLorebookItem,
  blankTalkProfile,
  cardPreviewLine,
  emptyEntry,
  characterFileCharacter,
  isCharacterFile,
  isValidDocId,
  makeCharacterFileEntry,
  newCharacterId,
  withCharacterFileCharacter,
  newDocId,
  normalizeCharLimits,
} from './types';

type ThemeMode = 'auto' | 'light' | 'dark';
type SortField = 'manual' | 'name' | 'date';

interface SortOption {
  field: SortField;
  ascending: boolean;
}

interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
}

type ListItem =
  | { kind: 'folder'; folder: PlotFolder }
  | { kind: 'entry'; entry: PlotEntry };

interface PromptState {
  title: string;
  label: string;
  initial: string;
  maxLength?: number;
  confirmLabel?: string;
  placeholder?: string;
  onSubmit: (value: string) => void;
}

const THEME_KEY = 'plotnote-theme';
const SORT_KEY = 'plotnote-sort';

function loadTheme(): ThemeMode {
  const v = localStorage.getItem(THEME_KEY);
  return v === 'light' || v === 'dark' ? v : 'auto';
}

function loadSort(): SortOption {
  try {
    const raw = localStorage.getItem(SORT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SortOption;
      if (parsed.field === 'name' || parsed.field === 'date' || parsed.field === 'manual') {
        return { field: parsed.field, ascending: parsed.ascending === true };
      }
    }
  } catch {
    // ignore
  }
  return { field: 'manual', ascending: true };
}

function entrySearchText(entry: PlotEntry): string {
  return [
    entry.title,
    entry.subtitle,
    entry.description,
    entry.narrator,
    entry.memo,
    entry.content,
    entry.publicIntro,
    ...entry.characters.flatMap((c) => [c.name, c.shortIntro, c.detail]),
    ...entry.lorebookItems.flatMap((i) => [i.title, i.keywords, i.content]),
    ...entry.talkProfiles.flatMap((t) => [t.name, t.shortIntro, t.description]),
    ...entry.introCharacters.map((c) => c.name),
  ]
    .join('\n')
    .toLowerCase();
}

function sortEntries(entries: PlotEntry[], sort: SortOption): PlotEntry[] {
  const list = [...entries];
  if (sort.field === 'name') {
    list.sort((a, b) => {
      const cmp = a.title.localeCompare(b.title, 'ja');
      return sort.ascending ? cmp : -cmp;
    });
  } else if (sort.field === 'date') {
    list.sort((a, b) =>
      sort.ascending ? a.updatedAtMs - b.updatedAtMs : b.updatedAtMs - a.updatedAtMs,
    );
  } else {
    list.sort(
      (a, b) => a.sortOrder - b.sortOrder || b.updatedAtMs - a.updatedAtMs,
    );
  }
  return list;
}

// Firestoreへ送るペイロード（セキュリティルールの許可キー内）
function entryFields(entry: PlotEntry) {
  return {
    title: (entry.title.trim() || '（無題）').slice(0, 500),
    subtitle: entry.subtitle.slice(0, 500),
    description: entry.description.slice(0, 100_000),
    narrator: entry.narrator.slice(0, 100_000),
    publicIntro: entry.publicIntro.slice(0, 100_000),
    memo: entry.memo.slice(0, 100_000),
    content: entry.content.slice(0, 100_000),
    lorebookItems: entry.lorebookItems.map((i) => ({ ...i })),
    characters: entry.characters.map((c) => ({ ...c })),
    talkProfiles: entry.talkProfiles.map((t) => ({ ...t })),
    situationExamples: entry.situationExamples.map((ex) => ({
      id: ex.id,
      messages: ex.messages.map((m) => ({ ...m })),
    })),
    plotIntros: entry.plotIntros.map((pi) => ({
      id: pi.id,
      title: pi.title.slice(0, 500),
      summary: pi.summary,
      messages: pi.messages.map((m) => ({ ...m })),
    })),
    introCharacters: entry.introCharacters.map((c) => ({ ...c })),
    introMessages: entry.introMessages.map((m) => ({ ...m })),
    folderId: entry.folderId.slice(0, 128),
    sortOrder: Math.trunc(entry.sortOrder),
  };
}

function pastTimestamp(ms: number) {
  if (ms > 0 && ms <= Date.now()) return Timestamp.fromMillis(ms);
  return serverTimestamp();
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(loadTheme);
  const [screen, setScreen] = useState<'start' | 'main'>('start');
  const [category, setCategory] = useState<Category>('PLOT');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openFolderId, setOpenFolderId] = useState<string>('');
  const [panel, setPanel] = useState<null | 'sort' | 'search'>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sort, setSort] = useState<SortOption>(loadSort);
  const [selectMode, setSelectMode] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [limitsDialog, setLimitsDialog] = useState<
    null | { kind: 'default' } | { kind: 'entry'; entryId: string }
  >(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [prompt, setPrompt] = useState<PromptState | null>(null);
  const [promptValue, setPromptValue] = useState('');
  const [moveTarget, setMoveTarget] = useState<{
    ids: string[];
    fromFolderId: string;
    selectedFolderId: string | null;
  } | null>(null);
  const [fabOpen, setFabOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createTitle, setCreateTitle] = useState('');
  const [createSubtitle, setCreateSubtitle] = useState('');
  const [createError, setCreateError] = useState(false);
  const [exportTarget, setExportTarget] = useState<PlotEntry | null>(null);
  const [copyToPlotTarget, setCopyToPlotTarget] = useState<PlotEntry | null>(null);
  const [toast, setToast] = useState('');
  const [listDrag, setListDrag] = useState<{
    from: number;
    over: number;
    dy: number;
    startY: number;
    pointerId: number;
  } | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const [guest, setGuest] = useState<GuestData>(EMPTY_GUEST_DATA);
  const [guestLoaded, setGuestLoaded] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(!firebaseConfigured);
  const [cloudEntries, setCloudEntries] = useState<PlotEntry[]>([]);
  const [cloudFolders, setCloudFolders] = useState<PlotFolder[]>([]);
  const [cloudLimits, setCloudLimits] = useState<{
    defaultCharLimits: CharLimits;
    perEntryCharLimits: Record<string, CharLimits>;
  } | null>(null);
  const [migrationPrompt, setMigrationPrompt] = useState(false);

  const listScrollRef = useRef<HTMLDivElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((message: string, duration = 4000) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), duration);
  }, []);

  const isCloud = user !== null;
  const entries = isCloud ? cloudEntries : guest.entries;
  const folders = isCloud ? cloudFolders : guest.folders;
  const defaultLimits = isCloud
    ? (cloudLimits?.defaultCharLimits ?? DEFAULT_CHAR_LIMITS)
    : guest.defaultCharLimits;
  const perEntryLimits = isCloud
    ? (cloudLimits?.perEntryCharLimits ?? {})
    : guest.perEntryCharLimits;

  // テーマ適用
  useEffect(() => {
    localStorage.setItem(THEME_KEY, theme);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved =
        theme === 'auto' ? (mq.matches ? 'dark' : 'light') : theme;
      document.documentElement.dataset.theme = resolved;
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(SORT_KEY, JSON.stringify(sort));
  }, [sort]);

  // ブラウザの戻る操作（スマホのバックキー）:
  // アプリ内の画面遷移（ダイアログ→編集→フォルダ等）を優先し、
  // 最上位（一覧・起動画面）では一度目にトーストを出して、二度目で実際に戻る。
  const backActionRef = useRef<() => boolean>(() => false);
  backActionRef.current = () => {
    if (runBackHandlers()) return true;
    if (confirm) { setConfirm(null); return true; }
    if (prompt) { setPrompt(null); return true; }
    if (moveTarget) { setMoveTarget(null); return true; }
    if (exportTarget) { setExportTarget(null); return true; }
    if (copyToPlotTarget) { setCopyToPlotTarget(null); return true; }
    if (limitsDialog) { setLimitsDialog(null); return true; }
    if (settingsOpen) { setSettingsOpen(false); return true; }
    if (createOpen) { setCreateOpen(false); return true; }
    if (fabOpen) { setFabOpen(false); return true; }
    if (openMenuId) { setOpenMenuId(null); return true; }
    if (panel) { setPanel(null); return true; }
    if (selectMode) {
      setSelectMode(false);
      setChecked(new Set());
      return true;
    }
    if (selectedId) { setSelectedId(null); return true; }
    if (openFolderId) { setOpenFolderId(''); return true; }
    return false;
  };
  const lastBackAtRef = useRef(0);
  const leavingRef = useRef(false);
  useEffect(() => {
    const pushTrap = () => {
      window.history.pushState({ plotNoteBackTrap: true }, '');
    };
    if (
      !(window.history.state as { plotNoteBackTrap?: boolean } | null)
        ?.plotNoteBackTrap
    ) {
      pushTrap();
    }
    const onPopState = () => {
      if (leavingRef.current) return;
      if (backActionRef.current()) {
        lastBackAtRef.current = 0;
        pushTrap();
        return;
      }
      const now = Date.now();
      if (now - lastBackAtRef.current < 2000) {
        // 二度目の戻る操作: 実際に戻る（サイトを閉じる方向へ）
        leavingRef.current = true;
        window.history.back();
        return;
      }
      lastBackAtRef.current = now;
      showToast('もう一度戻る操作でサイトを閉じる', 2000);
      pushTrap();
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [showToast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFabOpen(false);
        setOpenMenuId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ゲストデータ読み込み
  useEffect(() => {
    let cancelled = false;
    void loadGuestData().then((data) => {
      if (!cancelled) {
        setGuest(data);
        setGuestLoaded(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // 認証状態
  useEffect(() => {
    const fb = getFirebase();
    if (!fb) return;
    return onAuthStateChanged(fb.auth, (u) => {
      setUser(u);
      setAuthChecked(true);
      if (!u) {
        setCloudEntries([]);
        setCloudFolders([]);
        setCloudLimits(null);
      }
    });
  }, []);

  // Firestore購読（ログイン中のみ）
  useEffect(() => {
    const fb = getFirebase();
    if (!fb || !user) return;
    const uid = user.uid;
    const unsubEntries = onSnapshot(
      collection(fb.db, 'users', uid, 'entries'),
      (snap) => {
        setCloudEntries(
          snap.docs
            .map((d) => {
              const data = d.data();
              return sanitizeEntry(
                {
                  ...data,
                  id: d.id,
                  createdAtMs:
                    data.createdAt instanceof Timestamp
                      ? data.createdAt.toMillis()
                      : 0,
                  updatedAtMs:
                    data.updatedAt instanceof Timestamp
                      ? data.updatedAt.toMillis()
                      : 0,
                },
                d.id,
              );
            })
            .filter((e): e is PlotEntry => e !== null),
        );
      },
      () => showToast('データの読み込みに失敗しました'),
    );
    const unsubFolders = onSnapshot(
      collection(fb.db, 'users', uid, 'folders'),
      (snap) => {
        setCloudFolders(
          snap.docs
            .map((d) => {
              const data = d.data();
              return sanitizeFolder(
                {
                  ...data,
                  id: d.id,
                  createdAtMs:
                    data.createdAt instanceof Timestamp
                      ? data.createdAt.toMillis()
                      : 0,
                  updatedAtMs:
                    data.updatedAt instanceof Timestamp
                      ? data.updatedAt.toMillis()
                      : 0,
                },
                d.id,
              );
            })
            .filter((f): f is PlotFolder => f !== null),
        );
      },
      () => showToast('フォルダの読み込みに失敗しました'),
    );
    const unsubSettings = onSnapshot(
      doc(fb.db, 'users', uid, 'settings', 'preferences'),
      (snap) => {
        if (!snap.exists()) {
          setCloudLimits(null);
          return;
        }
        const data = snap.data();
        try {
          const def = normalizeCharLimits(
            JSON.parse(String(data.defaultCharLimitsJson ?? '{}')) as Partial<CharLimits>,
          );
          const perRaw = JSON.parse(
            String(data.perEntryCharLimitsJson ?? '{}'),
          ) as Record<string, Partial<CharLimits>>;
          const per: Record<string, CharLimits> = {};
          for (const [id, v] of Object.entries(perRaw)) {
            per[id] = normalizeCharLimits(v, def);
          }
          setCloudLimits({ defaultCharLimits: def, perEntryCharLimits: per });
        } catch {
          setCloudLimits(null);
        }
      },
      () => showToast('設定の読み込みに失敗しました'),
    );
    return () => {
      unsubEntries();
      unsubFolders();
      unsubSettings();
    };
  }, [user, showToast]);

  // ログイン時のローカルデータ移行確認
  useEffect(() => {
    if (!user || !guestLoaded) return;
    const flagKey = `plotnote-migration-asked-${user.uid}`;
    if (localStorage.getItem(flagKey)) return;
    if (guest.entries.length > 0 || guest.folders.length > 0) {
      setMigrationPrompt(true);
    }
  }, [user, guestLoaded, guest.entries.length, guest.folders.length]);

  // ---------- 永続化ヘルパー ----------
  const persistGuest = useCallback(async (data: GuestData) => {
    setGuest(data);
    await saveGuestData(data);
  }, []);

  const saveCloudLimits = useCallback(
    async (
      def: CharLimits,
      per: Record<string, CharLimits>,
    ): Promise<void> => {
      const fb = getFirebase();
      if (!fb || !user) return;
      setCloudLimits({ defaultCharLimits: def, perEntryCharLimits: per });
      await setDoc(doc(fb.db, 'users', user.uid, 'settings', 'preferences'), {
        userId: user.uid,
        defaultCharLimitsJson: JSON.stringify(def),
        perEntryCharLimitsJson: JSON.stringify(per),
        updatedAt: serverTimestamp(),
      });
    },
    [user],
  );

  const saveEntry = useCallback(
    async (entry: PlotEntry): Promise<void> => {
      if (!user) {
        const exists = guest.entries.some((e) => e.id === entry.id);
        const nextEntries = exists
          ? guest.entries.map((e) => (e.id === entry.id ? entry : e))
          : [...guest.entries, entry];
        await persistGuest({ ...guest, entries: nextEntries });
        return;
      }
      const fb = getFirebase();
      if (!fb) return;
      const ref = doc(fb.db, 'users', user.uid, 'entries', entry.id);
      if (cloudEntries.some((e) => e.id === entry.id)) {
        await updateDoc(ref, {
          ...entryFields(entry),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          userId: user.uid,
          category: entry.category,
          ...entryFields(entry),
          createdAt: pastTimestamp(entry.createdAtMs),
          updatedAt: serverTimestamp(),
        });
      }
    },
    [user, guest, cloudEntries, persistGuest],
  );

  const createEntryDoc = useCallback(
    async (entry: PlotEntry): Promise<void> => {
      if (!user) {
        await persistGuest({ ...guest, entries: [...guest.entries, entry] });
        return;
      }
      const fb = getFirebase();
      if (!fb) return;
      await setDoc(doc(fb.db, 'users', user.uid, 'entries', entry.id), {
        userId: user.uid,
        category: entry.category,
        ...entryFields(entry),
        createdAt: pastTimestamp(entry.createdAtMs),
        updatedAt: serverTimestamp(),
      });
    },
    [user, guest, persistGuest],
  );

  const deleteEntries = useCallback(
    async (ids: string[]): Promise<void> => {
      const idSet = new Set(ids);
      const nextPer = { ...perEntryLimits };
      ids.forEach((id) => delete nextPer[id]);
      if (!user) {
        await persistGuest({
          ...guest,
          entries: guest.entries.filter((e) => !idSet.has(e.id)),
          perEntryCharLimits: nextPer,
        });
        return;
      }
      const fb = getFirebase();
      if (!fb) return;
      for (let i = 0; i < ids.length; i += 400) {
        const batch = writeBatch(fb.db);
        ids.slice(i, i + 400).forEach((id) => {
          batch.delete(doc(fb.db, 'users', user.uid, 'entries', id));
        });
        await batch.commit();
      }
      if (Object.keys(nextPer).length !== Object.keys(perEntryLimits).length) {
        await saveCloudLimits(defaultLimits, nextPer);
      }
    },
    [user, guest, perEntryLimits, defaultLimits, persistGuest, saveCloudLimits],
  );

  const saveFolder = useCallback(
    async (folder: PlotFolder): Promise<void> => {
      if (!user) {
        const exists = guest.folders.some((f) => f.id === folder.id);
        await persistGuest({
          ...guest,
          folders: exists
            ? guest.folders.map((f) => (f.id === folder.id ? folder : f))
            : [...guest.folders, folder],
        });
        return;
      }
      const fb = getFirebase();
      if (!fb) return;
      const ref = doc(fb.db, 'users', user.uid, 'folders', folder.id);
      if (cloudFolders.some((f) => f.id === folder.id)) {
        await updateDoc(ref, {
          name: folder.name.slice(0, FOLDER_MAX_NAME_LENGTH),
          sortOrder: Math.trunc(folder.sortOrder),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          userId: user.uid,
          category: folder.category,
          name: folder.name.slice(0, FOLDER_MAX_NAME_LENGTH),
          sortOrder: Math.trunc(folder.sortOrder),
          createdAt: pastTimestamp(folder.createdAtMs),
          updatedAt: serverTimestamp(),
        });
      }
    },
    [user, guest, cloudFolders, persistGuest],
  );

  const deleteFolderDoc = useCallback(
    async (folderId: string): Promise<void> => {
      if (!user) {
        await persistGuest({
          ...guest,
          folders: guest.folders.filter((f) => f.id !== folderId),
        });
        return;
      }
      const fb = getFirebase();
      if (!fb) return;
      await deleteDoc(doc(fb.db, 'users', user.uid, 'folders', folderId));
    },
    [user, guest, persistGuest],
  );

  // ---------- 認証 ----------
  const handleLogin = async () => {
    const fb = getFirebase();
    if (!fb) {
      showToast('Firebase設定が未完了のため、現在ログインできません');
      return;
    }
    try {
      await signInWithPopup(fb.auth, fb.googleProvider);
      showToast('ログインしました');
    } catch {
      showToast('ログインに失敗しました');
    }
  };

  const handleLogout = async () => {
    const fb = getFirebase();
    if (!fb) return;
    try {
      await signOut(fb.auth);
      setSelectedId(null);
      showToast('ログアウトしました（ゲストデータに戻ります）');
    } catch {
      showToast('ログアウトに失敗しました');
    }
  };

  // ---------- 移行・復元 ----------
  const writeBackupToCloud = async (data: AppBackupData): Promise<void> => {
    const fb = getFirebase();
    if (!fb || !user) return;
    const uid = user.uid;
    const remapped = remapBackupIds(data);
    // フォルダ→エントリーの順にバッチ書き込み（400件ずつ）
    const folderOps = remapped.folders.map((f) => ({
      ref: doc(fb.db, 'users', uid, 'folders', f.id),
      payload: {
        userId: uid,
        category: f.category,
        name: f.name.slice(0, FOLDER_MAX_NAME_LENGTH),
        sortOrder: Math.trunc(f.sortOrder),
        createdAt: pastTimestamp(f.createdAtMs),
        updatedAt: serverTimestamp(),
      },
    }));
    const entryOps = remapped.entries.map((e) => ({
      ref: doc(fb.db, 'users', uid, 'entries', e.id),
      payload: {
        userId: uid,
        category: e.category,
        ...entryFields(e),
        createdAt: pastTimestamp(e.createdAtMs),
        updatedAt: serverTimestamp(),
      },
    }));
    for (const ops of [folderOps, entryOps]) {
      for (let i = 0; i < ops.length; i += 400) {
        const batch = writeBatch(fb.db);
        ops.slice(i, i + 400).forEach((op) => batch.set(op.ref, op.payload));
        await batch.commit();
      }
    }
    await saveCloudLimits(remapped.defaultCharLimits, remapped.perEntryCharLimits);
  };

  const handleMigration = async (migrate: boolean) => {
    if (!user) return;
    localStorage.setItem(`plotnote-migration-asked-${user.uid}`, '1');
    setMigrationPrompt(false);
    if (!migrate) return;
    try {
      // 既存クラウドIDと衝突する場合は振り直す
      const fb = getFirebase();
      if (fb) {
        const [entrySnap, folderSnap] = await Promise.all([
          getDocs(collection(fb.db, 'users', user.uid, 'entries')),
          getDocs(collection(fb.db, 'users', user.uid, 'folders')),
        ]);
        const existingEntryIds = new Set(entrySnap.docs.map((d) => d.id));
        const existingFolderIds = new Set(folderSnap.docs.map((d) => d.id));
        const data = guestDataToBackup(guest);
        const folderMap = new Map<string, string>();
        data.folders = data.folders.map((f) => {
          if (existingFolderIds.has(f.id) || !isValidDocId(f.id)) {
            const next = { ...f, id: newDocId() };
            folderMap.set(f.id, next.id);
            return next;
          }
          return f;
        });
        const per: Record<string, CharLimits> = {};
        data.entries = data.entries.map((e) => {
          const folderId = e.folderId ? (folderMap.get(e.folderId) ?? e.folderId) : '';
          if (existingEntryIds.has(e.id) || !isValidDocId(e.id)) {
            const next = { ...e, id: newDocId(), folderId };
            if (data.perEntryCharLimits[e.id]) per[next.id] = data.perEntryCharLimits[e.id];
            return next;
          }
          if (data.perEntryCharLimits[e.id]) per[e.id] = data.perEntryCharLimits[e.id];
          return { ...e, folderId };
        });
        data.perEntryCharLimits = per;
        await writeBackupToCloud(data);
      }
      await clearGuestData();
      setGuest(EMPTY_GUEST_DATA);
      showToast('ローカルデータをアカウントへ移行しました');
    } catch {
      showToast('移行に失敗しました。ローカルデータは残っています');
    }
  };

  const currentBackupData = async (): Promise<AppBackupData> => ({
    defaultCharLimits: defaultLimits,
    perEntryCharLimits: perEntryLimits,
    folders,
    entries,
    templates: await loadTemplates(),
  });

  const handleBackupDownload = async () => {
    downloadTextFile(
      buildBackupFileName(),
      exportBackupJson(await currentBackupData()),
    );
    showToast('バックアップをダウンロードしました');
  };

  const applyRestore = async (data: AppBackupData) => {
    try {
      if (!user) {
        const remapped = remapBackupIds(data);
        await persistGuest({
          entries: remapped.entries,
          folders: remapped.folders,
          defaultCharLimits: remapped.defaultCharLimits,
          perEntryCharLimits: remapped.perEntryCharLimits,
        });
      } else {
        const fb = getFirebase();
        if (!fb) return;
        // 既存のクラウドデータを全削除してから書き込む
        const [entrySnap, folderSnap] = await Promise.all([
          getDocs(collection(fb.db, 'users', user.uid, 'entries')),
          getDocs(collection(fb.db, 'users', user.uid, 'folders')),
        ]);
        const refs = [
          ...entrySnap.docs.map((d) => d.ref),
          ...folderSnap.docs.map((d) => d.ref),
        ];
        for (let i = 0; i < refs.length; i += 400) {
          const batch = writeBatch(fb.db);
          refs.slice(i, i + 400).forEach((ref) => batch.delete(ref));
          await batch.commit();
        }
        await writeBackupToCloud(data);
      }
      // テンプレートを含むバックアップでは現在のテンプレートを置き換える。
      // 含まない旧バックアップでは現在のテンプレートをそのまま残す
      if (data.templates) await saveTemplates(data.templates);
      setSelectedId(null);
      setOpenFolderId('');
      showToast('バックアップを復元しました');
    } catch {
      showToast('復元に失敗しました');
    }
  };

  const handleRestoreFile = async (file: File) => {
    const text = await readFileText(file);
    const data = parseBackup(text);
    if (!data) {
      showToast('バックアップファイルとして読み込めませんでした');
      return;
    }
    setConfirm({
      title: 'アプリの復元',
      message: `現在のデータ（エントリー${entries.length}件・フォルダ${folders.length}件）は、バックアップの内容（エントリー${data.entries.length}件・フォルダ${data.folders.length}件${
        data.templates
          ? `・テンプレート${data.templates.PLOT.length + data.templates.PROFILE.length}件`
          : ''
      }）に置き換えられます。よろしいですか？`,
      confirmLabel: '復元する',
      onConfirm: () => void applyRestore(data),
    });
  };

  const handleImportFile = async (file: File) => {
    const text = await readFileText(file);
    // プロットタブでキャラ単体ファイルを選んだ場合はキャラクターファイルとして追加
    if (category === 'PLOT') {
      const chars = parseCharacterFileImport(text);
      if (chars && chars.length > 0) {
        try {
          const siblings = entries.filter(
            (e) => e.category === 'PLOT' && e.folderId === openFolderId,
          );
          let order =
            Math.max(
              siblings.reduce((max, e) => Math.max(max, e.sortOrder), 0),
              openFolderId === ''
                ? folders
                    .filter((f) => f.category === 'PLOT')
                    .reduce((max, f) => Math.max(max, f.sortOrder), 0)
                : 0,
            ) + 1000;
          const created = chars.map((ch) => {
            const entry = makeCharacterFileEntry(ch, order, openFolderId);
            order += 1000;
            return entry;
          });
          const firstId = created[0].id;
          if (!user) {
            // ゲストは一括で保存する（1件ずつだと古い状態で上書きされる）
            await persistGuest({
              ...guest,
              entries: [...guest.entries, ...created],
            });
          } else {
            for (const entry of created) await createEntryDoc(entry);
          }
          setSelectedId(firstId);
          setScreen('main');
          showToast(
            chars.length === 1
              ? 'キャラクターファイルをインポートしました'
              : `キャラクターファイルを${chars.length}件インポートしました`,
          );
        } catch {
          showToast('インポートに失敗しました');
        }
        return;
      }
    }
    const imported = parseImport(text, file.name, category);
    const siblings = entries.filter((e) => e.category === imported.category);
    imported.sortOrder =
      siblings.reduce((max, e) => Math.max(max, e.sortOrder), 0) + 1000;
    imported.folderId =
      imported.category === category && openFolderId ? openFolderId : '';
    try {
      await createEntryDoc(imported);
      setCategory(imported.category);
      setSelectedId(imported.id);
      setScreen('main');
      showToast('インポートしました');
    } catch {
      showToast('インポートに失敗しました');
    }
  };

  // ---------- エントリー操作 ----------
  const handleCreateEntry = async (title: string, subtitle: string) => {
    const siblings = entries.filter(
      (e) => e.category === category && e.folderId === openFolderId,
    );
    // トップ階層ではフォルダともsortOrderを共有するため、フォルダ分も見る
    const folderMax =
      openFolderId === ''
        ? folders
            .filter((f) => f.category === category)
            .reduce((max, f) => Math.max(max, f.sortOrder), 0)
        : 0;
    const entry = emptyEntry(
      category,
      Math.max(
        siblings.reduce((max, e) => Math.max(max, e.sortOrder), 0),
        folderMax,
      ) + 1000,
    );
    entry.folderId = openFolderId;
    entry.title = title.trim();
    if (category === 'PLOT') {
      entry.characters = [blankCharacter()];
      entry.talkProfiles = [blankTalkProfile()];
    } else if (category === 'LOREBOOK') {
      entry.description = subtitle.trim();
      entry.subtitle = subtitle.trim().slice(0, 500);
      entry.lorebookItems = [blankLorebookItem()];
    }
    try {
      await createEntryDoc(entry);
      setCreateOpen(false);
      setSelectedId(entry.id);
    } catch {
      showToast('作成に失敗しました');
    }
  };

  // 「キャラを追加」: キャラクターファイルを新規作成してエディタを開く
  const handleCreateCharacterFile = async () => {
    const siblings = entries.filter(
      (e) => e.category === 'PLOT' && e.folderId === openFolderId,
    );
    const folderMax =
      openFolderId === ''
        ? folders
            .filter((f) => f.category === 'PLOT')
            .reduce((max, f) => Math.max(max, f.sortOrder), 0)
        : 0;
    const entry = makeCharacterFileEntry(
      blankCharacter('新しいキャラクター'),
      Math.max(
        siblings.reduce((max, e) => Math.max(max, e.sortOrder), 0),
        folderMax,
      ) + 1000,
      openFolderId,
    );
    try {
      await createEntryDoc(entry);
      setSelectedId(entry.id);
    } catch {
      showToast('作成に失敗しました');
    }
  };

  // キャラクターファイルをプロットへ複製（元ファイルは残る）
  const handleCopyCharacterToPlot = async (source: PlotEntry, target: PlotEntry) => {
    if (target.characters.length >= 10) {
      showToast('キャラクターの上限を超えています');
      return;
    }
    const ch = characterFileCharacter(source);
    try {
      await saveEntry({
        ...target,
        characters: [...target.characters, { ...ch, id: newCharacterId() }],
        updatedAtMs: Date.now(),
      });
      setCopyToPlotTarget(null);
      showToast(`「${target.title}」にキャラクターを複製しました`);
    } catch {
      showToast('複製に失敗しました');
    }
  };

  const openCreateDialog = () => {
    setCreateTitle('');
    setCreateSubtitle('');
    setCreateError(false);
    setCreateOpen(true);
  };

  const handleDuplicate = async (source: PlotEntry, title: string) => {
    const clone: PlotEntry = JSON.parse(JSON.stringify(source)) as PlotEntry;
    clone.id = newDocId();
    clone.title = title.trim().slice(0, 500);
    if (isCharacterFile(clone) && clone.characters[0]) {
      clone.characters[0] = { ...clone.characters[0], name: clone.title };
    }
    clone.createdAtMs = Date.now();
    clone.updatedAtMs = Date.now();
    clone.sortOrder = source.sortOrder + 1;
    // サブモデルのIDも振り直す（メッセージの話者参照を付け替える）
    const charIdMap = new Map<string, string>();
    clone.characters = clone.characters.map((c) => {
      const next = { ...c, id: `ch_${newDocId().slice(0, 12)}` };
      charIdMap.set(c.id, next.id);
      return next;
    });
    const introCharIdMap = new Map<string, string>();
    clone.introCharacters = clone.introCharacters.map((c) => {
      const next = { ...c, id: `ic_${newDocId().slice(0, 12)}` };
      introCharIdMap.set(c.id, next.id);
      return next;
    });
    const remapMessages = (msgs: PlotEntry['introMessages']) =>
      msgs.map((m) => ({
        ...m,
        id: `sm_${newDocId().slice(0, 12)}`,
        speakerId:
          charIdMap.get(m.speakerId) ?? introCharIdMap.get(m.speakerId) ?? m.speakerId,
      }));
    clone.lorebookItems = clone.lorebookItems.map((i) => ({
      ...i,
      id: `lb_${newDocId().slice(0, 12)}`,
    }));
    clone.talkProfiles = clone.talkProfiles.map((t) => ({
      ...t,
      id: `tp_${newDocId().slice(0, 12)}`,
    }));
    clone.situationExamples = clone.situationExamples.map((ex) => ({
      id: `se_${newDocId().slice(0, 12)}`,
      messages: remapMessages(ex.messages),
    }));
    clone.plotIntros = clone.plotIntros.map((pi) => ({
      ...pi,
      id: `pi_${newDocId().slice(0, 12)}`,
      messages: remapMessages(pi.messages),
    }));
    clone.introMessages = remapMessages(clone.introMessages);
    try {
      await createEntryDoc(clone);
      showToast('複製しました');
    } catch {
      showToast('複製に失敗しました');
    }
  };

  const handleMoveEntries = async (ids: string[], folderId: string) => {
    try {
      for (const id of ids) {
        const entry = entries.find((e) => e.id === id);
        if (entry) {
          await saveEntry({ ...entry, folderId, updatedAtMs: Date.now() });
        }
      }
      showToast('移動しました');
    } catch {
      showToast('移動に失敗しました');
    }
    setMoveTarget(null);
    setChecked(new Set());
    setSelectMode(false);
  };

  // フォルダとファイルを跨いだ並び替え: 一覧全体でsortOrderを振り直す
  const handleReorderItems = async (ordered: ListItem[]) => {
    setSort({ field: 'manual', ascending: true });
    try {
      for (let i = 0; i < ordered.length; i += 1) {
        const item = ordered[i];
        const nextOrder = (i + 1) * 1000;
        if (item.kind === 'entry') {
          const entry = entries.find((e) => e.id === item.entry.id);
          if (entry && entry.sortOrder !== nextOrder) {
            await saveEntry({ ...entry, sortOrder: nextOrder });
          }
        } else {
          const folder = folders.find((f) => f.id === item.folder.id);
          if (folder && folder.sortOrder !== nextOrder) {
            await saveFolder({ ...folder, sortOrder: nextOrder });
          }
        }
      }
    } catch {
      showToast('並び替えの保存に失敗しました');
    }
  };

  // 6点トグルでの並び替え（Pointer Events、長押し待ちなし・上下移動のみ）
  const listDragHandlers = (idx: number, items: ListItem[]) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setListDrag({
        from: idx,
        over: idx,
        dy: 0,
        startY: e.clientY,
        pointerId: e.pointerId,
      });
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (!listDrag || listDrag.pointerId !== e.pointerId) return;
      const container = listScrollRef.current;
      let over = listDrag.from;
      if (container) {
        // 端付近では自動スクロール（スクロール後の位置で判定する）
        const cRect = container.getBoundingClientRect();
        if (e.clientY < cRect.top + 48) container.scrollTop -= 12;
        else if (e.clientY > cRect.bottom - 48) container.scrollTop += 12;
        over = dragOverIndex(container, '[data-list-index]', 'listIndex', listDrag.from, e.clientY);
      }
      // 上下移動のみ（左右には動かさない）
      setListDrag({ ...listDrag, over, dy: e.clientY - listDrag.startY });
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      if (!listDrag || listDrag.pointerId !== e.pointerId) return;
      const { from } = listDrag;
      // 最後のmoveが反映前に離されても、離した位置で判定し直す
      const container = listScrollRef.current;
      const over = container
        ? dragOverIndex(container, '[data-list-index]', 'listIndex', from, e.clientY)
        : listDrag.over;
      setListDrag(null);
      if (over !== from) {
        const next = [...items];
        const [moved] = next.splice(from, 1);
        next.splice(over, 0, moved);
        void handleReorderItems(next);
      }
    },
    onPointerCancel: () => setListDrag(null),
  });

  // ---------- フォルダ操作 ----------
  const openPrompt = (state: PromptState) => {
    setPrompt(state);
    setPromptValue(state.initial);
  };

  // ファイル名（題名／メモ）の上限。新規作成時と同じ
  const entryNameMaxLength = (category: Category, entry?: PlotEntry) =>
    entry && isCharacterFile(entry)
      ? 120
      : ({
          PLOT: defaultLimits.plotTitleMax,
          LOREBOOK: defaultLimits.lorebookTitleMax,
          PROFILE: 120,
          INTRO: 20,
        })[category];

  // 名前を変更: プロット・設定集は題名、トークプロフィール・イントロは
  // メモ（一覧に表示する名前）。いずれも title 欄に保持されている
  const requestRenameEntry = (entry: PlotEntry) => {
    openPrompt({
      title: '名前を変更',
      label: isCharacterFile(entry) ? '名前' : {
        PLOT: '題名',
        LOREBOOK: '設定集題名',
        PROFILE: 'メモ（一覧に表示する名前）',
        INTRO: 'メモ（一覧に表示する名前）',
      }[entry.category],
      initial: entry.title,
      maxLength: entryNameMaxLength(entry.category, entry),
      confirmLabel: '変更',
      onSubmit: (value) => {
        const name = value.trim();
        if (!name || name === entry.title) return;
        const next = isCharacterFile(entry)
          ? withCharacterFileCharacter(entry, {
              ...characterFileCharacter(entry),
              name,
            })
          : { ...entry, title: name };
        void saveEntry({ ...next, updatedAtMs: Date.now() })
          .then(() => showToast('名前を変更しました'))
          .catch(() => showToast('名前の変更に失敗しました'));
      },
    });
  };

  // 複製: ファイル名を設定するポップアップ（デフォルト「（元ファイル名）のコピー」）
  const requestDuplicate = (source: PlotEntry) => {
    const maxLength = entryNameMaxLength(source.category, source);
    openPrompt({
      title: '複製',
      label: 'ファイル名',
      initial: `${source.title}のコピー`,
      maxLength,
      confirmLabel: '複製',
      onSubmit: (value) => {
        const name = value.trim();
        if (name) void handleDuplicate(source, name);
      },
    });
  };

  const handleCreateFolder = () => {
    openPrompt({
      title: 'フォルダを作成',
      label: 'フォルダ名',
      initial: '',
      maxLength: FOLDER_MAX_NAME_LENGTH,
      confirmLabel: '作成',
      placeholder: 'フォルダ名',
      onSubmit: (value) => {
        const name = value.trim().slice(0, FOLDER_MAX_NAME_LENGTH);
        if (!name) return;
        const siblings = folders.filter((f) => f.category === category);
        // トップ階層のファイルともsortOrderを共有するため、ファイル分も見る
        const entryMin = entries
          .filter((e) => e.category === category && e.folderId === '')
          .reduce((min, e) => Math.min(min, e.sortOrder), 0);
        void saveFolder({
          id: newDocId(),
          category,
          name,
          sortOrder:
            Math.min(
              siblings.reduce((min, f) => Math.min(min, f.sortOrder), 0),
              entryMin,
            ) - 1000,
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
        })
          .then(() => showToast('フォルダを作成しました'))
          .catch(() => showToast('フォルダの作成に失敗しました'));
      },
    });
  };

  const handleRenameFolder = (folder: PlotFolder) => {
    openPrompt({
      title: 'フォルダ名を変更',
      label: 'フォルダ名',
      initial: folder.name,
      maxLength: FOLDER_MAX_NAME_LENGTH,
      confirmLabel: '変更',
      onSubmit: (value) => {
        const name = value.trim().slice(0, FOLDER_MAX_NAME_LENGTH);
        if (!name) return;
        void saveFolder({ ...folder, name, updatedAtMs: Date.now() }).catch(() =>
          showToast('名前の変更に失敗しました'),
        );
      },
    });
  };

  const handleUnassignFolder = (folder: PlotFolder) => {
    setConfirm({
      title: 'フォルダを解除',
      message: `フォルダ「${folder.name}」を解除しますか？ 中の項目はトップ階層に移動します。`,
      confirmLabel: '解除',
      onConfirm: () => {
        void (async () => {
          try {
            const inside = entries.filter((e) => e.folderId === folder.id);
            for (const entry of inside) {
              await saveEntry({
                ...entry,
                folderId: '',
                updatedAtMs: Date.now(),
              });
            }
            showToast('フォルダを解除しました');
          } catch {
            showToast('フォルダの解除に失敗しました');
          }
        })();
      },
    });
  };

  const handleDeleteFolder = (folder: PlotFolder) => {
    setConfirm({
      title: 'フォルダを削除しますか？',
      message: 'フォルダ内の項目は削除されず、トップ階層に移動します。',
      confirmLabel: 'はい',
      cancelLabel: 'いいえ',
      onConfirm: () => {
        void (async () => {
          try {
            const inside = entries.filter((e) => e.folderId === folder.id);
            for (const entry of inside) {
              await saveEntry({
                ...entry,
                folderId: '',
                updatedAtMs: Date.now(),
              });
            }
            await deleteFolderDoc(folder.id);
            if (openFolderId === folder.id) setOpenFolderId('');
            showToast('フォルダを削除しました');
          } catch {
            showToast('フォルダの削除に失敗しました');
          }
        })();
      },
    });
  };

  const requestDeleteEntry = (entry: PlotEntry) => {
    suppressFlushIds.add(entry.id);
    setConfirm({
      title: '削除しますか？',
      message: `「${entry.title}」を削除します。この操作は取り消せません。`,
      confirmLabel: '削除',
      onConfirm: () => {
        void deleteEntries([entry.id])
          .then(() => {
            if (selectedId === entry.id) setSelectedId(null);
            showToast('削除しました');
          })
          .catch(() => showToast('削除に失敗しました'));
      },
    });
  };

  // ---------- 文字数制限 ----------
  const applyLimits = async (
    def: CharLimits,
    per: Record<string, CharLimits>,
  ) => {
    try {
      if (!user) {
        await persistGuest({
          ...guest,
          defaultCharLimits: def,
          perEntryCharLimits: per,
        });
      } else {
        await saveCloudLimits(def, per);
      }
      showToast('文字数制限を保存しました');
    } catch {
      showToast('文字数制限の保存に失敗しました');
    }
  };

  // ---------- 一覧の導出 ----------
  const categoryFolders = useMemo(
    () =>
      folders
        .filter((f) => f.category === category)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [folders, category],
  );
  const openFolder = categoryFolders.find((f) => f.id === openFolderId) ?? null;
  const searching = searchQuery.trim() !== '';
  const visibleEntries = useMemo(() => {
    let list = entries.filter((e) => e.category === category);
    if (searching) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter((e) => entrySearchText(e).includes(q));
    } else {
      list = list.filter((e) => e.folderId === openFolderId);
    }
    return sortEntries(list, sort);
  }, [entries, category, searching, searchQuery, openFolderId, sort]);

  // トップ階層ではフォルダとファイルを1つの一覧に混在させる
  // （六点トグルでフォルダとファイルを跨いだ並び替えができるように）
  const visibleItems = useMemo<ListItem[]>(() => {
    if (searching || openFolder) {
      return visibleEntries.map((entry) => ({ kind: 'entry', entry }));
    }
    const items: ListItem[] = [
      ...categoryFolders.map((folder) => ({ kind: 'folder' as const, folder })),
      ...visibleEntries.map((entry) => ({ kind: 'entry' as const, entry })),
    ];
    const nameOf = (item: ListItem) =>
      item.kind === 'folder' ? item.folder.name : item.entry.title;
    const updatedOf = (item: ListItem) =>
      item.kind === 'folder' ? item.folder.updatedAtMs : item.entry.updatedAtMs;
    const orderOf = (item: ListItem) =>
      item.kind === 'folder' ? item.folder.sortOrder : item.entry.sortOrder;
    items.sort((a, b) => {
      if (sort.field === 'name') {
        const cmp = nameOf(a).localeCompare(nameOf(b), 'ja');
        return sort.ascending ? cmp : -cmp;
      }
      if (sort.field === 'date') {
        return sort.ascending
          ? updatedOf(a) - updatedOf(b)
          : updatedOf(b) - updatedOf(a);
      }
      return (
        orderOf(a) - orderOf(b) ||
        (a.kind === b.kind ? 0 : a.kind === 'folder' ? -1 : 1) ||
        updatedOf(b) - updatedOf(a)
      );
    });
    return items;
  }, [searching, openFolder, visibleEntries, categoryFolders, sort]);

  const selectedEntry = entries.find((e) => e.id === selectedId) ?? null;
  const selectedLimits = selectedEntry
    ? (perEntryLimits[selectedEntry.id] ?? defaultLimits)
    : defaultLimits;

  const switchCategory = (next: Category) => {
    setCategory(next);
    setOpenFolderId('');
    setChecked(new Set());
    setSelectMode(false);
    setFabOpen(false);
    setOpenMenuId(null);
  };

  const toggleChecked = (id: string) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const sortLabel = (field: 'name' | 'date'): string => {
    if (sort.field !== field) return field === 'name' ? '名前' : '日付';
    if (field === 'name') return sort.ascending ? '名前（昇順）' : '名前（降順）';
    return sort.ascending ? '日付（昇順）' : '日付（降順）';
  };

  const handleSortSelect = (field: 'name' | 'date') => {
    if (sort.field === field) {
      setSort({ field, ascending: !sort.ascending });
    } else {
      setSort({ field, ascending: field === 'name' });
    }
  };

  // ---------- 描画 ----------
  const fileInputs = (
    <>
      <input
        ref={backupInputRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void handleRestoreFile(file);
        }}
      />
      <input
        ref={importInputRef}
        type="file"
        accept=".json,.txt,application/json,text/plain"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void handleImportFile(file);
        }}
      />
    </>
  );

  const dialogs = (
    <>
      {migrationPrompt && (
        <Modal title="ローカルデータの移行" onClose={() => void handleMigration(false)}>
          <p>
            この端末にゲストデータ（エントリー{guest.entries.length}件・フォルダ
            {guest.folders.length}件）があります。ログイン中のアカウントへ移行しますか？
          </p>
          <div className="modal-actions">
            <button type="button" onClick={() => void handleMigration(false)}>
              移行しない
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => void handleMigration(true)}
            >
              移行する
            </button>
          </div>
        </Modal>
      )}
      {confirm && (
        <Modal title={confirm.title} onClose={() => setConfirm(null)}>
          <p>{confirm.message}</p>
          <div className="modal-actions">
            <button type="button" onClick={() => setConfirm(null)}>
              {confirm.cancelLabel ?? 'キャンセル'}
            </button>
            <button
              type="button"
              className="primary danger"
              onClick={() => {
                const action = confirm.onConfirm;
                setConfirm(null);
                action();
              }}
            >
              {confirm.confirmLabel}
            </button>
          </div>
        </Modal>
      )}
      {prompt && (
        <Modal title={prompt.title} onClose={() => setPrompt(null)}>
          <label className="field">
            <span className="field-label">{prompt.label}</span>
            <span className="field-box">
              <input
                type="text"
                value={promptValue}
                maxLength={prompt.maxLength}
                placeholder={prompt.placeholder}
                autoFocus
                onChange={(e) => setPromptValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && promptValue.trim()) {
                    const submit = prompt.onSubmit;
                    setPrompt(null);
                    submit(promptValue);
                  }
                }}
              />
              {prompt.maxLength !== undefined && (
                <span className="char-count">
                  {promptValue.length}/{prompt.maxLength}
                </span>
              )}
            </span>
          </label>
          <div className="modal-actions">
            <button type="button" onClick={() => setPrompt(null)}>
              キャンセル
            </button>
            <button
              type="button"
              className="primary"
              disabled={!promptValue.trim()}
              onClick={() => {
                const submit = prompt.onSubmit;
                setPrompt(null);
                submit(promptValue);
              }}
            >
              {prompt.confirmLabel ?? 'OK'}
            </button>
          </div>
        </Modal>
      )}
      {createOpen &&
        (() => {
          const config = {
            PLOT: {
              title: '新しいプロットを追加',
              label: '題名',
              placeholder: '',
              max: defaultLimits.plotTitleMax,
            },
            LOREBOOK: {
              title: '新しい設定集を追加',
              label: '設定集題名',
              placeholder: '設定集1',
              max: defaultLimits.lorebookTitleMax,
            },
            PROFILE: {
              title: '新しいプロフを追加',
              label: 'メモ（一覧に表示する名前）',
              placeholder: '',
              max: 120,
            },
            INTRO: {
              title: '新しいイントロを追加',
              label: 'メモ（一覧に表示する名前）',
              placeholder: '',
              max: 20,
            },
          }[category];
          return (
            <Modal title={config.title} onClose={() => setCreateOpen(false)}>
              <label className="field">
                <span className="field-label">{config.label}</span>
                <span
                  className={createError ? 'field-box field-error' : 'field-box'}
                >
                  <input
                    type="text"
                    value={createTitle}
                    maxLength={config.max}
                    placeholder={config.placeholder}
                    autoFocus
                    onChange={(e) => {
                      setCreateTitle(e.target.value);
                      if (e.target.value.trim()) setCreateError(false);
                    }}
                  />
                  <span className={createError ? 'char-count over' : 'char-count'}>
                    {createError
                      ? 'タイトル・メモを入力してください'
                      : `${createTitle.length}/${config.max}`}
                  </span>
                </span>
              </label>
              {category === 'LOREBOOK' && (
                <label className="field">
                  <span className="field-label">簡単な紹介（任意）</span>
                  <span className="field-box">
                    <input
                      type="text"
                      value={createSubtitle}
                      maxLength={defaultLimits.lorebookDescMax}
                      placeholder="設定集の簡単な紹介（50文字以内）"
                      onChange={(e) => setCreateSubtitle(e.target.value)}
                    />
                    <span className="char-count">
                      {createSubtitle.length}/{defaultLimits.lorebookDescMax}
                    </span>
                  </span>
                </label>
              )}
              <div className="modal-actions">
                <button type="button" onClick={() => setCreateOpen(false)}>
                  キャンセル
                </button>
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    if (!createTitle.trim()) {
                      setCreateError(true);
                      return;
                    }
                    void handleCreateEntry(createTitle, createSubtitle);
                  }}
                >
                  作成して編集
                </button>
              </div>
            </Modal>
          );
        })()}
      {exportTarget && (
        <ExportDialog
          onClose={() => setExportTarget(null)}
          onSelect={(format) => {
            const target = exportTarget;
            setExportTarget(null);
            if (format === 'json') {
              downloadTextFile(
                buildSafeFileName(target, 'json'),
                exportEntryJson(target),
              );
            } else {
              downloadTextFile(
                buildSafeFileName(target, 'txt'),
                entryToExportText(target),
                'text/plain',
              );
            }
          }}
        />
      )}
      {copyToPlotTarget && (
        <Modal title="複製先のプロットを選択" onClose={() => setCopyToPlotTarget(null)}>
          <div className="move-list">
            {entries
              .filter((e) => e.category === 'PLOT' && !isCharacterFile(e))
              .map((plot) => (
                <button
                  key={plot.id}
                  type="button"
                  className="move-row"
                  onClick={() => void handleCopyCharacterToPlot(copyToPlotTarget, plot)}
                >
                  <IconDoc size={19} className="folder-icon" />
                  <span>{plot.title}</span>
                  <span className="hint">
                    キャラクター{plot.characters.length}/10
                  </span>
                </button>
              ))}
            {entries.every((e) => e.category !== 'PLOT' || isCharacterFile(e)) && (
              <p className="hint">複製先のプロットがまだありません。</p>
            )}
          </div>
          <div className="modal-actions">
            <button type="button" onClick={() => setCopyToPlotTarget(null)}>
              キャンセル
            </button>
          </div>
        </Modal>
      )}
      {moveTarget && (
        <Modal title="移動先を選択" onClose={() => setMoveTarget(null)}>
          <div className="move-list">
            <button
              type="button"
              className={
                moveTarget.selectedFolderId === ''
                  ? 'move-row selected'
                  : 'move-row'
              }
              aria-pressed={moveTarget.selectedFolderId === ''}
              onClick={() =>
                setMoveTarget({ ...moveTarget, selectedFolderId: '' })
              }
            >
              <span>未分類（トップ）</span>
              {moveTarget.fromFolderId === '' && (
                <span className="move-current">現在地</span>
              )}
            </button>
            {categoryFolders.map((f) => (
              <button
                key={f.id}
                type="button"
                className={
                  moveTarget.selectedFolderId === f.id
                    ? 'move-row selected'
                    : 'move-row'
                }
                aria-pressed={moveTarget.selectedFolderId === f.id}
                onClick={() =>
                  setMoveTarget({ ...moveTarget, selectedFolderId: f.id })
                }
              >
                <IconFolder size={19} className="folder-icon" />
                <span>{f.name}</span>
                <span className="hint">
                  {entries.filter((e) => e.folderId === f.id).length}件
                </span>
                {moveTarget.fromFolderId === f.id && (
                  <span className="move-current">現在地</span>
                )}
              </button>
            ))}
            {categoryFolders.length === 0 && (
              <p className="hint">
                フォルダがまだありません。「+」→「フォルダを作成」から作成できます。
              </p>
            )}
          </div>
          <div className="modal-actions move-actions">
            <button type="button" onClick={() => setMoveTarget(null)}>
              キャンセル
            </button>
            <button
              type="button"
              className="primary"
              disabled={moveTarget.selectedFolderId === null}
              onClick={() => {
                if (moveTarget.selectedFolderId !== null) {
                  void handleMoveEntries(
                    moveTarget.ids,
                    moveTarget.selectedFolderId,
                  );
                }
              }}
            >
              確定
            </button>
          </div>
        </Modal>
      )}
      {settingsOpen && (
        <Modal title="設定" onClose={() => setSettingsOpen(false)}>
          <div className="settings-list">
            <div className="settings-row">
              <span className="settings-row-text">
                <span className="settings-row-title">ダークモード</span>
                <span className="settings-row-desc">
                  目に優しい暗い配色に切り替えます
                </span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={theme === 'dark' || (theme === 'auto' && typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches)}
                aria-label="ダークモード"
                className={
                  theme === 'dark' || (theme === 'auto' && typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches)
                    ? 'toggle-switch on'
                    : 'toggle-switch'
                }
                onClick={() =>
                  setTheme(theme === 'dark' || (theme === 'auto' && typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'light' : 'dark')
                }
              >
                <span className="toggle-thumb" />
              </button>
            </div>
            <button
              type="button"
              className="settings-row"
              onClick={() => setLimitsDialog({ kind: 'default' })}
            >
              <span className="settings-row-text">
                <span className="settings-row-title">
                  デフォルトの文字数制限を変更
                </span>
                <span className="settings-row-desc">
                  各項目・合計の上限をカスタマイズ
                </span>
              </span>
              <span className="settings-chevron">＞</span>
            </button>
            <button
              type="button"
              className="settings-row"
              onClick={handleBackupDownload}
            >
              <span className="settings-row-text">
                <span className="settings-row-title">アプリのバックアップ</span>
                <span className="settings-row-desc">
                  全データとデフォルト文字数制限を保存
                </span>
              </span>
              <span className="settings-chevron">＞</span>
            </button>
            <button
              type="button"
              className="settings-row"
              onClick={() => backupInputRef.current?.click()}
            >
              <span className="settings-row-text">
                <span className="settings-row-title">アプリの復元</span>
                <span className="settings-row-desc">
                  バックアップファイルから復元
                </span>
              </span>
              <span className="settings-chevron">＞</span>
            </button>
            <div className="settings-row">
              <span className="settings-row-text">
                {user ? (
                  <>
                    <span className="settings-row-title">
                      ログイン中のアカウント
                    </span>
                    <span className="settings-row-desc">
                      {user.displayName ?? user.email ?? 'Googleアカウント'}
                      （自動バックアップ有効）
                    </span>
                  </>
                ) : (
                  <>
                    <span className="settings-row-title">アカウント（未連携）</span>
                    <span className="settings-row-desc">
                      現在は端末にのみ保存されています。Googleにログインすると自動バックアップが有効になります。
                    </span>
                  </>
                )}
              </span>
            </div>
            {firebaseConfigured &&
              (user ? (
                <button type="button" onClick={() => void handleLogout()}>
                  ログアウト
                </button>
              ) : (
                <button
                  type="button"
                  className="primary"
                  onClick={() => void handleLogin()}
                >
                  Googleにログインして自動バックアップ
                </button>
              ))}
            {!firebaseConfigured && (
              <p className="hint">
                Firebase設定が未完了のため、現在ログインできません。ゲストモードで利用できます。
              </p>
            )}
          </div>
          <div className="modal-actions">
            <button type="button" onClick={() => setSettingsOpen(false)}>
              閉じる
            </button>
          </div>
        </Modal>
      )}
      {limitsDialog?.kind === 'default' && (
        <LimitsForm
          title="デフォルトの文字数制限を変更"
          initial={defaultLimits}
          showApplyToPast
          onClose={() => setLimitsDialog(null)}
          onCancel={() => {
            setLimitsDialog(null);
            setSettingsOpen(false);
          }}
          onSave={(limits, applyToPast) => {
            setLimitsDialog(null);
            void applyLimits(limits, applyToPast ? {} : perEntryLimits);
          }}
        />
      )}
      {limitsDialog?.kind === 'entry' &&
        (() => {
          const target = entries.find((e) => e.id === limitsDialog.entryId);
          if (!target) return null;
          return (
            <LimitsForm
              title="このファイルの文字数制限を変更"
              initial={perEntryLimits[target.id] ?? defaultLimits}
              category={target.category}
              onClose={() => setLimitsDialog(null)}
              onResetToDefault={() => {
                const next = { ...perEntryLimits };
                delete next[target.id];
                setLimitsDialog(null);
                void applyLimits(defaultLimits, next);
              }}
              onSave={(limits) => {
                setLimitsDialog(null);
                void applyLimits(defaultLimits, {
                  ...perEntryLimits,
                  [target.id]: limits,
                });
              }}
            />
          );
        })()}
      {toast && <div className="toast">{toast}</div>}
    </>
  );

  if (screen === 'start') {
    return (
      <div className="start-screen">
        {fileInputs}
        <main className="start-card">
          <div className="start-banner" aria-hidden="true">
            <span className="start-app-icon">
              <IconBook size={56} />
            </span>
          </div>
          <h1>Plot note</h1>
          <p className="start-subtitle">
            プロット・設定集・トークプロフィール・イントロを管理
          </p>
          <button
            type="button"
            className="primary big"
            onClick={() => setScreen('main')}
          >
            <IconEdit size={20} />
            編集を開始する
          </button>
          <p className="start-note">
            手動でバックアップしない場合データは端末にのみ保存されます
          </p>
          {firebaseConfigured ? (
            user ? (
              <p className="hint">
                ログイン中：{user.displayName ?? user.email ?? 'Googleアカウント'}
                （自動バックアップ有効）
              </p>
            ) : (
              <button
                type="button"
                className="big outlined"
                onClick={() => void handleLogin()}
              >
                <IconLogin size={20} />
                Googleにログインして自動バックアップ
              </button>
            )
          ) : (
            <p className="hint">
              Firebase設定が未完了のため、現在ログインできません。ゲストモードで利用できます。
            </p>
          )}
          {!authChecked && firebaseConfigured && (
            <p className="hint">ログイン状態を確認しています…</p>
          )}
          <div className="start-divider" aria-hidden="true" />
          <div className="start-footer">
            <button type="button" className="outlined" onClick={handleBackupDownload}>
              <IconDownload size={17} />
              アプリのバックアップ
            </button>
            <button
              type="button"
              className="outlined"
              onClick={() => backupInputRef.current?.click()}
            >
              <IconUpload size={17} />
              アプリの復元
            </button>
          </div>
        </main>
        {dialogs}
      </div>
    );
  }

  const renderFolderCard = (folder: PlotFolder, idx: number) => {
  const count = entries.filter(
    (e) => e.folderId === folder.id,
  ).length;
  const menuId = `folder:${folder.id}`;
  const dragging = listDrag?.from === idx;
  const over = listDrag?.over === idx && listDrag.from !== idx;
  return (
    <li
      className={`folder-card${dragging ? ' dragging' : ''}${
        over ? ' drag-over' : ''
      }`}
      key={folder.id}
      data-list-index={idx}
      style={
        dragging
          ? { transform: `translateY(${listDrag.dy}px)` }
          : undefined
      }
    >
      <span
        className="drag-handle"
        role="button"
        aria-label="ドラッグして並び替え"
        title="ドラッグして並び替え"
        {...(selectMode
          ? {}
          : listDragHandlers(idx, visibleItems))}
      >
        <IconDragDots size={19} />
      </span>
      <button
        type="button"
        className="folder-open"
        onClick={() => setOpenFolderId(folder.id)}
      >
        <IconFolder size={21} className="folder-icon" />
        <span className="entry-title">{folder.name}</span>
        <span className="entry-preview">{count}件</span>
      </button>
      {!selectMode && (
      <div className="card-menu-wrap">
        <button
          type="button"
          className="dots-button"
          aria-label={`${folder.name}のメニュー`}
          aria-haspopup="menu"
          aria-expanded={openMenuId === menuId}
          onClick={() =>
            setOpenMenuId(openMenuId === menuId ? null : menuId)
          }
        >
          <IconDotsVertical size={20} />
        </button>
        {openMenuId === menuId && (
          <>
            <div
              className="menu-backdrop"
              onClick={() => setOpenMenuId(null)}
            />
            <div className="card-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenuId(null);
                  handleRenameFolder(folder);
                }}
              >
                <IconEdit size={18} /> 名前を変更
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenuId(null);
                  handleUnassignFolder(folder);
                }}
              >
                <IconFolder size={18} /> フォルダを解除
              </button>
              <button
                type="button"
                role="menuitem"
                className="danger"
                onClick={() => {
                  setOpenMenuId(null);
                  handleDeleteFolder(folder);
                }}
              >
                <IconTrash size={18} /> 削除
              </button>
            </div>
          </>
        )}
      </div>
      )}
    </li>
  );
  };

  const renderEntryCard = (entry: PlotEntry, idx: number) => {
  const dragging = listDrag?.from === idx;
  const over = listDrag?.over === idx && listDrag.from !== idx;
  return (
  <li
    key={entry.id}
    data-list-index={idx}
    className={[
      'entry-card',
      entry.id === selectedId ? 'selected' : '',
      selectMode && checked.has(entry.id) ? 'checked' : '',
      dragging ? 'dragging' : '',
      over ? 'drag-over' : '',
    ]
      .filter(Boolean)
      .join(' ')}
    style={
      dragging
        ? { transform: `translateY(${listDrag.dy}px)` }
        : undefined
    }
  >
    <div className="entry-main">
      {!selectMode && (
        <span
          className="drag-handle"
          role="button"
          aria-label="ドラッグして並び替え"
          title="ドラッグして並び替え"
          {...(searching
            ? {}
            : listDragHandlers(idx, visibleItems))}
        >
          <IconDragDots size={19} />
        </span>
      )}
      <button
        type="button"
        className="entry-open"
        onClick={() => {
          if (selectMode) toggleChecked(entry.id);
          else setSelectedId(entry.id);
        }}
      >
        {isCharacterFile(entry) ? (
          <span className="character-file-main">
            <span className="character-file-icon" aria-hidden="true">
              <IconPerson size={22} />
            </span>
            <span className="entry-texts">
              <span className="entry-title">{entry.title}</span>
              <span className="entry-preview">
                {cardPreviewLine(entry)}
                {searching && entry.folderId
                  ? ` / ${folders.find((f) => f.id === entry.folderId)?.name ?? ''}`
                  : ''}
              </span>
            </span>
          </span>
        ) : (
          <>
            <span className="entry-title">{entry.title}</span>
            <span className="entry-preview">
              {cardPreviewLine(entry)}
              {searching && entry.folderId
                ? ` / ${folders.find((f) => f.id === entry.folderId)?.name ?? ''}`
                : ''}
            </span>
          </>
        )}
      </button>
      {!selectMode && (
        <div className="card-menu-wrap">
          <button
            type="button"
            className="dots-button"
            aria-label={`${entry.title}のメニュー`}
            aria-haspopup="menu"
            aria-expanded={openMenuId === entry.id}
            onClick={() =>
              setOpenMenuId(
                openMenuId === entry.id ? null : entry.id,
              )
            }
          >
            <IconDotsVertical size={20} />
          </button>
          {openMenuId === entry.id && (
            <>
              <div
                className="menu-backdrop"
                onClick={() => setOpenMenuId(null)}
              />
              <div className="card-menu" role="menu">
                {isCharacterFile(entry) && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuId(null);
                      setCopyToPlotTarget(entry);
                    }}
                  >
                    <IconDoc size={18} /> プロットに複製
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpenMenuId(null);
                    requestRenameEntry(entry);
                  }}
                >
                  <IconEdit size={18} /> 名前を変更
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpenMenuId(null);
                    requestDuplicate(entry);
                  }}
                >
                  <IconCopy size={18} /> 複製
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpenMenuId(null);
                    setMoveTarget({
                      ids: [entry.id],
                      fromFolderId: entry.folderId,
                      selectedFolderId: null,
                    });
                  }}
                >
                  <IconFolder size={18} /> 移動
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpenMenuId(null);
                    setExportTarget(entry);
                  }}
                >
                  <IconDownload size={18} /> エクスポート
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="danger"
                  onClick={() => {
                    setOpenMenuId(null);
                    requestDeleteEntry(entry);
                  }}
                >
                  <IconTrash size={18} /> 削除
                </button>
              </div>
            </>
          )}
        </div>
      )}
      {selectMode && (
        <input
          type="checkbox"
          className="entry-check"
          checked={checked.has(entry.id)}
          aria-label={`${entry.title}を選択`}
          onChange={() => toggleChecked(entry.id)}
        />
      )}
    </div>
  </li>
  );
  };

  const categoryLabel =
    CATEGORIES.find((c) => c.key === category)?.fullTitle ?? category;

  return (
    <div className="app">
      {fileInputs}
      <nav className={selectedEntry ? 'tab-nav editor-open' : 'tab-nav'} aria-label="カテゴリ">
        {CATEGORIES.map((c) => (
          <button
            key={c.key}
            type="button"
            className={category === c.key ? 'tab active' : 'tab'}
            style={{ '--cat': CATEGORY_META[c.key].color } as React.CSSProperties}
            aria-current={category === c.key ? 'page' : undefined}
            onClick={() => switchCategory(c.key)}
          >
            <span className="tab-icon">{CATEGORY_META[c.key].icon()}</span>
            <span className="tab-label">{CATEGORY_META[c.key].navLabel}</span>
          </button>
        ))}
      </nav>

      <div className={selectedEntry ? 'main-layout has-editor' : 'main-layout'}>
        <section
          className="list-pane"
          aria-label={`${categoryLabel}一覧`}
          style={{ '--cat': CATEGORY_META[category].color } as React.CSSProperties}
        >
          <header className="list-header">
            {selectMode ? (
              <>
                {openFolder && (
                  <button
                    type="button"
                    className="header-action top-return-button"
                    aria-label="トップへ戻る"
                    onClick={() => setOpenFolderId('')}
                  >
                    <IconBack size={20} />
                    トップへ
                  </button>
                )}
                <h1 className="select-title">
                  <IconCheckSquare size={22} /> まとめて選択
                </h1>
                <button
                  type="button"
                  className="select-all-button"
                  onClick={() =>
                    setChecked(
                      checked.size === visibleEntries.length &&
                        visibleEntries.length > 0
                        ? new Set()
                        : new Set(visibleEntries.map((e) => e.id)),
                    )
                  }
                >
                  全選択
                </button>
              </>
            ) : (
              <>
                {openFolder ? (
                  <h1 className="folder-title">
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="戻る"
                      onClick={() => {
                        if (fabOpen) setFabOpen(false);
                        else setOpenFolderId('');
                      }}
                    >
                      ←
                    </button>
                    <span className="folder-name">{openFolder.name}</span>
                  </h1>
                ) : (
                  <h1 className={category === 'INTRO' ? 'long-title' : undefined}>
                    {categoryLabel}
                  </h1>
                )}
                <div className="header-actions">
                  <button
                    type="button"
                    className={panel === 'sort' ? 'header-action active' : 'header-action'}
                    onClick={() => setPanel(panel === 'sort' ? null : 'sort')}
                  >
                    <span
                      className={
                        sort.field === 'name'
                          ? 'sort-icon-name'
                          : sort.field === 'date'
                            ? 'sort-icon-date'
                            : ''
                      }
                      style={
                        sort.field !== 'manual' && sort.ascending
                          ? { transform: 'rotate(180deg)', display: 'inline-flex' }
                          : { display: 'inline-flex' }
                      }
                    >
                      <IconSortDown size={20} />
                    </span>
                    並び替え
                  </button>
                  <button
                    type="button"
                    className="header-action"
                    onClick={() => {
                      setSelectMode(true);
                      setChecked(new Set());
                      setFabOpen(false);
                    }}
                  >
                    <IconCheckSquare size={20} />
                    まとめて選択
                  </button>
                  <button
                    type="button"
                    className={panel === 'search' ? 'header-action active' : 'header-action'}
                    onClick={() => setPanel(panel === 'search' ? null : 'search')}
                  >
                    <IconSearch size={20} />
                    検索
                  </button>
                  <button
                    type="button"
                    className="header-action"
                    onClick={() => setSettingsOpen(true)}
                  >
                    <IconGear size={20} />
                    設定
                  </button>
                </div>
              </>
            )}
          </header>

          {category === 'INTRO' && !openFolder && !selectMode && (
            <p className="intro-tab-note">
              ユーザーがイントロなしで始める時のメモです。
              <br />
              プロットのイントロは「プロット」内に作成ページがあります。
            </p>
          )}

          {panel === 'sort' && (
            <div className="expand-panel sort-panel">
              <div className="panel-head">
                <span>並び替え</span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="並び替えを閉じる"
                  onClick={() => setPanel(null)}
                >
                  <IconClose size={20} />
                </button>
              </div>
              <div className="sort-options">
                {(
                  [
                    ['name', 'Az'],
                    ['date', ''],
                  ] as ['name' | 'date', string][]
                ).map(([field, glyph]) => (
                  <button
                    key={field}
                    type="button"
                    className={
                      sort.field === field
                        ? `sort-option active ${sort.ascending ? 'ascending' : 'descending'}`
                        : 'sort-option'
                    }
                    onClick={() => handleSortSelect(field)}
                  >
                    <span className="sort-circle">
                      {field === 'name' ? glyph : <IconCalendar size={27} />}
                    </span>
                    <span className="sort-underline" aria-hidden="true" />
                    <span className="sort-label">{sortLabel(field)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {panel === 'search' && (
            <div className="expand-panel search-panel">
              <IconSearch size={20} className="search-icon" />
              <input
                type="search"
                value={searchQuery}
                placeholder="タイトル・本文・キャラ名で検索"
                autoFocus
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <button
                type="button"
                className="icon-button"
                aria-label="検索を閉じる"
                onClick={() => {
                  if (searchQuery) setSearchQuery('');
                  else setPanel(null);
                }}
              >
                <IconClose size={19} />
              </button>
            </div>
          )}

          <div className="list-scroll" ref={listScrollRef}>
            {visibleItems.length === 0 ? (
              searching ? (
                <div className="empty-state">
                  <span className="empty-badge">
                    <IconSearch size={42} />
                  </span>
                  <p className="empty-title">該当する項目が見つかりません</p>
                  <p className="empty-hint">別のキーワードをお試しください</p>
                </div>
              ) : openFolder ? (
                <div className="empty-state">
                  <span className="empty-badge">
                    <IconFolder size={42} />
                  </span>
                  <p className="empty-title">このフォルダは空です</p>
                  <p className="empty-hint">
                    右下の「+」から項目を追加できます
                  </p>
                </div>
              ) : (
                <div className="empty-state">
                  <span className="empty-badge">
                    {CATEGORY_META[category].icon(42)}
                  </span>
                  <p className="empty-title">
                    {
                      {
                        PLOT: 'まだプロットがありません',
                        LOREBOOK: '設定集はまだ登録されていません',
                        PROFILE: 'トークプロフィールはまだ登録されていません',
                        INTRO: 'イントロはまだ登録されていません',
                      }[category]
                    }
                  </p>
                  <p className="empty-hint">
                    {category === 'PLOT'
                      ? '右下の「＋」から新しいプロットを作成しましょう'
                      : '右下の「+」ボタンから追加できます'}
                  </p>
                </div>
              )
            ) : (
              <ul className="entry-list">
                {visibleItems.map((item, idx) => (
                  <Fragment
                    key={
                      item.kind === 'folder'
                        ? `folder:${item.folder.id}`
                        : item.entry.id
                    }
                  >
                    {item.kind === 'folder'
                      ? renderFolderCard(item.folder, idx)
                      : renderEntryCard(item.entry, idx)}
                  </Fragment>
                ))}
              </ul>
            )}
          </div>

          {selectMode ? (
            <div className="select-bottom-bar">
              <button
                type="button"
                className="batch-move"
                disabled={checked.size === 0}
                onClick={() =>
                  setMoveTarget({
                    ids: [...checked],
                    fromFolderId: openFolderId,
                    selectedFolderId: null,
                  })
                }
              >
                まとめて移動
              </button>
              <button
                type="button"
                className="batch-delete"
                disabled={checked.size === 0}
                onClick={() =>
                  setConfirm({
                    title: 'まとめて削除',
                    message: `選択した${checked.size}件を削除しますか？ この操作は取り消せません。`,
                    confirmLabel: '削除',
                    onConfirm: () => {
                      [...checked].forEach((id) => suppressFlushIds.add(id));
                      void deleteEntries([...checked])
                        .then(() => {
                          if (selectedId && checked.has(selectedId)) {
                            setSelectedId(null);
                          }
                          setChecked(new Set());
                          setSelectMode(false);
                          showToast('削除しました');
                        })
                        .catch(() => showToast('削除に失敗しました'));
                    },
                  })
                }
              >
                まとめて削除
              </button>
              <button
                type="button"
                className="batch-cancel"
                onClick={() => {
                  setSelectMode(false);
                  setChecked(new Set());
                }}
              >
                キャンセル
              </button>
            </div>
          ) : (
            <>
              {fabOpen && (
                <div
                  className="fab-backdrop"
                  onClick={() => setFabOpen(false)}
                  aria-hidden="true"
                />
              )}
              <div className="fab-stack">
                {fabOpen && (
                  <>
                    <button
                      type="button"
                      className="fab-action"
                      onClick={() => {
                        setFabOpen(false);
                        importInputRef.current?.click();
                      }}
                    >
                      <IconDownload size={18} /> インポート
                    </button>
                    <button
                      type="button"
                      className="fab-action"
                      onClick={() => {
                        setFabOpen(false);
                        handleCreateFolder();
                      }}
                    >
                      <IconFolder size={18} /> フォルダを作成
                    </button>
                    {category === 'PLOT' && (
                      <button
                        type="button"
                        className="fab-action"
                        onClick={() => {
                          setFabOpen(false);
                          void handleCreateCharacterFile();
                        }}
                      >
                        <IconPerson size={18} /> キャラを追加
                      </button>
                    )}
                    <button
                      type="button"
                      className="fab-action fab-action-primary"
                      onClick={() => {
                        setFabOpen(false);
                        openCreateDialog();
                      }}
                    >
                      <IconPlus size={18} /> 新規作成
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="fab"
                  aria-label={fabOpen ? '閉じる' : '新規作成メニュー'}
                  aria-expanded={fabOpen}
                  onClick={() => setFabOpen(!fabOpen)}
                >
                  <IconPlus size={27} className={fabOpen ? 'fab-icon-open' : ''} />
                </button>
              </div>
            </>
          )}
        </section>

        <section className="editor-pane" aria-label="編集">
          {selectedEntry ? (
            <Editor
              key={selectedEntry.id}
              entry={selectedEntry}
              limits={selectedLimits}
              onSave={saveEntry}
              onBack={() => setSelectedId(null)}
              onOpenEntryLimits={() =>
                setLimitsDialog({ kind: 'entry', entryId: selectedEntry.id })
              }
              onRequestDelete={requestDeleteEntry}
              onToast={showToast}
            />
          ) : (
            <div className="editor-placeholder">
              <p>左の一覧からエントリーを選ぶか、新規作成してください。</p>
              <p className="hint">
                {isCloud
                  ? 'ログイン中：データは自動で同期されます。'
                  : 'ゲストモード：データはこの端末にのみ保存されます。'}
              </p>
            </div>
          )}
        </section>
      </div>
      {dialogs}
    </div>
  );
}
