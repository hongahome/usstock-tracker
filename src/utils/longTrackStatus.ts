import type { LongFundamentals, LongPassType, LongTrackItem } from '../types/market';

export type LongPositionStatus =
  | 'retest_zone'
  | 'below_sma47'
  | 'above_sma47'
  | 'no_data';

export type LongFundamentalStatus =
  | 'passed_full'
  | 'partial_no_sec'
  | 'partial_missing_fields'
  | 'not_passed'
  | 'no_data';

export type LongPrimaryCategory =
  | 'retest_zone'
  | 'below_sma47'
  | 'above_sma47'
  | 'not_qualified'
  | 'no_data';

export const SMA47_SUPPORT_BAND_PCT = 2.0;

export const STD_ROE_PASS_PCT = 12.0;
export const STD_ROE_HARD_FLOOR_PCT = 10.0;
export const STD_REV_GROWTH_MIN_PCT = 0.0;
export const STD_FWD_PE_MAX = 45.0;

export const GROWTH_REV_GROWTH_MIN_PCT = 15.0;
export const GROWTH_GROSS_MARGIN_MIN_PCT = 35.0;
export const GROWTH_FWD_PE_MAX = 35.0;
export const GROWTH_PEG_MAX = 1.0;
export const GROWTH_MARKET_CAP_MIN_USD = 1_000_000_000;

export interface LongFundamentalsEvaluation {
  effectiveRoePct: number | null;
  roeDistorted: boolean;
  roeDistortedRawPct: number | null;
  pegRatio: number | null;
  passesFilter: boolean | null;
  passType: LongPassType | null;
  trackLabel: string | null;
  filterReasons: string[];
}

export interface LongTrackEvaluation {
  primaryCategory: LongPrimaryCategory;
  positionStatus: LongPositionStatus;
  positionLabel: string;
  positionClassName: string;
  positionDetailNote: string;
  fundamentalStatus: LongFundamentalStatus;
  fundamentalLabel: string;
  fundamentalClassName: string;
  passType: LongPassType | null;
  trackLabel: string | null;
  roeDistorted: boolean;
  pegRatio: number | null;
  filterReasons: string[];
  verifiedFields: string[];
  missingFields: string[];
  secAvailable: boolean;
  isDeepBelow: boolean;
}

function fmtUsdCompactSigned(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value) || !Number.isFinite(value)) {
    return '無數據';
  }
  const sign = value < 0 ? '-' : '';
  const av = Math.abs(value);
  if (av >= 1e9) return `${sign}$${(av / 1e9).toFixed(2)}B`;
  if (av >= 1e6) return `${sign}$${(av / 1e6).toFixed(1)}M`;
  return `${sign}$${Math.round(av).toLocaleString('en-US')}`;
}

/**
 * Pure 1:1 TypeScript mirror of scripts/long_fundamentals.py (Plan B: PEG Dual-Track).
 *
 * - Standard Path (unchanged): 3 checks (ROE >= 12%, RevGrowth >= 0%, 0 < Fwd P/E <= 45x),
 *   passes if passed >= max(1, available - 1) and (ROE is null or ROE >= 10%).
 * - ROE Distortion (stockholders' equity <= 0): ROE marked N/A, always routed to Growth Path.
 * - Growth Path (triggered when standard fails due to ROE < 10% or ROE distortion):
 *   All 6 must pass:
 *     1. Revenue Growth >= 15%
 *     2. Gross Margin >= 35%
 *     3. 0 < Forward P/E <= 35x
 *     4. PEG = Forward P/E / Revenue Growth (%) <= 1.0
 *     5. Market Cap >= $1B
 *     6. Guardrail: TTM FCF > 0 OR Operating Margin > 0% (if both missing => FAIL, never guess).
 */
