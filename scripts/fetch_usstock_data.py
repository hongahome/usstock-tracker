#!/usr/bin/env python3
"""
usstock-tracker daily data pipeline.
Fetches real data from:
  1. FRED (VIX, US Treasury yields, Fed Funds)
  2. yfinance (US equities OHLCV, SMA47, fundamentals, money flow indicators)
  3. SEC EDGAR (latest 10-K / 10-Q / 8-K filings)
  4. OCC (Options Clearing Corporation Put/Call Ratio)

Scale & Reliability Architecture (~214 Long + ~200 Short tickers):
  - Deduplicates overlapping symbols across tracks before downloading.
  - Downloads 6-month daily OHLCV via chunked yf.download() batches with retry/backoff
    and per-symbol fallback so one failing ticker never interrupts the batch.
  - Fetches yfinance fundamentals/info with bounded concurrency + retry/backoff + cache.
  - Uses a persistent SEC EDGAR HTTP session with monotonic rate throttling (<= 6 req/s),
    single-fetch CIK map cache, and exponential backoff on 429/5xx.

Strict Data Integrity Policy:
  - Never fabricate or estimate missing numbers.
  - Missing or unreachable data sources are recorded as status="no_data" with an explicit reason.
"""

from __future__ import annotations

import csv
import io
import json
import math
import os
import random
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import requests
import yfinance as yf

from long_fundamentals import evaluate_long_fundamentals
from options_pipeline import (
    OPTIONS_SOURCE_NAME,
    OPTIONS_SOURCE_URL,
    build_aggregate_options_metrics,
    build_options_summary,
    compute_symbol_iv_rank,
    fetch_short_track_options,
    load_options_history,
    upsert_options_snapshot,
)

TAIPEI_TZ = timezone(timedelta(hours=8))

# 214 liquid, sector-diversified large/mid-cap US equities (Hold >= 15 days)
# Kept strictly synchronized with src/data/defaultTickers.ts
DEFAULT_LONG_TICKERS: list[str] = [
    # Preserved original 14 tickers
    "AAPL", "MSFT", "GOOGL", "AMZN", "META", "NVDA", "BRK-B",
    "JPM", "UNH", "LLY", "AVGO", "COST", "V", "MA",
    # Information Technology & Semiconductors (32)
    "ORCL", "CRM", "ADBE", "ACN", "CSCO", "IBM", "INTU", "NOW",
    "TXN", "QCOM", "AMAT", "LRCX", "KLAC", "ADI", "MU", "AMD",
    "SNPS", "CDNS", "PANW", "CRWD", "FTNT", "ANET", "APH", "MSI",
    "ROP", "FICO", "IT", "ADSK", "WDAY", "TEAM", "DDOG", "CTSH",
    # Health Care (26)
    "JNJ", "ABBV", "MRK", "TMO", "ABT", "DHR", "AMGN", "PFE",
    "ISRG", "SYK", "BSX", "VRTX", "REGN", "GILD", "BMY", "CI",
    "ELV", "HCA", "CVS", "MCK", "COR", "ZTS", "IDXX", "EW",
    "BDX", "A",
    # Financials (26)
    "BAC", "WFC", "GS", "MS", "BLK", "SCHW", "AXP", "SPGI",
    "MCO", "ICE", "CME", "CB", "PGR", "TRV", "AFL", "ALL",
    "MMC", "AON", "AJG", "USB", "PNC", "TFC", "COF", "BK",
    "MET", "PRU",
    # Industrials & Aerospace/Defense (28)
    "GE", "CAT", "RTX", "HON", "UNP", "UPS", "DE", "LMT",
    "NOC", "GD", "ETN", "ITW", "EMR", "PH", "TDG", "WM",
    "RSG", "CSX", "NSC", "FDX", "CTAS", "PCAR", "GWW", "FAST",
    "URI", "ODFL", "TT", "CARR",
    # Consumer Discretionary (20)
    "HD", "LOW", "MCD", "SBUX", "NKE", "TJX", "BKNG", "MAR",
    "HLT", "CMG", "ORLY", "AZO", "ROST", "DHI", "LEN", "NVR",
    "GM", "F", "TSLA", "YUM",
    # Consumer Staples (16)
    "WMT", "PG", "KO", "PEP", "PM", "MO", "MDLZ", "CL",
    "TGT", "KR", "SYY", "GIS", "HSY", "KMB", "STZ", "MNST",
    # Communication Services (8)
    "NFLX", "DIS", "CMCSA", "TMUS", "VZ", "T", "CHTR", "TTWO",
    # Energy (10)
    "XOM", "CVX", "COP", "EOG", "SLB", "MPC", "PSX", "VLO",
    "WMB", "KMI",
    # Materials (7)
    "LIN", "SHW", "APD", "ECL", "FCX", "NEM", "VMC",
    # Utilities (7)
    "NEE", "SO", "DUK", "CEG", "AEP", "SRE", "D",
    # Real Estate / REITs (6)
    "PLD", "AMT", "EQIX", "WELL", "SPG", "O",
    # Industrial Automation / IPC / Machine Vision (6)
    "ROK", "ZBRA", "CGNX", "TER", "DGII", "MRCY",
    # Data Center Power / Thermal & Optical Communications (8)
    "GEV", "HUBB", "NVT", "MOD", "COHR", "LITE", "CRDO", "GLW",
]

# 200 high-volume, options-active equities & standard 1x non-leveraged ETFs (Hold 1-5 days)
# Kept strictly synchronized with src/data/defaultTickers.ts
DEFAULT_SHORT_TICKERS: list[str] = [
    # Preserved original 14 tickers
    "NVDA", "TSLA", "AMD", "PLTR", "META", "AMZN", "COIN",
    "NFLX", "ARM", "MU", "AVGO", "MSFT", "SPY", "QQQ",
    # Standard 1x Non-Leveraged Benchmark & Sector ETFs (18)
    "IWM", "DIA", "SMH", "XLK", "XLF", "XLE", "XLV", "XLI",
    "XLY", "XLP", "XLU", "XLC", "XLB", "XBI", "KRE", "TLT",
    "GLD", "SLV",
    # Mega-Cap Tech, AI, Semiconductors & Hardware (28)
    "AAPL", "GOOGL", "ORCL", "CRM", "ADBE", "CSCO", "INTC", "QCOM",
    "TXN", "AMAT", "LRCX", "KLAC", "MRVL", "ON", "MCHP", "ADI",
    "NXPI", "TSM", "ASML", "DELL", "HPE", "SMCI", "ANET", "VRT",
    "VST", "CEG", "IBM", "HPQ",
    # Cloud, Cybersecurity, SaaS & High-Beta Software (24)
    "CRWD", "PANW", "FTNT", "ZS", "NET", "SNOW", "DDOG", "MDB",
    "SHOP", "NOW", "WDAY", "INTU", "ADSK", "TEAM", "APP", "TTD",
    "U", "RBLX", "PATH", "DOCU", "TWLO", "OKTA", "GTLB", "CFLT",
    # Fintech, Crypto-Linked & High-Volume Financials (22)
    "JPM", "BAC", "WFC", "C", "GS", "MS", "SCHW", "V",
    "MA", "AXP", "PYPL", "XYZ", "HOOD", "SOFI", "AFRM", "UPST",
    "MSTR", "MARA", "RIOT", "CLSK", "NU", "BLK",
    # Consumer, Internet Platforms, Retail & Mobility/Travel (28)
    "UBER", "LYFT", "DASH", "ABNB", "BKNG", "EXPE", "DIS", "SPOT",
    "ROKU", "SNAP", "PINS", "RDDT", "DKNG", "WMT", "COST", "TGT",
    "HD", "LOW", "NKE", "LULU", "SBUX", "MCD", "CMG", "CVNA",
    "GM", "F", "RIVN", "ONON",
    # Airlines, Cruise, Industrials, Defense & Momentum (18)
    "BA", "GE", "CAT", "DE", "LMT", "RTX", "HON", "UPS",
    "FDX", "UNP", "DAL", "UAL", "RCL", "CCL", "RKLB", "AXON",
    "ETN", "URI",
    # Health Care & High-Beta Biotech (18)
    "LLY", "UNH", "NVO", "JNJ", "ABBV", "MRK", "PFE", "BMY",
    "AMGN", "GILD", "ISRG", "VRTX", "REGN", "MRNA", "HIMS", "VKTX",
    "CVS", "TMO",
    # Energy, Power/Nuclear, Metals & Materials (16)
    "XOM", "CVX", "COP", "SLB", "HAL", "OXY", "EOG", "MPC",
    "VLO", "FCX", "NEM", "NUE", "AA", "CCJ", "FSLR", "ENPH",
    # Global Liquid ADRs & Telecom/Media Flow Leaders (14)
    "BABA", "PDD", "JD", "BIDU", "FUTU", "SE", "MELI", "CPNG",
    "T", "VZ", "TMUS", "CMCSA", "WBD", "TTWO",
]

