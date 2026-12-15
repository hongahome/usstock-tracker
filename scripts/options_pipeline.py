#!/usr/bin/env python3
"""
Free post-market US equity options chain fetcher & daily snapshot accumulator.
Uses Yahoo Finance (yfinance option_chain) with zero paid API keys.

Key Guarantees:
  - Scope: All symbols in Short-Term Track (default 200 symbols), with bounded
    concurrency, per-symbol retry/backoff, per-attempt timeout monitoring, and
    global budget guard so one failing symbol never aborts the batch.
  - Nearest expiration >= US equity trading date (recorded per symbol).
  - Honest missing values: denominator == 0, missing chain, or invalid IV => None
    (never 0 or fabricated numbers).
  - Approximate IV: average of nearest ATM Call & Put impliedVolatility (filtered
    to 0.5%..500% and strike within 15% of spot); explicitly documented as an
    approximation, not official IV.
  - Call Wall / Put Wall tie-break: max openInterest (>0) -> max volume ->
    closest strike to spot -> higher strike (Call) / lower strike (Put).
  - Snapshot date uses US trading date (YYYY-MM-DD), upserts on same-day/weekend
    reruns so days are never double-counted.
  - Corrupted history file is NEVER overwritten or wiped; preserved on disk with
    an explicit error message.
  - IV Rank requires >= 21 valid IV snapshots for that symbol (21 = ~1 month
    reference threshold, 252 = ~1 full trading year); returns None when < 21 or
    when period max == min.
"""

from __future__ import annotations

import json
import math
import random
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, timedelta
from pathlib import Path
from typing import Any

OPTIONS_SCHEMA_VERSION = "1.0.0"
OPTIONS_SOURCE_NAME = "Yahoo Finance (yfinance option_chain)"
OPTIONS_SOURCE_URL = "https://finance.yahoo.com/"

IV_RANK_REFERENCE_MIN_DAYS = 21
IV_RANK_FULL_YEAR_DAYS = 252
HISTORY_RETENTION_MAX_DAYS = 400

APPROX_IV_METHOD = (
    "最近到期日（>= 美股交易日）中，最接近現價（偏離 <= 15%）之 ATM Call 與 Put "
    "impliedVolatility 平均（過濾 IV < 0.5% 或 > 500% 之異常值）；此為概略值，非官方 IV。"
)
WALL_TIE_BREAK_RULE = (
    "同一到期日最大未平倉量（OI > 0）→ 成交量較高 → 履約價距離現價較近 → "
    "Call 取較高履約價 / Put 取較低履約價。"
)
COUNTING_BASIS_DESC = (
    "以有成功選擇權快照之美股交易日計（非台北產出日）；同一交易日或週末重跑採 upsert 覆蓋，不重複計天。"
)

OPTIONS_WORKERS = 5
OPTIONS_RETRIES = 2
OPTIONS_SYMBOL_TIMEOUT_SEC = 18.0
OPTIONS_TOTAL_BUDGET_SEC = 480.0
IV_MIN_VALID = 0.005  # 0.5%
IV_MAX_VALID = 5.0    # 500%
ATM_MAX_DISTANCE_PCT = 0.15


def _safe_float(value: Any, decimals: int = 4) -> float | None:
    if value is None:
        return None
    try:
        num = float(value)
        if math.isnan(num) or math.isinf(num):
            return None
        return round(num, decimals)
    except (TypeError, ValueError):
        return None


def _safe_nonneg_int(value: Any) -> int | None:
    num = _safe_float(value, 0)
    if num is None or num < 0:
        return None
    return int(round(num))


def _sleep_backoff(attempt: int, base: float = 1.2, cap: float = 8.0) -> None:
    delay = min(cap, base * (2 ** attempt)) + random.uniform(0.1, 0.5)
    time.sleep(delay)


def select_nearest_expiration(expirations: list[str] | tuple[str, ...], trade_date: str) -> str | None:
    """Select earliest expiration date >= US equity trade_date (YYYY-MM-DD)."""
    if not expirations or not trade_date:
        return None
    valid = sorted(str(e).strip() for e in expirations if str(e).strip() >= trade_date)
    return valid[0] if valid else None


