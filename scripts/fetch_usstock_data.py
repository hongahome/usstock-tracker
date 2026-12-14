#!/usr/bin/env python3
"""
usstock-tracker daily data pipeline.
Fetches real data from:
  1. FRED (VIX, US Treasury yields, Fed Funds)
  2. yfinance (US equities OHLCV, SMA47, fundamentals, money flow indicators)
  3. SEC EDGAR (latest 10-K / 10-Q / 8-K filings)
  4. OCC (Options Clearing Corporation Put/Call Ratio)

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
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import requests
import yfinance as yf

TAIPEI_TZ = timezone(timedelta(hours=8))

DEFAULT_LONG_TICKERS = [
    "AAPL", "MSFT", "GOOGL", "AMZN", "META", "NVDA",
    "BRK-B", "JPM", "UNH", "LLY", "AVGO", "COST", "V", "MA",
]

DEFAULT_SHORT_TICKERS = [
    "NVDA", "TSLA", "AMD", "PLTR", "META", "AMZN",
    "COIN", "NFLX", "ARM", "MU", "AVGO", "MSFT", "SPY", "QQQ",
]

FRED_SERIES = [
    {"seriesId": "VIXCLS", "label": "CBOE 波動率指數 (VIX)", "unit": "點"},
    {"seriesId": "DGS10", "label": "美國 10 年期公債殖利率", "unit": "%"},
    {"seriesId": "DGS2", "label": "美國 2 年期公債殖利率", "unit": "%"},
    {"seriesId": "T10Y2Y", "label": "美債 10Y-2Y 殖利率利差", "unit": "%"},
    {"seriesId": "FEDFUNDS", "label": "聯邦基金有效利率", "unit": "%"},
]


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


def parse_tickers(env_name: str, defaults: list[str]) -> list[str]:
    raw = os.getenv(env_name, "").strip()
    if not raw:
        return defaults
    parsed = [t.strip().upper() for t in raw.split(",") if t.strip()]
    return parsed if parsed else defaults


def fetch_fred_series(series_id: str, label: str, unit: str, api_key: str, now_date: str) -> dict[str, Any]:
    """Fetch latest valid observation from FRED API (or public CSV fallback)."""
    # Primary: Official FRED JSON API if key is configured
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

    # Secondary: Official public FRED CSV graph endpoint (no key required)
    try:
        csv_resp = requests.get(
            "https://fred.stlouisfed.org/graph/fredgraph.csv",
            params={"id": series_id},
            timeout=20,
        )
        if csv_resp.status_code == 200:
            reader = csv.reader(io.StringIO(csv_resp.text))
            next(reader, None)  # skip header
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

    # OCC daily volume totals endpoint (returns recent business days)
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

        # Parse equity / index / total call & put volumes if provided in payload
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


def load_sec_cik_map(user_agent: str) -> tuple[dict[str, str], str | None]:
    """Load official SEC ticker-to-CIK map with required Fair Access User-Agent."""
    if not user_agent or "example.com" in user_agent:
        return {}, "尚未設定有效的 SEC_USER_AGENT（SEC EDGAR 規定須提供應用程式名稱與聯絡 Email）"
    try:
        resp = requests.get(
            "https://www.sec.gov/files/company_tickers.json",
            headers={"User-Agent": user_agent, "Accept-Encoding": "gzip, deflate"},
            timeout=20,
        )
        if resp.status_code != 200:
            return {}, f"SEC company_tickers.json 回應 HTTP {resp.status_code}"
        data = resp.json()
        cik_map: dict[str, str] = {}
        for item in data.values():
            ticker = str(item.get("ticker", "")).upper().strip()
            cik_num = item.get("cik_str")
            if ticker and cik_num is not None:
                cik_map[ticker] = str(cik_num).zfill(10)
        return cik_map, None
    except Exception as exc:
        return {}, f"SEC EDGAR CIK 對照表抓取失敗：{exc}"


def fetch_sec_latest_filing(symbol: str, cik_map: dict[str, str], user_agent: str, map_error: str | None) -> dict[str, Any]:
    """Fetch latest 10-K / 10-Q / 8-K filing from SEC EDGAR submissions API."""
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
    if map_error:
        empty["reason"] = map_error
        return empty

    normalized = symbol.replace("-", ".")
    cik = cik_map.get(symbol) or cik_map.get(normalized)
    if not cik:
        empty["reason"] = f"SEC EDGAR 查無 {symbol} 對應的 CIK（可能為 ETF 或非美股本土申報主體）"
        return empty

    try:
        time.sleep(0.15)  # Respect SEC Fair Access rate limit (<= 10 req/s)
        resp = requests.get(
            f"https://data.sec.gov/submissions/CIK{cik}.json",
            headers={"User-Agent": user_agent, "Accept-Encoding": "gzip, deflate"},
            timeout=20,
        )
        if resp.status_code != 200:
            empty["cik"] = cik
            empty["reason"] = f"SEC submissions API 回應 HTTP {resp.status_code}"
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
                return {
                    "status": "ok",
                    "reason": None,
                    "cik": cik,
                    "latestForm": form,
                    "filingDate": filing_dates[idx] if idx < len(filing_dates) else None,
                    "reportDate": report_dates[idx] if idx < len(report_dates) and report_dates[idx] else None,
                    "documentUrl": doc_url,
                    "source": "SEC EDGAR",
                }

        empty["cik"] = cik
        empty["reason"] = "近期申報紀錄中查無 10-K / 10-Q / 20-F / 8-K 表單"
        return empty
    except Exception as exc:
        empty["cik"] = cik
        empty["reason"] = f"SEC EDGAR 連線失敗：{exc}"
        return empty


def build_long_track_item(
    symbol: str,
    cik_map: dict[str, str],
    sec_ua: str,
    sec_map_error: str | None,
    now_date: str,
) -> dict[str, Any]:
    """Evaluate a symbol for Long-Term Track: Fundamental screen + 47-day SMA left-side zone (Hold >= 15 days)."""
    sec_filing = fetch_sec_latest_filing(symbol, cik_map, sec_ua, sec_map_error)
    try:
        ticker = yf.Ticker(symbol)
        hist = ticker.history(period="6mo", interval="1d", auto_adjust=True)
        if hist is None or hist.empty or len(hist) < 47:
            return {
                "symbol": symbol,
                "companyName": None,
                "sector": None,
                "status": "no_data",
                "reason": "yfinance 歷史日線不足 47 個交易日，無法計算 47 日均線",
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
                    "revenueGrowthPct": None,
                    "grossMarginPct": None,
                    "debtToEquity": None,
                    "marketCapUsd": None,
                    "passesFilter": None,
                    "filterReasons": ["無股價/基本面數據"],
                },
                "signalVerdict": "no_data",
                "signalBasis": [],
                "secFiling": sec_filing,
                "priceSource": "yfinance",
                "updatedAt": None,
            }

        closes = hist["Close"].dropna()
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

        # Left-side pullback zone around 47-day SMA (-8% to +2%)
        if deviation_pct is None:
            left_zone = "no_data"
        elif -8.0 <= deviation_pct <= 2.0:
            left_zone = "in_zone"
        elif deviation_pct > 2.0:
            left_zone = "above_sma47"
        else:
            left_zone = "deep_below"

        info: dict[str, Any] = {}
        try:
            info = ticker.info or {}
        except Exception:
            info = {}

        company_name = info.get("shortName") or info.get("longName")
        sector = info.get("sector")
        forward_pe = safe_float(info.get("forwardPE"), 2)
        trailing_pe = safe_float(info.get("trailingPE"), 2)
        roe_raw = safe_float(info.get("returnOnEquity"), 4)
        roe_pct = safe_float(roe_raw * 100.0, 2) if roe_raw is not None else None
        rev_raw = safe_float(info.get("revenueGrowth"), 4)
        rev_growth_pct = safe_float(rev_raw * 100.0, 2) if rev_raw is not None else None
        gm_raw = safe_float(info.get("grossMargins"), 4)
        gross_margin_pct = safe_float(gm_raw * 100.0, 2) if gm_raw is not None else None
        debt_to_equity = safe_float(info.get("debtToEquity"), 2)
        market_cap = safe_float(info.get("marketCap"), 0)

        filter_reasons: list[str] = []
        checks_available = 0
        checks_passed = 0

        if roe_pct is not None:
            checks_available += 1
            if roe_pct >= 12.0:
                checks_passed += 1
                filter_reasons.append(f"ROE {roe_pct:.1f}% ≥ 12%")
            else:
                filter_reasons.append(f"ROE {roe_pct:.1f}% 低於 12% 門檻")

        if rev_growth_pct is not None:
            checks_available += 1
            if rev_growth_pct >= 0.0:
                checks_passed += 1
                filter_reasons.append(f"營收年增 {rev_growth_pct:+.1f}%（正向成長）")
            else:
                filter_reasons.append(f"營收年增 {rev_growth_pct:+.1f}%（衰退）")

        if forward_pe is not None:
            checks_available += 1
            if 0 < forward_pe <= 45.0:
                checks_passed += 1
                filter_reasons.append(f"Forward P/E {forward_pe:.1f}x 處於合理區間")
            else:
                filter_reasons.append(f"Forward P/E {forward_pe:.1f}x 偏高或為負")

        if checks_available == 0:
            passes_filter = None
            filter_reasons.append("yfinance 未提供足夠基本面欄位（無法完成篩選）")
        else:
            passes_filter = checks_passed >= max(1, checks_available - 1) and (roe_pct is None or roe_pct >= 10.0)

        signal_basis: list[str] = []
        if deviation_pct is not None:
            signal_basis.append(f"收盤相對 47 日線偏離 {deviation_pct:+.2f}%")
        if slope_5d_pct is not None:
            signal_basis.append(f"47 日線近 5 日斜率 {slope_5d_pct:+.2f}%")
        if passes_filter is True:
            signal_basis.append("基本面條件通過")
        elif passes_filter is False:
            signal_basis.append("基本面條件未通過")
        else:
            signal_basis.append("基本面欄位不足")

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
                "revenueGrowthPct": rev_growth_pct,
                "grossMarginPct": gross_margin_pct,
                "debtToEquity": debt_to_equity,
                "marketCapUsd": market_cap,
                "passesFilter": passes_filter,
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
            "reason": f"yfinance 抓取失敗：{exc}",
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
                "revenueGrowthPct": None,
                "grossMarginPct": None,
                "debtToEquity": None,
                "marketCapUsd": None,
                "passesFilter": None,
                "filterReasons": [],
            },
            "signalVerdict": "no_data",
            "signalBasis": [],
            "secFiling": sec_filing,
            "priceSource": "yfinance",
            "updatedAt": None,
        }


def build_short_track_item(symbol: str, now_date: str) -> dict[str, Any]:
    """Evaluate a symbol for Short-Term Track: Capital flow signals (Hold 1–5 days)."""
    try:
        ticker = yf.Ticker(symbol)
        hist = ticker.history(period="3mo", interval="1d", auto_adjust=True)
        if hist is None or hist.empty or len(hist) < 22:
            return {
                "symbol": symbol,
                "companyName": None,
                "status": "no_data",
                "reason": "yfinance 歷史日線不足 22 個交易日，無法計算資金流指標",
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

        # Chaikin Money Flow (20-day)
        hl_range = (df["High"] - df["Low"]).replace(0, np.nan)
        mfm = ((df["Close"] - df["Low"]) - (df["High"] - df["Close"])) / hl_range
        mfm = mfm.fillna(0.0)
        mfv = mfm * df["Volume"]
        vol_sum_20 = df["Volume"].iloc[-20:].sum()
        cmf20 = safe_float(mfv.iloc[-20:].sum() / vol_sum_20, 4) if vol_sum_20 > 0 else None
        clv_latest = safe_float(mfm.iloc[-1], 3)

        # OBV 5-day trend
        direction = np.sign(df["Close"].diff().fillna(0.0))
        obv = (direction * df["Volume"]).cumsum()
        obv_diff_5d = float(obv.iloc[-1] - obv.iloc[-6])
        if obv_diff_5d > 0:
            obv_trend = "rising"
        elif obv_diff_5d < 0:
            obv_trend = "falling"
        else:
            obv_trend = "flat"

        company_name = None
        try:
            info = ticker.info or {}
            company_name = info.get("shortName") or info.get("longName")
        except Exception:
            company_name = None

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
            "reason": f"yfinance 抓取失敗：{exc}",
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
    now_utc = datetime.now(timezone.utc)
    now_taipei = now_utc.astimezone(TAIPEI_TZ)
    now_date = now_taipei.strftime("%Y-%m-%d")

    fred_api_key = os.getenv("FRED_API_KEY", "").strip()
    sec_user_agent = os.getenv("SEC_USER_AGENT", "").strip()
    long_tickers = parse_tickers("LONG_TRACK_TICKERS", DEFAULT_LONG_TICKERS)
    short_tickers = parse_tickers("SHORT_TRACK_TICKERS", DEFAULT_SHORT_TICKERS)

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

    # 2. OCC Put/Call Ratio
    occ_pcr = fetch_occ_pcr(now_date)

    # 3. SEC EDGAR CIK map
    cik_map, sec_map_error = load_sec_cik_map(sec_user_agent)

    # 4. Long-Term Track (Fundamental + 47-day SMA left-side pullback, hold >= 15 days)
    long_items = [
        build_long_track_item(sym, cik_map, sec_user_agent, sec_map_error, now_date)
        for sym in long_tickers
    ]
    long_ok = sum(1 for i in long_items if i["status"] == "ok")
    long_status, long_reason = summarize_source_status(long_ok, len(long_items), "yfinance 長線軌全數抓取失敗")

    sec_ok = sum(1 for i in long_items if i["secFiling"]["status"] == "ok")
    sec_status, sec_reason = summarize_source_status(
        sec_ok,
        len(long_items),
        sec_map_error or "SEC EDGAR 查無可用申報紀錄",
    )

    # 5. Short-Term Track (Capital flow signals, hold 1-5 days)
    short_items = [build_short_track_item(sym, now_date) for sym in short_tickers]
    short_ok = sum(1 for i in short_items if i["status"] == "ok")
    short_status, short_reason = summarize_source_status(short_ok, len(short_items), "yfinance 短線軌全數抓取失敗")

    yf_ok = long_ok + short_ok
    yf_total = len(long_items) + len(short_items)
    yf_status, yf_reason = summarize_source_status(yf_ok, yf_total, "yfinance 連線失敗")

    source_statuses = [fred_status, yf_status, sec_status, occ_pcr["status"]]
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
        "generatedAtUtc": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "generatedAtTaipei": now_taipei.strftime("%Y-%m-%d %H:%M:%S UTC+8"),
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
            "occPcr": {
                "name": "OCC (Options Clearing Corporation)",
                "status": occ_pcr["status"],
                "updatedAt": occ_pcr["updatedAt"],
                "reason": occ_pcr["reason"],
                "url": "https://www.theocc.com/market-data/market-data-reports/volume-and-open-interest/daily-volume-statistics",
            },
        },
        "macro": macro_items,
        "occPcr": occ_pcr,
        "longTrack": {
            "trackId": "long_term",
            "trackName": "長線軌：基本面篩選 × 47 日線左側布局",
            "holdingPeriod": "持有 ≥ 15 日",
            "signalDefinition": "基本面條件（ROE ≥ 12%、營收年增 ≥ 0%、Forward P/E 合理）結合 47 日均線（SMA47）左側回測區間（收盤偏離度 -8% 至 +2%），與短線軌完全分離管理。",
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

    output_path = Path(__file__).resolve().parent.parent / "public" / "data" / "latest.json"
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {output_path} (pipelineStatus={pipeline_status})")


if __name__ == "__main__":
    main()
