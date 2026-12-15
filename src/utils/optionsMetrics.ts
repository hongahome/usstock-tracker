import type {
  MarketDataPayload,
  OptionsHistoryFile,
  OptionsSummary,
  OptionWall,
  SourceStatus,
  SymbolOptionsData,
} from '../types/market';
import { fmtCompactInt } from './format';

export const IV_RANK_REFERENCE_MIN_DAYS = 21;
export const IV_RANK_FULL_YEAR_DAYS = 252;

const DEFAULT_APPROX_IV_METHOD =
  '最近到期日（>= 美股交易日）中，最接近現價（偏離 <= 15%）之 ATM Call 與 Put impliedVolatility 平均（過濾 IV < 0.5% 或 > 500% 之異常值）；此為概略值，非官方 IV。';

const DEFAULT_WALL_TIE_BREAK_RULE =
  '同一到期日最大未平倉量（OI > 0）→ 成交量較高 → 履約價距離現價較近 → Call 取較高履約價 / Put 取較低履約價。';

const DEFAULT_COUNTING_BASIS =
  '以有成功選擇權快照之美股交易日計（非台北產出日）；同一交易日或週末重跑採 upsert 覆蓋，不重複計天。';

const DEFAULT_NON_CAPTURED_NOTE =
  '清單為首尾快照間未記錄之週一至週五（含美股休市假日與可能之排程缺漏，並非全屬異常）。';

export function isValidOptionsHistoryFile(obj: unknown): obj is OptionsHistoryFile {
  if (!obj || typeof obj !== 'object') return false;
  const candidate = obj as Record<string, unknown>;
  return (
    typeof candidate.schemaVersion === 'string' &&
    Array.isArray(candidate.snapshotDates) &&
    Array.isArray(candidate.snapshots)
  );
}

/**
 * Pure UTC calculation of Mon-Fri dates strictly between first and last snapshotDate
 * that do not appear in snapshotDates. Includes US market holidays as well as any missed runs.
 */
