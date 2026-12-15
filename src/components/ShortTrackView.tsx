import { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { DEFAULT_SHORT_TRACK_TICKERS } from '../data/defaultTickers';
import type { MarketDataPayload, OptionsSummary, ShortTrackItem } from '../types/market';
import {
  fmtCompactInt,
  fmtCompactUsd,
  fmtDate,
  fmtNumber,
  fmtPercent,
  fmtPrice,
  statusLabel,
  statusTextClass,
} from '../utils/format';
import { formatIvRankDisplay, formatWallDisplay } from '../utils/optionsMetrics';

interface ShortTrackViewProps {
  track: MarketDataPayload['shortTrack'];
  optionsSummary: OptionsSummary;
}

type ShortFilter = 'all' | 'inflow_signal' | 'neutral' | 'outflow_warning' | 'no_data';
type ShortSortKey =
  | 'default'
  | 'verdict'
  | 'symbol_asc'
  | 'rvol_desc'
  | 'cmf_desc'
  | 'chg1d_desc'
  | 'chg5d_desc'
  | 'dollar_vol_desc';
type PageSizeOption = 25 | 50 | 100 | 0; // 0 = show all

const VERDICT_RANK: Record<ShortTrackItem['signalVerdict'], number> = {
  inflow_signal: 0,
  neutral: 1,
  outflow_warning: 2,
  no_data: 3,
};

function compareNullableNum(a: number | null, b: number | null, desc: boolean): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return desc ? b - a : a - b;
}

function verdictText(verdict: ShortTrackItem['signalVerdict']): { label: string; className: string } {
  switch (verdict) {
    case 'inflow_signal':
      return { label: '資金流入訊號', className: 'text-emerald-700 font-semibold' };
    case 'outflow_warning':
      return { label: '資金流出警戒', className: 'text-rose-700 font-semibold' };
    case 'neutral':
      return { label: '中性觀望', className: 'text-slate-600' };
    default:
      return { label: '無數據', className: 'text-rose-700 font-medium' };
  }
}

function obvLabel(trend: ShortTrackItem['obvTrend5d']): string {
  if (trend === 'rising') return '5日淨流入';
  if (trend === 'falling') return '5日淨流出';
  if (trend === 'flat') return '持平';
  return '無數據';
}