def compute_wall(
    rows: list[dict[str, Any]],
    spot_price: float | None,
    side: str,
) -> dict[str, Any] | None:
    """
    Find strike with maximum openInterest (> 0).
    Tie-break:
      1. Highest openInterest (> 0)
      2. Highest volume (missing treated as 0)
      3. Smallest abs(strike - spot_price) if spot_price > 0
      4. Higher strike for 'call', lower strike for 'put'
    """
    candidates: list[tuple[tuple[Any, ...], float, int]] = []
    for row in rows:
        strike = _safe_float(row.get("strike"), 4)
        oi = _safe_nonneg_int(row.get("openInterest"))
        if strike is None or strike <= 0 or oi is None or oi <= 0:
            continue
        vol = _safe_nonneg_int(row.get("volume")) or 0
        dist = abs(strike - spot_price) if (spot_price is not None and spot_price > 0) else 0.0
        side_tie = strike if side == "call" else -strike
        # Max key wins
        sort_key = (oi, vol, -dist, side_tie)
        candidates.append((sort_key, strike, oi))

    if not candidates:
        return None
    best = max(candidates, key=lambda c: c[0])
    return {"strike": round(best[1], 2), "openInterest": best[2]}


def _select_atm_iv(
    rows: list[dict[str, Any]],
    spot_price: float | None,
) -> float | None:
    """Select impliedVolatility (decimal) of nearest valid ATM contract."""
    if spot_price is None or spot_price <= 0:
        return None

    def collect(require_activity: bool) -> list[tuple[tuple[Any, ...], float]]:
        found: list[tuple[tuple[Any, ...], float]] = []
        for row in rows:
            strike = _safe_float(row.get("strike"), 4)
            iv = _safe_float(row.get("impliedVolatility"), 6)
            if strike is None or strike <= 0 or iv is None:
                continue
            if not (IV_MIN_VALID <= iv <= IV_MAX_VALID):
                continue
            rel_dist = abs(strike - spot_price) / spot_price
            if rel_dist > ATM_MAX_DISTANCE_PCT:
                continue
            oi = _safe_nonneg_int(row.get("openInterest")) or 0
            vol = _safe_nonneg_int(row.get("volume")) or 0
            if require_activity and oi <= 0 and vol <= 0:
                continue
            # Min distance first, then higher OI, higher volume, lower strike
            rank_key = (rel_dist, -oi, -vol, strike)
            found.append((rank_key, iv))
        return found

    candidates = collect(require_activity=True)
    if not candidates:
        candidates = collect(require_activity=False)
    if not candidates:
        return None
    return min(candidates, key=lambda c: c[0])[1]


def _sum_column(rows: list[dict[str, Any]], key: str) -> int | None:
    total = 0
    seen_valid = False
    for row in rows:
        val = _safe_nonneg_int(row.get(key))
        if val is not None:
            total += val
            seen_valid = True
    return total if seen_valid else None


