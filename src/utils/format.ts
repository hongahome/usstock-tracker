export function fmtNumber(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '無數據';
  }
  return value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function fmtPrice(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '無數據';
  }
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function fmtPercent(value: number | null | undefined, showSign = true): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '無數據';
  }
  const sign = showSign && value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

export function fmtCompactUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '無數據';
  }
  const sign = value < 0 ? '-' : '';
  const absVal = Math.abs(value);
  if (absVal >= 1e12) return `${sign}$${(absVal / 1e12).toFixed(2)}T`;
  if (absVal >= 1e9) return `${sign}$${(absVal / 1e9).toFixed(2)}B`;
  if (absVal >= 1e6) return `${sign}$${(absVal / 1e6).toFixed(1)}M`;
  return `${sign}$${absVal.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

export function fmtCompactInt(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '無數據';
  }
  if (value >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (value >= 1e3) return `${(value / 1e3).toFixed(1)}K`;
  return value.toLocaleString('en-US');
}

export function fmtDate(value: string | null | undefined): string {
  if (!value || !value.trim()) {
    return '無數據';
  }
  return value;
}

export function statusLabel(status: 'ok' | 'partial' | 'no_data'): string {
  if (status === 'ok') return '已取得';
  if (status === 'partial') return '部分數據';
  return '無數據';
}

export function statusTextClass(status: 'ok' | 'partial' | 'no_data'): string {
  if (status === 'ok') return 'text-emerald-700';
  if (status === 'partial') return 'text-amber-700';
  return 'text-rose-700';
}
