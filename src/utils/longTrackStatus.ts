import type { LongTrackItem } from '../types/market';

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

export interface LongTrackEvaluation {
  primaryCategory: LongPrimaryCategory;
  positionStatus: LongPositionStatus;
  positionLabel: string;
  positionClassName: string;
  positionDetailNote: string;
  fundamentalStatus: LongFundamentalStatus;
  fundamentalLabel: string;
  fundamentalClassName: string;
  verifiedFields: string[];
  missingFields: string[];
  secAvailable: boolean;
  isDeepBelow: boolean;
}

export const SMA47_SUPPORT_BAND_PCT = 2.0;

/**
 * Evaluates a Long-Term Track item purely from actual fetched metrics
 * (deviationFromSma47Pct, fundamentals fields, and secFiling.status).
 *
 * Strict ±2% position thresholds:
 * - -2% <= dev <= +2%: 待回測 47 日線 (honestly notes no stop-drop confirmation metric exists yet)
 * - dev < -2%: 跌破47日線・等待止跌
 * - dev > +2%: 站上47日線
 *
 * Honest fundamental + SEC verification:
 * - Never claims unconditional 「基本面通過」 when SEC is no_data or any yfinance metric is missing.
 */
export function evaluateLongTrackItem(item: LongTrackItem): LongTrackEvaluation {
  const dev = item.deviationFromSma47Pct;
  const secAvailable = item.secFiling.status === 'ok';
  const f = item.fundamentals;

  // 1. Verified vs missing fundamental fields
  const verifiedFields: string[] = [];
  const missingFields: string[] = [];

  if (f.roePct !== null) {
    verifiedFields.push(`ROE (${f.roePct.toFixed(1)}%)`);
  } else {
    missingFields.push('ROE');
  }

  if (f.revenueGrowthPct !== null) {
    verifiedFields.push(`營收年增 (${f.revenueGrowthPct >= 0 ? '+' : ''}${f.revenueGrowthPct.toFixed(1)}%)`);
  } else {
    missingFields.push('營收年增');
  }

  if (f.forwardPe !== null) {
    verifiedFields.push(`Fwd P/E (${f.forwardPe.toFixed(1)}x)`);
  } else {
    missingFields.push('Fwd P/E');
  }

  const missingYfCount = missingFields.length;

  if (secAvailable) {
    verifiedFields.push(`SEC 申報 (${item.secFiling.latestForm ?? '已取得'})`);
  } else {
    missingFields.push('SEC 申報');
  }

  // 2. Position relative to 47-day SMA (strict ±2%)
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

  if (item.status === 'no_data' || f.passesFilter === null || (verifiedFields.length === 0)) {
    fundamentalStatus = 'no_data';
    fundamentalLabel = '基本面無數據';
    fundamentalClassName = 'text-rose-700';
  } else if (f.passesFilter === false) {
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

  // 4. Unified primary category (mutually exclusive across all cards)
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