export function evaluateLongFundamentals(f: LongFundamentals): LongFundamentalsEvaluation {
  const roeDistorted = f.roeDistorted === true;
  const roeDistortedRawPct = roeDistorted ? (f.roeDistortedRawPct ?? null) : null;
  const effectiveRoePct = roeDistorted ? null : f.roePct;

  const rev = f.revenueGrowthPct;
  const gm = f.grossMarginPct;
  const fpe = f.forwardPe;
  const mcap = f.marketCapUsd;
  const fcf = f.freeCashflowUsd ?? null;
  const opm = f.operatingMarginPct ?? null;

  let pegExact: number | null = null;
  let pegRatio: number | null = null;
  if (fpe !== null && fpe > 0 && rev !== null && rev > 0) {
    pegExact = fpe / rev;
    pegRatio = Math.round(pegExact * 100) / 100;
  }

  const filterReasons: string[] = [];
  const stdReasons: string[] = [];
  let checksAvailable = 0;
  let checksPassed = 0;

  if (!roeDistorted && effectiveRoePct !== null) {
    checksAvailable += 1;
    if (effectiveRoePct >= STD_ROE_PASS_PCT) {
      checksPassed += 1;
      stdReasons.push(`ROE ${effectiveRoePct.toFixed(1)}% ≥ 12%`);
    } else {
      stdReasons.push(`ROE ${effectiveRoePct.toFixed(1)}% 低於 12% 門檻`);
    }
  }

  if (rev !== null) {
    checksAvailable += 1;
    if (rev >= STD_REV_GROWTH_MIN_PCT) {
      checksPassed += 1;
      stdReasons.push(`營收年增 ${rev >= 0 ? '+' : ''}${rev.toFixed(1)}%（正向成長）`);
    } else {
      stdReasons.push(`營收年增 ${rev.toFixed(1)}%（衰退）`);
    }
  }

  if (fpe !== null) {
    checksAvailable += 1;
    if (fpe > 0 && fpe <= STD_FWD_PE_MAX) {
      checksPassed += 1;
      stdReasons.push(`Forward P/E ${fpe.toFixed(1)}x 處於合理區間`);
    } else {
      stdReasons.push(`Forward P/E ${fpe.toFixed(1)}x 偏高或為負`);
    }
  }

  let triggerGrowth = false;
  if (roeDistorted) {
    const rawNote =
      roeDistortedRawPct !== null
        ? `（原始 ROE ${roeDistortedRawPct.toFixed(1)}% 失真，標示不適用 N/A）`
        : '（ROE 失真，標示不適用 N/A）';
    filterReasons.push(`一般路徑不適用：股東權益 ≤ 0${rawNote}，轉入成長路徑評分`);
    triggerGrowth = true;
  } else if (checksAvailable === 0) {
    return {
      effectiveRoePct: null,
      roeDistorted: false,
      roeDistortedRawPct: null,
      pegRatio,
      passesFilter: null,
      passType: null,
      trackLabel: null,
      filterReasons: ['yfinance 未提供足夠基本面欄位（無法完成篩選）'],
    };
  } else {
    const corePassed = checksPassed >= Math.max(1, checksAvailable - 1);
    const roeHardFloorFailed =
      effectiveRoePct !== null && effectiveRoePct < STD_ROE_HARD_FLOOR_PCT;
    const standardPassed = corePassed && !roeHardFloorFailed;

    if (standardPassed) {
      filterReasons.push('一般路徑通過（三選二且未觸及 ROE < 10% 硬底線）');
      filterReasons.push(...stdReasons);
      return {
        effectiveRoePct,
        roeDistorted: false,
        roeDistortedRawPct: null,
        pegRatio,
        passesFilter: true,
        passType: 'standard',
        trackLabel: null,
        filterReasons,
      };
    }

    if (roeHardFloorFailed) {
      filterReasons.push(
        `一般路徑未通過（ROE ${effectiveRoePct.toFixed(1)}% < 10% 硬底線），改走成長路徑評分`,
      );
      triggerGrowth = true;
    } else {
      filterReasons.push('一般路徑未通過（非 ROE < 10% 硬底線或失真，不觸發成長路徑）');
      filterReasons.push(...stdReasons);
      return {
        effectiveRoePct,
        roeDistorted: false,
        roeDistortedRawPct: null,
        pegRatio,
        passesFilter: false,
        passType: null,
        trackLabel: null,
        filterReasons,
      };
    }
  }

  // Growth Path evaluation (all 6 criteria required)
  const growthPassedItems: string[] = [];
  const growthFailedItems: string[] = [];

  if (triggerGrowth) {
    // 1. Revenue Growth >= 15%
    if (rev === null) {
      growthFailedItems.push('營收年增無數據（需 ≥ 15%）');
    } else if (rev >= GROWTH_REV_GROWTH_MIN_PCT) {
      growthPassedItems.push(`營收年增 +${rev.toFixed(1)}% ≥ 15%`);
    } else {
      growthFailedItems.push(`營收年增 ${rev >= 0 ? '+' : ''}${rev.toFixed(1)}% < 15%`);
    }

    // 2. Gross Margin >= 35%
    if (gm === null) {
      growthFailedItems.push('毛利率無數據（需 ≥ 35%）');
    } else if (gm >= GROWTH_GROSS_MARGIN_MIN_PCT) {
      growthPassedItems.push(`毛利率 ${gm.toFixed(1)}% ≥ 35%`);
    } else {
      growthFailedItems.push(`毛利率 ${gm.toFixed(1)}% < 35%`);
    }

    // 3. 0 < Forward P/E <= 35x
    if (fpe === null) {
      growthFailedItems.push('Forward P/E 無數據（需 ≤ 35x）');
    } else if (fpe > 0 && fpe <= GROWTH_FWD_PE_MAX) {
      growthPassedItems.push(`Forward P/E ${fpe.toFixed(1)}x ≤ 35x`);
    } else {
      growthFailedItems.push(`Forward P/E ${fpe.toFixed(1)}x 超過 35x 或為負`);
    }

    // 4. PEG <= 1.0
    if (pegExact === null || pegRatio === null) {
      growthFailedItems.push('PEG 無法計算（缺 Forward P/E 或營收年增 ≤ 0%）');
    } else if (pegExact <= GROWTH_PEG_MAX) {
      growthPassedItems.push(`PEG ${pegRatio.toFixed(2)} ≤ 1.0`);
    } else {
      growthFailedItems.push(`PEG ${pegRatio.toFixed(2)} > 1.0`);
    }

    // 5. Market Cap >= $1B
    if (mcap === null) {
      growthFailedItems.push('市值無數據（需 ≥ $1B）');
    } else if (mcap >= GROWTH_MARKET_CAP_MIN_USD) {
      growthPassedItems.push(`市值 ${fmtUsdCompactSigned(mcap)} ≥ $1B`);
    } else {
      growthFailedItems.push(`市值 ${fmtUsdCompactSigned(mcap)} < $1B`);
    }

    // 6. Guardrail: TTM FCF > 0 OR Operating Margin > 0% (both missing => FAIL)
    const fcfStr = fmtUsdCompactSigned(fcf);
    const opmStr = opm !== null ? `${opm >= 0 ? '+' : ''}${opm.toFixed(1)}%` : '無數據';

    if (fcf === null && opm === null) {
      growthFailedItems.push('護欄資料不足（TTM 自由現金流與營業利益率皆無數據，成長路徑不通過）');
    } else {
      const fcfOk = fcf !== null && fcf > 0;
      const opmOk = opm !== null && opm > 0;
      if (fcfOk || opmOk) {
        const passedParts: string[] = [];
        if (fcfOk) passedParts.push(`TTM FCF ${fcfStr} > 0`);
        if (opmOk) passedParts.push(`營業利益率 ${opmStr} > 0%`);
        growthPassedItems.push(`護欄通過（${passedParts.join('、')}）`);
      } else {
        growthFailedItems.push(`護欄未通過（TTM FCF ${fcfStr}、營業利益率 ${opmStr} 均未 > 0）`);
      }
    }
  }

  if (growthFailedItems.length === 0) {
    filterReasons.push(`成長路徑通過（成長型）：${growthPassedItems.join('；')}`);
    return {
      effectiveRoePct,
      roeDistorted,
      roeDistortedRawPct,
      pegRatio,
      passesFilter: true,
      passType: 'growth',
      trackLabel: '成長型',
      filterReasons,
    };
  }

  filterReasons.push(`成長路徑未通過（被擋：${growthFailedItems.join('；')}）`);
  if (growthPassedItems.length > 0) {
    filterReasons.push(`成長路徑已符合項：${growthPassedItems.join('；')}`);
  }
  return {
    effectiveRoePct,
    roeDistorted,
    roeDistortedRawPct,
    pegRatio,
    passesFilter: false,
    passType: null,
    trackLabel: null,
    filterReasons,
  };
}

