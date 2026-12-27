import { useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { Download, Lock, LogOut, Trash2 } from 'lucide-react';
import { getFirebaseClients, getFirebaseEnvStatus } from '../lib/firebase';
import {
  createPrivateNote,
  fetchAllPrivateNotes,
  removePrivateNote,
  subscribePrivateNotes,
} from '../services/privateNotesService';
import type { PrivateTrackNote, TrackType } from '../types/market';

export function PrivateNotesView() {
  const envStatus = getFirebaseEnvStatus();
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  const [notes, setNotes] = useState<PrivateTrackNote[]>([]);
  const [notesError, setNotesError] = useState<string | null>(null);

  const [track, setTrack] = useState<TrackType>('long_term');
  const [symbol, setSymbol] = useState('');
  const [memo, setMemo] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<{ count: number; filename: string } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    const clients = getFirebaseClients();
    if (!clients) {
      setAuthReady(true);
      return;
    }
    const unsub = onAuthStateChanged(clients.auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    setExportStatus(null);
    setExportError(null);
    if (!user) {
      setNotes([]);
      setNotesError(null);
      return;
    }
    const unsub = subscribePrivateNotes(
      user.uid,
      (items) => {
        setNotes(items);
        setNotesError(null);
      },
      (msg) => setNotesError(msg),
    );
    return () => unsub();
  }, [user]);

  const handleGoogleLogin = async () => {
    const clients = getFirebaseClients();
    if (!clients) return;
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithPopup(clients.auth, clients.googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google 登入失敗');
    } finally {
      setSigningIn(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const clients = getFirebaseClients();
    if (!clients) return;
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithEmailAndPassword(clients.auth, email.trim(), password);
      setPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Email 登入失敗');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    const clients = getFirebaseClients();
    if (!clients) return;
    await signOut(clients.auth);
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setFormError(null);
    setSaving(true);
    try {
      await createPrivateNote(user.uid, { track, symbol, memo });
      setSymbol('');
      setMemo('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '儲存私密筆記失敗');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!user) return;
    try {
      await removePrivateNote(user.uid, noteId);
    } catch (err) {
      setNotesError(err instanceof Error ? err.message : '刪除筆記失敗');
    }
  };

  const handleExportBackup = async () => {
    if (!user || exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const allNotes = await fetchAllPrivateNotes(user.uid);
      const now = new Date();
      const yyyy = now.getFullYear();
      const mm = String(now.getMonth() + 1).padStart(2, '0');
      const dd = String(now.getDate()).padStart(2, '0');
      const filename = `usstock-backup-${yyyy}-${mm}-${dd}.json`;

      const sanitizedNotes = allNotes.map((n) => ({
        id: n.id,
        track: n.track,
        symbol: n.symbol,
        holdingRule: n.holdingRule,
        memo: n.memo,
        createdAt: n.createdAt,
        updatedAt: n.updatedAt,
      }));

      const backupPayload = {
        schemaVersion: '1.0.0',
        collection: 'usstock_private',
        exportedAt: now.toISOString(),
        count: sanitizedNotes.length,
        notes: sanitizedNotes,
      };

      const blob = new Blob([JSON.stringify(backupPayload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      setExportStatus({ count: sanitizedNotes.length, filename });
    } catch (err) {
      setExportStatus(null);
      setExportError(err instanceof Error ? err.message : '匯出備份失敗');
    } finally {
      setExporting(false);
    }
  };

  const longNotes = notes.filter((n) => n.track === 'long_term');
  const shortNotes = notes.filter((n) => n.track === 'short_term');

  return (
    <div className="space-y-8">
      <section className="border border-slate-200 bg-white p-6 space-y-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Firebase 私密集合（usstock_private/{'{uid}'}/notes）· 沿用既有台股專案 Firebase</span>
        </div>
        <h1 className="text-xl font-semibold text-slate-900">雙軌私密追蹤筆記</h1>
        <p className="text-sm text-slate-700">
          僅限本人登入後讀寫，嚴格區分「長線軌（≥15 日）」與「短線軌（1–5 日）」研究紀錄。本系統不碰錢、不下單、不公開任何私密資料。
        </p>
      </section>

      {!envStatus.isConfigured ? (
        <section className="border border-slate-200 bg-slate-50/70 p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900">
              尚未連線既有 Firebase 專案（待填入環境變數）
            </h2>
            <p className="text-sm text-slate-600">
              依隱私與安全守則，程式碼未寫入任何 Firebase 金鑰。請於本機 `.env.local` 或 GitHub Actions Secrets 填入以下既有台股專案設定值後重新建置：
            </p>
          </div>

          <div className="border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500 mb-2">尚缺的環境變數名稱：</div>
            <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 font-mono-tabular text-xs text-slate-800">
              {envStatus.missingKeys.map((k) => (
                <li key={k}>{k}</li>
              ))}
            </ul>
            <div className="mt-3 pt-3 border-t border-slate-100 text-xs text-slate-500">
              選填：若既有專案使用自訂命名 Firestore 資料庫，請額外設定 <span className="font-mono-tabular text-slate-800">VITE_FIREBASE_DATABASE_ID</span>。並記得將 repo 內的 <span className="font-mono-tabular text-slate-800">firestore.rules</span> 私密規則段合併至既有專案。
            </div>
          </div>
        </section>
      ) : !authReady ? (
        <section className="border border-slate-200 bg-white p-8 text-sm text-slate-600">
          正在檢查 Firebase 登入狀態...
        </section>
      ) : !user ? (
        <section className="border border-slate-200 bg-white p-6 max-w-lg space-y-5">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900">登入以存取私密集合</h2>
            <p className="text-xs text-slate-600">
              私密筆記受 Firestore Security Rules 保護，未登入狀態一律拒絕讀取與寫入。
            </p>
          </div>

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={signingIn}
            className="w-full bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
          >
            {signingIn ? '登入中...' : '使用 Google 帳號登入'}
          </button>

          <div className="border-t border-slate-200 pt-4">
            <form onSubmit={handleEmailLogin} className="space-y-3">
              <div className="text-xs font-medium text-slate-600">或使用 Email / 密碼登入</div>
              <div>
                <label htmlFor="fb-email" className="block text-xs text-slate-600 mb-1">
                  Email
                </label>
                <input
                  id="fb-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="fb-password" className="block text-xs text-slate-600 mb-1">
                  密碼
                </label>
                <input
                  id="fb-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={signingIn}
                className="border border-slate-900 bg-white px-4 py-2 text-xs font-medium text-slate-900 hover:bg-slate-100 disabled:opacity-50"
              >
                Email 登入
              </button>
            </form>
          </div>

          {authError && <div className="text-xs text-rose-700">{authError}</div>}
        </section>
      ) : (
        <div className="space-y-8">
          {/* Authenticated User Bar */}
          <section className="space-y-2 border border-slate-200 bg-slate-50/70 px-5 py-3 text-xs text-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                已登入私密空間 · 帳號：<span className="font-mono-tabular font-medium text-slate-900">{user.email ?? user.uid}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleExportBackup()}
                  disabled={exporting}
                  className="inline-flex items-center gap-1.5 border border-slate-900 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  {exporting ? '匯出中...' : '匯出備份'}
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  登出
                </button>
              </div>
            </div>
            {exportStatus && (
              <div className="border-t border-slate-200 pt-2 font-mono-tabular text-xs text-emerald-800">
                已匯出 {exportStatus.count} 筆私密筆記（{exportStatus.filename}）
              </div>
            )}
            {exportError && (
              <div className="border-t border-slate-200 pt-2 text-xs text-rose-700">
                匯出備份失敗：{exportError}
              </div>
            )}
          </section>

          {/* Add Private Note Form */}
          <section className="border border-slate-200 bg-white p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">新增私密研究筆記</h2>
            <form onSubmit={handleAddNote} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <div className="text-xs font-medium text-slate-600 mb-1.5">策略軌道（嚴格分離）</div>
                  <div className="flex gap-1 bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setTrack('long_term')}
                      className={`flex-1 px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                        track === 'long_term'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      長線軌（≥ 15 日）
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrack('short_term')}
                      className={`flex-1 px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                        track === 'short_term'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      短線軌（1–5 日）
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="note-symbol" className="block text-xs font-medium text-slate-600 mb-1.5">
                    美股代碼
                  </label>
                  <input
                    id="note-symbol"
                    type="text"
                    required
                    maxLength={16}
                    placeholder="例如：MSFT"
                    value={symbol}
                    onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                    className="w-full border border-slate-300 px-3 py-2 font-mono-tabular text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="note-memo" className="block text-xs font-medium text-slate-600 mb-1.5">
                  觀察理由與紀律條件（純研究紀錄，非交易下單）
                </label>
                <textarea
                  id="note-memo"
                  required
                  rows={3}
                  maxLength={2000}
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="記錄基本面依據、47 日線觀察位階，或短線資金流訊號與停看條件..."
                  className="w-full border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              {formError && <div className="text-xs text-rose-700">{formError}</div>}

              <button
                type="submit"
                disabled={saving}
                className="bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {saving ? '寫入私密集合中...' : '儲存至私密集合'}
              </button>
            </form>
          </section>

          {notesError && (
            <div className="border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
              {notesError}
            </div>
          )}

          {/* Strictly Separated Private Notes Lists */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Long-term private notes */}
            <section className="border border-slate-200 bg-white p-6 space-y-4">
              <div className="border-b border-slate-100 pb-2">
                <div className="text-xs font-semibold text-sky-900">長線軌私密筆記 · 持有 ≥ 15 日</div>
                <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                  基本面 × 47 日線左側觀察（{longNotes.length}）
                </h3>
              </div>

              {longNotes.length === 0 ? (
                <p className="text-xs text-slate-500">尚無長線軌私密筆記。</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {longNotes.map((n) => (
                    <li key={n.id} className="py-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono-tabular font-semibold text-slate-900">{n.symbol}</span>
                          <span aria-hidden="true" className="text-slate-400">·</span>
                          <span className="text-slate-500">{n.holdingRule}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteNote(n.id)}
                          aria-label={`刪除 ${n.symbol} 筆記`}
                          className="text-slate-400 hover:text-rose-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="text-sm text-slate-700 whitespace-pre-wrap">{n.memo}</p>
                      <div className="font-mono-tabular text-[11px] text-slate-400">
                        更新：{n.updatedAt ? n.updatedAt.slice(0, 10) : '無數據'}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Short-term private notes */}
            <section className="border border-slate-200 bg-white p-6 space-y-4">
              <div className="border-b border-slate-100 pb-2">
                <div className="text-xs font-semibold text-amber-800">短線軌私密筆記 · 持有 1–5 日</div>
                <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                  資金流訊號觀察（{shortNotes.length}）
                </h3>
              </div>

              {shortNotes.length === 0 ? (
                <p className="text-xs text-slate-500">尚無短線軌私密筆記。</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {shortNotes.map((n) => (
                    <li key={n.id} className="py-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono-tabular font-semibold text-slate-900">{n.symbol}</span>
                          <span aria-hidden="true" className="text-slate-400">·</span>
                          <span className="text-slate-500">{n.holdingRule}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteNote(n.id)}
                          aria-label={`刪除 ${n.symbol} 筆記`}
                          className="text-slate-400 hover:text-rose-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="text-sm text-slate-700 whitespace-pre-wrap">{n.memo}</p>
                      <div className="font-mono-tabular text-[11px] text-slate-400">
                        更新：{n.updatedAt ? n.updatedAt.slice(0, 10) : '無數據'}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