export function ShortTrackView({ track, optionsSummary }: ShortTrackViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ShortFilter>('all');
  const [sortBy, setSortBy] = useState<ShortSortKey>('verdict');
  const [pageSize, setPageSize] = useState<PageSizeOption>(25);
  const [page, setPage] = useState(1);
  const [expandedSymbol, setExpandedSymbol] = useState<string | null>(null);

  const counts = useMemo(() => {
    let inflow = 0;
    let neutral = 0;
    let outflow = 0;
    let noData = 0;
    for (const item of track.items) {
      if (item.signalVerdict === 'inflow_signal') inflow += 1;
      else if (item.signalVerdict === 'neutral') neutral += 1;
      else if (item.signalVerdict === 'outflow_warning') outflow += 1;
      else noData += 1;
    }
    return {
      all: track.items.length,
      inflow_signal: inflow,
      neutral,
      outflow_warning: outflow,
      no_data: noData,
    };
  }, [track.items]);

  const filteredAndSortedItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = track.items.filter((item) => {
      if (filter !== 'all' && item.signalVerdict !== filter) return false;
      if (!q) return true;
      return (
        item.symbol.toLowerCase().includes(q) ||
        (item.companyName?.toLowerCase().includes(q) ?? false)
      );
    });

    if (sortBy === 'default') return filtered;

    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case 'verdict': {
          const rankDiff = VERDICT_RANK[a.signalVerdict] - VERDICT_RANK[b.signalVerdict];
          if (rankDiff !== 0) return rankDiff;
          return compareNullableNum(a.relativeVolume, b.relativeVolume, true);
        }
        case 'symbol_asc':
          return a.symbol.localeCompare(b.symbol);
        case 'rvol_desc':
          return compareNullableNum(a.relativeVolume, b.relativeVolume, true);
        case 'cmf_desc':
          return compareNullableNum(a.cmf20, b.cmf20, true);
        case 'chg1d_desc':
          return compareNullableNum(a.change1dPct, b.change1dPct, true);
        case 'chg5d_desc':
          return compareNullableNum(a.change5dPct, b.change5dPct, true);
        case 'dollar_vol_desc':
          return compareNullableNum(a.dollarVolumeUsd, b.dollarVolumeUsd, true);
        default:
          return 0;
      }
    });
  }, [track.items, search, filter, sortBy]);

  useEffect(() => {
    setPage(1);
  }, [search, filter, sortBy, pageSize, track.items.length]);

  const totalFiltered = filteredAndSortedItems.length;
  const totalPages = pageSize === 0 ? 1 : Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = pageSize === 0 ? 0 : (safePage - 1) * pageSize;
  const endIdx = pageSize === 0 ? totalFiltered : Math.min(totalFiltered, startIdx + pageSize);
  const visibleItems = filteredAndSortedItems.slice(startIdx, endIdx);

  const filterOptions: { key: ShortFilter; label: string; count: number }[] = [
    { key: 'all', label: '全部標的', count: counts.all },
    { key: 'inflow_signal', label: '資金流入訊號', count: counts.inflow_signal },
    { key: 'neutral', label: '中性觀望', count: counts.neutral },
    { key: 'outflow_warning', label: '流出警戒', count: counts.outflow_warning },
    { key: 'no_data', label: '無數據', count: counts.no_data },
  ];

  const renderExpandedDetail = (item: ShortTrackItem) => {
    const opt = item.options;
    const ivRankDisplay = formatIvRankDisplay(opt);

    return (
      <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-4 md:px-6 space-y-4 text-xs">
        {item.status === 'no_data' && item.reason && (
          <div className="text-rose-700">無數據原因：{item.reason}</div>
        )}

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="space-y-1.5">
            <div className="font-semibold text-slate-900">短線資金流訊號依據（持有 1–5 日）</div>
            <ul className="list-disc pl-4 space-y-0.5 text-slate-700">
              {item.signalBasis.length > 0 ? (
                item.signalBasis.map((b) => <li key={b}>{b}</li>)
              ) : (
                <li>無資金流訊號數據</li>
              )}
            </ul>
          </div>

          <div className="space-y-1.5">
            <div className="font-semibold text-slate-900">成交量能明細（來源：{item.source}）</div>
            <div className="grid grid-cols-2 gap-y-1 font-mono-tabular text-slate-700">
              <span className="text-slate-500">當日成交股數</span>
              <span>{fmtCompactInt(item.volume)}</span>
              <span className="text-slate-500">20日均量</span>
              <span>{fmtCompactInt(item.avgVolume20d)}</span>
              <span className="text-slate-500">當日成交金額</span>
              <span>{fmtCompactUsd(item.dollarVolumeUsd)}</span>
              <span className="text-slate-500">當日收盤位階 (CLV)</span>
              <span>{item.closeLocationValue !== null ? item.closeLocationValue.toFixed(2) : '無數據'}</span>
            </div>
          </div>
        </div>

        {/* Display-only Yahoo Options Chain Snapshot */}
        <div className="border-t border-slate-200/80 pt-3 space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="font-semibold text-slate-900">
              Yahoo 選擇權鏈盤後快照（僅供顯示參考 · 不進入短線訊號評分）
            </div>
            <div className="font-mono-tabular text-[11px] text-slate-500">
              {opt?.status === 'ok'
                ? `最近到期日 ${fmtDate(opt.expirationDate)} · 快照交易日 ${fmtDate(opt.snapshotDate)}`
                : `全池累積 ${optionsSummary.accumulatedDays} 個美股交易日`}
            </div>
          </div>

          {!opt || opt.status !== 'ok' ? (
            <div className="text-slate-600">
              無數據：
              {opt?.reason ??
                '本份 latest.json 尚未包含此標的之 Yahoo 選擇權鏈快照（待每日盤後排程執行後自動更新）'}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-x-8 gap-y-1.5 md:grid-cols-2 font-mono-tabular text-slate-700">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-slate-500 font-sans">Put / Call 成交量 · 量比</span>
                <span className="text-right">
                  P {fmtCompactInt(opt.putVolume)} / C {fmtCompactInt(opt.callVolume)} ·{' '}
                  <strong className="text-slate-900">
                    {opt.putCallVolumeRatio !== null ? fmtNumber(opt.putCallVolumeRatio, 3) : '無數據'}
                  </strong>
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-3">
                <span className="text-slate-500 font-sans">Put / Call 未平倉 (OI) · OI 比</span>
                <span className="text-right">
                  P {fmtCompactInt(opt.putOpenInterest)} / C {fmtCompactInt(opt.callOpenInterest)} ·{' '}
                  <strong className="text-slate-900">
                    {opt.putCallOiRatio !== null ? fmtNumber(opt.putCallOiRatio, 3) : '無數據'}
                  </strong>
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-3">
                <span className="text-slate-500 font-sans">概略 ATM IV（非官方 IV）</span>
                <span className="text-right">
                  <strong className="text-slate-900">
                    {opt.approxIvPct !== null ? `${fmtNumber(opt.approxIvPct, 2)}%` : '無數據'}
                  </strong>
                  {opt.approxIvNote && (
                    <span className="ml-1.5 font-sans text-[11px] text-slate-500">
                      ({opt.approxIvNote})
                    </span>
                  )}
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-3">
                <span className="text-slate-500 font-sans">IV Rank（21日參考 / 252日一年）</span>
                <span className={`text-right ${ivRankDisplay.toneClass}`}>{ivRankDisplay.text}</span>
              </div>

              <div className="flex items-baseline justify-between gap-3">
                <span className="text-slate-500 font-sans">Call Wall（最大 OI 履約價）</span>
                <span className="text-right text-slate-900">{formatWallDisplay(opt.callWall)}</span>
              </div>

              <div className="flex items-baseline justify-between gap-3">
                <span className="text-slate-500 font-sans">Put Wall（最大 OI 履約價）</span>
                <span className="text-right text-slate-900">{formatWallDisplay(opt.putWall)}</span>
              </div>

              <div className="md:col-span-2 pt-1 font-sans text-[11px] text-slate-500">
                IV Rank 說明：{ivRankDisplay.detail}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Track Contract Header */}
      <section className="border border-slate-200 bg-white p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs font-semibold text-amber-800">
              短線軌專區 · 持有期間：{track.holdingPeriod} · 與長線軌嚴格隔離
            </div>
            <h1 className="mt-1 text-xl font-semibold text-slate-900">{track.trackName}</h1>
          </div>
          <div className="text-xs text-slate-600 font-mono-tabular">
            狀態：<span className={`font-semibold ${statusTextClass(track.status)}`}>{statusLabel(track.status)}</span>
            <span className="mx-2" aria-hidden="true">·</span>
            目前資料：<span className="font-semibold text-slate-900">{track.items.length}</span> 檔（預設池 {DEFAULT_SHORT_TRACK_TICKERS.length} 檔）
            <span className="mx-2" aria-hidden="true">·</span>
            更新日期：{fmtDate(track.updatedAt)}
          </div>
        </div>

        <p className="text-sm leading-relaxed text-slate-700">{track.signalDefinition}</p>

        {/* Short-term Yahoo Options Chain Post-Market Accumulation Context Bar */}
        <div className="border-t border-slate-100 pt-3 space-y-1.5 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5">
            <span>
              Yahoo 選擇權累積：
              <strong className="ml-1 font-mono-tabular text-slate-900">
                {optionsSummary.accumulatedDays} 美股交易日
              </strong>
              <span className="ml-1.5 font-mono-tabular text-slate-500">
                （首日 {fmtDate(optionsSummary.firstSnapshotDate)} · 最新 {fmtDate(optionsSummary.latestSnapshotDate)}）
              </span>
            </span>
            <span>
              IV Rank 進度：
              <strong
                className={`ml-1 font-mono-tabular ${
                  optionsSummary.accumulatedDays >= optionsSummary.fullYearDays
                    ? 'text-emerald-700'
                    : optionsSummary.accumulatedDays >= optionsSummary.referenceMinDays
                      ? 'text-sky-900'
                      : 'text-amber-800'
                }`}
              >
                {optionsSummary.accumulatedDays >= optionsSummary.fullYearDays
                  ? '已滿 252 日（完整一年）'
                  : optionsSummary.accumulatedDays >= optionsSummary.referenceMinDays
                    ? `參考值階段（距 252 日還差 ${optionsSummary.daysToFullYear} 日）`
                    : `累積中（未滿 21 日不顯示數值 · 距 21 日還差 ${optionsSummary.daysToReference} 日 · 距 252 日還差 ${optionsSummary.daysToFullYear} 日）`}
              </strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5">
            <span>
              短線池 P/C 量比：
              <strong className="ml-1 font-mono-tabular text-slate-900">
                {optionsSummary.aggregate.putCallVolumeRatio !== null
                  ? fmtNumber(optionsSummary.aggregate.putCallVolumeRatio, 3)
                  : '無數據'}
              </strong>
            </span>
            <span>
              短線池 P/C OI 比：
              <strong className="ml-1 font-mono-tabular text-slate-900">
                {optionsSummary.aggregate.putCallOiRatio !== null
                  ? fmtNumber(optionsSummary.aggregate.putCallOiRatio, 3)
                  : '無數據'}
              </strong>
            </span>
            <span>
              中位概略 ATM IV（非官方）：
              <strong className="ml-1 font-mono-tabular text-slate-900">
                {optionsSummary.aggregate.medianApproxIvPct !== null
                  ? `${fmtNumber(optionsSummary.aggregate.medianApproxIvPct, 2)}%`
                  : '無數據'}
              </strong>
            </span>
            <span>
              快照覆蓋：
              <strong className="ml-1 font-mono-tabular text-slate-900">
                {optionsSummary.coverage.attempted > 0
                  ? `${optionsSummary.coverage.succeeded}/${optionsSummary.coverage.attempted}`
                  : '尚無快照'}
              </strong>
              {optionsSummary.coverage.elapsedSeconds !== null && (
                <span className="ml-1 font-mono-tabular text-slate-500">
                  （耗時 {fmtNumber(optionsSummary.coverage.elapsedSeconds, 1)}s）
                </span>
              )}
            </span>
          </div>

          <div className="text-[11px] text-slate-500">
            展開任一標的列即可查看最近到期日（&gt;= 美股交易日）之 Put/Call 量與 OI、概略 ATM IV、IV Rank 與 Call/Put Wall（僅顯示參考，不影響短線資金流評分；原 OCC 端點因 HTTP 406 已停用）。
          </div>

          {optionsSummary.historyError && (
            <div className="text-rose-700">選擇權歷史檔警示：{optionsSummary.historyError}</div>
          )}
        </div>
      </section>

      {/* Toolbar: Search, Sort & Signal Filter */}
      <section className="space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center flex-1">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="篩選短線軌美股代碼或名稱..."
                aria-label="篩選短線軌標的"
                className="w-full border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <ArrowUpDown className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as ShortSortKey)}
                aria-label="短線軌排序方式"
                className="border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-slate-900 focus:outline-none"
              >
                <option value="verdict">排序：資金流入訊號優先</option>
                <option value="default">排序：預設清單順序</option>
                <option value="symbol_asc">排序：代碼 A → Z</option>
                <option value="rvol_desc">排序：20D 量比 RVOL（高 → 低）</option>
                <option value="cmf_desc">排序：CMF 20D（高 → 低）</option>
                <option value="chg1d_desc">排序：1日漲跌（高 → 低）</option>
                <option value="chg5d_desc">排序：5日漲跌（高 → 低）</option>
                <option value="dollar_vol_desc">排序：當日成交金額（高 → 低）</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1">
            {filterOptions.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setFilter(opt.key)}
                className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filter === opt.key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
                <span className="ml-1 font-mono-tabular text-[11px] text-slate-500">({opt.count})</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Empty / No Data State */}
      {track.items.length === 0 ? (
        <section className="border border-slate-200 bg-slate-50/70 p-10 text-center space-y-2">
          <div className="text-base font-semibold text-slate-900">短線軌目前無數據</div>
          <p className="mx-auto max-w-xl text-sm text-slate-600">
            {track.reason ?? '尚未執行每日資料抓取，不以假資料充數。'}
          </p>
          <p className="text-xs text-slate-500">
            預設短線軌已內建 {DEFAULT_SHORT_TRACK_TICKERS.length} 檔美股與原型 ETF 代碼。請於 GitHub Actions 執行「Daily US Stock Data Pipeline (06:00 TST)」，或於本機執行 scripts/fetch_usstock_data.py 後透過上方「載入本地 JSON」檢視。
          </p>
        </section>
      ) : filteredAndSortedItems.length === 0 ? (
        <section className="border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          目前篩選條件下無符合之短線軌標的。
        </section>
      ) : (
        <>
          {/* Desktop High-Density Table */}
          <section className="hidden md:block overflow-x-auto border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="w-10 px-3 py-3" aria-label="展開明細" />
                  <th className="px-3 py-3">標的</th>
                  <th className="px-3 py-3 text-right">收盤價</th>
                  <th className="px-3 py-3 text-right">1日漲跌</th>
                  <th className="px-3 py-3 text-right">5日漲跌</th>
                  <th className="px-3 py-3 text-right">20D 量比 (RVOL)</th>
                  <th className="px-3 py-3 text-right">CMF (20D)</th>
                  <th className="px-3 py-3">OBV 5日</th>
                  <th className="px-3 py-3">資金流訊號</th>
                  <th className="px-3 py-3">更新日期</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {visibleItems.map((item) => {
                  const isExpanded = expandedSymbol === item.symbol;
                  const verdict = verdictText(item.signalVerdict);
                  return (
                    <tr key={item.symbol}>
                      <td colSpan={10} className="p-0">
                        <div className="grid min-w-[960px] grid-cols-[40px_1.35fr_0.9fr_0.85fr_0.85fr_1fr_0.9fr_0.95fr_1.15fr_0.95fr] items-center hover:bg-slate-50/70">
                          <div className="px-3 py-3">
                            <button
                              type="button"
                              onClick={() => setExpandedSymbol(isExpanded ? null : item.symbol)}
                              aria-expanded={isExpanded}
                              aria-label={`展開 ${item.symbol} 資金流明細`}
                              className="inline-flex h-7 w-7 items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </button>
                          </div>

                          <div className="px-3 py-3">
                            <div className="font-mono-tabular font-semibold text-slate-900">{item.symbol}</div>
                            <div className="truncate max-w-[160px] text-xs text-slate-500">
                              {item.companyName ?? '無數據'}
                            </div>
                          </div>

                          <div className="px-3 py-3 text-right font-mono-tabular text-slate-900">
                            {fmtPrice(item.price)}
                          </div>

                          <div
                            className={`px-3 py-3 text-right font-mono-tabular ${
                              item.change1dPct === null
                                ? 'text-slate-500'
                                : item.change1dPct >= 0
                                  ? 'text-emerald-700'
                                  : 'text-rose-700'
                            }`}
                          >
                            {fmtPercent(item.change1dPct)}
                          </div>

                          <div
                            className={`px-3 py-3 text-right font-mono-tabular ${
                              item.change5dPct === null
                                ? 'text-slate-500'
                                : item.change5dPct >= 0
                                  ? 'text-emerald-700'
                                  : 'text-rose-700'
                            }`}
                          >
                            {fmtPercent(item.change5dPct)}
                          </div>

                          <div className="px-3 py-3 text-right font-mono-tabular text-slate-900">
                            {item.relativeVolume !== null ? `${fmtNumber(item.relativeVolume, 2)}x` : '無數據'}
                          </div>

                          <div
                            className={`px-3 py-3 text-right font-mono-tabular ${
                              item.cmf20 === null
                                ? 'text-slate-500'
                                : item.cmf20 >= 0.05
                                  ? 'text-emerald-700 font-medium'
                                  : item.cmf20 <= -0.1
                                    ? 'text-rose-700 font-medium'
                                    : 'text-slate-700'
                            }`}
                          >
                            {item.cmf20 !== null ? `${item.cmf20 >= 0 ? '+' : ''}${item.cmf20.toFixed(3)}` : '無數據'}
                          </div>

                          <div className="px-3 py-3 text-xs text-slate-700">
                            {obvLabel(item.obvTrend5d)}
                          </div>

                          <div className={`px-3 py-3 text-xs ${verdict.className}`}>
                            {verdict.label}
                          </div>

                          <div className="px-3 py-3 font-mono-tabular text-xs text-slate-600">
                            {fmtDate(item.priceDate)}
                          </div>
                        </div>

                        {isExpanded && renderExpandedDetail(item)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          {/* Mobile Readable List */}
          <section className="md:hidden border border-slate-200 bg-white divide-y divide-slate-200">
            {visibleItems.map((item) => {
              const isExpanded = expandedSymbol === item.symbol;
              const verdict = verdictText(item.signalVerdict);
              return (
                <div key={item.symbol}>
                  <button
                    type="button"
                    onClick={() => setExpandedSymbol(isExpanded ? null : item.symbol)}
                    aria-expanded={isExpanded}
                    className="w-full text-left p-4 space-y-2.5 hover:bg-slate-50/70"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-tabular text-sm font-semibold text-slate-900">
                            {item.symbol}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span className={`text-xs ${verdict.className}`}>{verdict.label}</span>
                        </div>
                        <div className="truncate text-xs text-slate-500 mt-0.5">
                          {item.companyName ?? '無數據'}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono-tabular text-sm font-semibold text-slate-900">
                          {fmtPrice(item.price)}
                        </div>
                        <div
                          className={`font-mono-tabular text-xs ${
                            item.change1dPct === null
                              ? 'text-slate-500'
                              : item.change1dPct >= 0
                                ? 'text-emerald-700'
                                : 'text-rose-700'
                          }`}
                        >
                          1D {fmtPercent(item.change1dPct)}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs pt-1 border-t border-slate-100">
                      <div>
                        <span className="text-slate-500 block">20D 量比</span>
                        <span className="font-mono-tabular text-slate-900">
                          {item.relativeVolume !== null ? `${fmtNumber(item.relativeVolume, 2)}x` : '無數據'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">CMF 20D</span>
                        <span
                          className={`font-mono-tabular ${
                            item.cmf20 !== null && item.cmf20 >= 0.05
                              ? 'text-emerald-700 font-medium'
                              : item.cmf20 !== null && item.cmf20 <= -0.1
                                ? 'text-rose-700 font-medium'
                                : 'text-slate-800'
                          }`}
                        >
                          {item.cmf20 !== null ? `${item.cmf20 >= 0 ? '+' : ''}${item.cmf20.toFixed(3)}` : '無數據'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">OBV 5日</span>
                        <span className="text-slate-800">{obvLabel(item.obvTrend5d)}</span>
                      </div>
                    </div>
                  </button>

                  {isExpanded && renderExpandedDetail(item)}
                </div>
              );
            })}
          </section>

          {/* Pagination Footer */}
          <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
            <div className="font-mono-tabular">
              顯示第 {startIdx + 1}–{endIdx} 筆 · 篩選結果共 {totalFiltered} 筆（本軌總計 {track.items.length} 檔）
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500">每頁</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value) as PageSizeOption)}
                  aria-label="短線軌每頁筆數"
                  className="border border-slate-300 bg-white px-2 py-1 font-mono-tabular text-xs text-slate-800 focus:border-slate-900 focus:outline-none"
                >
                  <option value={25}>25 筆</option>
                  <option value={50}>50 筆</option>
                  <option value={100}>100 筆</option>
                  <option value={0}>全部 ({totalFiltered})</option>
                </select>
              </div>

              {pageSize !== 0 && totalPages > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={safePage <= 1}
                    aria-label="上一頁"
                    className="inline-flex items-center gap-1 border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    上一頁
                  </button>
                  <span className="px-2 font-mono-tabular text-slate-800 whitespace-nowrap">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safePage >= totalPages}
                    aria-label="下一頁"
                    className="inline-flex items-center gap-1 border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap"
                  >
                    下一頁
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