export function listNonCapturedWeekdays(snapshotDates: string[]): string[] {
  if (snapshotDates.length < 2) return [];
  const ordered = Array.from(new Set(snapshotDates)).sort();
  const captured = new Set(ordered);
  const start = new Date(`${ordered[0]}T00:00:00Z`);
  const end = new Date(`${ordered[ordered.length - 1]}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];

  const gaps: string[] = [];
  const cur = new Date(start.getTime() + 86_400_000);
  while (cur.getTime() < end.getTime()) {
    const day = cur.getUTCDay();
    if (day >= 1 && day <= 5) {
      const iso = cur.toISOString().slice(0, 10);
      if (!captured.has(iso)) {
        gaps.push(iso);
      }
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return gaps;
}

/**
 * Resolve OptionsSummary with full backwards compatibility for older latest.json files
 * that predate the Yahoo Options Chain integration. Never fabricates numbers.
 */
export function resolveOptionsSummary(
  data: MarketDataPayload,
  history: OptionsHistoryFile | null,
  historyError: string | null = null,
): OptionsSummary {
  if (data.optionsSummary) {
    return {
      ...data.optionsSummary,
      historyError: data.optionsSummary.historyError ?? historyError,
    };
  }

  const snapshotDates = history?.snapshotDates ? [...history.snapshotDates].sort() : [];
  const accumulatedDays = snapshotDates.length;
  const firstSnapshotDate = accumulatedDays > 0 ? snapshotDates[0] : null;
  const latestSnapshotDate = accumulatedDays > 0 ? snapshotDates[accumulatedDays - 1] : null;
  const latestSnapshot =
    history && history.snapshots.length > 0
      ? history.snapshots[history.snapshots.length - 1]
      : null;

  const refMin = history?.ivRankThresholds?.referenceMinDays ?? IV_RANK_REFERENCE_MIN_DAYS;
  const fullYear = history?.ivRankThresholds?.fullYearDays ?? IV_RANK_FULL_YEAR_DAYS;
  const shortCount = data.shortTrack.items.length;

  return {
    status: latestSnapshot && latestSnapshot.coverage.succeeded > 0 ? 'partial' : 'no_data',
    reason:
      historyError ??
      (accumulatedDays === 0
        ? '尚未執行含 Yahoo 選擇權鏈之每日盤後快照（目前累積 0 個美股交易日，不編造任何數值）'
        : '目前讀取之 latest.json 尚未含選擇權摘要，僅顯示歷史快照檔累積狀態'),
    source: history?.source ?? 'Yahoo Finance (yfinance option_chain)',
    historyFile: 'data/options-history.json',
    scope: 'short_track_all',
    scopeLabel: `短線軌全池（${shortCount || 200} 檔）最近到期日（>= 美股交易日）`,
    approxIvMethod: history?.approxIvMethod ?? DEFAULT_APPROX_IV_METHOD,
    wallTieBreakRule: history?.wallTieBreakRule ?? DEFAULT_WALL_TIE_BREAK_RULE,
    countingBasis: history?.ivRankThresholds?.countingBasis ?? DEFAULT_COUNTING_BASIS,
    tradeDate: latestSnapshotDate,
    updatedAt: latestSnapshot?.generatedAtTaipei?.slice(0, 10) ?? null,
    accumulatedDays,
    firstSnapshotDate,
    latestSnapshotDate,
    referenceMinDays: refMin,
    fullYearDays: fullYear,
    daysToReference: Math.max(0, refMin - accumulatedDays),
    daysToFullYear: Math.max(0, fullYear - accumulatedDays),
    ivRankReady: accumulatedDays >= refMin,
    snapshotDates,
    nonCapturedWeekdays: listNonCapturedWeekdays(snapshotDates),
    nonCapturedWeekdaysNote: DEFAULT_NON_CAPTURED_NOTE,
    coverage: latestSnapshot?.coverage ?? {
      attempted: 0,
      succeeded: 0,
      failed: 0,
      elapsedSeconds: null,
    },
    aggregate: latestSnapshot?.aggregate ?? {
      totalCallVolume: null,
      totalPutVolume: null,
      putCallVolumeRatio: null,
      totalCallOpenInterest: null,
      totalPutOpenInterest: null,
      putCallOiRatio: null,
      medianApproxIvPct: null,
      ivSampleCount: 0,
    },
    historyError,
  };
}

export function resolveYahooOptionsSource(
  data: MarketDataPayload,
  summary: OptionsSummary,
): SourceStatus {
  if (data.sources.yahooOptions) {
    return data.sources.yahooOptions;
  }
  return {
    name: 'Yahoo Finance 選擇權鏈 (yfinance option_chain)',
    status: summary.status,
    updatedAt: summary.updatedAt,
    reason: summary.reason,
    url: 'https://finance.yahoo.com/',
  };
}

export interface IvRankDisplay {
  text: string;
  toneClass: string;
  detail: string;
}

/**
 * Honest IV Rank display formatting:
 * - Strictly hides numeric IV Rank when symbol IV history < 21 trading days.
 * - Explicitly marks 21..251 days as reference value (參考值).
 * - Explicitly marks max == min (flat_range) as no numeric value.
 */
export function formatIvRankDisplay(opt: SymbolOptionsData | undefined): IvRankDisplay {
  if (!opt || opt.status !== 'ok' || opt.approxIvPct === null) {
    return {
      text: '無數據',
      toneClass: 'text-slate-500',
      detail: opt?.reason ?? '尚無此標的之有效概略 IV 快照',
    };
  }

  if (opt.ivRankStatus === 'flat_range') {
    return {
      text: '無數據（區間高低相同）',
      toneClass: 'text-slate-500',
      detail: `累積 ${opt.ivHistoryDays} 日期間高低概略 IV 均為 ${
        opt.ivLowPct !== null ? `${opt.ivLowPct.toFixed(2)}%` : '無數據'
      }，分母為 0 不顯示數值`,
    };
  }

  if (
    opt.ivRankStatus === 'accumulating' ||
    opt.ivHistoryDays < IV_RANK_REFERENCE_MIN_DAYS ||
    opt.ivRank === null
  ) {
    const remainingRef = Math.max(0, IV_RANK_REFERENCE_MIN_DAYS - opt.ivHistoryDays);
    const remainingYear = Math.max(0, IV_RANK_FULL_YEAR_DAYS - opt.ivHistoryDays);
    return {
      text: `累積中（${opt.ivHistoryDays}/${IV_RANK_REFERENCE_MIN_DAYS} 日）`,
      toneClass: 'text-amber-800 font-medium',
      detail: `未滿 21 日不顯示數值 · 距 21 日參考門檻還差 ${remainingRef} 日，距 252 日完整一年還差 ${remainingYear} 日`,
    };
  }

  const rangeText =
    opt.ivLowPct !== null && opt.ivHighPct !== null
      ? `區間 ${opt.ivLowPct.toFixed(1)}%–${opt.ivHighPct.toFixed(1)}%`
      : '區間無數據';

  if (opt.ivRankStatus === 'full_year') {
    return {
      text: `${opt.ivRank.toFixed(1)}（完整一年）`,
      toneClass: 'text-emerald-700 font-semibold',
      detail: `以近 ${IV_RANK_FULL_YEAR_DAYS} 個美股交易日計算 · ${rangeText}`,
    };
  }

  return {
    text: `${opt.ivRank.toFixed(1)}（參考值）`,
    toneClass: 'text-sky-900 font-semibold',
    detail: `已累積 ${opt.ivHistoryDays}/${IV_RANK_FULL_YEAR_DAYS} 日（滿 21 日參考門檻；距完整一年還差 ${opt.daysToFullYear} 日）· ${rangeText}`,
  };
}

export function formatWallDisplay(wall: OptionWall | null | undefined): string {
  if (!wall) return '無數據';
  return `$${wall.strike.toFixed(2)}（OI ${fmtCompactInt(wall.openInterest)}）`;
}
