import { ArrowRight } from 'lucide-react';
import {
  DEFAULT_LONG_TRACK_TICKERS,
  DEFAULT_SHORT_TRACK_TICKERS,
} from '../data/defaultTickers';
import type { MarketDataPayload, OptionsSummary } from '../types/market';
import { fmtDate, fmtNumber, statusLabel, statusTextClass } from '../utils/format';
import { summarizeLongTrack } from '../utils/longTrackStatus';
import { resolveYahooOptionsSource } from '../utils/optionsMetrics';

interface OverviewViewProps {
  data: MarketDataPayload;
  optionsSummary: OptionsSummary;
  onNavigate: (view: 'long' | 'short' | 'macro' | 'private' | 'deploy') => void;
}

export function OverviewView({ data, optionsSummary, onNavigate }: OverviewViewProps) {
  const longSummary = summarizeLongTrack(data.longTrack.items);

  const shortInflow = data.shortTrack.items.filter((i) => i.signalVerdict === 'inflow_signal').length;
  const shortOutflow = data.shortTrack.items.filter((i) => i.signalVerdict === 'outflow_warning').length;
  const shortOk = data.shortTrack.items.filter((i) => i.status === 'ok').length;

  const vixMetric = data.macro.find((m) => m.seriesId === 'VIXCLS');
  const dgs10Metric = data.macro.find((m) => m.seriesId === 'DGS10');
  const spreadMetric = data.macro.find((m) => m.seriesId === 'T10Y2Y');

  const yahooOptionsSource = resolveYahooOptionsSource(data, optionsSummary);

  const sourceList = [
    data.sources.fred,
    data.sources.yfinance,
    data.sources.secEdgar,
    yahooOptionsSource,
    data.sources.occPcr,
  ];

  return (
    <div className="space-y-8">
      {/* Pipeline Status Header Notice */}
      <section className="border border-slate-200 bg-slate-50/70 p-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span className={`font-semibold ${statusTextClass(data.pipelineStatus === 'ready' ? 'ok' : data.pipelineStatus)}`}>
                數據管線狀態：{data.pipelineStatus === 'ready' ? '已就緒' : data.pipelineStatus === 'partial' ? '部分數據' : '無數據'}
              </span>
              <span aria-hidden="true">·</span>
              <span>每日台灣時間 06:00（UTC 22:00）GitHub Actions 自動產出 JSON</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">
                最新產出時間：{fmtDate(data.generatedAtTaipei)}
              </span>
            </div>
            <p className="text-sm leading-relaxed text-slate-700">{data.pipelineNote}</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('deploy')}
            className="inline-flex items-center gap-1.5 self-start border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
          >
            檢視排程與上架步驟
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* Macro & Market Regime Summary Strip (FRED + OCC PCR) */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-4 border-b border-slate-200 pb-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">總經波動與選擇權盤後摘要</h2>
            <p className="text-xs text-slate-500">
              資料來源：FRED 與 Yahoo 選擇權鏈（免費盤後累積）· 僅顯示實際抓取之數值，無數據則如實標註原因
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('macro')}
            className="text-xs font-medium text-slate-700 underline-offset-4 hover:text-slate-950 hover:underline whitespace-nowrap shrink-0"
          >
            查看完整來源明細
          </button>
        </div>

        <div className="grid grid-cols-1 gap-px bg-slate-200 border border-slate-200 sm:grid-cols-2 lg:grid-cols-4">
          {/* VIX */}
          <div className="bg-white p-5 space-y-2">
            <div className="text-xs font-medium text-slate-500">CBOE VIX 波動率指數</div>
            <div className="font-mono-tabular text-2xl font-semibold text-slate-900">
              {vixMetric?.status === 'ok' ? fmtNumber(vixMetric.value, 2) : '無數據'}
            </div>
            <div className="text-xs text-slate-500 space-y-0.5">
              <div>
                來源：{vixMetric?.source ?? 'FRED'} · 更新：{fmtDate(vixMetric?.observationDate)}
              </div>
              {vixMetric?.status !== 'ok' && vixMetric?.reason && (
                <div className="text-rose-700">原因：{vixMetric.reason}</div>
              )}
            </div>
          </div>

          {/* 10Y Treasury */}
          <div className="bg-white p-5 space-y-2">
            <div className="text-xs font-medium text-slate-500">美國 10 年期公債殖利率</div>
            <div className="font-mono-tabular text-2xl font-semibold text-slate-900">
              {dgs10Metric?.status === 'ok' ? `${fmtNumber(dgs10Metric.value, 2)}%` : '無數據'}
            </div>
            <div className="text-xs text-slate-500 space-y-0.5">
              <div>
                來源：{dgs10Metric?.source ?? 'FRED'} · 更新：{fmtDate(dgs10Metric?.observationDate)}
              </div>
              {dgs10Metric?.status !== 'ok' && dgs10Metric?.reason && (
                <div className="text-rose-700">原因：{dgs10Metric.reason}</div>
              )}
            </div>
          </div>

          {/* 10Y-2Y Spread */}
          <div className="bg-white p-5 space-y-2">
            <div className="text-xs font-medium text-slate-500">美債 10Y-2Y 殖利率利差</div>
            <div className="font-mono-tabular text-2xl font-semibold text-slate-900">
              {spreadMetric?.status === 'ok' ? `${fmtNumber(spreadMetric.value, 2)}%` : '無數據'}
            </div>
            <div className="text-xs text-slate-500 space-y-0.5">
              <div>
                來源：{spreadMetric?.source ?? 'FRED'} · 更新：{fmtDate(spreadMetric?.observationDate)}
              </div>
              {spreadMetric?.status !== 'ok' && spreadMetric?.reason && (
                <div className="text-rose-700">原因：{spreadMetric.reason}</div>
              )}
            </div>
          </div>

          {/* Yahoo Options Chain Post-Market Accumulation */}
          <div className="bg-white p-5 space-y-2">
            <div className="text-xs font-medium text-slate-500">短線選擇權盤後累積（Yahoo）</div>
            <div className="font-mono-tabular text-2xl font-semibold text-slate-900">
              {optionsSummary.aggregate.putCallVolumeRatio !== null
                ? `P/C ${fmtNumber(optionsSummary.aggregate.putCallVolumeRatio, 3)}`
                : optionsSummary.accumulatedDays > 0
                  ? `${optionsSummary.accumulatedDays} 交易日`
                  : '0 日累積中'}
            </div>
            <div className="text-xs text-slate-500 space-y-0.5">
              <div className="font-mono-tabular">
                已累積 {optionsSummary.accumulatedDays} 美股交易日 · 距 21 日參考還差 {optionsSummary.daysToReference} 日 · 距 252 日還差 {optionsSummary.daysToFullYear} 日
              </div>
              <div>
                來源：Yahoo 選擇權鏈 · 最新快照：{fmtDate(optionsSummary.latestSnapshotDate)}
              </div>
              {optionsSummary.accumulatedDays < optionsSummary.referenceMinDays && (
                <div className="text-amber-800">
                  IV Rank 累積滿 {optionsSummary.referenceMinDays} 日前不顯示數值（原 OCC 端點 HTTP 406 已停用）
                </div>
              )}
              {optionsSummary.historyError && (
                <div className="text-rose-700">歷史檔警示：{optionsSummary.historyError}</div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Strictly Separated Dual-Track Comparison */}
      <section className="space-y-3">
        <div className="border-b border-slate-200 pb-2">
          <h2 className="text-base font-semibold text-slate-900">雙軌策略分離監控（嚴禁混用部位與訊號）</h2>
          <p className="text-xs text-slate-500">
            長線軌與短線軌各自維護獨立標的池、持有期間與訊號條件，請分別進入各軌介面檢視明細。
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 items-stretch">
          {/* Track 1: Long-Term Track */}
          <article className="flex flex-col justify-between border border-slate-200 bg-white p-6 space-y-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3">
                <div>
                  <div className="text-xs font-semibold text-sky-900">
                    軌道一 · 持有期間：{data.longTrack.holdingPeriod}
                  </div>
                  <h3 className="mt-1 text-lg font-semibold text-slate-900">
                    {data.longTrack.trackName}
                  </h3>
                </div>
                <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${statusTextClass(data.longTrack.status)}`}>
                  {statusLabel(data.longTrack.status)}
                </span>
              </div>

              <div className="space-y-1.5 text-sm text-slate-700">
                <div className="text-xs font-medium text-slate-500">訊號依據與誠實判讀</div>
                <p className="leading-relaxed">
                  47 日線嚴格以 ±2% 劃分：±2% 內標「待回測 47 日線」（尚無止跌確認欄位）、小於 -2% 標「跌破47日線・等待止跌」、大於 +2% 標「站上47日線」。SEC 或基本面欄位缺漏時誠實標示為部分通過。
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4 border-y border-slate-100 py-4 sm:grid-cols-4">
                <div>
                  <div className="text-xs text-slate-500">待回測 47 日線 (±2%)</div>
                  <div className="mt-1 font-mono-tabular text-xl font-semibold text-sky-900">
                    {data.longTrack.status === 'no_data' ? '無數據' : longSummary.retestZone}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">跌破47日線・等止跌</div>
                  <div className="mt-1 font-mono-tabular text-xl font-semibold text-rose-700">
                    {data.longTrack.status === 'no_data' ? '無數據' : longSummary.belowSma47}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">站上47日線 (&gt;+2%)</div>
                  <div className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
                    {data.longTrack.status === 'no_data' ? '無數據' : longSummary.aboveSma47}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">有效抓取 / SEC 已驗</div>
                  <div className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
                    {data.longTrack.status === 'no_data'
                      ? '無數據'
                      : `${longSummary.ok} / ${longSummary.total}`}
                  </div>
                  <div className="mt-0.5 font-mono-tabular text-[11px] text-slate-500">
                    SEC 已驗 {longSummary.secVerified}/{longSummary.total} · 預設池 {DEFAULT_LONG_TRACK_TICKERS.length} 檔
                  </div>
                </div>
              </div>

              <div className="text-xs text-slate-500 space-y-1">
                <div>
                  資料來源：yfinance（價格/SMA47/基本面）· SEC EDGAR（財報申報）· 更新日期：{fmtDate(data.longTrack.updatedAt)}
                </div>
                {data.longTrack.reason && (
                  <div className="text-rose-700">說明：{data.longTrack.reason}</div>
                )}
              </div>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => onNavigate('long')}
                className="inline-flex items-center gap-2 bg-slate-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                進入長線軌專區（持有 ≥ 15 日）
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </article>

          {/* Track 2: Short-Term Track */}
          <article className="flex flex-col justify-between border border-slate-200 bg-white p-6 space-y-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3">
                <div>
                  <div className="text-xs font-semibold text-amber-800">
                    軌道二 · 持有期間：{data.shortTrack.holdingPeriod}
                  </div>
                  <h3 className="mt-1 text-lg font-semibold text-slate-900">
                    {data.shortTrack.trackName}
                  </h3>
                </div>
                <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${statusTextClass(data.shortTrack.status)}`}>
                  {statusLabel(data.shortTrack.status)}
                </span>
              </div>

              <div className="space-y-1.5 text-sm text-slate-700">
                <div className="text-xs font-medium text-slate-500">訊號依據</div>
                <p className="leading-relaxed">{data.shortTrack.signalDefinition}</p>
              </div>

              <div className="grid grid-cols-3 gap-4 border-y border-slate-100 py-4">
                <div>
                  <div className="text-xs text-slate-500">資金流入訊號</div>
                  <div className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
                    {data.shortTrack.status === 'no_data' ? '無數據' : shortInflow}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">資金流出警戒</div>
                  <div className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
                    {data.shortTrack.status === 'no_data' ? '無數據' : shortOutflow}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">有效抓取標的</div>
                  <div className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
                    {data.shortTrack.status === 'no_data'
                      ? '無數據'
                      : `${shortOk} / ${data.shortTrack.items.length}`}
                  </div>
                  <div className="mt-0.5 font-mono-tabular text-[11px] text-slate-500">
                    預設池 {DEFAULT_SHORT_TRACK_TICKERS.length} 檔
                  </div>
                </div>
              </div>

              <div className="text-xs text-slate-500 space-y-1">
                <div>
                  資料來源：yfinance（價量/CMF/OBV）· Yahoo 選擇權鏈（盤後快照，僅顯示不進訊號）· 更新日期：{fmtDate(data.shortTrack.updatedAt)}
                </div>
                {data.shortTrack.reason && (
                  <div className="text-rose-700">說明：{data.shortTrack.reason}</div>
                )}
              </div>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => onNavigate('short')}
                className="inline-flex items-center gap-2 border border-slate-900 bg-white px-4 py-2 text-xs font-medium text-slate-900 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                進入短線軌專區（持有 1–5 日）
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </article>
        </div>
      </section>

      {/* Data Sources Audit Table */}
      <section className="space-y-3">
        <div className="border-b border-slate-200 pb-2">
          <h2 className="text-base font-semibold text-slate-900">外部數據來源狀態查核</h2>
          <p className="text-xs text-slate-500">每項來源皆標示實際更新日期；無法抓取時顯示「無數據」與原因（原 OCC HTTP 406 僅保留查核紀錄，不拖累整體狀態）。</p>
        </div>

        <div className="overflow-x-auto border border-slate-200">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-4 py-3">數據來源</th>
                <th className="px-4 py-3">狀態</th>
                <th className="px-4 py-3">更新日期</th>
                <th className="px-4 py-3">說明 / 無數據原因</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {sourceList.map((src) => (
                <tr key={src.name} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">{src.name}</td>
                  <td className={`px-4 py-3 text-xs font-semibold whitespace-nowrap ${statusTextClass(src.status)}`}>
                    {statusLabel(src.status)}
                  </td>
                  <td className="px-4 py-3 font-mono-tabular text-xs text-slate-700 whitespace-nowrap">
                    {fmtDate(src.updatedAt)}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {src.reason ? src.reason : '數據正常取得'}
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
