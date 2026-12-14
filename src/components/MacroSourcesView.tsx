import { ExternalLink } from 'lucide-react';
import type { MarketDataPayload } from '../types/market';
import {
  fmtCompactInt,
  fmtDate,
  fmtNumber,
  statusLabel,
  statusTextClass,
} from '../utils/format';

interface MacroSourcesViewProps {
  data: MarketDataPayload;
}

export function MacroSourcesView({ data }: MacroSourcesViewProps) {
  const sourceEntries = [
    data.sources.fred,
    data.sources.yfinance,
    data.sources.secEdgar,
    data.sources.occPcr,
  ];

  return (
    <div className="space-y-8">
      <section className="border border-slate-200 bg-white p-6 space-y-2">
        <div className="text-xs font-semibold text-slate-600">
          四大數據來源總覽 · 每項數據均標示來源與更新日期
        </div>
        <h1 className="text-xl font-semibold text-slate-900">總經指標與外部來源查核</h1>
        <p className="text-sm text-slate-700">
          本系統串接 FRED、yfinance、SEC EDGAR 與 OCC PCR 四大來源。凡抓取失敗、未設定必要憑證或當日無公告者，一律顯示「無數據」並詳列原因，絕不推估或補造數值。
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

      {/* OCC Put/Call Ratio */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between border-b border-slate-200 pb-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">OCC 選擇權 Put/Call Ratio</h2>
            <p className="text-xs text-slate-500">
              來源：{data.occPcr.source} · 交易日期：{fmtDate(data.occPcr.tradeDate)} · 抓取日期：{fmtDate(data.occPcr.updatedAt)}
            </p>
          </div>
          <span className={`text-xs font-semibold ${statusTextClass(data.occPcr.status)}`}>
            {statusLabel(data.occPcr.status)}
          </span>
        </div>

        <div className="border border-slate-200 bg-white p-6 space-y-4">
          {data.occPcr.status !== 'ok' && (
            <div className="border border-rose-200 bg-rose-50/60 px-4 py-3 text-xs text-rose-800">
              無數據原因：{data.occPcr.reason ?? '無法從 OCC 端點取得有效成交量資料'}
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <div className="text-xs text-slate-500">Total Put/Call Ratio</div>
              <div className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
                {data.occPcr.totalPutCallRatio !== null ? fmtNumber(data.occPcr.totalPutCallRatio, 3) : '無數據'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Equity Put/Call Ratio</div>
              <div className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
                {data.occPcr.equityPutCallRatio !== null ? fmtNumber(data.occPcr.equityPutCallRatio, 3) : '無數據'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Index Put/Call Ratio</div>
              <div className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
                {data.occPcr.indexPutCallRatio !== null ? fmtNumber(data.occPcr.indexPutCallRatio, 3) : '無數據'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Total Calls 成交量</div>
              <div className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
                {fmtCompactInt(data.occPcr.totalCallsVolume)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Total Puts 成交量</div>
              <div className="mt-1 font-mono-tabular text-xl font-semibold text-slate-900">
                {fmtCompactInt(data.occPcr.totalPutsVolume)}
              </div>
            </div>
          </div>
        </div>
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
