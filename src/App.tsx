/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Menu, RefreshCw, Upload, X } from 'lucide-react';
import { DeploymentGuideView } from './components/DeploymentGuideView';
import { LongTrackView } from './components/LongTrackView';
import { MacroSourcesView } from './components/MacroSourcesView';
import { OverviewView } from './components/OverviewView';
import { PrivateNotesView } from './components/PrivateNotesView';
import { ShortTrackView } from './components/ShortTrackView';
import type { MarketDataPayload, OptionsHistoryFile } from './types/market';
import { fmtDate } from './utils/format';
import { isValidOptionsHistoryFile, resolveOptionsSummary } from './utils/optionsMetrics';

type NavKey = 'overview' | 'long' | 'short' | 'macro' | 'private' | 'deploy';

const NAV_ITEMS: { key: NavKey; label: string; sub: string }[] = [
  { key: 'overview', label: '雙軌總覽', sub: '策略分離摘要' },
  { key: 'long', label: '長線軌 · 47日線左側', sub: '基本面 · 持有 ≥ 15 日' },
  { key: 'short', label: '短線軌 · 資金流訊號', sub: '量能資金 · 持有 1–5 日' },
  { key: 'macro', label: '總經與數據來源', sub: 'FRED · SEC · Yahoo 選擇權' },
  { key: 'private', label: '私密筆記集合', sub: 'Firebase 私有空間' },
  { key: 'deploy', label: '上架與排程清單', sub: 'Pages · 06:00 Actions' },
];

const FALLBACK_EMPTY_PAYLOAD: MarketDataPayload = {
  schemaVersion: '1.0.0',
  generatedAtUtc: null,
  generatedAtTaipei: null,
  pipelineStatus: 'no_data',
  pipelineNote: '無法讀取 data/latest.json，依守則顯示無數據且不編造任何數字。',
  sources: {
    fred: {
      name: 'FRED (Federal Reserve Bank of St. Louis)',
      status: 'no_data',
      updatedAt: null,
      reason: '無法讀取 data/latest.json',
      url: 'https://fred.stlouisfed.org/',
    },
    yfinance: {
      name: 'yfinance (Yahoo Finance)',
      status: 'no_data',
      updatedAt: null,
      reason: '無法讀取 data/latest.json',
      url: 'https://finance.yahoo.com/',
    },
    secEdgar: {
      name: 'SEC EDGAR',
      status: 'no_data',
      updatedAt: null,
      reason: '無法讀取 data/latest.json',
      url: 'https://www.sec.gov/edgar/',
    },
    occPcr: {
      name: 'OCC (Options Clearing Corporation)',
      status: 'no_data',
      updatedAt: null,
      reason: '無法讀取 data/latest.json',
      url: 'https://www.theocc.com/market-data/market-data-reports/volume-and-open-interest/daily-volume-statistics',
    },
  },
  macro: [],
  occPcr: {
    status: 'no_data',
    reason: '無法讀取 data/latest.json',
    source: 'OCC (Options Clearing Corporation)',
    tradeDate: null,
    updatedAt: null,
    equityPutCallRatio: null,
    indexPutCallRatio: null,
    totalPutCallRatio: null,
    totalCallsVolume: null,
    totalPutsVolume: null,
  },
  longTrack: {
    trackId: 'long_term',
    trackName: '長線軌：基本面篩選 × 47 日線左側布局',
    holdingPeriod: '持有 ≥ 15 日',
    signalDefinition: '基本面條件結合 47 日均線左側回測區間。',
    updatedAt: null,
    status: 'no_data',
    reason: '無法讀取 data/latest.json',
    items: [],
  },
  shortTrack: {
    trackId: 'short_term',
    trackName: '短線軌：資金流訊號',
    holdingPeriod: '持有 1–5 日',
    signalDefinition: '透過相對量比、CMF 與 OBV 偵測短期資金動能。',
    updatedAt: null,
    status: 'no_data',
    reason: '無法讀取 data/latest.json',
    items: [],
  },
};

