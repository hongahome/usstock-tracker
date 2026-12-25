/**
 * Canonical default ticker universes for usstock-tracker.
 * Kept strictly synchronized with scripts/fetch_usstock_data.py.
 *
 * - DEFAULT_LONG_TRACK_TICKERS: 214 liquid, quality large/mid-cap US equities
 *   across all 11 GICS sectors (hold >= 15 days, fundamental + SMA47 + SEC EDGAR).
 * - DEFAULT_SHORT_TRACK_TICKERS: 200 high-volume, options-active equities and
 *   standard 1x non-leveraged ETFs (hold 1-5 days, RVOL / CMF / OBV / CLV).
 */

export const DEFAULT_LONG_TRACK_TICKERS: readonly string[] = [
  // Preserved original 14 tickers
  'AAPL', 'MSFT', 'GOOGL', 'AMZN', 'META', 'NVDA', 'BRK-B',
  'JPM', 'UNH', 'LLY', 'AVGO', 'COST', 'V', 'MA',

  // Information Technology & Semiconductors (32)
  'ORCL', 'CRM', 'ADBE', 'ACN', 'CSCO', 'IBM', 'INTU', 'NOW',
  'TXN', 'QCOM', 'AMAT', 'LRCX', 'KLAC', 'ADI', 'MU', 'AMD',
  'SNPS', 'CDNS', 'PANW', 'CRWD', 'FTNT', 'ANET', 'APH', 'MSI',
  'ROP', 'FICO', 'IT', 'ADSK', 'WDAY', 'TEAM', 'DDOG', 'CTSH',

  // Health Care (26)
  'JNJ', 'ABBV', 'MRK', 'TMO', 'ABT', 'DHR', 'AMGN', 'PFE',
  'ISRG', 'SYK', 'BSX', 'VRTX', 'REGN', 'GILD', 'BMY', 'CI',
  'ELV', 'HCA', 'CVS', 'MCK', 'COR', 'ZTS', 'IDXX', 'EW',
  'BDX', 'A',

  // Financials (26)
  'BAC', 'WFC', 'GS', 'MS', 'BLK', 'SCHW', 'AXP', 'SPGI',
  'MCO', 'ICE', 'CME', 'CB', 'PGR', 'TRV', 'AFL', 'ALL',
  'MMC', 'AON', 'AJG', 'USB', 'PNC', 'TFC', 'COF', 'BK',
  'MET', 'PRU',

  // Industrials & Aerospace/Defense (28)
  'GE', 'CAT', 'RTX', 'HON', 'UNP', 'UPS', 'DE', 'LMT',
  'NOC', 'GD', 'ETN', 'ITW', 'EMR', 'PH', 'TDG', 'WM',
  'RSG', 'CSX', 'NSC', 'FDX', 'CTAS', 'PCAR', 'GWW', 'FAST',
  'URI', 'ODFL', 'TT', 'CARR',

  // Consumer Discretionary (20)
  'HD', 'LOW', 'MCD', 'SBUX', 'NKE', 'TJX', 'BKNG', 'MAR',
  'HLT', 'CMG', 'ORLY', 'AZO', 'ROST', 'DHI', 'LEN', 'NVR',
  'GM', 'F', 'TSLA', 'YUM',

  // Consumer Staples (16)
  'WMT', 'PG', 'KO', 'PEP', 'PM', 'MO', 'MDLZ', 'CL',
  'TGT', 'KR', 'SYY', 'GIS', 'HSY', 'KMB', 'STZ', 'MNST',

  // Communication Services (8)
  'NFLX', 'DIS', 'CMCSA', 'TMUS', 'VZ', 'T', 'CHTR', 'TTWO',

  // Energy (10)
  'XOM', 'CVX', 'COP', 'EOG', 'SLB', 'MPC', 'PSX', 'VLO',
  'WMB', 'KMI',

  // Materials (7)
  'LIN', 'SHW', 'APD', 'ECL', 'FCX', 'NEM', 'VMC',

  // Utilities (7)
  'NEE', 'SO', 'DUK', 'CEG', 'AEP', 'SRE', 'D',

  // Real Estate / REITs (6)
  'PLD', 'AMT', 'EQIX', 'WELL', 'SPG', 'O',

  // Industrial Automation / IPC / Machine Vision (6)
  'ROK', 'ZBRA', 'CGNX', 'TER', 'DGII', 'MRCY',

  // Data Center Power / Thermal & Optical Communications (8)
  'GEV', 'HUBB', 'NVT', 'MOD', 'COHR', 'LITE', 'CRDO', 'GLW',
];