FRED_SERIES = [
    {"seriesId": "VIXCLS", "label": "CBOE 波動率指數 (VIX)", "unit": "點"},
    {"seriesId": "DGS10", "label": "美國 10 年期公債殖利率", "unit": "%"},
    {"seriesId": "DGS2", "label": "美國 2 年期公債殖利率", "unit": "%"},
    {"seriesId": "T10Y2Y", "label": "美債 10Y-2Y 殖利率利差", "unit": "%"},
    {"seriesId": "FEDFUNDS", "label": "聯邦基金有效利率", "unit": "%"},
]

YF_BATCH_SIZE = 40
YF_BATCH_RETRIES = 3
YF_INFO_WORKERS = 6
YF_INFO_RETRIES = 2
SEC_MIN_INTERVAL_SEC = 0.17  # <= 6 req/s (SEC Fair Access cap is 10 req/s)
SEC_MAX_RETRIES = 3


def safe_float(value: Any, decimals: int = 4) -> float | None:
    if value is None:
        return None
    try:
        num = float(value)
        if math.isnan(num) or math.isinf(num):
            return None
        return round(num, decimals)
    except (TypeError, ValueError):
        return None


def dedupe_preserve_order(symbols: list[str]) -> list[str]:
    return list(dict.fromkeys(symbols))


def parse_tickers(env_name: str, defaults: list[str]) -> list[str]:
    raw = os.getenv(env_name, "").strip()
    if not raw:
        return dedupe_preserve_order(defaults)
    parsed = [t.strip().upper() for t in raw.split(",") if t.strip()]
    return dedupe_preserve_order(parsed) if parsed else dedupe_preserve_order(defaults)


def sleep_backoff(attempt: int, base: float = 1.5, cap: float = 12.0) -> None:
    delay = min(cap, base * (2 ** attempt)) + random.uniform(0.1, 0.5)
    time.sleep(delay)


def fetch_fred_series(series_id: str, label: str, unit: str, api_key: str, now_date: str) -> dict[str, Any]:
    """Fetch latest valid observation from FRED API (or public CSV fallback)."""
    if api_key:
        try:
            resp = requests.get(
                "https://api.stlouisfed.org/fred/series/observations",
                params={
                    "series_id": series_id,
                    "api_key": api_key,
                    "file_type": "json",
                    "sort_order": "desc",
                    "limit": 10,
                },
                timeout=15,
            )
            if resp.status_code == 200:
                observations = resp.json().get("observations", [])
                valid = [
                    (obs["date"], safe_float(obs["value"], 4))
                    for obs in observations
                    if obs.get("value") not in (None, ".", "")
                ]
                valid = [(d, v) for d, v in valid if v is not None]
                if valid:
                    latest_date, latest_val = valid[0]
                    prev_val = valid[1][1] if len(valid) > 1 else None
                    change = safe_float(latest_val - prev_val, 4) if prev_val is not None else None
                    return {
                        "seriesId": series_id,
                        "label": label,
                        "unit": unit,
                        "value": latest_val,
                        "change": change,
                        "observationDate": latest_date,
                        "source": "FRED",
                        "updatedAt": now_date,
                        "status": "ok",
                        "reason": None,
                    }
                return {
                    "seriesId": series_id,
                    "label": label,
                    "unit": unit,
                    "value": None,
                    "change": None,
                    "observationDate": None,
                    "source": "FRED",
                    "updatedAt": None,
                    "status": "no_data",
                    "reason": "FRED API 回傳無有效觀測值",
                }
            api_err = f"FRED API HTTP {resp.status_code}"
        except Exception as exc:
            api_err = f"FRED API 連線失敗：{exc}"
    else:
        api_err = "未設定 FRED_API_KEY"

    try:
        csv_resp = requests.get(
            "https://fred.stlouisfed.org/graph/fredgraph.csv",
            params={"id": series_id},
            timeout=20,
        )
        if csv_resp.status_code == 200:
            reader = csv.reader(io.StringIO(csv_resp.text))
            next(reader, None)
            valid_rows: list[tuple[str, float]] = []
            for row in reader:
                if len(row) >= 2 and row[1] not in ("", "."):
                    val = safe_float(row[1], 4)
                    if val is not None:
                        valid_rows.append((row[0], val))
            if valid_rows:
                latest_date, latest_val = valid_rows[-1]
                prev_val = valid_rows[-2][1] if len(valid_rows) > 1 else None
                change = safe_float(latest_val - prev_val, 4) if prev_val is not None else None
                return {
                    "seriesId": series_id,
                    "label": label,
                    "unit": unit,
                    "value": latest_val,
                    "change": change,
                    "observationDate": latest_date,
                    "source": "FRED (Public CSV)",
                    "updatedAt": now_date,
                    "status": "ok",
                    "reason": None,
                }
        csv_err = f"FRED Public CSV HTTP {csv_resp.status_code}"
    except Exception as exc:
        csv_err = f"FRED Public CSV 連線失敗：{exc}"

    return {
        "seriesId": series_id,
        "label": label,
        "unit": unit,
        "value": None,
        "change": None,
        "observationDate": None,
        "source": "FRED",
        "updatedAt": None,
        "status": "no_data",
        "reason": f"{api_err}；備援來源亦失敗（{csv_err}）",
    }