def compute_option_chain_metrics(
    symbol: str,
    expiration_date: str,
    spot_price: float | None,
    call_rows: list[dict[str, Any]],
    put_rows: list[dict[str, Any]],
) -> dict[str, Any]:
    """Pure calculation of per-symbol option chain metrics from raw Call/Put row dicts."""
    if not call_rows and not put_rows:
        return {
            "symbol": symbol,
            "status": "no_data",
            "reason": "選擇權鏈 Call 與 Put 皆無合約資料",
            "expirationDate": expiration_date,
            "spotPrice": _safe_float(spot_price, 2),
            "callVolume": None,
            "putVolume": None,
            "putCallVolumeRatio": None,
            "callOpenInterest": None,
            "putOpenInterest": None,
            "putCallOiRatio": None,
            "approxIvPct": None,
            "approxIvNote": None,
            "callWall": None,
            "putWall": None,
        }

    call_vol = _sum_column(call_rows, "volume")
    put_vol = _sum_column(put_rows, "volume")
    call_oi = _sum_column(call_rows, "openInterest")
    put_oi = _sum_column(put_rows, "openInterest")

    pcr_vol = (
        _safe_float(put_vol / call_vol, 4)
        if put_vol is not None and call_vol is not None and call_vol > 0
        else None
    )
    pcr_oi = (
        _safe_float(put_oi / call_oi, 4)
        if put_oi is not None and call_oi is not None and call_oi > 0
        else None
    )

    atm_call_iv = _select_atm_iv(call_rows, spot_price)
    atm_put_iv = _select_atm_iv(put_rows, spot_price)

    approx_iv_pct: float | None = None
    approx_iv_note: str | None = None
    if atm_call_iv is not None and atm_put_iv is not None:
        approx_iv_pct = _safe_float(((atm_call_iv + atm_put_iv) / 2.0) * 100.0, 2)
        approx_iv_note = "概略 ATM Call/Put IV 平均（非官方 IV）"
    elif atm_call_iv is not None:
        approx_iv_pct = _safe_float(atm_call_iv * 100.0, 2)
        approx_iv_note = "概略 ATM Call IV（Put 無有效 IV；非官方 IV）"
    elif atm_put_iv is not None:
        approx_iv_pct = _safe_float(atm_put_iv * 100.0, 2)
        approx_iv_note = "概略 ATM Put IV（Call 無有效 IV；非官方 IV）"

    call_wall = compute_wall(call_rows, spot_price, side="call")
    put_wall = compute_wall(put_rows, spot_price, side="put")

    has_any_metric = any(
        x is not None
        for x in (call_vol, put_vol, call_oi, put_oi, approx_iv_pct, call_wall, put_wall)
    )
    if not has_any_metric:
        return {
            "symbol": symbol,
            "status": "no_data",
            "reason": "選擇權合約皆無有效成交量、未平倉或 IV 數值",
            "expirationDate": expiration_date,
            "spotPrice": _safe_float(spot_price, 2),
            "callVolume": None,
            "putVolume": None,
            "putCallVolumeRatio": None,
            "callOpenInterest": None,
            "putOpenInterest": None,
            "putCallOiRatio": None,
            "approxIvPct": None,
            "approxIvNote": None,
            "callWall": None,
            "putWall": None,
        }

    return {
        "symbol": symbol,
        "status": "ok",
        "reason": None,
        "expirationDate": expiration_date,
        "spotPrice": _safe_float(spot_price, 2),
        "callVolume": call_vol,
        "putVolume": put_vol,
        "putCallVolumeRatio": pcr_vol,
        "callOpenInterest": call_oi,
        "putOpenInterest": put_oi,
        "putCallOiRatio": pcr_oi,
        "approxIvPct": approx_iv_pct,
        "approxIvNote": approx_iv_note,
        "callWall": call_wall,
        "putWall": put_wall,
    }


def _fetch_single_symbol_options(
    symbol: str,
    trade_date: str,
    spot_price: float | None,
) -> dict[str, Any]:
    """Fetch nearest expiration option chain for one symbol via yfinance with retry/backoff."""
    import yfinance as yf  # Lazy import so pure functions remain testable without yfinance

    empty_template = {
        "symbol": symbol,
        "status": "no_data",
        "reason": None,
        "expirationDate": None,
        "spotPrice": _safe_float(spot_price, 2),
        "callVolume": None,
        "putVolume": None,
        "putCallVolumeRatio": None,
        "callOpenInterest": None,
        "putOpenInterest": None,
        "putCallOiRatio": None,
        "approxIvPct": None,
        "approxIvNote": None,
        "callWall": None,
        "putWall": None,
    }

    last_err: str | None = None
    for attempt in range(OPTIONS_RETRIES):
        t0 = time.monotonic()
        try:
            ticker = yf.Ticker(symbol)
            expirations = ticker.options
            if not expirations:
                empty_template["reason"] = "Yahoo 查無此標的之選擇權到期日清單（可能無掛牌選擇權）"
                return empty_template

            nearest_exp = select_nearest_expiration(expirations, trade_date)
            if not nearest_exp:
                empty_template["reason"] = f"Yahoo 查無 >= 美股交易日（{trade_date}）之有效選擇權到期日"
                return empty_template

            chain = ticker.option_chain(nearest_exp)
            calls_df = getattr(chain, "calls", None)
            puts_df = getattr(chain, "puts", None)

            cols = ["strike", "volume", "openInterest", "impliedVolatility"]
            call_rows = (
                calls_df[[c for c in cols if c in calls_df.columns]].to_dict("records")
                if calls_df is not None and not calls_df.empty
                else []
            )
            put_rows = (
                puts_df[[c for c in cols if c in puts_df.columns]].to_dict("records")
                if puts_df is not None and not puts_df.empty
                else []
            )
            return compute_option_chain_metrics(
                symbol=symbol,
                expiration_date=nearest_exp,
                spot_price=spot_price,
                call_rows=call_rows,
                put_rows=put_rows,
            )
        except Exception as exc:
            elapsed = time.monotonic() - t0
            last_err = f"Yahoo 選擇權鏈抓取失敗（{elapsed:.1f}s）：{exc}"
            if attempt < OPTIONS_RETRIES - 1:
                _sleep_backoff(attempt)

    empty_template["reason"] = last_err or "Yahoo 選擇權鏈抓取失敗"
    return empty_template


