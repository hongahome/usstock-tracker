import { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Search } from 'lucide-react';
import { DEFAULT_LONG_TRACK_TICKERS } from '../data/defaultTickers';
import type { LongTrackItem, MarketDataPayload } from '../types/market';
import {
  fmtCompactUsd,
  fmtDate,
  fmtNumber,
  fmtPercent,
  fmtPrice,
  statusLabel,
  statusTextClass,
} from '../utils/format';
import {
  evaluateLongTrackItem,
  summarizeLongTrack,
  type LongPrimaryCategory,
  type LongTrackEvaluation,
} from '../utils/longTrackStatus';

interface LongTrackViewProps {
  track: MarketDataPayload['longTrack'];
}

type CategoryFilter = 'all' | LongPrimaryCategory;
type LongSortKey =
  | 'default'
  | 'status'
  | 'symbol_asc'
  | 'dev_asc'
  | 'dev_desc'
  | 'roe_desc'
  | 'pe_asc'
  | 'price_desc';
type PageSizeOption = 25 | 50 | 100 | 0; // 0 = show all

const CATEGORY_RANK: Record<LongPrimaryCategory, number> = {
  retest_zone: 0,
  above_sma47: 1,
  below_sma47: 2,
  not_qualified: 3,
  no_data: 4,
};

function compareNullableNum(a: number | null, b: number | null, desc: boolean): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return desc ? b - a : a - b;
}

interface EvaluatedRow {
  item: LongTrackItem;
  evalResult: LongTrackEvaluation;
}

