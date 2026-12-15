import { useState } from 'react';
import { ChevronDown, ChevronRight, ExternalLink } from 'lucide-react';
import type { MarketDataPayload, OptionsSummary } from '../types/market';
import {
  fmtCompactInt,
  fmtDate,
  fmtNumber,
  statusLabel,
  statusTextClass,
} from '../utils/format';
import { resolveYahooOptionsSource } from '../utils/optionsMetrics';

interface MacroSourcesViewProps {
  data: MarketDataPayload;
  optionsSummary: OptionsSummary;
}

export function MacroSourcesView({ data, optionsSummary }: MacroSourcesViewProps) {
  const [showDates, setShowDates] = useState(false);

  const yahooOptionsSource = resolveYahooOptionsSource(data, optionsSummary);
  const sourceEntries = [
    data.sources.fred,
    data.sources.yfinance,
    data.sources.secEdgar,
    yahooOptionsSource,
    data.sources.occPcr,
  ];

  return (
    <div className="space-y-8">
      <section className="border border-slate-200 bg-white p-6 space-y-2">
        <div className="text-xs font-semibold text-slate-600">
          外部數據來源總覽 · 每項數據均標示來源與更新日期
        </div>
        <h1 className="text-xl font-semibold text-slate-900">總經指標、選擇權快照累積與來源查核</h1>
        <p className="text-sm text-slate-700">
          本系統串接 FRED、yfinance、SEC EDGAR 與免費 Yahoo 選擇權鏈（取代長期回傳 HTTP 406 之 OCC 端點）。凡抓取失敗、歷史累積不足或當日無公告者，一律誠實標示「無數據」或「累積中」，絕不推估或補造數值。
        </p>
      </section>

      {/* FRED Macro Indicators */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between border-b border-slate-200 pb-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">FRED 總經與波動指標</h2>
            <p className="text-xs text-slate-500">
              來源：{data.sources.fred.name} · 更新日期：{fmtDate(data.sources.fred.updatedAt)}
            </p>
          </div>
          <span className={`text-xs font-semibold ${statusTextClass(data.sources.fred.status)}`}>
            {statusLabel(data.sources.fred.status)}
          </span>
        </div>

        <div className="overflow-x-auto border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-4 py-3">代碼</th>
                <th className="px-4 py-3">指標名稱</th>
                <th className="px-4 py-3 text-right">最新數值</th>
                <th className="px-4 py-3 text-right">較前期變動</th>
                <th className="px-4 py-3">觀測日期</th>
                <th className="px-4 py-3">來源</th>
                <th className="px-4 py-3">狀態 / 原因</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {data.macro.map((m) => (
                <tr key={m.seriesId} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-mono-tabular font-semibold text-slate-900 whitespace-nowrap">
                    {m.seriesId}
                  </td>
                  <td className="px-4 py-3 text-slate-800">{m.label}</td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-slate-900 whitespace-nowrap">
                    {m.status === 'ok' && m.value !== null
                      ? `${fmtNumber(m.value, 2)} ${m.unit}`
                      : '無數據'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-slate-700 whitespace-nowrap">
                    {m.status === 'ok' && m.change !== null
                      ? `${m.change >= 0 ? '+' : ''}${m.change.toFixed(2)}`
                      : '無數據'}
                  </td>
                  <td className="px-4 py-3 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                    {fmtDate(m.observationDate)}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">{m.source}</td>
                  <td className="px-4 py-3 text-xs">
                    {m.status === 'ok' ? (
                      <span className="text-emerald-700 font-medium">已取得</span>
                    ) : (
                      <span className="text-rose-700">無數據：{m.reason ?? '未取得資料'}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Yahoo Options Chain Post-Market Accumulation */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-4 border-b border-slate-200 pb-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Yahoo 選擇權鏈（免費盤後累積快照 · 取代 OCC 406）
            </h2>
            <p className="text-xs text-slate-500">
              來源：{optionsSummary.source} · 範圍：{optionsSummary.scopeLabel} · 歷史檔：{optionsSummary.historyFile}
            </p>
          </div>
          <span className={`text-xs font-semibold whitespace-nowrap shrink-0 ${statusTextClass(optionsSummary.status)}`}>
            {statusLabel(optionsSummary.status)}
          </span>
        </div>

        <div className="border border-slate-200 bg-white p-6 space-y-5">
          {optionsSummary.historyError && (
            <div className="border border-rose-200 bg-rose-50/60 px-4 py-3 text-xs text-rose-800">
              歷史快照檔異常（原檔已保留未覆寫）：{optionsSummary.historyError}
            </div>
          )}

          {optionsSummary.status === 'no_data' && optionsSummary.reason && !optionsSummary.historyError && (
            <div className="border border-amber-200 bg-amber-50/50 px-4 py-3 text-xs text-amber-900">
              狀態說明：{optionsSummary.reason}
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <div className="text-xs text-slate-500">已累積美股交易日</div>
              <div className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
                {optionsSummary.accumulatedDays} 日
              </div>
              <div className="mt-1 font-mono-tabular text-[11px] text-slate-500">
                首日 {fmtDate(optionsSummary.firstSnapshotDate)} · 最新 {fmtDate(optionsSummary.latestSnapshotDate)}
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500">IV Rank 門檻進度</div>
              <div className="mt-1 font-mono-tabular text-base font-semibold text-slate-900">
                {optionsSummary.accumulatedDays >= optionsSummary.fullYearDays
                  ? '完整一年（>=252日）'
                  : optionsSummary.accumulatedDays >= optionsSummary.referenceMinDays
                    ? '參考值（21–251日）'
                    : '累積中（不顯示數值）'}
              </div>
              <div className="mt-1 font-mono-tabular text-[11px] text-slate-500">
                距 21 日還差 {optionsSummary.daysToReference} 日 · 距 252 日還差 {optionsSummary.daysToFullYear} 日
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500">短線池 P/C 量比 · OI 比</div>
              <div className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
                {optionsSummary.aggregate.putCallVolumeRatio !== null
                  ? fmtNumber(optionsSummary.aggregate.putCallVolumeRatio, 3)
                  : '無數據'}
                <span className="mx-1.5 text-slate-300 font-normal">/</span>
                {optionsSummary.aggregate.putCallOiRatio !== null
                  ? fmtNumber(optionsSummary.aggregate.putCallOiRatio, 3)
                  : '無數據'}
              </div>
              <div className="mt-1 font-mono-tabular text-[11px] text-slate-500">
                總量 P {fmtCompactInt(optionsSummary.aggregate.totalPutVolume)} / C {fmtCompactInt(optionsSummary.aggregate.totalCallVolume)}
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500">中位概略 ATM IV（非官方）</div>
              <div className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
                {optionsSummary.aggregate.medianApproxIvPct !== null
                  ? `${fmtNumber(optionsSummary.aggregate.medianApproxIvPct, 2)}%`
                  : '無數據'}
              </div>
              <div className="mt-1 font-mono-tabular text-[11px] text-slate-500">
                有效 IV 樣本數：{optionsSummary.aggregate.ivSampleCount} 檔
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500">最近一次抓取覆蓋 / 耗時</div>
              <div className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
                {optionsSummary.coverage.attempted > 0
                  ? `${optionsSummary.coverage.succeeded} / ${optionsSummary.coverage.attempted}`
                  : '尚未執行'}
              </div>
              <div className="mt-1 font-mono-tabular text-[11px] text-slate-500">
                失敗 {optionsSummary.coverage.failed} 檔 · 耗時{' '}
                {optionsSummary.coverage.elapsedSeconds !== null
                  ? `${fmtNumber(optionsSummary.coverage.elapsedSeconds, 1)}s`
                  : '無數據'}
              </div>
            </div>
          </div>

          {/* Methodology & Counting Basis */}
          <div className="border-t border-slate-100 pt-4 space-y-2 text-xs text-slate-600">
            <div>
              <span className="font-semibold text-slate-800">計天與去重口徑：</span>
              {optionsSummary.countingBasis}（21 交易日約 1 個月為 IV Rank 參考門檻，252 交易日約完整一年；單檔有效 IV 樣本未滿 21 日絕不顯示 IV Rank 數值）
            </div>
            <div>
              <span className="font-semibold text-slate-800">概略 IV 計算口徑：</span>
              {optionsSummary.approxIvMethod}
            </div>
            <div>
              <span className="font-semibold text-slate-800">Call / Put Wall 平手規則：</span>
              {optionsSummary.wallTieBreakRule}
            </div>
            <div>
              <span className="font-semibold text-slate-800">未記錄平日清單（含休市假日）：</span>
              首尾快照間共 <span className="font-mono-tabular font-semibold text-slate-900">{optionsSummary.nonCapturedWeekdays.length}</span> 個週一至週五無快照。{optionsSummary.nonCapturedWeekdaysNote}
            </div>

            {(optionsSummary.snapshotDates.length > 0 || optionsSummary.nonCapturedWeekdays.length > 0) && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowDates((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-950"
                >
                  {showDates ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                  {showDates ? '收合快照日期明細' : '檢視已累積快照日期與未記錄平日清單'}
                </button>
                {showDates && (
                  <div className="mt-2 space-y-2 border border-slate-200 bg-slate-50/70 p-3 font-mono-tabular text-[11px] text-slate-700">
                    <div>
                      <span className="font-sans font-semibold text-slate-800">
                        已記錄美股交易日（{optionsSummary.snapshotDates.length}）：
                      </span>
                      {optionsSummary.snapshotDates.length > 0
                        ? optionsSummary.snapshotDates.join(', ')
                        : '尚無記錄'}
                    </div>
                    <div>
                      <span className="font-sans font-semibold text-slate-800">
                        首尾間未記錄之週一至週五（{optionsSummary.nonCapturedWeekdays.length}，含美股休市日）：
                      </span>
                      {optionsSummary.nonCapturedWeekdays.length > 0
                        ? optionsSummary.nonCapturedWeekdays.join(', ')
                        : '無'}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Honest OCC Deprecation Audit Note */}
      <section className="border border-slate-200 bg-slate-50/60 p-5 space-y-1.5 text-xs text-slate-700">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-slate-900">
            原 OCC Put/Call Ratio 來源查核紀錄（已停用並由 Yahoo 選擇權鏈取代）
          </span>
          <span className="font-mono-tabular text-rose-700 font-medium">
            狀態：{statusLabel(data.occPcr.status)}
          </span>
        </div>
        <p className="leading-relaxed">
          原因：{data.occPcr.reason ?? 'OCC 端點長期回傳 HTTP 406（官方防爬限制），已切換為免費 Yahoo 選擇權鏈盤後累積'}。此停用來源僅保留查核紀錄，不會拖累整體管線狀態。
        </p>
      </section>

      {/* Source Directory */}
      <section className="space-y-3">
        <div className="border-b border-slate-200 pb-2">
          <h2 className="text-base font-semibold text-slate-900">資料來源端點與狀態明細</h2>
        </div>

        <div className="overflow-x-auto border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-4 py-3">來源名稱</th>
                <th className="px-4 py-3">狀態</th>
                <th className="px-4 py-3">最新更新日期</th>
                <th className="px-4 py-3">說明 / 無數據原因</th>
                <th className="px-4 py-3">官方來源</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {sourceEntries.map((src) => (
                <tr key={src.name} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">{src.name}</td>
                  <td className={`px-4 py-3 text-xs font-semibold whitespace-nowrap ${statusTextClass(src.status)}`}>
                    {statusLabel(src.status)}
                  </td>
                  <td className="px-4 py-3 font-mono-tabular text-xs text-slate-700 whitespace-nowrap">
                    {fmtDate(src.updatedAt)}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {src.reason ?? '已正常取得'}
                  </td>
                  <td className="px-4 py-3 text-xs whitespace-nowrap">
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-sky-800 hover:underline"
                    >
                      來源網站
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
