#!/usr/bin/env python3
"""
Pure, standard-library Long-Term Track fundamental screening module (PEG Dual-Track / Plan B).

Standard Path (unchanged):
  - 3 checks: ROE >= 12%, Revenue Growth >= 0%, 0 < Forward P/E <= 45x.
  - Passes if passed >= max(1, available - 1) AND (ROE is None or ROE >= 10%).
  - ROE < 10% hard floor rejects standard path.

ROE Distortion (Stockholders' Equity <= 0):
  - ROE is marked N/A (roeDistorted=True, roePct=None); never rejected directly by
    negative ROE — always routed to the Growth Path (still must pass guardrail).

Growth Path (PEG Dual-Track, triggered when standard path fails due to ROE < 10% or ROE distortion):
  All 6 conditions must hold:
    1. Revenue Growth >= 15%
    2. Gross Margin >= 35%
    3. Forward P/E available and 0 < Forward P/E <= 35x
    4. PEG <= 1.0, where PEG = Forward P/E / Revenue Growth (%) (e.g., 16.3 / 49.9 ≈ 0.33)
    5. Market Cap >= $1B ($1,000,000,000)
    6. Guardrail (anti-cash-burn): TTM Free Cash Flow > 0 OR Operating Margin > 0%
       (at least one must hold; if BOTH are missing, Growth Path FAILS honestly — never guess).
"""

from __future__ import annotations

import math
from typing import Any

STD_ROE_PASS_PCT = 12.0
STD_ROE_HARD_FLOOR_PCT = 10.0
STD_REV_GROWTH_MIN_PCT = 0.0
STD_FWD_PE_MAX = 45.0

GROWTH_REV_GROWTH_MIN_PCT = 15.0
GROWTH_GROSS_MARGIN_MIN_PCT = 35.0
GROWTH_FWD_PE_MAX = 35.0
GROWTH_PEG_MAX = 1.0
GROWTH_MARKET_CAP_MIN_USD = 1_000_000_000.0


def _fmt_usd_compact(value: float | None) -> str:
    if value is None or math.isnan(value) or math.isinf(value):
        return "無數據"
    sign = "-" if value < 0 else ""
    av = abs(value)
    if av >= 1e9:
        return f"{sign}${av / 1e9:.2f}B"
    if av >= 1e6:
        return f"{sign}${av / 1e6:.1f}M"
    return f"{sign}${av:,.0f}"


