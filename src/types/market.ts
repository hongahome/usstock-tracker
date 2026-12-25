export type DataStatus = 'ok' | 'partial' | 'no_data';

export interface SourceStatus {
  name: string;
  status: DataStatus;
  updatedAt: string | null;
  reason: string | null;
  url: string;
}

export interface MacroMetric {
  seriesId: string;
  label: string;
  unit: string;
  value: number | null;
  change: number | null;
  observationDate: string | null;
  source: string;
  updatedAt: string | null;
  status: 'ok' | 'no_data';
  reason: string | null;
}

export interface OccPcrData {
  status: 'ok' | 'no_data';
  reason: string | null;
  source: string;
  tradeDate: string | null;
  updatedAt: string | null;
  equityPutCallRatio: number | null;
  indexPutCallRatio: number | null;
  totalPutCallRatio: number | null;
  totalCallsVolume: number | null;
  totalPutsVolume: number | null;
}

export interface SecFilingInfo {
  status: 'ok' | 'no_data';
  reason: string | null;
  cik: string | null;
  latestForm: string | null;
  filingDate: string | null;
  reportDate: string | null;
  documentUrl: string | null;
  source: string;
}

export type LongPassType = 'standard' | 'growth';

export interface LongFundamentals {
  forwardPe: number | null;
  trailingPe: number | null;
  roePct: number | null;
  roeDistorted?: boolean;
  roeDistortedRawPct?: number | null;
  revenueGrowthPct: number | null;
  grossMarginPct: number | null;
  debtToEquity: number | null;
  marketCapUsd: number | null;
  freeCashflowUsd?: number | null;
  operatingMarginPct?: number | null;
  pegRatio?: number | null;
  passesFilter: boolean | null;
  passType?: LongPassType | null;
  trackLabel?: string | null;
  filterReasons: string[];
}

export interface LongTrackItem {
  symbol: string;
  companyName: string | null;
  sector: string | null;
  status: 'ok' | 'no_data';
  reason: string | null;
  price: number | null;
  priceDate: string | null;
  sma47: number | null;
  deviationFromSma47Pct: number | null;
  sma47Slope5dPct: number | null;
  leftSideZone: 'in_zone' | 'above_sma47' | 'deep_below' | 'no_data';
  fundamentals: LongFundamentals;
  signalVerdict: 'qualified' | 'watch' | 'not_qualified' | 'no_data';
  signalBasis: string[];
  secFiling: SecFilingInfo;
  priceSource: string;
  updatedAt: string | null;
}

export interface OptionWall {
  strike: number;
  openInterest: number;
}

export type IvRankStatus = 'accumulating' | 'reference' | 'full_year' | 'flat_range' | 'no_data';

export interface SymbolOptionsData {
  status: 'ok' | 'no_data';
  reason: string | null;
  expirationDate: string | null;
  callVolume: number | null;
  putVolume: number | null;
  putCallVolumeRatio: number | null;
  callOpenInterest: number | null;
  putOpenInterest: number | null;
  putCallOiRatio: number | null;
  approxIvPct: number | null;
  approxIvNote: string | null;
  callWall: OptionWall | null;
  putWall: OptionWall | null;
  ivRank: number | null;
  ivRankStatus: IvRankStatus;
  ivHistoryDays: number;
  daysToReference: number;
  daysToFullYear: number;
  ivLowPct: number | null;
  ivHighPct: number | null;
  source: string;
  snapshotDate: string | null;
}

export interface OptionsCoverage {
  attempted: number;
  succeeded: number;
  failed: number;
  elapsedSeconds: number | null;
}

export interface OptionsAggregate {
  totalCallVolume: number | null;
  totalPutVolume: number | null;
  putCallVolumeRatio: number | null;
  totalCallOpenInterest: number | null;
  totalPutOpenInterest: number | null;
  putCallOiRatio: number | null;
  medianApproxIvPct: number | null;
  ivSampleCount: number;
}