def fetch_short_track_options(
    symbols: list[str],
    spot_prices: dict[str, float | None],
    trade_date: str | None,
) -> tuple[dict[str, dict[str, Any]], dict[str, Any]]:
    """
    Fetch nearest-expiration options chains for all short-track symbols with bounded
    concurrency, per-symbol retry/backoff, and global time budget protection.
    """
    started = time.monotonic()
    results: dict[str, dict[str, Any]] = {}

    if not trade_date:
        for sym in symbols:
            results[sym] = {
                "symbol": sym,
                "status": "no_data",
                "reason": "無法確認美股交易日（所有短線標的均無有效 priceDate），略過選擇權抓取",
                "expirationDate": None,
                "spotPrice": _safe_float(spot_prices.get(sym), 2),
                "callVolume": None,
                "putVolume": None,
                "putCallVolumeRatio": None,
                "callOpenInterest": None,
                "putOpenInterest": None,
                "putCallOiRatio": None,
                "approxIvPct": None,
                "approxIvNote": None,
                "callWall": None,
                "putWall": None,
            }
        coverage = {
            "attempted": len(symbols),
            "succeeded": 0,
            "failed": len(symbols),
            "elapsedSeconds": round(time.monotonic() - started, 2),
        }
        return results, coverage

    lock = threading.Lock()
    deadline = started + OPTIONS_TOTAL_BUDGET_SEC

    with ThreadPoolExecutor(max_workers=OPTIONS_WORKERS) as executor:
        futures = {
            executor.submit(
                _fetch_single_symbol_options,
                sym,
                trade_date,
                spot_prices.get(sym),
            ): sym
            for sym in symbols
        }
        remaining = max(1.0, deadline - time.monotonic())
        try:
            for future in as_completed(futures, timeout=remaining):
                sym = futures[future]
                try:
                    item = future.result(timeout=OPTIONS_SYMBOL_TIMEOUT_SEC)
                except Exception as exc:
                    item = {
                        "symbol": sym,
                        "status": "no_data",
                        "reason": f"單檔選擇權逾時或例外：{exc}",
                        "expirationDate": None,
                        "spotPrice": _safe_float(spot_prices.get(sym), 2),
                        "callVolume": None,
                        "putVolume": None,
                        "putCallVolumeRatio": None,
                        "callOpenInterest": None,
                        "putOpenInterest": None,
                        "putCallOiRatio": None,
                        "approxIvPct": None,
                        "approxIvNote": None,
                        "callWall": None,
                        "putWall": None,
                    }
                with lock:
                    results[sym] = item
        except TimeoutError:
            pass

        # Fill any symbols that did not complete before global budget expired
        for future, sym in futures.items():
            if sym not in results:
                future.cancel()
                results[sym] = {
                    "symbol": sym,
                    "status": "no_data",
                    "reason": f"超過全批選擇權抓取時間上限（{int(OPTIONS_TOTAL_BUDGET_SEC)}s），單檔略過",
                    "expirationDate": None,
                    "spotPrice": _safe_float(spot_prices.get(sym), 2),
                    "callVolume": None,
                    "putVolume": None,
                    "putCallVolumeRatio": None,
                    "callOpenInterest": None,
                    "putOpenInterest": None,
                    "putCallOiRatio": None,
                    "approxIvPct": None,
                    "approxIvNote": None,
                    "callWall": None,
                    "putWall": None,
                }

    succeeded = sum(1 for v in results.values() if v.get("status") == "ok")
    coverage = {
        "attempted": len(symbols),
        "succeeded": succeeded,
        "failed": len(symbols) - succeeded,
        "elapsedSeconds": round(time.monotonic() - started, 2),
    }
    return results, coverage