/**
 * Evaluates a Long-Term Track item purely from actual fetched metrics
 * (deviationFromSma47Pct, fundamentals fields with Plan B PEG Dual-Track, and secFiling.status).
 */
export function evaluateLongTrackItem(item: LongTrackItem): LongTrackEvaluation {
  const dev = item.deviationFromSma47Pct;
  const secAvailable = item.secFiling.status === 'ok';
  const f = item.fundamentals;
  const fundEval = evaluateLongFundamentals(f);

  // 1. Verified vs missing fundamental fields
  const verifiedFields: string[] = [];
  const missingFields: string[] = [];

  if (fundEval.passType === 'growth') {
    if (f.revenueGrowthPct !== null) {
      verifiedFields.push(
        `營收年增 (${f.revenueGrowthPct >= 0 ? '+' : ''}${f.revenueGrowthPct.toFixed(1)}%)`,
      );
    }
    if (f.grossMarginPct !== null) {
      verifiedFields.push(`毛利率 (${f.grossMarginPct.toFixed(1)}%)`);
    }
    if (f.forwardPe !== null) {
      verifiedFields.push(`Fwd P/E (${f.forwardPe.toFixed(1)}x)`);
    }
    if (fundEval.pegRatio !== null) {
      verifiedFields.push(`PEG (${fundEval.pegRatio.toFixed(2)})`);
    }
    if ((f.freeCashflowUsd ?? null) !== null && (f.freeCashflowUsd as number) > 0) {
      verifiedFields.push('TTM FCF > 0');
    }
    if ((f.operatingMarginPct ?? null) !== null && (f.operatingMarginPct as number) > 0) {
      verifiedFields.push(`營業利益率 (+${(f.operatingMarginPct as number).toFixed(1)}%)`);
    }
  } else {
    if (fundEval.roeDistorted) {
      verifiedFields.push('ROE (不適用 N/A · 股東權益 ≤ 0)');
    } else if (fundEval.effectiveRoePct !== null) {
      verifiedFields.push(`ROE (${fundEval.effectiveRoePct.toFixed(1)}%)`);
    } else {
      missingFields.push('ROE');
    }

    if (f.revenueGrowthPct !== null) {
      verifiedFields.push(
        `營收年增 (${f.revenueGrowthPct >= 0 ? '+' : ''}${f.revenueGrowthPct.toFixed(1)}%)`,
      );
    } else {
      missingFields.push('營收年增');
    }

    if (f.forwardPe !== null) {
      verifiedFields.push(`Fwd P/E (${f.forwardPe.toFixed(1)}x)`);
    } else {
      missingFields.push('Fwd P/E');
    }
  }

  const missingYfCount = missingFields.length;

  if (secAvailable) {
    verifiedFields.push(`SEC 申報 (${item.secFiling.latestForm ?? '已取得'})`);
  } else {
    missingFields.push('SEC 申報');
  }

  // 2. Position relative to 47-day SMA (strict ±2%, unchanged)
  let positionStatus: LongPositionStatus;
  let positionLabel: string;
  let positionClassName: string;
  let positionDetailNote: string;
  const isDeepBelow = dev !== null && dev < -8.0;

  if (item.status === 'no_data' || dev === null) {
    positionStatus = 'no_data';
    positionLabel = '無數據';
    positionClassName = 'text-rose-700 font-medium';
    positionDetailNote = item.reason ?? '缺少收盤價或 47 日均線數據，無法判定均線位階。';
  } else if (dev < -SMA47_SUPPORT_BAND_PCT) {
    positionStatus = 'below_sma47';
    positionLabel = '跌破47日線・等待止跌';
    positionClassName = isDeepBelow ? 'text-rose-700 font-semibold' : 'text-amber-800 font-semibold';
    positionDetailNote = `收盤低於 47 日線 ${Math.abs(dev).toFixed(2)}%（已跌破 -2% 支撐下緣）；目前系統無止跌確認欄位，請等待止跌訊號，勿視為接近進場。`;
  } else if (dev > SMA47_SUPPORT_BAND_PCT) {
    positionStatus = 'above_sma47';
    positionLabel = '站上47日線';
    positionClassName = 'text-slate-700 font-medium';
    positionDetailNote = `收盤高於 47 日線 +${dev.toFixed(2)}%（超過 +2% 支撐上緣），非 47 日線回測區間。`;
  } else {
    positionStatus = 'retest_zone';
    positionLabel = '待回測 47 日線';
    positionClassName = 'text-sky-800 font-semibold';
    positionDetailNote = `收盤位於 47 日線上下 2% 區間（偏離 ${dev >= 0 ? '+' : ''}${dev.toFixed(2)}%）；目前系統無止跌確認指標，尚未完成止跌確認。`;
  }

  // 3. Fundamental + SEC verification status
  let fundamentalStatus: LongFundamentalStatus;
  let fundamentalLabel: string;
  let fundamentalClassName: string;

  if (item.status === 'no_data' || fundEval.passesFilter === null || verifiedFields.length === 0) {
    fundamentalStatus = 'no_data';
    fundamentalLabel = '基本面無數據';
    fundamentalClassName = 'text-rose-700';
  } else if (fundEval.passesFilter === false) {
    fundamentalStatus = 'not_passed';
    fundamentalLabel = secAvailable ? '基本面未通過' : '基本面未通過・SEC 無數據';
    fundamentalClassName = 'text-slate-500';
  } else if (secAvailable && missingYfCount === 0) {
    fundamentalStatus = 'passed_full';
    fundamentalLabel = '基本面通過';
    fundamentalClassName = 'text-emerald-700 font-medium';
  } else if (!secAvailable && missingYfCount === 0) {
    fundamentalStatus = 'partial_no_sec';
    fundamentalLabel = '基本面部分通過・SEC 無數據';
    fundamentalClassName = 'text-amber-700';
  } else {
    fundamentalStatus = 'partial_missing_fields';
    const missingSummary = missingFields.join('、');
    fundamentalLabel = `基本面部分通過・缺 ${missingSummary}`;
    fundamentalClassName = 'text-amber-700';
  }

  // 4. Unified primary category (mutually exclusive across all cards; unchanged)
  let primaryCategory: LongPrimaryCategory;
  if (positionStatus === 'no_data' || fundamentalStatus === 'no_data') {
    primaryCategory = 'no_data';
  } else if (fundamentalStatus === 'not_passed') {
    primaryCategory = 'not_qualified';
  } else {
    primaryCategory = positionStatus;
  }

  return {
    primaryCategory,
    positionStatus,
    positionLabel,
    positionClassName,
    positionDetailNote,
    fundamentalStatus,
    fundamentalLabel,
    fundamentalClassName,
    passType: fundEval.passType,
    trackLabel: fundEval.trackLabel,
    roeDistorted: fundEval.roeDistorted,
    pegRatio: fundEval.pegRatio,
    filterReasons: fundEval.filterReasons,
    verifiedFields,
    missingFields,
    secAvailable,
    isDeepBelow,
  };
}