def fetch_occ_pcr(now_date: str) -> dict[str, Any]:
    """Fetch Options Clearing Corporation Put/Call Ratio from OCC Market Data API."""
    base_result = {
        "status": "no_data",
        "reason": None,
        "source": "OCC (Options Clearing Corporation)",
        "tradeDate": None,
        "updatedAt": None,
        "equityPutCallRatio": None,
        "indexPutCallRatio": None,
        "totalPutCallRatio": None,
        "totalCallsVolume": None,
        "totalPutsVolume": None,
    }

    headers = {
        "User-Agent": "Mozilla/5.0 (compatible; usstock-tracker/1.0)",
        "Accept": "application/json",
    }

    try:
        resp = requests.get(
            "https://marketdata.theocc.com/mdapi/daily-volume-totals",
            headers=headers,
            timeout=20,
        )
        if resp.status_code != 200:
            base_result["reason"] = f"OCC 端點回應 HTTP {resp.status_code}（可能受限於官方防爬機制或休市維護）"
            return base_result

        payload = resp.json()
        entity = payload.get("entity") if isinstance(payload, dict) else None
        rows = entity.get("total_volume") if isinstance(entity, dict) else None
        if not rows or not isinstance(rows, list):
            base_result["reason"] = "OCC 回傳格式不含 total_volume 欄位，無法計算 Put/Call Ratio"
            return base_result

        latest = rows[0] if isinstance(rows[0], dict) else {}
        trade_date = latest.get("business_date") or latest.get("trade_date")

        eq_calls = safe_float(latest.get("equity_calls"), 0)
        eq_puts = safe_float(latest.get("equity_puts"), 0)
        idx_calls = safe_float(latest.get("index_calls"), 0)
        idx_puts = safe_float(latest.get("index_puts"), 0)
        tot_calls = safe_float(latest.get("total_calls"), 0)
        tot_puts = safe_float(latest.get("total_puts"), 0)

        eq_pcr = safe_float(eq_puts / eq_calls, 4) if eq_calls and eq_puts is not None and eq_calls > 0 else None
        idx_pcr = safe_float(idx_puts / idx_calls, 4) if idx_calls and idx_puts is not None and idx_calls > 0 else None
        tot_pcr = safe_float(tot_puts / tot_calls, 4) if tot_calls and tot_puts is not None and tot_calls > 0 else None

        if eq_pcr is None and idx_pcr is None and tot_pcr is None:
            base_result["reason"] = "OCC 回傳資料未包含可用的 Calls/Puts 分項成交量欄位"
            return base_result

        return {
            "status": "ok",
            "reason": None,
            "source": "OCC (Options Clearing Corporation)",
            "tradeDate": str(trade_date) if trade_date else None,
            "updatedAt": now_date,
            "equityPutCallRatio": eq_pcr,
            "indexPutCallRatio": idx_pcr,
            "totalPutCallRatio": tot_pcr,
            "totalCallsVolume": int(tot_calls) if tot_calls is not None else None,
            "totalPutsVolume": int(tot_puts) if tot_puts is not None else None,
        }
    except Exception as exc:
        base_result["reason"] = f"OCC 連線或解析失敗：{exc}"
        return base_result


class SecEdgarClient:
    """Rate-limited SEC EDGAR client with CIK map and submission caching."""

    def __init__(self, user_agent: str) -> None:
        self.user_agent = user_agent
        self.session = requests.Session()
        self.session.headers.update(
            {
                "User-Agent": user_agent or "usstock-tracker",
                "Accept-Encoding": "gzip, deflate",
            }
        )
        self._last_request_ts = 0.0
        self.cik_map: dict[str, str] = {}
        self.map_error: str | None = None
        self.filing_cache: dict[str, dict[str, Any]] = {}
        self._load_cik_map()

    def _throttle(self) -> None:
        elapsed = time.monotonic() - self._last_request_ts
        if elapsed < SEC_MIN_INTERVAL_SEC:
            time.sleep(SEC_MIN_INTERVAL_SEC - elapsed)
        self._last_request_ts = time.monotonic()

    def _get_with_retry(self, url: str, timeout: int = 20) -> requests.Response:
        last_exc: Exception | None = None
        for attempt in range(SEC_MAX_RETRIES):
            self._throttle()
            try:
                resp = self.session.get(url, timeout=timeout)
                if resp.status_code in (429, 500, 502, 503, 504) and attempt < SEC_MAX_RETRIES - 1:
                    sleep_backoff(attempt, base=1.0, cap=8.0)
                    continue
                return resp
            except Exception as exc:
                last_exc = exc
                if attempt < SEC_MAX_RETRIES - 1:
                    sleep_backoff(attempt, base=1.0, cap=8.0)
        assert last_exc is not None
        raise last_exc

    def _load_cik_map(self) -> None:
        if not self.user_agent or "example.com" in self.user_agent:
            self.map_error = "尚未設定有效的 SEC_USER_AGENT（SEC EDGAR 規定須提供應用程式名稱與聯絡 Email）"
            return
        try:
            resp = self._get_with_retry("https://www.sec.gov/files/company_tickers.json", timeout=20)
            if resp.status_code != 200:
                self.map_error = f"SEC company_tickers.json 回應 HTTP {resp.status_code}"
                return
            data = resp.json()
            for item in data.values():
                ticker = str(item.get("ticker", "")).upper().strip()
                cik_num = item.get("cik_str")
                if ticker and cik_num is not None:
                    self.cik_map[ticker] = str(cik_num).zfill(10)
        except Exception as exc:
            self.map_error = f"SEC EDGAR CIK 對照表抓取失敗：{exc}"

    def fetch_latest_filing(self, symbol: str) -> dict[str, Any]:
        if symbol in self.filing_cache:
            return self.filing_cache[symbol]

        empty = {
            "status": "no_data",
            "reason": None,
            "cik": None,
            "latestForm": None,
            "filingDate": None,
            "reportDate": None,
            "documentUrl": None,
            "source": "SEC EDGAR",
        }
        if self.map_error:
            empty["reason"] = self.map_error
            self.filing_cache[symbol] = empty
            return empty

        normalized = symbol.replace("-", ".")
        cik = self.cik_map.get(symbol) or self.cik_map.get(normalized)
        if not cik:
            empty["reason"] = f"SEC EDGAR 查無 {symbol} 對應的 CIK（可能為 ETF 或非美股本土申報主體）"
            self.filing_cache[symbol] = empty
            return empty

        try:
            resp = self._get_with_retry(f"https://data.sec.gov/submissions/CIK{cik}.json", timeout=20)
            if resp.status_code != 200:
                empty["cik"] = cik
                empty["reason"] = f"SEC submissions API 回應 HTTP {resp.status_code}"
                self.filing_cache[symbol] = empty
                return empty

            recent = resp.json().get("filings", {}).get("recent", {})
            forms = recent.get("form", [])
            filing_dates = recent.get("filingDate", [])
            report_dates = recent.get("reportDate", [])
            accession_numbers = recent.get("accessionNumber", [])
            primary_docs = recent.get("primaryDocument", [])

            for idx, form in enumerate(forms):
                if form in ("10-K", "10-Q", "20-F", "8-K"):
                    acc_clean = str(accession_numbers[idx]).replace("-", "") if idx < len(accession_numbers) else ""
                    primary_doc = primary_docs[idx] if idx < len(primary_docs) else ""
                    cik_int = str(int(cik))
                    doc_url = (
                        f"https://www.sec.gov/Archives/edgar/data/{cik_int}/{acc_clean}/{primary_doc}"
                        if acc_clean and primary_doc
                        else None
                    )
                    result = {
                        "status": "ok",
                        "reason": None,
                        "cik": cik,
                        "latestForm": form,
                        "filingDate": filing_dates[idx] if idx < len(filing_dates) else None,
                        "reportDate": report_dates[idx] if idx < len(report_dates) and report_dates[idx] else None,
                        "documentUrl": doc_url,
                        "source": "SEC EDGAR",
                    }
                    self.filing_cache[symbol] = result
                    return result

            empty["cik"] = cik
            empty["reason"] = "近期申報紀錄中查無 10-K / 10-Q / 20-F / 8-K 表單"
            self.filing_cache[symbol] = empty
            return empty
        except Exception as exc:
            empty["cik"] = cik
            empty["reason"] = f"SEC EDGAR 連線失敗：{exc}"
            self.filing_cache[symbol] = empty
            return empty