export const DEFAULT_SHORT_TRACK_TICKERS: readonly string[] = [
  // Preserved original 14 tickers
  'NVDA', 'TSLA', 'AMD', 'PLTR', 'META', 'AMZN', 'COIN',
  'NFLX', 'ARM', 'MU', 'AVGO', 'MSFT', 'SPY', 'QQQ',

  // Standard 1x Non-Leveraged Benchmark & Sector ETFs (18)
  'IWM', 'DIA', 'SMH', 'XLK', 'XLF', 'XLE', 'XLV', 'XLI',
  'XLY', 'XLP', 'XLU', 'XLC', 'XLB', 'XBI', 'KRE', 'TLT',
  'GLD', 'SLV',

  // Mega-Cap Tech, AI, Semiconductors & Hardware (28)
  'AAPL', 'GOOGL', 'ORCL', 'CRM', 'ADBE', 'CSCO', 'INTC', 'QCOM',
  'TXN', 'AMAT', 'LRCX', 'KLAC', 'MRVL', 'ON', 'MCHP', 'ADI',
  'NXPI', 'TSM', 'ASML', 'DELL', 'HPE', 'SMCI', 'ANET', 'VRT',
  'VST', 'CEG', 'IBM', 'HPQ',

  // Cloud, Cybersecurity, SaaS & High-Beta Software (24)
  'CRWD', 'PANW', 'FTNT', 'ZS', 'NET', 'SNOW', 'DDOG', 'MDB',
  'SHOP', 'NOW', 'WDAY', 'INTU', 'ADSK', 'TEAM', 'APP', 'TTD',
  'U', 'RBLX', 'PATH', 'DOCU', 'TWLO', 'OKTA', 'GTLB', 'CFLT',

  // Fintech, Crypto-Linked & High-Volume Financials (22)
  'JPM', 'BAC', 'WFC', 'C', 'GS', 'MS', 'SCHW', 'V',
  'MA', 'AXP', 'PYPL', 'XYZ', 'HOOD', 'SOFI', 'AFRM', 'UPST',
  'MSTR', 'MARA', 'RIOT', 'CLSK', 'NU', 'BLK',

  // Consumer, Internet Platforms, Retail & Mobility/Travel (28)
  'UBER', 'LYFT', 'DASH', 'ABNB', 'BKNG', 'EXPE', 'DIS', 'SPOT',
  'ROKU', 'SNAP', 'PINS', 'RDDT', 'DKNG', 'WMT', 'COST', 'TGT',
  'HD', 'LOW', 'NKE', 'LULU', 'SBUX', 'MCD', 'CMG', 'CVNA',
  'GM', 'F', 'RIVN', 'ONON',

  // Airlines, Cruise, Industrials, Defense & Momentum (18)
  'BA', 'GE', 'CAT', 'DE', 'LMT', 'RTX', 'HON', 'UPS',
  'FDX', 'UNP', 'DAL', 'UAL', 'RCL', 'CCL', 'RKLB', 'AXON',
  'ETN', 'URI',

  // Health Care & High-Beta Biotech (18)
  'LLY', 'UNH', 'NVO', 'JNJ', 'ABBV', 'MRK', 'PFE', 'BMY',
  'AMGN', 'GILD', 'ISRG', 'VRTX', 'REGN', 'MRNA', 'HIMS', 'VKTX',
  'CVS', 'TMO',

  // Energy, Power/Nuclear, Metals & Materials (16)
  'XOM', 'CVX', 'COP', 'SLB', 'HAL', 'OXY', 'EOG', 'MPC',
  'VLO', 'FCX', 'NEM', 'NUE', 'AA', 'CCJ', 'FSLR', 'ENPH',

  // Global Liquid ADRs & Telecom/Media Flow Leaders (14)
  'BABA', 'PDD', 'JD', 'BIDU', 'FUTU', 'SE', 'MELI', 'CPNG',
  'T', 'VZ', 'TMUS', 'CMCSA', 'WBD', 'TTWO',
];
