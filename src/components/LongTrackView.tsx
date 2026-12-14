import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, ExternalLink, Search } from 'lucide-react';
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

interface LongTrackViewProps {
  track: MarketDataPayload['longTrack'];
}

type VerdictFilter = 'all' | 'qualified' | 'watch' | 'not_qualified' | 'no_data';

function verdictText(verdict: LongTrackItem['signalVerdict']): { label: string; className: string } {
  switch (verdict) {
    case 'qualified':
      return { label: '符合左側布局', className: 'text-emerald-700 font-semibold' };
    case 'watch':
      return { label: '基本面通過 · 待回測', className: 'text-sky-800 font-medium' };
    case 'not_qualified':
      return { label: '未通過篩選', className: 'text-slate-600' };
    default:
      return { label: '無數據', className: 'text-rose-700 font-medium' };
  }
}

function zoneLabel(zone: LongTrackItem['leftSideZone']): string {
  switch (zone) {
    case 'in_zone':
      return '47日線左側區 (-8%~+2%)';
    case 'above_sma47':
      return '高於 47日線 (+2% 以上)';
    case 'deep_below':
      return '低於 47日線逾 8%';
    default:
      return '無數據';
  }
}

export function LongTrackView({ track }: LongTrackViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<VerdictFilter>('all');
  const [expandedSymbol, setExpandedSymbol] = useState<string | null>(null);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return track.items.filter((item) => {
      if (filter !== 'all' && item.signalVerdict !== filter) return false;
      if (!q) return true;
      return (
        item.symbol.toLowerCase().includes(q) ||
        (item.companyName?.toLowerCase().includes(q) ?? false) ||
        (item.sector?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [track.items, search, filter]);

  const filterOptions: { key: VerdictFilter; label: string }[] = [
    { key: 'all', label: '全部標的' },
    { key: 'qualified', label: '符合左側布局' },
    { key: 'watch', label: '基本面通過' },
    { key: 'not_qualified', label: '未通過' },
    { key: 'no_data', label: '無數據' },
  ];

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
            更新日期：{fmtDate(track.updatedAt)}
          </div>
        </div>

        <p className="text-sm leading-relaxed text-slate-700">{track.signalDefinition}</p>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-1 border-t border-slate-100">
          <span>股價與基本面來源：yfinance</span>
          <span aria-hidden="true">·</span>
          <span>財報申報來源：SEC EDGAR</span>
          <span aria-hidden="true">·</span>
          <span>不碰錢、不下單，僅作研究追蹤與紀律判讀</span>
        </div>
      </section>

      {/* Toolbar: Search & Verdict Filters */}
      <section className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="relative w-full md:max-w-xs">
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
            </button>
          ))}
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
            請於 GitHub Actions 執行「Daily US Stock Data Pipeline (06:00 TST)」，或於本機執行 scripts/fetch_usstock_data.py 後透過上方「載入本地 JSON」檢視。
          </p>
        </section>
      ) : filteredItems.length === 0 ? (
        <section className="border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          目前篩選條件下無符合之長線軌標的。
        </section>
      ) : (
        <section className="overflow-x-auto border border-slate-200 bg-white">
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
                <th className="px-3 py-3">訊號判定</th>
                <th className="px-3 py-3">SEC EDGAR 最新申報</th>
                <th className="px-3 py-3">更新日期</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredItems.map((item) => {
                const isExpanded = expandedSymbol === item.symbol;
                const verdict = verdictText(item.signalVerdict);
                return (
                  <tr key={item.symbol} className="group">
                    <td colSpan={10} className="p-0">
                      <div className="grid min-w-[980px] grid-cols-[40px_1.4fr_0.9fr_0.9fr_0.95fr_0.75fr_0.75fr_1.2fr_1.3fr_0.95fr] items-center hover:bg-slate-50/70">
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
                          <div className="font-mono-tabular font-semibold text-slate-900">{item.symbol}</div>
                          <div className="truncate max-w-[180px] text-xs text-slate-500">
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
                            item.deviationFromSma47Pct === null
                              ? 'text-slate-500'
                              : item.leftSideZone === 'in_zone'
                                ? 'text-emerald-700 font-medium'
                                : 'text-slate-700'
                          }`}
                        >
                          {fmtPercent(item.deviationFromSma47Pct)}
                        </div>

                        <div className="px-3 py-3 text-right font-mono-tabular text-slate-700">
                          {fmtPercent(item.fundamentals.roePct, false)}
                        </div>

                        <div className="px-3 py-3 text-right font-mono-tabular text-slate-700">
                          {item.fundamentals.forwardPe !== null
                            ? `${fmtNumber(item.fundamentals.forwardPe, 1)}x`
                            : '無數據'}
                        </div>

                        <div className={`px-3 py-3 text-xs ${verdict.className}`}>
                          {verdict.label}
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

                      {isExpanded && (
                        <div className="border-t border-slate-100 bg-slate-50/70 px-6 py-4 space-y-4">
                          {item.status === 'no_data' && item.reason && (
                            <div className="text-xs text-rose-700">
                              無數據原因：{item.reason}
                            </div>
                          )}

                          <div className="grid grid-cols-1 gap-6 md:grid-cols-3 text-xs">
                            <div className="space-y-1.5">
                              <div className="font-semibold text-slate-900">47 日線左側位置與訊號依據</div>
                              <div className="text-slate-600">持有期間規範：{track.holdingPeriod}</div>
                              <div className="text-slate-600">左側區間判斷：{zoneLabel(item.leftSideZone)}</div>
                              <div className="text-slate-600 font-mono-tabular">
                                47 日線近 5 日斜率：{fmtPercent(item.sma47Slope5dPct)}
                              </div>
                              <ul className="list-disc pl-4 space-y-0.5 text-slate-700 pt-1">
                                {item.signalBasis.length > 0 ? (
                                  item.signalBasis.map((b) => <li key={b}>{b}</li>)
                                ) : (
                                  <li>無訊號依據數據</li>
                                )}
                              </ul>
                            </div>

                            <div className="space-y-1.5">
                              <div className="font-semibold text-slate-900">基本面篩選細項（來源：yfinance）</div>
                              <div className="grid grid-cols-2 gap-y-1 text-slate-700 font-mono-tabular">
                                <span className="text-slate-500">市值</span>
                                <span>{fmtCompactUsd(item.fundamentals.marketCapUsd)}</span>
                                <span className="text-slate-500">營收年增率</span>
                                <span>{fmtPercent(item.fundamentals.revenueGrowthPct)}</span>
                                <span className="text-slate-500">毛利率</span>
                                <span>{fmtPercent(item.fundamentals.grossMarginPct, false)}</span>
                                <span className="text-slate-500">Trailing P/E</span>
                                <span>
                                  {item.fundamentals.trailingPe !== null
                                    ? `${fmtNumber(item.fundamentals.trailingPe, 1)}x`
                                    : '無數據'}
                                </span>
                                <span className="text-slate-500">負債權益比</span>
                                <span>{fmtNumber(item.fundamentals.debtToEquity, 1)}</span>
                              </div>
                              {item.fundamentals.filterReasons.length > 0 && (
                                <div className="pt-1 text-slate-600">
                                  篩選說明：{item.fundamentals.filterReasons.join('；')}
                                </div>
                              )}
                            </div>

                            <div className="space-y-1.5">
                              <div className="font-semibold text-slate-900">SEC EDGAR 財報/申報（來源：SEC EDGAR）</div>
                              {item.secFiling.status === 'ok' ? (
                                <div className="space-y-1 text-slate-700">
                                  <div>CIK：<span className="font-mono-tabular">{fmtDate(item.secFiling.cik)}</span></div>
                                  <div>最新表單：<span className="font-mono-tabular font-medium">{fmtDate(item.secFiling.latestForm)}</span></div>
                                  <div>申報日期：<span className="font-mono-tabular">{fmtDate(item.secFiling.filingDate)}</span></div>
                                  <div>報告期間：<span className="font-mono-tabular">{fmtDate(item.secFiling.reportDate)}</span></div>
                                </div>
                              ) : (
                                <div className="text-rose-700">
                                  無數據：{item.secFiling.reason ?? '查無申報紀錄'}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