def extract_symbol_df(batch_df: pd.DataFrame, symbol: str, chunk_len: int) -> pd.DataFrame | None:
    """Safely extract a single symbol OHLCV DataFrame from yf.download output."""
    if batch_df is None or batch_df.empty:
        return None
    try:
        if isinstance(batch_df.columns, pd.MultiIndex):
            level0 = batch_df.columns.get_level_values(0)
            if symbol in level0:
                sub = batch_df[symbol].copy()
            else:
                level1 = batch_df.columns.get_level_values(1)
                if symbol in level1:
                    sub = batch_df.xs(symbol, axis=1, level=1).copy()
                else:
                    return None
        elif chunk_len == 1:
            sub = batch_df.copy()
        else:
            return None

        if "Close" not in sub.columns:
            return None
        sub = sub.dropna(subset=["Close"])
        return sub if not sub.empty else None
    except Exception:
        return None


def download_history_batches(symbols: list[str]) -> tuple[dict[str, pd.DataFrame], dict[str, str]]:
    """
    Download 6-month daily adjusted OHLCV in chunked batches with exponential backoff
    and single-symbol fallback so one failure never aborts the batch.
    """
    history_cache: dict[str, pd.DataFrame] = {}
    error_cache: dict[str, str] = {}

    unique_symbols = dedupe_preserve_order(symbols)
    total_chunks = math.ceil(len(unique_symbols) / YF_BATCH_SIZE)

    for chunk_idx in range(total_chunks):
        chunk = unique_symbols[chunk_idx * YF_BATCH_SIZE : (chunk_idx + 1) * YF_BATCH_SIZE]
        batch_df: pd.DataFrame | None = None
        last_err: str | None = None

        for attempt in range(YF_BATCH_RETRIES):
            try:
                batch_df = yf.download(
                    tickers=chunk if len(chunk) > 1 else chunk[0],
                    period="6mo",
                    interval="1d",
                    auto_adjust=True,
                    group_by="ticker",
                    threads=True,
                    progress=False,
                )
                if batch_df is not None and not batch_df.empty:
                    break
                last_err = "yfinance 批次下載回傳空資料"
            except Exception as exc:
                last_err = f"yfinance 批次下載失敗：{exc}"
            if attempt < YF_BATCH_RETRIES - 1:
                sleep_backoff(attempt, base=2.0, cap=12.0)

        missing_in_chunk: list[str] = []
        for sym in chunk:
            sub = extract_symbol_df(batch_df, sym, len(chunk)) if batch_df is not None else None
            if sub is not None and not sub.empty:
                history_cache[sym] = sub
            else:
                missing_in_chunk.append(sym)

        # Single-symbol fallback retry for any missing ticker in the chunk
        for sym in missing_in_chunk:
            recovered = False
            sym_err = last_err or "yfinance 查無歷史價格數據"
            for attempt in range(2):
                try:
                    single = yf.Ticker(sym).history(period="6mo", interval="1d", auto_adjust=True)
                    if single is not None and not single.empty and "Close" in single.columns:
                        cleaned = single.dropna(subset=["Close"])
                        if not cleaned.empty:
                            history_cache[sym] = cleaned
                            recovered = True
                            break
                    sym_err = "yfinance 單檔重試仍無有效歷史日線"
                except Exception as exc:
                    sym_err = f"yfinance 抓取失敗：{exc}"
                if attempt == 0:
                    sleep_backoff(0, base=1.0, cap=4.0)
            if not recovered:
                error_cache[sym] = sym_err

        # Brief pause between batches to be gentle on Yahoo endpoints
        if chunk_idx < total_chunks - 1:
            time.sleep(0.5)

    return history_cache, error_cache


def _extract_ttm_fcf_from_quarterly(ticker: yf.Ticker) -> float | None:
    """Compute TTM Free Cash Flow from latest 4 non-null quarters when info.freeCashflow is missing."""
    try:
        qcf = ticker.quarterly_cashflow
        if qcf is None or qcf.empty:
            return None
        if "Free Cash Flow" in qcf.index:
            vals = qcf.loc["Free Cash Flow"].dropna().iloc[:4]
            if len(vals) == 4:
                return safe_float(float(vals.sum()), 0)
        if "Operating Cash Flow" in qcf.index and "Capital Expenditure" in qcf.index:
            ocf = qcf.loc["Operating Cash Flow"].dropna().iloc[:4]
            capex = qcf.loc["Capital Expenditure"].dropna().iloc[:4]
            common_cols = [c for c in ocf.index if c in capex.index][:4]
            if len(common_cols) == 4:
                # yfinance reports Capital Expenditure as negative; guard sign defensively
                total = 0.0
                for c in common_cols:
                    o_val = float(ocf[c])
                    c_val = float(capex[c])
                    total += o_val + (c_val if c_val <= 0 else -c_val)
                return safe_float(total, 0)
    except Exception:
        return None
    return None


def _extract_ttm_op_margin_from_quarterly(ticker: yf.Ticker) -> float | None:
    """Compute TTM Operating Margin (decimal) from latest 4 quarters when info.operatingMargins is missing."""
    try:
        qis = ticker.quarterly_income_stmt
        if qis is None or qis.empty:
            return None
        if "Operating Income" in qis.index and "Total Revenue" in qis.index:
            op_inc = qis.loc["Operating Income"].dropna().iloc[:4]
            rev = qis.loc["Total Revenue"].dropna().iloc[:4]
            common_cols = [c for c in op_inc.index if c in rev.index][:4]
            if len(common_cols) == 4:
                rev_sum = float(sum(float(rev[c]) for c in common_cols))
                if rev_sum > 0:
                    op_sum = float(sum(float(op_inc[c]) for c in common_cols))
                    return safe_float(op_sum / rev_sum, 4)
    except Exception:
        return None
    return None


def _extract_latest_equity_from_quarterly(ticker: yf.Ticker) -> float | None:
    """Extract latest quarterly Stockholders Equity when info.bookValue is missing."""
    try:
        qbs = ticker.quarterly_balance_sheet
        if qbs is None or qbs.empty:
            return None
        for row_name in ("Stockholders Equity", "Common Stock Equity", "Total Equity Gross Minority Interest"):
            if row_name in qbs.index:
                vals = qbs.loc[row_name].dropna()
                if not vals.empty:
                    return safe_float(float(vals.iloc[0]), 0)
    except Exception:
        return None
    return None


def fetch_single_info(symbol: str, enrich_long_fields: bool = False) -> tuple[str, dict[str, Any]]:
    """
    Fetch yfinance Ticker.info for one symbol with retry/backoff; never raises.
    When enrich_long_fields=True, performs targeted quarterly statement fallbacks
    ONLY when bookValue/freeCashflow/operatingMargins are missing on long-track
    growth-path candidates so normal stocks incur zero extra requests.
    """
    for attempt in range(YF_INFO_RETRIES):
        try:
            ticker = yf.Ticker(symbol)
            info = ticker.info
            if isinstance(info, dict) and info:
                if enrich_long_fields:
                    bv = safe_float(info.get("bookValue"), 4)
                    if bv is None:
                        eq_fb = _extract_latest_equity_from_quarterly(ticker)
                        if eq_fb is not None:
                            info["_stockholdersEquityFallback"] = eq_fb

                    roe_raw = safe_float(info.get("returnOnEquity"), 4)
                    eq_val = info.get("_stockholdersEquityFallback")
                    is_distorted = (bv is not None and bv <= 0) or (eq_val is not None and eq_val <= 0)
                    might_need_guardrail = is_distorted or (roe_raw is None) or (roe_raw < 0.10)

                    if might_need_guardrail:
                        if safe_float(info.get("freeCashflow"), 0) is None:
                            fcf_fb = _extract_ttm_fcf_from_quarterly(ticker)
                            if fcf_fb is not None:
                                info["_freeCashflowTtmFallback"] = fcf_fb
                        if safe_float(info.get("operatingMargins"), 4) is None:
                            opm_fb = _extract_ttm_op_margin_from_quarterly(ticker)
                            if opm_fb is not None:
                                info["_operatingMarginsTtmFallback"] = opm_fb
                return symbol, info
        except Exception:
            pass
        if attempt < YF_INFO_RETRIES - 1:
            sleep_backoff(attempt, base=1.2, cap=6.0)
    return symbol, {}