function isValidMarketPayload(obj: unknown): obj is MarketDataPayload {
  if (!obj || typeof obj !== 'object') return false;
  const candidate = obj as Record<string, unknown>;
  return (
    typeof candidate.schemaVersion === 'string' &&
    typeof candidate.sources === 'object' &&
    typeof candidate.longTrack === 'object' &&
    typeof candidate.shortTrack === 'object' &&
    Array.isArray(candidate.macro)
  );
}

export default function App() {
  const [activeNav, setActiveNav] = useState<NavKey>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [data, setData] = useState<MarketDataPayload | null>(null);
  const [optionsHistory, setOptionsHistory] = useState<OptionsHistoryFile | null>(null);
  const [optionsHistoryError, setOptionsHistoryError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadNotice, setLoadNotice] = useState<string | null>(null);
  const [dataOrigin, setDataOrigin] = useState<'remote' | 'local_file'>('remote');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadRemoteData = useCallback(async () => {
    setLoading(true);
    setLoadNotice(null);
    setOptionsHistoryError(null);
    const baseUrl = import.meta.env.BASE_URL.endsWith('/')
      ? import.meta.env.BASE_URL
      : `${import.meta.env.BASE_URL}/`;
    const cacheBust = Date.now();

    const historyPromise = fetch(`${baseUrl}data/options-history.json?t=${cacheBust}`, {
      cache: 'no-store',
    })
      .then(async (resp) => {
        if (resp.status === 404) {
          return { history: null as OptionsHistoryFile | null, error: null as string | null };
        }
        if (!resp.ok) {
          return {
            history: null as OptionsHistoryFile | null,
            error: `讀取 data/options-history.json 失敗（HTTP ${resp.status}）`,
          };
        }
        const parsed: unknown = await resp.json();
        if (!isValidOptionsHistoryFile(parsed)) {
          return {
            history: null as OptionsHistoryFile | null,
            error: 'data/options-history.json 結構不符預期，已改以無歷史狀態顯示',
          };
        }
        return { history: parsed, error: null as string | null };
      })
      .catch(() => ({
        history: null as OptionsHistoryFile | null,
        error: null as string | null,
      }));

    try {
      const [resp, historyRes] = await Promise.all([
        fetch(`${baseUrl}data/latest.json?t=${cacheBust}`, {
          cache: 'no-store',
        }),
        historyPromise,
      ]);
      setOptionsHistory(historyRes.history);
      setOptionsHistoryError(historyRes.error);

      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const parsed: unknown = await resp.json();
      if (!isValidMarketPayload(parsed)) {
        throw new Error('JSON 結構不符合 usstock-tracker 規格');
      }
      setData(parsed);
      setDataOrigin('remote');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '未知錯誤';
      setData({
        ...FALLBACK_EMPTY_PAYLOAD,
        pipelineNote: `無法載入靜態數據檔 data/latest.json（${msg}）。依守則顯示無數據，不編造任何數字。`,
      });
      setLoadNotice(`載入 data/latest.json 失敗：${msg}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRemoteData();
  }, [loadRemoteData]);

  const handleLocalFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoadNotice(null);
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      if (!isValidMarketPayload(parsed)) {
        throw new Error('所選 JSON 檔案缺少必要欄位（請使用 scripts/fetch_usstock_data.py 產出之 latest.json）');
      }
      setData(parsed);
      setDataOrigin('local_file');
      setLoadNotice(`已載入本機檔案：${file.name}（僅於瀏覽器記憶體預覽，不上傳伺服器）`);
    } catch (err) {
      setLoadNotice(err instanceof Error ? `本機檔案讀取失敗：${err.message}` : '本機檔案格式錯誤');
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const currentNavItem = NAV_ITEMS.find((n) => n.key === activeNav) ?? NAV_ITEMS[0];
  const resolvedData = data ?? FALLBACK_EMPTY_PAYLOAD;
  const resolvedOptionsSummary = resolveOptionsSummary(
    resolvedData,
    optionsHistory,
    optionsHistoryError,
  );

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col border-r border-slate-200 bg-slate-50/60">
        <div className="flex h-14 items-center border-b border-slate-200 px-6">
          <button
            type="button"
            onClick={() => setActiveNav('overview')}
            className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            usstock-tracker
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-4" aria-label="主導航">
          {NAV_ITEMS.map((item) => {
            const active = activeNav === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveNav(item.key)}
                className={`w-full text-left px-3 py-2.5 transition-colors ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-200/70 hover:text-slate-950'
                }`}
              >
                <div className="text-sm font-medium whitespace-nowrap truncate">{item.label}</div>
                <div className={`text-[11px] whitespace-nowrap truncate ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                  {item.sub}
                </div>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 text-[11px] leading-relaxed text-slate-500 space-y-1">
          <div>每日排程：台灣時間 06:00</div>
          <div className="font-mono-tabular">最新數據：{fmtDate(resolvedData.generatedAtTaipei)}</div>
          <div>純研究追蹤 · 不碰錢 · 不下單</div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 flex w-72 max-w-[85vw] flex-col bg-white border-r border-slate-200">
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-5">
              <span className="font-display text-base font-bold tracking-tight text-slate-900">
                usstock-tracker
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="關閉導航選單"
                className="p-1.5 text-slate-600 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-4" aria-label="行動版導航">
              {NAV_ITEMS.map((item) => {
                const active = activeNav === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setActiveNav(item.key);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2.5 transition-colors ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                    }`}
                  >
                    <div className="text-sm font-medium">{item.label}</div>
                    <div className={`text-xs ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                      {item.sub}
                    </div>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract: Breadcrumb on left, at most 2 concise actions on right */}
        <header className="flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="開啟導航選單"
              className="inline-flex h-9 w-9 items-center justify-center text-slate-700 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden sm:inline text-slate-400 whitespace-nowrap">usstock-tracker</span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">/</span>
              <span className="font-medium text-slate-900 truncate">{currentNavItem.label}</span>
              {dataOrigin === 'local_file' && (
                <>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className="text-xs text-amber-800 whitespace-nowrap">本機預覽檔</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleLocalFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              載入本地 JSON
            </button>
            <button
              type="button"
              onClick={() => void loadRemoteData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              重新讀取數據
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 lg:px-8 lg:py-8">
          {loadNotice && (
            <div className="mb-6 border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
              {loadNotice}
            </div>
          )}

          {loading && !data ? (
            <div className="space-y-4">
              <div className="h-24 w-full bg-slate-100" />
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="h-56 bg-slate-100" />
                <div className="h-56 bg-slate-100" />
              </div>
            </div>
          ) : (
            <>
              {activeNav === 'overview' && (
                <OverviewView
                  data={resolvedData}
                  optionsSummary={resolvedOptionsSummary}
                  onNavigate={setActiveNav}
                />
              )}
              {activeNav === 'long' && <LongTrackView track={resolvedData.longTrack} />}
              {activeNav === 'short' && (
                <ShortTrackView
                  track={resolvedData.shortTrack}
                  optionsSummary={resolvedOptionsSummary}
                />
              )}
              {activeNav === 'macro' && (
                <MacroSourcesView data={resolvedData} optionsSummary={resolvedOptionsSummary} />
              )}
              {activeNav === 'private' && <PrivateNotesView />}
              {activeNav === 'deploy' && <DeploymentGuideView />}
            </>
          )}
        </main>

        {/* Quiet Compliance Footer */}
        <footer className="border-t border-slate-200 px-4 py-4 lg:px-8 text-xs text-slate-500">
          <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-2">
            <span>usstock-tracker · 長線軌（≥15 日）與短線軌（1–5 日）分離追蹤介面</span>
            <span>無數據則顯示「無數據」並說明原因 · 不碰錢、不下單、不洩漏隱私</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