def evaluate_long_fundamentals(
    *,
    roe_pct: float | None,
    roe_distorted: bool,
    roe_distorted_raw_pct: float | None,
    rev_growth_pct: float | None,
    gross_margin_pct: float | None,
    forward_pe: float | None,
    market_cap_usd: float | None,
    free_cashflow_usd: float | None,
    operating_margin_pct: float | None,
) -> dict[str, Any]:
    """
    Evaluate Long-Term Track fundamentals with Standard Path + Growth Path (Plan B).
    Mirrors src/utils/longTrackStatus.ts 1:1.
    """
    effective_roe_pct: float | None = None if roe_distorted else roe_pct

    peg_exact: float | None = None
    peg_ratio: float | None = None
    if (
        forward_pe is not None
        and forward_pe > 0
        and rev_growth_pct is not None
        and rev_growth_pct > 0
    ):
        peg_exact = forward_pe / rev_growth_pct
        peg_ratio = round(peg_exact, 2)

    filter_reasons: list[str] = []
    std_reasons: list[str] = []
    checks_available = 0
    checks_passed = 0

    if not roe_distorted and effective_roe_pct is not None:
        checks_available += 1
        if effective_roe_pct >= STD_ROE_PASS_PCT:
            checks_passed += 1
            std_reasons.append(f"ROE {effective_roe_pct:.1f}% ≥ 12%")
        else:
            std_reasons.append(f"ROE {effective_roe_pct:.1f}% 低於 12% 門檻")

    if rev_growth_pct is not None:
        checks_available += 1
        if rev_growth_pct >= STD_REV_GROWTH_MIN_PCT:
            checks_passed += 1
            std_reasons.append(f"營收年增 {rev_growth_pct:+.1f}%（正向成長）")
        else:
            std_reasons.append(f"營收年增 {rev_growth_pct:+.1f}%（衰退）")

    if forward_pe is not None:
        checks_available += 1
        if 0 < forward_pe <= STD_FWD_PE_MAX:
            checks_passed += 1
            std_reasons.append(f"Forward P/E {forward_pe:.1f}x 處於合理區間")
        else:
            std_reasons.append(f"Forward P/E {forward_pe:.1f}x 偏高或為負")

    # Case 1: ROE distorted (stockholders' equity <= 0) => always route to Growth Path
    trigger_growth = False
    if roe_distorted:
        raw_note = (
            f"（原始 ROE {roe_distorted_raw_pct:.1f}% 失真，標示不適用 N/A）"
            if roe_distorted_raw_pct is not None
            else "（ROE 失真，標示不適用 N/A）"
        )
        filter_reasons.append(f"一般路徑不適用：股東權益 ≤ 0{raw_note}，轉入成長路徑評分")
        trigger_growth = True
    elif checks_available == 0:
        return {
            "effectiveRoePct": None,
            "roeDistorted": False,
            "roeDistortedRawPct": None,
            "pegRatio": peg_ratio,
            "passesFilter": None,
            "passType": None,
            "trackLabel": None,
            "filterReasons": ["yfinance 未提供足夠基本面欄位（無法完成篩選）"],
        }
    else:
        core_passed = checks_passed >= max(1, checks_available - 1)
        roe_hard_floor_failed = (
            effective_roe_pct is not None and effective_roe_pct < STD_ROE_HARD_FLOOR_PCT
        )
        standard_passed = core_passed and (not roe_hard_floor_failed)

        if standard_passed:
            filter_reasons.append("一般路徑通過（三選二且未觸及 ROE < 10% 硬底線）")
            filter_reasons.extend(std_reasons)
            return {
                "effectiveRoePct": effective_roe_pct,
                "roeDistorted": False,
                "roeDistortedRawPct": None,
                "pegRatio": peg_ratio,
                "passesFilter": True,
                "passType": "standard",
                "trackLabel": None,
                "filterReasons": filter_reasons,
            }

        if roe_hard_floor_failed:
            filter_reasons.append(
                f"一般路徑未通過（ROE {effective_roe_pct:.1f}% < 10% 硬底線），改走成長路徑評分"
            )
            trigger_growth = True
        else:
            filter_reasons.append("一般路徑未通過（非 ROE < 10% 硬底線或失真，不觸發成長路徑）")
            filter_reasons.extend(std_reasons)
            return {
                "effectiveRoePct": effective_roe_pct,
                "roeDistorted": False,
                "roeDistortedRawPct": None,
                "pegRatio": peg_ratio,
                "passesFilter": False,
                "passType": None,
                "trackLabel": None,
                "filterReasons": filter_reasons,
            }

    # Case 2: Evaluate Growth Path (all 6 criteria must pass)
    assert trigger_growth is True
    growth_passed_items: list[str] = []
    growth_failed_items: list[str] = []

    # 1. Revenue Growth >= 15%
    if rev_growth_pct is None:
        growth_failed_items.append("營收年增無數據（需 ≥ 15%）")
    elif rev_growth_pct >= GROWTH_REV_GROWTH_MIN_PCT:
        growth_passed_items.append(f"營收年增 {rev_growth_pct:+.1f}% ≥ 15%")
    else:
        growth_failed_items.append(f"營收年增 {rev_growth_pct:+.1f}% < 15%")

    # 2. Gross Margin >= 35%
    if gross_margin_pct is None:
        growth_failed_items.append("毛利率無數據（需 ≥ 35%）")
    elif gross_margin_pct >= GROWTH_GROSS_MARGIN_MIN_PCT:
        growth_passed_items.append(f"毛利率 {gross_margin_pct:.1f}% ≥ 35%")
    else:
        growth_failed_items.append(f"毛利率 {gross_margin_pct:.1f}% < 35%")

    # 3. Forward P/E available and 0 < Forward P/E <= 35x
    if forward_pe is None:
        growth_failed_items.append("Forward P/E 無數據（需 ≤ 35x）")
    elif 0 < forward_pe <= GROWTH_FWD_PE_MAX:
        growth_passed_items.append(f"Forward P/E {forward_pe:.1f}x ≤ 35x")
    else:
        growth_failed_items.append(f"Forward P/E {forward_pe:.1f}x 超過 35x 或為負")

    # 4. PEG <= 1.0 (Forward P/E / Revenue Growth %)
    if peg_exact is None or peg_ratio is None:
        growth_failed_items.append("PEG 無法計算（缺 Forward P/E 或營收年增 ≤ 0%）")
    elif peg_exact <= GROWTH_PEG_MAX:
        growth_passed_items.append(f"PEG {peg_ratio:.2f} ≤ 1.0")
    else:
        growth_failed_items.append(f"PEG {peg_ratio:.2f} > 1.0")

    # 5. Market Cap >= $1B
    if market_cap_usd is None:
        growth_failed_items.append("市值無數據（需 ≥ $1B）")
    elif market_cap_usd >= GROWTH_MARKET_CAP_MIN_USD:
        growth_passed_items.append(f"市值 {_fmt_usd_compact(market_cap_usd)} ≥ $1B")
    else:
        growth_failed_items.append(f"市值 {_fmt_usd_compact(market_cap_usd)} < $1B")

    # 6. Guardrail: TTM FCF > 0 OR Operating Margin > 0% (if both missing => FAIL, never guess)
    fcf_str = _fmt_usd_compact(free_cashflow_usd)
    opm_str = f"{operating_margin_pct:+.1f}%" if operating_margin_pct is not None else "無數據"

    if free_cashflow_usd is None and operating_margin_pct is None:
        growth_failed_items.append("護欄資料不足（TTM 自由現金流與營業利益率皆無數據，成長路徑不通過）")
    else:
        fcf_ok = free_cashflow_usd is not None and free_cashflow_usd > 0
        opm_ok = operating_margin_pct is not None and operating_margin_pct > 0
        if fcf_ok or opm_ok:
            passed_parts: list[str] = []
            if fcf_ok:
                passed_parts.append(f"TTM FCF {fcf_str} > 0")
            if opm_ok:
                passed_parts.append(f"營業利益率 {opm_str} > 0%")
            growth_passed_items.append(f"護欄通過（{'、'.join(passed_parts)}）")
        else:
            growth_failed_items.append(
                f"護欄未通過（TTM FCF {fcf_str}、營業利益率 {opm_str} 均未 > 0）"
            )

    if len(growth_failed_items) == 0:
        filter_reasons.append(f"成長路徑通過（成長型）：{'；'.join(growth_passed_items)}")
        return {
            "effectiveRoePct": effective_roe_pct,
            "roeDistorted": roe_distorted,
            "roeDistortedRawPct": roe_distorted_raw_pct if roe_distorted else None,
            "pegRatio": peg_ratio,
            "passesFilter": True,
            "passType": "growth",
            "trackLabel": "成長型",
            "filterReasons": filter_reasons,
        }

    filter_reasons.append(f"成長路徑未通過（被擋：{'；'.join(growth_failed_items)}）")
    if growth_passed_items:
        filter_reasons.append(f"成長路徑已符合項：{'；'.join(growth_passed_items)}")
    return {
        "effectiveRoePct": effective_roe_pct,
        "roeDistorted": roe_distorted,
        "roeDistortedRawPct": roe_distorted_raw_pct if roe_distorted else None,
        "pegRatio": peg_ratio,
        "passesFilter": False,
        "passType": None,
        "trackLabel": None,
        "filterReasons": filter_reasons,
    }