def fetch_info_concurrently(
    symbols: list[str],
    long_symbols: set[str] | None = None,
) -> dict[str, dict[str, Any]]:
    """Fetch yfinance Ticker.info across unique symbols with bounded concurrency."""
    unique_symbols = dedupe_preserve_order(symbols)
    long_set = long_symbols or set()
    info_cache: dict[str, dict[str, Any]] = {}
    lock = threading.Lock()

    with ThreadPoolExecutor(max_workers=YF_INFO_WORKERS) as executor:
        futures = {
            executor.submit(fetch_single_info, sym, sym in long_set): sym
            for sym in unique_symbols
        }
        for future in as_completed(futures):
            sym = futures[future]
            try:
                _, info = future.result()
            except Exception:
                info = {}
            with lock:
                info_cache[sym] = info

    return info_cache


def build_long_track_item(
    symbol: str,
    hist: pd.DataFrame | None,
    hist_error: str | None,
    info: dict[str, Any],
    sec_filing: dict[str, Any],
    now_date: str,
) -> dict[str, Any]:
    """Evaluate a symbol for Long-Term Track: Fundamental screen + 47-day SMA left-side zone (Hold >= 15 days)."""
    try:
        if hist is None or hist.empty or len(hist) < 47:
            reason = (
                hist_error
                if hist is None and hist_error
                else "yfinance 歷史日線不足 47 個交易日，無法計算 47 日均線"
            )
            return {
                "symbol": symbol,
                "companyName": info.get("shortName") or info.get("longName"),
                "sector": info.get("sector"),
                "status": "no_data",
                "reason": reason,
                "price": None,
                "priceDate": None,
                "sma47": None,
                "deviationFromSma47Pct": None,
                "sma47Slope5dPct": None,
                "leftSideZone": "no_data",
                "fundamentals": {
                    "forwardPe": None,
                    "trailingPe": None,
                    "roePct": None,
                    "roeDistorted": False,
                    "roeDistortedRawPct": None,
                    "revenueGrowthPct": None,
                    "grossMarginPct": None,
                    "debtToEquity": None,
                    "marketCapUsd": None,
                    "freeCashflowUsd": None,
                    "operatingMarginPct": None,
                    "pegRatio": None,
                    "passesFilter": None,
                    "passType": None,
                    "trackLabel": None,
                    "filterReasons": ["無股價/基本面數據"],
                },
                "signalVerdict": "no_data",
                "signalBasis": [],
                "secFiling": sec_filing,
                "priceSource": "yfinance",
                "updatedAt": None,
            }

        closes = hist["Close"].dropna()
        if len(closes) < 47:
            raise ValueError("有效收盤價筆數不足 47 筆")

        sma47_series = closes.rolling(window=47).mean()
        latest_close = safe_float(closes.iloc[-1], 2)
        latest_sma47 = safe_float(sma47_series.iloc[-1], 2)
        prev5_sma47 = safe_float(sma47_series.iloc[-6], 2) if len(sma47_series) >= 6 else None
        price_date = closes.index[-1].strftime("%Y-%m-%d")

        deviation_pct = (
            safe_float(((latest_close - latest_sma47) / latest_sma47) * 100.0, 2)
            if latest_close is not None and latest_sma47
            else None
        )
        slope_5d_pct = (
            safe_float(((latest_sma47 - prev5_sma47) / prev5_sma47) * 100.0, 2)
            if latest_sma47 is not None and prev5_sma47
            else None
        )

        # Left-side pullback zone around 47-day SMA (-8% to +2%) — strategy rule unchanged
        if deviation_pct is None:
            left_zone = "no_data"
        elif -8.0 <= deviation_pct <= 2.0:
            left_zone = "in_zone"
        elif deviation_pct > 2.0:
            left_zone = "above_sma47"
        else:
            left_zone = "deep_below"

        company_name = info.get("shortName") or info.get("longName")
        sector = info.get("sector")
        forward_pe = safe_float(info.get("forwardPE"), 2)
        trailing_pe = safe_float(info.get("trailingPE"), 2)

        book_value = safe_float(info.get("bookValue"), 4)
        equity_fb = safe_float(info.get("_stockholdersEquityFallback"), 0)
        roe_distorted = (book_value is not None and book_value <= 0) or (
            book_value is None and equity_fb is not None and equity_fb <= 0
        )

        roe_raw = safe_float(info.get("returnOnEquity"), 4)
        raw_roe_pct = safe_float(roe_raw * 100.0, 2) if roe_raw is not None else None
        rev_raw = safe_float(info.get("revenueGrowth"), 4)
        rev_growth_pct = safe_float(rev_raw * 100.0, 2) if rev_raw is not None else None
        gm_raw = safe_float(info.get("grossMargins"), 4)
        gross_margin_pct = safe_float(gm_raw * 100.0, 2) if gm_raw is not None else None
        debt_to_equity = safe_float(info.get("debtToEquity"), 2)
        market_cap = safe_float(info.get("marketCap"), 0)

        free_cashflow_usd = safe_float(info.get("freeCashflow"), 0)
        if free_cashflow_usd is None:
            free_cashflow_usd = safe_float(info.get("_freeCashflowTtmFallback"), 0)

        opm_raw = safe_float(info.get("operatingMargins"), 4)
        if opm_raw is None:
            opm_raw = safe_float(info.get("_operatingMarginsTtmFallback"), 4)
        operating_margin_pct = safe_float(opm_raw * 100.0, 2) if opm_raw is not None else None

        eval_fund = evaluate_long_fundamentals(
            roe_pct=raw_roe_pct,
            roe_distorted=roe_distorted,
            roe_distorted_raw_pct=raw_roe_pct if roe_distorted else None,
            rev_growth_pct=rev_growth_pct,
            gross_margin_pct=gross_margin_pct,
            forward_pe=forward_pe,
            market_cap_usd=market_cap,
            free_cashflow_usd=free_cashflow_usd,
            operating_margin_pct=operating_margin_pct,
        )

        roe_pct = eval_fund["effectiveRoePct"]
        peg_ratio = eval_fund["pegRatio"]
        passes_filter = eval_fund["passesFilter"]
        pass_type = eval_fund["passType"]
        track_label = eval_fund["trackLabel"]
        filter_reasons = eval_fund["filterReasons"]

        verified_fields: list[str] = []
        missing_fields: list[str] = []
        if pass_type == "growth":
            verified_fields.append(f"營收年增 ({rev_growth_pct:+.1f}%)")
            verified_fields.append(f"毛利率 ({gross_margin_pct:.1f}%)")
            verified_fields.append(f"Fwd P/E ({forward_pe:.1f}x)")
            if peg_ratio is not None:
                verified_fields.append(f"PEG ({peg_ratio:.2f})")
            if free_cashflow_usd is not None and free_cashflow_usd > 0:
                verified_fields.append("TTM FCF > 0")
            if operating_margin_pct is not None and operating_margin_pct > 0:
                verified_fields.append(f"營業利益率 ({operating_margin_pct:+.1f}%)")
        else:
            if roe_distorted:
                verified_fields.append("ROE (不適用 N/A · 股東權益 ≤ 0)")
            elif roe_pct is not None:
                verified_fields.append(f"ROE ({roe_pct:.1f}%)")
            else:
                missing_fields.append("ROE")
            if rev_growth_pct is not None:
                verified_fields.append(f"營收年增 ({rev_growth_pct:+.1f}%)")
            else:
                missing_fields.append("營收年增")
            if forward_pe is not None:
                verified_fields.append(f"Fwd P/E ({forward_pe:.1f}x)")
            else:
                missing_fields.append("Fwd P/E")

        sec_ok = sec_filing.get("status") == "ok"
        if sec_ok:
            verified_fields.append(f"SEC 申報 ({sec_filing.get('latestForm') or '已取得'})")
        else:
            missing_fields.append("SEC 申報")

        signal_basis: list[str] = []
        if deviation_pct is not None:
            if deviation_pct < -2.0:
                pos_note = "跌破47日線・等待止跌（目前無止跌確認欄位）"
            elif deviation_pct > 2.0:
                pos_note = "站上47日線（非 47 日線回測區間）"
            else:
                pos_note = "待回測 47 日線（±2% 區間，目前無止跌確認欄位）"
            signal_basis.append(f"收盤相對 47 日線偏離 {deviation_pct:+.2f}%：{pos_note}")
        if slope_5d_pct is not None:
            signal_basis.append(f"47 日線近 5 日斜率 {slope_5d_pct:+.2f}%")

        growth_tag = "【成長型】" if pass_type == "growth" else ""
        if passes_filter is True:
            if sec_ok and len(missing_fields) == 0:
                signal_basis.append(f"{growth_tag}基本面通過（已驗證：{'、'.join(verified_fields)}）")
            elif not sec_ok and len(missing_fields) == 1:
                signal_basis.append(
                    f"{growth_tag}基本面部分通過・SEC 無數據（已驗證：{'、'.join(verified_fields)}；缺失：SEC 申報）"
                )
            else:
                signal_basis.append(
                    f"{growth_tag}基本面部分通過・缺 {'、'.join(missing_fields)}（已驗證：{'、'.join(verified_fields)}）"
                )
        elif passes_filter is False:
            suffix = "" if sec_ok else "・SEC 無數據"
            signal_basis.append(f"基本面未通過{suffix}")
        else:
            signal_basis.append("基本面無數據（yfinance 與 SEC 皆無可用驗證欄位）")

        if passes_filter is True and left_zone == "in_zone":
            verdict = "qualified"
        elif passes_filter is True and left_zone in ("above_sma47", "deep_below"):
            verdict = "watch"
        elif passes_filter is None:
            verdict = "no_data"
        else:
            verdict = "not_qualified"

        return {
            "symbol": symbol,
            "companyName": company_name,
            "sector": sector,
            "status": "ok",
            "reason": None,
            "price": latest_close,
            "priceDate": price_date,
            "sma47": latest_sma47,
            "deviationFromSma47Pct": deviation_pct,
            "sma47Slope5dPct": slope_5d_pct,
            "leftSideZone": left_zone,
            "fundamentals": {
                "forwardPe": forward_pe,
                "trailingPe": trailing_pe,
                "roePct": roe_pct,
                "roeDistorted": roe_distorted,
                "roeDistortedRawPct": eval_fund["roeDistortedRawPct"],
                "revenueGrowthPct": rev_growth_pct,
                "grossMarginPct": gross_margin_pct,
                "debtToEquity": debt_to_equity,
                "marketCapUsd": market_cap,
                "freeCashflowUsd": free_cashflow_usd,
                "operatingMarginPct": operating_margin_pct,
                "pegRatio": peg_ratio,
                "passesFilter": passes_filter,
                "passType": pass_type,
                "trackLabel": track_label,
                "filterReasons": filter_reasons,
            },
            "signalVerdict": verdict,
            "signalBasis": signal_basis,
            "secFiling": sec_filing,
            "priceSource": "yfinance",
            "updatedAt": now_date,
        }
    except Exception as exc:
        return {
            "symbol": symbol,
            "companyName": None,
            "sector": None,
            "status": "no_data",
            "reason": f"長線軌計算失敗：{exc}",
            "price": None,
            "priceDate": None,
            "sma47": None,
            "deviationFromSma47Pct": None,
            "sma47Slope5dPct": None,
            "leftSideZone": "no_data",
            "fundamentals": {
                "forwardPe": None,
                "trailingPe": None,
                "roePct": None,
                "roeDistorted": False,
                "roeDistortedRawPct": None,
                "revenueGrowthPct": None,
                "grossMarginPct": None,
                "debtToEquity": None,
                "marketCapUsd": None,
                "freeCashflowUsd": None,
                "operatingMarginPct": None,
                "pegRatio": None,
                "passesFilter": None,
                "passType": None,
                "trackLabel": None,
                "filterReasons": [],
            },
            "signalVerdict": "no_data",
            "signalBasis": [],
            "secFiling": sec_filing,
            "priceSource": "yfinance",
            "updatedAt": None,
        }