export function LongTrackView({ track }: LongTrackViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [sortBy, setSortBy] = useState<LongSortKey>('status');
  const [pageSize, setPageSize] = useState<PageSizeOption>(25);
  const [page, setPage] = useState(1);
  const [expandedSymbol, setExpandedSymbol] = useState<string | null>(null);

  const evaluatedRows = useMemo<EvaluatedRow[]>(
    () =>
      track.items.map((item) => ({
        item,
        evalResult: evaluateLongTrackItem(item),
      })),
    [track.items],
  );

  const summary = useMemo(() => summarizeLongTrack(track.items), [track.items]);

  const filteredAndSortedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = evaluatedRows.filter(({ item, evalResult }) => {
      if (filter !== 'all' && evalResult.primaryCategory !== filter) return false;
      if (!q) return true;
      return (
        item.symbol.toLowerCase().includes(q) ||
        (item.companyName?.toLowerCase().includes(q) ?? false) ||
        (item.sector?.toLowerCase().includes(q) ?? false)
      );
    });

    if (sortBy === 'default') return filtered;

    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case 'status': {
          const rankDiff =
            CATEGORY_RANK[a.evalResult.primaryCategory] -
            CATEGORY_RANK[b.evalResult.primaryCategory];
          if (rankDiff !== 0) return rankDiff;
          return compareNullableNum(
            a.item.deviationFromSma47Pct,
            b.item.deviationFromSma47Pct,
            true,
          );
        }
        case 'symbol_asc':
          return a.item.symbol.localeCompare(b.item.symbol);
        case 'dev_asc':
          return compareNullableNum(
            a.item.deviationFromSma47Pct,
            b.item.deviationFromSma47Pct,
            false,
          );
        case 'dev_desc':
          return compareNullableNum(
            a.item.deviationFromSma47Pct,
            b.item.deviationFromSma47Pct,
            true,
          );
        case 'roe_desc':
          return compareNullableNum(
            a.item.fundamentals.roePct,
            b.item.fundamentals.roePct,
            true,
          );
        case 'pe_asc':
          return compareNullableNum(
            a.item.fundamentals.forwardPe,
            b.item.fundamentals.forwardPe,
            false,
          );
        case 'price_desc':
          return compareNullableNum(a.item.price, b.item.price, true);
        default:
          return 0;
      }
    });
  }, [evaluatedRows, search, filter, sortBy]);

  useEffect(() => {
    setPage(1);
  }, [search, filter, sortBy, pageSize, track.items.length]);

  const totalFiltered = filteredAndSortedRows.length;
  const totalPages = pageSize === 0 ? 1 : Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = pageSize === 0 ? 0 : (safePage - 1) * pageSize;
  const endIdx = pageSize === 0 ? totalFiltered : Math.min(totalFiltered, startIdx + pageSize);
  const visibleRows = filteredAndSortedRows.slice(startIdx, endIdx);

  const filterOptions: { key: CategoryFilter; label: string; count: number }[] = [
    { key: 'all', label: '全部標的', count: summary.total },
    { key: 'retest_zone', label: '待回測 47 日線 (±2%)', count: summary.retestZone },
    { key: 'below_sma47', label: '跌破47日線・等待止跌', count: summary.belowSma47 },
    { key: 'above_sma47', label: '站上47日線 (>+2%)', count: summary.aboveSma47 },
    { key: 'not_qualified', label: '基本面未通過', count: summary.notQualified },
    { key: 'no_data', label: '無數據', count: summary.noData },
  ];

  const renderExpandedDetail = ({ item, evalResult }: EvaluatedRow) => (
    <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-4 md:px-6 space-y-4">
      {item.status === 'no_data' && item.reason && (
        <div className="text-xs text-rose-700">無數據原因：{item.reason}</div>
      )}

      <div className="grid grid-cols-1 gap-6 md:grid-cols-3 text-xs">
        <div className="space-y-1.5">
          <div className="font-semibold text-slate-900">47 日線位階判讀（嚴格 ±2% 門檻）</div>
          <div className="text-slate-600">持有期間規範：{track.holdingPeriod}</div>
          <div className={evalResult.positionClassName}>
            目前位階：{evalResult.positionLabel}
          </div>
          <div className="text-slate-600 font-mono-tabular">
            47 日線偏離度：{fmtPercent(item.deviationFromSma47Pct)} · 近 5 日斜率：{fmtPercent(item.sma47Slope5dPct)}
          </div>
          <p className="text-slate-700 leading-relaxed pt-1">{evalResult.positionDetailNote}</p>
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-900">基本面與資料完整度（來源：yfinance）</span>
            {evalResult.trackLabel && (
              <span className="border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 whitespace-nowrap">
                {evalResult.trackLabel}
              </span>
            )}
          </div>
          <div className={evalResult.fundamentalClassName}>
            驗證結果：{evalResult.fundamentalLabel}
            {evalResult.passType === 'growth' && '（成長路徑通過）'}
          </div>
          <div className="text-slate-700">
            已驗證欄位：{evalResult.verifiedFields.length > 0 ? evalResult.verifiedFields.join('、') : '無'}
          </div>
          <div className={evalResult.missingFields.length > 0 ? 'text-amber-800' : 'text-slate-600'}>
            缺失項目：{evalResult.missingFields.length > 0 ? evalResult.missingFields.join('、') : '無缺漏'}
          </div>
          <div className="grid grid-cols-2 gap-y-1 text-slate-700 font-mono-tabular pt-1 border-t border-slate-200/70">
            <span className="text-slate-500">市值</span>
            <span>{fmtCompactUsd(item.fundamentals.marketCapUsd)}</span>
            <span className="text-slate-500">營收年增率</span>
            <span>{fmtPercent(item.fundamentals.revenueGrowthPct)}</span>
            <span className="text-slate-500">毛利率</span>
            <span>{fmtPercent(item.fundamentals.grossMarginPct, false)}</span>
            <span className="text-slate-500">PEG (Fwd P/E ÷ 營收年增)</span>
            <span>{evalResult.pegRatio !== null ? fmtNumber(evalResult.pegRatio, 2) : '無數據'}</span>
            <span className="text-slate-500">TTM 自由現金流 (FCF)</span>
            <span>{fmtCompactUsd(item.fundamentals.freeCashflowUsd ?? null)}</span>
            <span className="text-slate-500">營業利益率</span>
            <span>{fmtPercent(item.fundamentals.operatingMarginPct ?? null)}</span>
            <span className="text-slate-500">ROE</span>
            <span>
              {evalResult.roeDistorted
                ? '不適用 (N/A · 股東權益 ≤ 0)'
                : fmtPercent(item.fundamentals.roePct, false)}
            </span>
            <span className="text-slate-500">Trailing P/E</span>
            <span>
              {item.fundamentals.trailingPe !== null
                ? `${fmtNumber(item.fundamentals.trailingPe, 1)}x`
                : '無數據'}
            </span>
            <span className="text-slate-500">負債權益比</span>
            <span>{fmtNumber(item.fundamentals.debtToEquity, 1)}</span>
          </div>
          {evalResult.filterReasons.length > 0 && (
            <div className="pt-1 text-slate-600 space-y-0.5">
              {evalResult.filterReasons.map((reason) => (
                <div key={reason}>{reason}</div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="font-semibold text-slate-900">SEC EDGAR 財報/申報（來源：SEC EDGAR）</div>
          {item.secFiling.status === 'ok' ? (
            <div className="space-y-1 text-slate-700">
              <div>
                CIK：<span className="font-mono-tabular">{fmtDate(item.secFiling.cik)}</span>
              </div>
              <div>
                最新表單：<span className="font-mono-tabular font-medium">{fmtDate(item.secFiling.latestForm)}</span>
              </div>
              <div>
                申報日期：<span className="font-mono-tabular">{fmtDate(item.secFiling.filingDate)}</span>
              </div>
              <div>
                報告期間：<span className="font-mono-tabular">{fmtDate(item.secFiling.reportDate)}</span>
              </div>
              {item.secFiling.documentUrl && (
                <a
                  href={item.secFiling.documentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 pt-1 text-sky-800 hover:underline"
                >
                  開啟 SEC 原文申報檔案
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
          ) : (
            <div className="text-rose-700 leading-relaxed">
              無數據：{item.secFiling.reason ?? '查無申報紀錄'}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Track Contract Header */}
      <section className="border border-slate-200 bg-white p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs font-semibold text-sky-900">
              長線軌專區 · 持有期間：{track.holdingPeriod} · 與短線軌嚴格隔離
            </div>
            <h1 className="mt-1 text-xl font-semibold text-slate-900">{track.trackName}</h1>
          </div>
          <div className="text-xs text-slate-600 font-mono-tabular">
            狀態：<span className={`font-semibold ${statusTextClass(track.status)}`}>{statusLabel(track.status)}</span>
            <span className="mx-2" aria-hidden="true">·</span>
            目前資料：<span className="font-semibold text-slate-900">{track.items.length}</span> 檔（預設池 {DEFAULT_LONG_TRACK_TICKERS.length} 檔 · SEC 已驗 {summary.secVerified}/{summary.total}）
            <span className="mx-2" aria-hidden="true">·</span>
            更新日期：{fmtDate(track.updatedAt)}
          </div>
        </div>

        <p className="text-sm leading-relaxed text-slate-700">
          47 日線位階採嚴格 ±2% 門檻：偏離 ±2% 內標「待回測 47 日線」（目前無止跌確認欄位，尚未完成止跌確認）；偏離小於 -2% 標「跌破47日線・等待止跌」；偏離大於 +2% 標「站上47日線」。基本面需同時驗證 yfinance 指標（ROE、營收年增、Fwd P/E）與 SEC 申報，缺漏任一項皆誠實標示為部分通過與缺失項目。
        </p>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-1 border-t border-slate-100">
          <span>股價與基本面來源：yfinance</span>
          <span aria-hidden="true">·</span>
          <span>財報申報來源：SEC EDGAR</span>
          <span aria-hidden="true">·</span>
          <span>不碰錢、不下單，僅作研究追蹤與紀律判讀</span>
        </div>
      </section>

      {/* Toolbar: Search, Sort & Category Filters */}
      <section className="space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center flex-1">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="篩選美股代碼、公司或產業..."
                aria-label="篩選長線軌標的"
                className="w-full border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <ArrowUpDown className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as LongSortKey)}
                aria-label="長線軌排序方式"
                className="border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-slate-900 focus:outline-none"
              >
                <option value="status">排序：位階分類（待回測 ±2% 在前）</option>
                <option value="default">排序：預設清單順序</option>
                <option value="symbol_asc">排序：代碼 A → Z</option>
                <option value="dev_asc">排序：47D 偏離度（低 → 高）</option>
                <option value="dev_desc">排序：47D 偏離度（高 → 低）</option>
                <option value="roe_desc">排序：ROE（高 → 低）</option>
                <option value="pe_asc">排序：Fwd P/E（低 → 高）</option>
                <option value="price_desc">排序：收盤價（高 → 低）</option>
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
          <div className="text-base font-semibold text-slate-900">長線軌目前無數據</div>
          <p className="mx-auto max-w-xl text-sm text-slate-600">
            {track.reason ?? '尚未執行每日資料抓取，不以假資料充數。'}
          </p>
          <p className="text-xs text-slate-500">
            預設長線軌已內建 {DEFAULT_LONG_TRACK_TICKERS.length} 檔美股代碼。請於 GitHub Actions 執行「Daily US Stock Data Pipeline (06:00 TST)」，或於本機執行 scripts/fetch_usstock_data.py 後透過上方「載入本地 JSON」檢視。
          </p>
        </section>
      ) : filteredAndSortedRows.length === 0 ? (
        <section className="border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          目前篩選條件下無符合之長線軌標的。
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
                  <th className="px-3 py-3 text-right">47 日線</th>
                  <th className="px-3 py-3 text-right">47D 偏離度</th>
                  <th className="px-3 py-3 text-right">ROE</th>
                  <th className="px-3 py-3 text-right">Fwd P/E</th>
                  <th className="px-3 py-3">47 日線位階 / 基本面驗證</th>
                  <th className="px-3 py-3">SEC EDGAR 最新申報</th>
                  <th className="px-3 py-3">更新日期</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {visibleRows.map((row) => {
                  const { item, evalResult } = row;
                  const isExpanded = expandedSymbol === item.symbol;
                  return (
                    <tr key={item.symbol} className="group">
                      <td colSpan={10} className="p-0">
                        <div className="grid min-w-[1060px] grid-cols-[40px_1.3fr_0.85fr_0.85fr_0.9fr_0.7fr_0.7fr_1.85fr_1.15fr_0.9fr] items-center hover:bg-slate-50/70">
                          <div className="px-3 py-3">
                            <button
                              type="button"
                              onClick={() => setExpandedSymbol(isExpanded ? null : item.symbol)}
                              aria-expanded={isExpanded}
                              aria-label={`展開 ${item.symbol} 訊號依據與基本面`}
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
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono-tabular font-semibold text-slate-900">{item.symbol}</span>
                              {evalResult.trackLabel && (
                                <span className="border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 whitespace-nowrap shrink-0">
                                  {evalResult.trackLabel}
                                </span>
                              )}
                            </div>
                            <div className="truncate max-w-[170px] text-xs text-slate-500">
                              {item.companyName ?? '無數據'}
                            </div>
                          </div>

                          <div className="px-3 py-3 text-right font-mono-tabular text-slate-900">
                            {fmtPrice(item.price)}
                          </div>

                          <div className="px-3 py-3 text-right font-mono-tabular text-slate-700">
                            {fmtPrice(item.sma47)}
                          </div>

                          <div
                            className={`px-3 py-3 text-right font-mono-tabular ${
                              evalResult.positionStatus === 'retest_zone'
                                ? 'text-sky-800 font-medium'
                                : evalResult.positionStatus === 'below_sma47'
                                  ? evalResult.isDeepBelow
                                    ? 'text-rose-700 font-medium'
                                    : 'text-amber-800 font-medium'
                                  : 'text-slate-700'
                            }`}
                          >
                            {fmtPercent(item.deviationFromSma47Pct)}
                          </div>

                          <div className="px-3 py-3 text-right font-mono-tabular text-slate-700">
                            {evalResult.roeDistorted
                              ? '不適用'
                              : fmtPercent(item.fundamentals.roePct, false)}
                          </div>

                          <div className="px-3 py-3 text-right font-mono-tabular text-slate-700">
                            {item.fundamentals.forwardPe !== null
                              ? `${fmtNumber(item.fundamentals.forwardPe, 1)}x`
                              : '無數據'}
                          </div>

                          <div className="px-3 py-3 text-xs space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={evalResult.positionClassName}>
                                {evalResult.positionLabel}
                              </span>
                              {evalResult.trackLabel && (
                                <span className="border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 whitespace-nowrap">
                                  {evalResult.trackLabel}
                                </span>
                              )}
                            </div>
                            <div className={evalResult.fundamentalClassName}>
                              {evalResult.fundamentalLabel}
                            </div>
                          </div>

                          <div className="px-3 py-3 text-xs text-slate-700">
                            {item.secFiling.status === 'ok' ? (
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono-tabular font-medium text-slate-900">
                                  {item.secFiling.latestForm}
                                </span>
                                <span className="font-mono-tabular text-slate-500">
                                  {fmtDate(item.secFiling.filingDate)}
                                </span>
                                {item.secFiling.documentUrl && (
                                  <a
                                    href={item.secFiling.documentUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-sky-800 hover:underline"
                                    aria-label={`開啟 ${item.symbol} SEC EDGAR 文件`}
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                  </a>
                                )}
                              </div>
                            ) : (
                              <span className="text-rose-700">無數據</span>
                            )}
                          </div>

                          <div className="px-3 py-3 font-mono-tabular text-xs text-slate-600">
                            {fmtDate(item.priceDate)}
                          </div>
                        </div>

                        {isExpanded && renderExpandedDetail(row)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          {/* Mobile Readable List */}
          <section className="md:hidden border border-slate-200 bg-white divide-y divide-slate-200">
            {visibleRows.map((row) => {
              const { item, evalResult } = row;
              const isExpanded = expandedSymbol === item.symbol;
              return (
                <div key={item.symbol}>
                  <button
                    type="button"
                    onClick={() => setExpandedSymbol(isExpanded ? null : item.symbol)}
                    aria-expanded={isExpanded}
                    className="w-full text-left p-4 space-y-2.5 hover:bg-slate-50/70"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-mono-tabular text-sm font-semibold text-slate-900">
                            {item.symbol}
                          </span>
                          {evalResult.trackLabel && (
                            <span className="border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 whitespace-nowrap">
                              {evalResult.trackLabel}
                            </span>
                          )}
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span className={`text-xs ${evalResult.positionClassName}`}>
                            {evalResult.positionLabel}
                          </span>
                        </div>
                        <div className={`text-xs ${evalResult.fundamentalClassName}`}>
                          {evalResult.fundamentalLabel}
                        </div>
                        <div className="truncate text-xs text-slate-500">
                          {item.companyName ?? '無數據'}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono-tabular text-sm font-semibold text-slate-900">
                          {fmtPrice(item.price)}
                        </div>
                        <div className="font-mono-tabular text-xs text-slate-500">
                          SMA47 {fmtPrice(item.sma47)}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs pt-1 border-t border-slate-100">
                      <div>
                        <span className="text-slate-500 block">47D 偏離</span>
                        <span
                          className={`font-mono-tabular ${
                            evalResult.positionStatus === 'retest_zone'
                              ? 'text-sky-800 font-medium'
                              : evalResult.positionStatus === 'below_sma47'
                                ? evalResult.isDeepBelow
                                  ? 'text-rose-700 font-medium'
                                  : 'text-amber-800 font-medium'
                                : 'text-slate-800'
                          }`}
                        >
                          {fmtPercent(item.deviationFromSma47Pct)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">ROE / Fwd PE</span>
                        <span className="font-mono-tabular text-slate-800">
                          {evalResult.roeDistorted
                            ? '不適用'
                            : fmtPercent(item.fundamentals.roePct, false)}{' '}
                          /{' '}
                          {item.fundamentals.forwardPe !== null
                            ? `${fmtNumber(item.fundamentals.forwardPe, 1)}x`
                            : '無數據'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">SEC 申報</span>
                        <span
                          className={`font-mono-tabular ${
                            item.secFiling.status === 'ok' ? 'text-slate-800' : 'text-rose-700'
                          }`}
                        >
                          {item.secFiling.status === 'ok'
                            ? `${item.secFiling.latestForm} ${fmtDate(item.secFiling.filingDate)}`
                            : '無數據'}
                        </span>
                      </div>
                    </div>
                  </button>

                  {isExpanded && renderExpandedDetail(row)}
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
                  aria-label="長線軌每頁筆數"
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
