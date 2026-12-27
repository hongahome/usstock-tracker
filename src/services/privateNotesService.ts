import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  type Unsubscribe,
} from 'firebase/firestore';
import { getFirebaseClients } from '../lib/firebase';
import type { PrivateTrackNote, TrackType } from '../types/market';

const PRIVATE_ROOT_COLLECTION = 'usstock_private';

export function subscribePrivateNotes(
  uid: string,
  onData: (notes: PrivateTrackNote[]) => void,
  onError: (message: string) => void,
): Unsubscribe {
  const clients = getFirebaseClients();
  if (!clients) {
    onError('Firebase 尚未設定環境變數，無法讀取私密集合。');
    return () => {};
  }

  const notesRef = collection(clients.db, PRIVATE_ROOT_COLLECTION, uid, 'notes');
  const q = query(notesRef, orderBy('updatedAt', 'desc'));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: PrivateTrackNote[] = snapshot.docs.map((d) => mapPrivateNoteDoc(d.id, d.data(), uid));
      onData(items);
    },
    (err) => {
      onError(`讀取私密集合失敗：${err.message}`);
    },
  );
}

function mapPrivateNoteDoc(
  id: string,
  raw: Record<string, unknown>,
  fallbackUid: string,
): PrivateTrackNote {
  return {
    id,
    uid: String(raw.uid ?? fallbackUid),
    track: raw.track === 'short_term' ? 'short_term' : 'long_term',
    symbol: String(raw.symbol ?? ''),
    holdingRule: String(raw.holdingRule ?? ''),
    memo: String(raw.memo ?? ''),
    createdAt: String(raw.createdAt ?? ''),
    updatedAt: String(raw.updatedAt ?? ''),
  };
}

export async function fetchAllPrivateNotes(uid: string): Promise<PrivateTrackNote[]> {
  const clients = getFirebaseClients();
  if (!clients) {
    throw new Error('Firebase 尚未設定環境變數，無法讀取私密集合。');
  }

  const notesRef = collection(clients.db, PRIVATE_ROOT_COLLECTION, uid, 'notes');
  const q = query(notesRef, orderBy('updatedAt', 'desc'));
  const snapshot = await getDocs(q);

  return snapshot.docs.map((d) => mapPrivateNoteDoc(d.id, d.data(), uid));
}

export async function createPrivateNote(
  uid: string,
  input: {
    track: TrackType;
    symbol: string;
    memo: string;
  },
): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) {
    throw new Error('Firebase 尚未設定環境變數。');
  }

  const normalizedSymbol = input.symbol.trim().toUpperCase();
  if (!normalizedSymbol || normalizedSymbol.length > 16) {
    throw new Error('請輸入有效的美股代碼（1–16 字元）。');
  }
  const trimmedMemo = input.memo.trim();
  if (!trimmedMemo || trimmedMemo.length > 2000) {
    throw new Error('筆記內容不可為空且須在 2000 字內。');
  }

  const nowIso = new Date().toISOString();
  const holdingRule = input.track === 'long_term' ? '長線軌：持有 ≥ 15 日' : '短線軌：持有 1–5 日';

  const notesRef = collection(clients.db, PRIVATE_ROOT_COLLECTION, uid, 'notes');
  await addDoc(notesRef, {
    uid,
    track: input.track,
    symbol: normalizedSymbol,
    holdingRule,
    memo: trimmedMemo,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
}

export async function removePrivateNote(uid: string, noteId: string): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) {
    throw new Error('Firebase 尚未設定環境變數。');
  }
  const noteDoc = doc(clients.db, PRIVATE_ROOT_COLLECTION, uid, 'notes', noteId);
  await deleteDoc(noteDoc);
}