def build_short_track_item(
    symbol: str,
    hist: pd.DataFrame | None,
    hist_error: str | None,
    info: dict[str, Any],
    now_date: str,
) -> dict[str, Any]:
    """Evaluate a symbol for Short-Term Track: Capital flow signals (Hold 1-5 days)."""
    try:
        if hist is None or hist.empty or len(hist) < 22:
            reason = (
                hist_error
                if hist is None and hist_error
                else "yfinance 歷史日線不足 22 個交易日，無法計算資金流指標"
            )
            return {
                "symbol": symbol,
                "companyName": info.get("shortName") or info.get("longName"),
                "status": "no_data",
                "reason": reason,
                "price": None,
                "change1dPct": None,
                "change5dPct": None,
                "priceDate": None,
                "volume": None,
                "avgVolume20d": None,
                "relativeVolume": None,
                "cmf20": None,
                "obvTrend5d": "no_data",
                "closeLocationValue": None,
                "dollarVolumeUsd": None,
                "signalVerdict": "no_data",
                "signalBasis": [],
                "source": "yfinance",
                "updatedAt": None,
            }

        df = hist.dropna(subset=["Close", "High", "Low", "Volume"]).copy()
        if len(df) < 22:
            raise ValueError("有效 OHLCV 筆數不足 22 筆")

        latest = df.iloc[-1]
        prev1 = df.iloc[-2]
        prev5 = df.iloc[-6]

        price = safe_float(latest["Close"], 2)
        price_date = df.index[-1].strftime("%Y-%m-%d")
        change_1d = safe_float(((latest["Close"] - prev1["Close"]) / prev1["Close"]) * 100.0, 2) if prev1["Close"] else None
        change_5d = safe_float(((latest["Close"] - prev5["Close"]) / prev5["Close"]) * 100.0, 2) if prev5["Close"] else None

        vol = safe_float(latest["Volume"], 0)
        avg_vol_20 = safe_float(df["Volume"].iloc[-21:-1].mean(), 0)
        rvol = safe_float(vol / avg_vol_20, 2) if vol is not None and avg_vol_20 and avg_vol_20 > 0 else None
        dollar_vol = safe_float(price * vol, 0) if price is not None and vol is not None else None

        # Chaikin Money Flow (20-day) — strategy rule unchanged
        hl_range = (df["High"] - df["Low"]).replace(0, np.nan)
        mfm = ((df["Close"] - df["Low"]) - (df["High"] - df["Close"])) / hl_range
        mfm = mfm.fillna(0.0)
        mfv = mfm * df["Volume"]
        vol_sum_20 = df["Volume"].iloc[-20:].sum()
        cmf20 = safe_float(mfv.iloc[-20:].sum() / vol_sum_20, 4) if vol_sum_20 > 0 else None
        clv_latest = safe_float(mfm.iloc[-1], 3)

        # OBV 5-day trend — strategy rule unchanged
        direction = np.sign(df["Close"].diff().fillna(0.0))
        obv = (direction * df["Volume"]).cumsum()
        obv_diff_5d = float(obv.iloc[-1] - obv.iloc[-6])
        if obv_diff_5d > 0:
            obv_trend = "rising"
        elif obv_diff_5d < 0:
            obv_trend = "falling"
        else:
            obv_trend = "flat"

        company_name = info.get("shortName") or info.get("longName")

        signal_basis: list[str] = []
        if rvol is not None:
            signal_basis.append(f"20 日相對量比 RVOL {rvol:.2f}x")
        if cmf20 is not None:
            signal_basis.append(f"20 日資金流向 CMF {cmf20:+.3f}")
        signal_basis.append(
            "OBV 近 5 日淨流入" if obv_trend == "rising"
            else ("OBV 近 5 日淨流出" if obv_trend == "falling" else "OBV 近 5 日持平")
        )
        if clv_latest is not None:
            signal_basis.append(f"當日收盤位階 CLV {clv_latest:+.2f}")

        if (
            rvol is not None
            and cmf20 is not None
            and rvol >= 1.3
            and cmf20 >= 0.05
            and obv_trend == "rising"
            and (clv_latest is None or clv_latest >= 0.1)
        ):
            verdict = "inflow_signal"
        elif cmf20 is not None and cmf20 <= -0.1 and obv_trend == "falling":
            verdict = "outflow_warning"
        else:
            verdict = "neutral"

        return {
            "symbol": symbol,
            "companyName": company_name,
            "status": "ok",
            "reason": None,
            "price": price,
            "change1dPct": change_1d,
            "change5dPct": change_5d,
            "priceDate": price_date,
            "volume": int(vol) if vol is not None else None,
            "avgVolume20d": int(avg_vol_20) if avg_vol_20 is not None else None,
            "relativeVolume": rvol,
            "cmf20": cmf20,
            "obvTrend5d": obv_trend,
            "closeLocationValue": clv_latest,
            "dollarVolumeUsd": dollar_vol,
            "signalVerdict": verdict,
            "signalBasis": signal_basis,
            "source": "yfinance",
            "updatedAt": now_date,
        }
    except Exception as exc:
        return {
            "symbol": symbol,
            "companyName": None,
            "status": "no_data",
            "reason": f"短線軌計算失敗：{exc}",
            "price": None,
            "change1dPct": None,
            "change5dPct": None,
            "priceDate": None,
            "volume": None,
            "avgVolume20d": None,
            "relativeVolume": None,
            "cmf20": None,
            "obvTrend5d": "no_data",
            "closeLocationValue": None,
            "dollarVolumeUsd": None,
            "signalVerdict": "no_data",
            "signalBasis": [],
            "source": "yfinance",
            "updatedAt": None,
        }


