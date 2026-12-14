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

export interface LongFundamentals {
  forwardPe: number | null;
  trailingPe: number | null;
  roePct: number | null;
  revenueGrowthPct: number | null;
  grossMarginPct: number | null;
  debtToEquity: number | null;
  marketCapUsd: number | null;
  passesFilter: boolean | null;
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
    occPcr: SourceStatus;
  };
  macro: MacroMetric[];
  occPcr: OccPcrData;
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