export interface OptionsSummary {
  status: DataStatus;
  reason: string | null;
  source: string;
  historyFile: string;
  scope: string;
  scopeLabel: string;
  approxIvMethod: string;
  wallTieBreakRule: string;
  countingBasis: string;
  tradeDate: string | null;
  updatedAt: string | null;
  accumulatedDays: number;
  firstSnapshotDate: string | null;
  latestSnapshotDate: string | null;
  referenceMinDays: number;
  fullYearDays: number;
  daysToReference: number;
  daysToFullYear: number;
  ivRankReady: boolean;
  snapshotDates: string[];
  nonCapturedWeekdays: string[];
  nonCapturedWeekdaysNote: string;
  coverage: OptionsCoverage;
  aggregate: OptionsAggregate;
  historyError: string | null;
}

export interface OptionsHistorySnapshotItem {
  status: 'ok' | 'no_data';
  reason: string | null;
  expirationDate: string | null;
  spotPrice: number | null;
  callVolume: number | null;
  putVolume: number | null;
  putCallVolumeRatio: number | null;
  callOpenInterest: number | null;
  putOpenInterest: number | null;
  putCallOiRatio: number | null;
  approxIvPct: number | null;
  callWall: OptionWall | null;
  putWall: OptionWall | null;
}

export interface OptionsHistorySnapshot {
  snapshotDate: string;
  generatedAtUtc: string | null;
  generatedAtTaipei: string | null;
  coverage: OptionsCoverage;
  aggregate: OptionsAggregate;
  items: Record<string, OptionsHistorySnapshotItem>;
}

export interface OptionsHistoryFile {
  schemaVersion: string;
  source: string;
  approxIvMethod: string;
  wallTieBreakRule: string;
  ivRankThresholds: {
    referenceMinDays: number;
    fullYearDays: number;
    countingBasis: string;
  };
  updatedAtUtc: string | null;
  updatedAtTaipei: string | null;
  snapshotDates: string[];
  snapshots: OptionsHistorySnapshot[];
}

export interface ShortTrackItem {
  symbol: string;
  companyName: string | null;
  status: 'ok' | 'no_data';
  reason: string | null;
  price: number | null;
  change1dPct: number | null;
  change5dPct: number | null;
  priceDate: string | null;
  volume: number | null;
  avgVolume20d: number | null;
  relativeVolume: number | null;
  cmf20: number | null;
  obvTrend5d: 'rising' | 'falling' | 'flat' | 'no_data';
  closeLocationValue: number | null;
  dollarVolumeUsd: number | null;
  signalVerdict: 'inflow_signal' | 'neutral' | 'outflow_warning' | 'no_data';
  signalBasis: string[];
  source: string;
  updatedAt: string | null;
  options?: SymbolOptionsData;
}

export interface MarketDataPayload {
  schemaVersion: string;
  generatedAtUtc: string | null;
  generatedAtTaipei: string | null;
  pipelineStatus: 'ready' | 'partial' | 'no_data';
  pipelineNote: string;
  sources: {
    fred: SourceStatus;
    yfinance: SourceStatus;
    secEdgar: SourceStatus;
    yahooOptions?: SourceStatus;
    occPcr: SourceStatus;
  };
  macro: MacroMetric[];
  occPcr: OccPcrData;
  optionsSummary?: OptionsSummary;
  longTrack: {
    trackId: 'long_term';
    trackName: string;
    holdingPeriod: string;
    signalDefinition: string;
    updatedAt: string | null;
    status: DataStatus;
    reason: string | null;
    items: LongTrackItem[];
  };
  shortTrack: {
    trackId: 'short_term';
    trackName: string;
    holdingPeriod: string;
    signalDefinition: string;
    updatedAt: string | null;
    status: DataStatus;
    reason: string | null;
    items: ShortTrackItem[];
  };
}

export type TrackType = 'long_term' | 'short_term';

export interface PrivateTrackNote {
  id: string;
  uid: string;
  track: TrackType;
  symbol: string;
  holdingRule: string;
  memo: string;
  createdAt: string;
  updatedAt: string;
}