def summarize_source_status(ok_count: int, total_count: int, fallback_reason: str | None) -> tuple[str, str | None]:
    if total_count == 0:
        return "no_data", fallback_reason or "未設定追蹤標的清單"
    if ok_count == total_count:
        return "ok", None
    if ok_count > 0:
        return "partial", f"部分項目無數據（成功 {ok_count}/{total_count}）"
    return "no_data", fallback_reason or "所有請求均未取得有效數據"


def main() -> None:
    started_at = time.monotonic()
    now_utc = datetime.now(timezone.utc)
    now_taipei = now_utc.astimezone(TAIPEI_TZ)
    now_date = now_taipei.strftime("%Y-%m-%d")

    fred_api_key = os.getenv("FRED_API_KEY", "").strip()
    sec_user_agent = os.getenv("SEC_USER_AGENT", "").strip()
    long_tickers = parse_tickers("LONG_TRACK_TICKERS", DEFAULT_LONG_TICKERS)
    short_tickers = parse_tickers("SHORT_TRACK_TICKERS", DEFAULT_SHORT_TICKERS)
    all_unique_tickers = dedupe_preserve_order(long_tickers + short_tickers)

    print(
        f"Starting fetch: long={len(long_tickers)}, short={len(short_tickers)}, "
        f"unique={len(all_unique_tickers)}"
    )

    # 1. FRED Macro
    macro_items = [
        fetch_fred_series(s["seriesId"], s["label"], s["unit"], fred_api_key, now_date)
        for s in FRED_SERIES
    ]
    fred_ok = sum(1 for m in macro_items if m["status"] == "ok")
    fred_status, fred_reason = summarize_source_status(
        fred_ok,
        len(macro_items),
        macro_items[0]["reason"] if macro_items else "FRED 無項目",
    )

    # 2. OCC Put/Call Ratio (retained honestly for audit only; OCC consistently returns HTTP 406)
    occ_pcr = {
        "status": "no_data",
        "reason": "OCC 端點長期回傳 HTTP 406（官方防爬限制），已改以免費 Yahoo 選擇權鏈（yfinance option_chain）盤後累積取代",
        "source": "OCC (Options Clearing Corporation)",
        "tradeDate": None,
        "updatedAt": None,
        "equityPutCallRatio": None,
        "indexPutCallRatio": None,
        "totalPutCallRatio": None,
        "totalCallsVolume": None,
        "totalPutsVolume": None,
    }

    # 3. Batch-download yfinance OHLCV once across all unique tickers
    history_cache, history_errors = download_history_batches(all_unique_tickers)

    # 4. Concurrent bounded fetch of yfinance Ticker.info once across all unique tickers
    info_cache = fetch_info_concurrently(all_unique_tickers, long_symbols=set(long_tickers))

    # 5. SEC EDGAR throttled client (Long-Term Track filings)
    sec_client = SecEdgarClient(sec_user_agent)

    # 6. Long-Term Track (Fundamental + 47-day SMA left-side pullback, hold >= 15 days)
    long_items = [
        build_long_track_item(
            symbol=sym,
            hist=history_cache.get(sym),
            hist_error=history_errors.get(sym),
            info=info_cache.get(sym, {}),
            sec_filing=sec_client.fetch_latest_filing(sym),
            now_date=now_date,
        )
        for sym in long_tickers
    ]
    long_ok = sum(1 for i in long_items if i["status"] == "ok")
    long_status, long_reason = summarize_source_status(long_ok, len(long_items), "yfinance 長線軌全數抓取失敗")

    sec_ok = sum(1 for i in long_items if i["secFiling"]["status"] == "ok")
    sec_status, sec_reason = summarize_source_status(
        sec_ok,
        len(long_items),
        sec_client.map_error or "SEC EDGAR 查無可用申報紀錄",
    )

    # 7. Short-Term Track (Capital flow signals, hold 1-5 days)
    short_items = [
        build_short_track_item(
            symbol=sym,
            hist=history_cache.get(sym),
            hist_error=history_errors.get(sym),
            info=info_cache.get(sym, {}),
            now_date=now_date,
        )
        for sym in short_tickers
    ]
    short_ok = sum(1 for i in short_items if i["status"] == "ok")
    short_status, short_reason = summarize_source_status(short_ok, len(short_items), "yfinance 短線軌全數抓取失敗")

    # 8. Free Yahoo Options Chain for Short-Term Track (display-only, never alters signalVerdict)
    trade_date_counts = Counter(
        item["priceDate"] for item in short_items if item.get("status") == "ok" and item.get("priceDate")
    )
    us_trade_date = trade_date_counts.most_common(1)[0][0] if trade_date_counts else None
    short_spot_prices = {item["symbol"]: item.get("price") for item in short_items}

    options_items_map, options_coverage = fetch_short_track_options(
        symbols=short_tickers,
        spot_prices=short_spot_prices,
        trade_date=us_trade_date,
    )
    options_aggregate = build_aggregate_options_metrics(options_items_map)

    generated_at_utc = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    generated_at_taipei = now_taipei.strftime("%Y-%m-%d %H:%M:%S UTC+8")

    data_dir = Path(__file__).resolve().parent.parent / "public" / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    history_path = data_dir / "options-history.json"

    loaded_history, history_error = load_options_history(history_path)
    updated_history: dict[str, Any] | None = None
    if loaded_history is not None and history_error is None:
        if us_trade_date:
            updated_history = upsert_options_snapshot(
                history=loaded_history,
                snapshot_date=us_trade_date,
                generated_at_utc=generated_at_utc,
                generated_at_taipei=generated_at_taipei,
                coverage=options_coverage,
                aggregate=options_aggregate,
                items=options_items_map,
            )
            history_path.write_text(
                json.dumps(updated_history, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
        else:
            updated_history = loaded_history
    else:
        print(f"WARNING: {history_error}")

    snapshots_for_rank = (updated_history or {}).get("snapshots", [])

    # Attach display-only options + IV Rank onto each short-track item (does NOT alter signalVerdict)
    for item in short_items:
        sym = item["symbol"]
        opt = options_items_map.get(sym)
        if opt is None:
            continue
        iv_rank_info = compute_symbol_iv_rank(
            symbol=sym,
            current_iv_pct=opt.get("approxIvPct"),
            snapshots=snapshots_for_rank,
        )
        item["options"] = {
            "status": opt["status"],
            "reason": opt["reason"],
            "expirationDate": opt["expirationDate"],
            "callVolume": opt["callVolume"],
            "putVolume": opt["putVolume"],
            "putCallVolumeRatio": opt["putCallVolumeRatio"],
            "callOpenInterest": opt["callOpenInterest"],
            "putOpenInterest": opt["putOpenInterest"],
            "putCallOiRatio": opt["putCallOiRatio"],
            "approxIvPct": opt["approxIvPct"],
            "approxIvNote": opt["approxIvNote"],
            "callWall": opt["callWall"],
            "putWall": opt["putWall"],
            "ivRank": iv_rank_info["ivRank"],
            "ivRankStatus": iv_rank_info["ivRankStatus"],
            "ivHistoryDays": iv_rank_info["ivHistoryDays"],
            "daysToReference": iv_rank_info["daysToReference"],
            "daysToFullYear": iv_rank_info["daysToFullYear"],
            "ivLowPct": iv_rank_info["ivLowPct"],
            "ivHighPct": iv_rank_info["ivHighPct"],
            "source": OPTIONS_SOURCE_NAME,
            "snapshotDate": us_trade_date,
        }

    options_summary = build_options_summary(
        history=updated_history,
        history_error=history_error,
        latest_coverage=options_coverage,
        latest_aggregate=options_aggregate,
        latest_trade_date=us_trade_date,
        now_date=now_date,
    )

    yf_ok = long_ok + short_ok
    yf_total = len(long_items) + len(short_items)
    yf_status, yf_reason = summarize_source_status(yf_ok, yf_total, "yfinance 連線失敗")

    # Active sources determine pipelineStatus (deprecated OCC 406 does not degrade site status)
    source_statuses = [fred_status, yf_status, sec_status, options_summary["status"]]
    if all(s == "ok" for s in source_statuses):
        pipeline_status = "ready"
        pipeline_note = "四大數據來源已完成每日更新。"
    elif any(s in ("ok", "partial") for s in source_statuses):
        pipeline_status = "partial"
        pipeline_note = "部分數據來源已更新，未能取得之項目已標示「無數據」與具體原因。"
    else:
        pipeline_status = "no_data"
        pipeline_note = "本次排程未能從任何外部來源取得有效數據，請檢視各來源錯誤原因。"

    payload = {
        "schemaVersion": "1.0.0",
        "generatedAtUtc": generated_at_utc,
        "generatedAtTaipei": generated_at_taipei,
        "pipelineStatus": pipeline_status,
        "pipelineNote": pipeline_note,
        "sources": {
            "fred": {
                "name": "FRED (Federal Reserve Bank of St. Louis)",
                "status": fred_status,
                "updatedAt": now_date if fred_ok > 0 else None,
                "reason": fred_reason,
                "url": "https://fred.stlouisfed.org/",
            },
            "yfinance": {
                "name": "yfinance (Yahoo Finance)",
                "status": yf_status,
                "updatedAt": now_date if yf_ok > 0 else None,
                "reason": yf_reason,
                "url": "https://finance.yahoo.com/",
            },
            "secEdgar": {
                "name": "SEC EDGAR",
                "status": sec_status,
                "updatedAt": now_date if sec_ok > 0 else None,
                "reason": sec_reason,
                "url": "https://www.sec.gov/edgar/",
            },
            "yahooOptions": {
                "name": OPTIONS_SOURCE_NAME,
                "status": options_summary["status"],
                "updatedAt": options_summary["updatedAt"],
                "reason": options_summary["reason"],
                "url": OPTIONS_SOURCE_URL,
            },
            "occPcr": {
                "name": "OCC (Options Clearing Corporation，已停用備註)",
                "status": occ_pcr["status"],
                "updatedAt": occ_pcr["updatedAt"],
                "reason": occ_pcr["reason"],
                "url": "https://www.theocc.com/market-data/market-data-reports/volume-and-open-interest/daily-volume-statistics",
            },
        },
        "macro": macro_items,
        "occPcr": occ_pcr,
        "optionsSummary": options_summary,
        "longTrack": {
            "trackId": "long_term",
            "trackName": "長線軌：基本面篩選 × 47 日線左側布局",
            "holdingPeriod": "持有 ≥ 15 日",
            "signalDefinition": "47 日線位階採嚴格 ±2% 劃分：±2% 內標「待回測 47 日線」（目前無止跌確認欄位，尚未完成止跌確認）、小於 -2% 標「跌破47日線・等待止跌」、大於 +2% 標「站上47日線」。基本面需驗證 yfinance 指標（ROE、營收年增、Fwd P/E）與 SEC 申報，任一缺漏即誠實標為部分通過並註明缺失項目。",
            "updatedAt": now_date if long_ok > 0 else None,
            "status": long_status,
            "reason": long_reason,
            "items": long_items,
        },
        "shortTrack": {
            "trackId": "short_term",
            "trackName": "短線軌：資金流訊號",
            "holdingPeriod": "持有 1–5 日",
            "signalDefinition": "以 20 日相對量比（RVOL ≥ 1.3x）、20 日資金流量指標（CMF ≥ +0.05）、OBV 近 5 日趨勢及當日收盤位階（CLV）偵測短期資金動能，嚴格區隔長線部位。",
            "updatedAt": now_date if short_ok > 0 else None,
            "status": short_status,
            "reason": short_reason,
            "items": short_items,
        },
    }

    output_path = data_dir / "latest.json"
    output_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    elapsed = time.monotonic() - started_at
    print(
        f"Wrote {output_path} in {elapsed:.1f}s "
        f"(pipelineStatus={pipeline_status}, long={long_ok}/{len(long_items)}, "
        f"short={short_ok}/{len(short_items)}, sec={sec_ok}/{len(long_items)}, "
        f"options={options_coverage['succeeded']}/{options_coverage['attempted']} "
        f"in {options_coverage['elapsedSeconds']}s, accDays={options_summary['accumulatedDays']})"
    )


if __name__ == "__main__":
    main()