def build_aggregate_options_metrics(items: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Compute aggregate Put/Call totals and median approx IV across succeeded symbols."""
    tot_c_vol = 0
    tot_p_vol = 0
    seen_c_vol = False
    seen_p_vol = False

    tot_c_oi = 0
    tot_p_oi = 0
    seen_c_oi = False
    seen_p_oi = False

    iv_values: list[float] = []

    for item in items.values():
        if item.get("status") != "ok":
            continue
        if item.get("callVolume") is not None:
            tot_c_vol += int(item["callVolume"])
            seen_c_vol = True
        if item.get("putVolume") is not None:
            tot_p_vol += int(item["putVolume"])
            seen_p_vol = True
        if item.get("callOpenInterest") is not None:
            tot_c_oi += int(item["callOpenInterest"])
            seen_c_oi = True
        if item.get("putOpenInterest") is not None:
            tot_p_oi += int(item["putOpenInterest"])
            seen_p_oi = True
        if item.get("approxIvPct") is not None:
            iv_values.append(float(item["approxIvPct"]))

    call_vol = tot_c_vol if seen_c_vol else None
    put_vol = tot_p_vol if seen_p_vol else None
    call_oi = tot_c_oi if seen_c_oi else None
    put_oi = tot_p_oi if seen_p_oi else None

    pcr_vol = (
        _safe_float(put_vol / call_vol, 4)
        if put_vol is not None and call_vol is not None and call_vol > 0
        else None
    )
    pcr_oi = (
        _safe_float(put_oi / call_oi, 4)
        if put_oi is not None and call_oi is not None and call_oi > 0
        else None
    )

    median_iv: float | None = None
    if iv_values:
        iv_values.sort()
        mid = len(iv_values) // 2
        if len(iv_values) % 2 == 1:
            median_iv = round(iv_values[mid], 2)
        else:
            median_iv = round((iv_values[mid - 1] + iv_values[mid]) / 2.0, 2)

    return {
        "totalCallVolume": call_vol,
        "totalPutVolume": put_vol,
        "putCallVolumeRatio": pcr_vol,
        "totalCallOpenInterest": call_oi,
        "totalPutOpenInterest": put_oi,
        "putCallOiRatio": pcr_oi,
        "medianApproxIvPct": median_iv,
        "ivSampleCount": len(iv_values),
    }


def create_empty_history() -> dict[str, Any]:
    return {
        "schemaVersion": OPTIONS_SCHEMA_VERSION,
        "source": OPTIONS_SOURCE_NAME,
        "approxIvMethod": APPROX_IV_METHOD,
        "wallTieBreakRule": WALL_TIE_BREAK_RULE,
        "ivRankThresholds": {
            "referenceMinDays": IV_RANK_REFERENCE_MIN_DAYS,
            "fullYearDays": IV_RANK_FULL_YEAR_DAYS,
            "countingBasis": COUNTING_BASIS_DESC,
        },
        "updatedAtUtc": None,
        "updatedAtTaipei": None,
        "snapshotDates": [],
        "snapshots": [],
    }


def load_options_history(history_path: Path) -> tuple[dict[str, Any] | None, str | None]:
    """
    Load existing options-history.json.
    - If file does not exist: returns (empty_history, None).
    - If file exists but is corrupted/invalid: returns (None, error_message) and
      NEVER clears or overwrites the original file!
    """
    if not history_path.exists():
        return create_empty_history(), None

    try:
        raw = json.loads(history_path.read_text(encoding="utf-8"))
        if not isinstance(raw, dict) or not isinstance(raw.get("snapshots"), list):
            return None, f"歷史檔 {history_path.name} 結構損壞（缺少 snapshots 陣列），已保留原檔未覆寫"
        for snap in raw["snapshots"]:
            if not isinstance(snap, dict) or not isinstance(snap.get("snapshotDate"), str):
                return None, f"歷史檔 {history_path.name} 含無效快照項目（缺少 snapshotDate），已保留原檔未覆寫"
        return raw, None
    except Exception as exc:
        return None, f"歷史檔 {history_path.name} 解析失敗（已保留原檔未覆寫）：{exc}"


def upsert_options_snapshot(
    history: dict[str, Any],
    snapshot_date: str,
    generated_at_utc: str,
    generated_at_taipei: str,
    coverage: dict[str, Any],
    aggregate: dict[str, Any],
    items: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    """
    Insert or replace the snapshot for `snapshot_date` (US trading date).
    Re-runs on the same trading date or weekend replace the existing date entry
    so accumulated trading days are never double-counted.
    """
    existing_snapshots: list[dict[str, Any]] = [
        s for s in history.get("snapshots", []) if s.get("snapshotDate") != snapshot_date
    ]

    # Only persist snapshot when at least 1 symbol succeeded
    if coverage.get("succeeded", 0) > 0:
        compact_items: dict[str, dict[str, Any]] = {}
        for sym, it in items.items():
            compact_items[sym] = {
                "status": it.get("status", "no_data"),
                "reason": it.get("reason"),
                "expirationDate": it.get("expirationDate"),
                "spotPrice": it.get("spotPrice"),
                "callVolume": it.get("callVolume"),
                "putVolume": it.get("putVolume"),
                "putCallVolumeRatio": it.get("putCallVolumeRatio"),
                "callOpenInterest": it.get("callOpenInterest"),
                "putOpenInterest": it.get("putOpenInterest"),
                "putCallOiRatio": it.get("putCallOiRatio"),
                "approxIvPct": it.get("approxIvPct"),
                "callWall": it.get("callWall"),
                "putWall": it.get("putWall"),
            }

        existing_snapshots.append(
            {
                "snapshotDate": snapshot_date,
                "generatedAtUtc": generated_at_utc,
                "generatedAtTaipei": generated_at_taipei,
                "coverage": coverage,
                "aggregate": aggregate,
                "items": compact_items,
            }
        )

    existing_snapshots.sort(key=lambda s: str(s.get("snapshotDate", "")))
    if len(existing_snapshots) > HISTORY_RETENTION_MAX_DAYS:
        existing_snapshots = existing_snapshots[-HISTORY_RETENTION_MAX_DAYS:]

    valid_dates = [
        str(s["snapshotDate"])
        for s in existing_snapshots
        if (s.get("coverage") or {}).get("succeeded", 0) > 0
    ]

    return {
        "schemaVersion": OPTIONS_SCHEMA_VERSION,
        "source": OPTIONS_SOURCE_NAME,
        "approxIvMethod": APPROX_IV_METHOD,
        "wallTieBreakRule": WALL_TIE_BREAK_RULE,
        "ivRankThresholds": {
            "referenceMinDays": IV_RANK_REFERENCE_MIN_DAYS,
            "fullYearDays": IV_RANK_FULL_YEAR_DAYS,
            "countingBasis": COUNTING_BASIS_DESC,
        },
        "updatedAtUtc": generated_at_utc,
        "updatedAtTaipei": generated_at_taipei,
        "snapshotDates": valid_dates,
        "snapshots": existing_snapshots,
    }


def list_non_captured_weekdays(snapshot_dates: list[str]) -> list[str]:
    """
    Return Mon-Fri dates strictly between first and last snapshot_date that have no snapshot.
    NOTE: Includes US market holidays as well as any missed pipeline runs; UI must label clearly
    and never misclassify holidays as pipeline errors.
    """
    if len(snapshot_dates) < 2:
        return []
    ordered = sorted(set(snapshot_dates))
    captured = set(ordered)
    start = date.fromisoformat(ordered[0])
    end = date.fromisoformat(ordered[-1])
    gaps: list[str] = []
    cur = start + timedelta(days=1)
    while cur < end:
        if cur.weekday() < 5:  # Mon..Fri
            iso = cur.isoformat()
            if iso not in captured:
                gaps.append(iso)
        cur += timedelta(days=1)
    return gaps


def compute_symbol_iv_rank(
    symbol: str,
    current_iv_pct: float | None,
    snapshots: list[dict[str, Any]],
) -> dict[str, Any]:
    """
    Compute per-symbol IV Rank over up to the latest 252 trading-day snapshots.
    - Requires symbol's own valid IV points >= 21 (IV_RANK_REFERENCE_MIN_DAYS).
    - Formula: (current - min) / (max - min) * 100.
    - Returns ivRank=None when points < 21, current_iv is None, or max == min.
    """
    window = snapshots[-IV_RANK_FULL_YEAR_DAYS:]
    iv_points: list[float] = []
    for snap in window:
        sym_data = (snap.get("items") or {}).get(symbol)
        if not isinstance(sym_data, dict):
            continue
        iv_val = _safe_float(sym_data.get("approxIvPct"), 4)
        if iv_val is not None:
            iv_points.append(iv_val)

    n = len(iv_points)
    days_to_ref = max(0, IV_RANK_REFERENCE_MIN_DAYS - n)
    days_to_year = max(0, IV_RANK_FULL_YEAR_DAYS - n)

    if current_iv_pct is None:
        return {
            "ivRank": None,
            "ivRankStatus": "no_data",
            "ivHistoryDays": n,
            "daysToReference": days_to_ref,
            "daysToFullYear": days_to_year,
            "ivLowPct": round(min(iv_points), 2) if iv_points else None,
            "ivHighPct": round(max(iv_points), 2) if iv_points else None,
        }

    iv_low = round(min(iv_points), 2) if iv_points else round(current_iv_pct, 2)
    iv_high = round(max(iv_points), 2) if iv_points else round(current_iv_pct, 2)

    if n < IV_RANK_REFERENCE_MIN_DAYS:
        return {
            "ivRank": None,
            "ivRankStatus": "accumulating",
            "ivHistoryDays": n,
            "daysToReference": days_to_ref,
            "daysToFullYear": days_to_year,
            "ivLowPct": iv_low,
            "ivHighPct": iv_high,
        }

    if iv_high <= iv_low:
        return {
            "ivRank": None,
            "ivRankStatus": "flat_range",
            "ivHistoryDays": n,
            "daysToReference": 0,
            "daysToFullYear": days_to_year,
            "ivLowPct": iv_low,
            "ivHighPct": iv_high,
        }

    rank = round(((current_iv_pct - iv_low) / (iv_high - iv_low)) * 100.0, 1)
    rank = max(0.0, min(100.0, rank))
    status = "full_year" if n >= IV_RANK_FULL_YEAR_DAYS else "reference"
    return {
        "ivRank": rank,
        "ivRankStatus": status,
        "ivHistoryDays": n,
        "daysToReference": 0,
        "daysToFullYear": days_to_year,
        "ivLowPct": iv_low,
        "ivHighPct": iv_high,
    }


def build_options_summary(
    history: dict[str, Any] | None,
    history_error: str | None,
    latest_coverage: dict[str, Any],
    latest_aggregate: dict[str, Any],
    latest_trade_date: str | None,
    now_date: str,
) -> dict[str, Any]:
    """Build top-level optionsSummary for latest.json."""
    snapshot_dates = list(history.get("snapshotDates", [])) if history else []
    acc_days = len(snapshot_dates)
    first_date = snapshot_dates[0] if snapshot_dates else None
    latest_snap_date = snapshot_dates[-1] if snapshot_dates else None
    non_captured_weekdays = list_non_captured_weekdays(snapshot_dates)

    succeeded = latest_coverage.get("succeeded", 0)
    attempted = latest_coverage.get("attempted", 0)
    if history_error:
        status = "partial" if succeeded > 0 else "no_data"
        reason = history_error
    elif succeeded == attempted and attempted > 0:
        status = "ok"
        reason = None
    elif succeeded > 0:
        status = "partial"
        reason = f"部分標的無選擇權數據（成功 {succeeded}/{attempted}，耗時 {latest_coverage.get('elapsedSeconds')}s）"
    else:
        status = "no_data"
        reason = "Yahoo 選擇權鏈本次未能取得任何標的資料"

    return {
        "status": status,
        "reason": reason,
        "source": OPTIONS_SOURCE_NAME,
        "historyFile": "data/options-history.json",
        "scope": "short_track_all",
        "scopeLabel": f"短線軌全池（{attempted} 檔）最近到期日（>= 美股交易日）",
        "approxIvMethod": APPROX_IV_METHOD,
        "wallTieBreakRule": WALL_TIE_BREAK_RULE,
        "countingBasis": COUNTING_BASIS_DESC,
        "tradeDate": latest_trade_date,
        "updatedAt": now_date if succeeded > 0 else None,
        "accumulatedDays": acc_days,
        "firstSnapshotDate": first_date,
        "latestSnapshotDate": latest_snap_date,
        "referenceMinDays": IV_RANK_REFERENCE_MIN_DAYS,
        "fullYearDays": IV_RANK_FULL_YEAR_DAYS,
        "daysToReference": max(0, IV_RANK_REFERENCE_MIN_DAYS - acc_days),
        "daysToFullYear": max(0, IV_RANK_FULL_YEAR_DAYS - acc_days),
        "ivRankReady": acc_days >= IV_RANK_REFERENCE_MIN_DAYS,
        "snapshotDates": snapshot_dates,
        "nonCapturedWeekdays": non_captured_weekdays,
        "nonCapturedWeekdaysNote": "清單為首尾快照間未記錄之週一至週五（含美股休市假日與可能之排程缺漏，並非全屬異常）。",
        "coverage": latest_coverage,
        "aggregate": latest_aggregate,
        "historyError": history_error,
    }