export interface LongTrackSummaryCounts {
  total: number;
  ok: number;
  retestZone: number;
  belowSma47: number;
  aboveSma47: number;
  notQualified: number;
  noData: number;
  secVerified: number;
  fundamentalFullPassed: number;
  fundamentalPartialNoSec: number;
  fundamentalPartialOther: number;
}

export function summarizeLongTrack(items: LongTrackItem[]): LongTrackSummaryCounts {
  const counts: LongTrackSummaryCounts = {
    total: items.length,
    ok: 0,
    retestZone: 0,
    belowSma47: 0,
    aboveSma47: 0,
    notQualified: 0,
    noData: 0,
    secVerified: 0,
    fundamentalFullPassed: 0,
    fundamentalPartialNoSec: 0,
    fundamentalPartialOther: 0,
  };

  for (const item of items) {
    if (item.status === 'ok') counts.ok += 1;
    const ev = evaluateLongTrackItem(item);
    if (ev.secAvailable) counts.secVerified += 1;

    if (ev.primaryCategory === 'retest_zone') counts.retestZone += 1;
    else if (ev.primaryCategory === 'below_sma47') counts.belowSma47 += 1;
    else if (ev.primaryCategory === 'above_sma47') counts.aboveSma47 += 1;
    else if (ev.primaryCategory === 'not_qualified') counts.notQualified += 1;
    else counts.noData += 1;

    if (ev.fundamentalStatus === 'passed_full') counts.fundamentalFullPassed += 1;
    else if (ev.fundamentalStatus === 'partial_no_sec') counts.fundamentalPartialNoSec += 1;
    else if (ev.fundamentalStatus === 'partial_missing_fields') counts.fundamentalPartialOther += 1;
  }

  return counts;
}
