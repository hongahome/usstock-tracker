import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import type { MarketDataPayload, ShortTrackItem } from '../types/market';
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

interface ShortTrackViewProps {
  track: MarketDataPayload['shortTrack'];
  occPcr: MarketDataPayload['occPcr'];
}

type ShortFilter = 'all' | 'inflow_signal' | 'neutral' | 'outflow_warning' | 'no_data';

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

export function ShortTrackView({ track, occPcr }: ShortTrackViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ShortFilter>('all');
  const [expandedSymbol, setExpandedSymbol] = useState<string | null>(null);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return track.items.filter((item) => {
      if (filter !== 'all' && item.signalVerdict !== filter) return false;
      if (!q) return true;
      return (
        item.symbol.toLowerCase().includes(q) ||
        (item.companyName?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [track.items, search, filter]);

  const filterOptions: { key: ShortFilter; label: string }[] = [
    { key: 'all', label: '全部標的' },
    { key: 'inflow_signal', label: '資金流入訊號' },
    { key: 'neutral', label: '中性觀望' },
    { key: 'outflow_warning', label: '流出警戒' },
    { key: 'no_data', label: '無數據' },
  ];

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
            更新日期：{fmtDate(track.updatedAt)}
          </div>
        </div>

        <p className="text-sm leading-relaxed text-slate-700">{track.signalDefinition}</p>

        {/* Short-term OCC PCR Context Bar */}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
          <span>
            OCC 總 Put/Call Ratio：
            <strong className="ml-1 font-mono-tabular text-slate-900">
              {occPcr.status === 'ok' && occPcr.totalPutCallRatio !== null
                ? fmtNumber(occPcr.totalPutCallRatio, 3)
                : '無數據'}
            </strong>
          </span>
          <span>
            OCC Equity PCR：
            <strong className="ml-1 font-mono-tabular text-slate-900">
              {occPcr.status === 'ok' && occPcr.equityPutCallRatio !== null
                ? fmtNumber(occPcr.equityPutCallRatio, 3)
                : '無數據'}
            </strong>
          </span>
          <span>
            來源：{occPcr.source} · 更新日期：{fmtDate(occPcr.tradeDate)}
          </span>
          {occPcr.status !== 'ok' && occPcr.reason && (
            <span className="text-rose-700">OCC 無數據原因：{occPcr.reason}</span>
          )}
        </div>
      </section>

      {/* Toolbar: Search & Signal Filter */}
      <section className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="relative w-full md:max-w-xs">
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
          <div className="text-base font-semibold text-slate-900">短線軌目前無數據</div>
          <p className="mx-auto max-w-xl text-sm text-slate-600">
            {track.reason ?? '尚未執行每日資料抓取，不以假資料充數。'}
          </p>
          <p className="text-xs text-slate-500">
            請於 GitHub Actions 執行「Daily US Stock Data Pipeline (06:00 TST)」，或於本機執行 scripts/fetch_usstock_data.py 後透過上方「載入本地 JSON」檢視。
          </p>
        </section>
      ) : filteredItems.length === 0 ? (
        <section className="border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          目前篩選條件下無符合之短線軌標的。
        </section>
      ) : (
        <section className="overflow-x-auto border border-slate-200 bg-white">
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
              {filteredItems.map((item) => {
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

                      {isExpanded && (
                        <div className="border-t border-slate-100 bg-slate-50/70 px-6 py-4 space-y-3 text-xs">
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
