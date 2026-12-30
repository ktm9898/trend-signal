/**
 * Trend Signal Core Engine (trend_engine.js)
 * - 일봉(Daily) / 주봉(Weekly) 리샘플링 및 Wilder ATR / 돈치안 채널 / 샹들리에 청산 / MA 필터
 * - 단일·멀티 지수 포트폴리오 백테스트 + 실전 시그널 스냅샷 (100% 동일 수식 공유)
 * - Look-ahead bias 완벽 차단 (직전 N봉 기준 shift(1))
 */
(function (global) {
  "use strict";

  const CORE_ASSETS = [
    { ticker: "QQQ", pair2x: "QLD", name: "나스닥 100", etfName: "QQQ", etf2xName: "QLD", market: "US", color: "#2563eb" },
    { ticker: "SPY", pair2x: "SSO", name: "S&P 500", etfName: "SPY", etf2xName: "SSO", market: "US", color: "#0d9488" },
    { ticker: "069500.KS", pair2x: "122630.KS", name: "코스피 200", etfName: "KODEX 200", etf2xName: "KODEX 레버리지", market: "KR", color: "#d97706" },
  ];

  const STRATEGY_PRESETS = {
    turtle_weekly_55_20: {
      name: "정통 터틀 주봉 (55/20)",
      memo: "주봉 55주 돌파 · 20주 이탈 · 2ATR 손절 (나스닥50 + 코스피50)",
      timeframe: "weekly",
      atrPeriod: 14,
      atrMult: 2.0,
      breakoutBasis: "close",
      intradayStop: true,
      useChandelier: false,
      chandelierMult: 2.5,
      chandelierActivatePct: 15,
      useMaFilter: false,
      maPeriod: 40,
      sizingMode: "fixed",
      riskPct: 2.0,
      cashRate: 3.0,
      feePct: 0.1,
      assets: {
        QQQ: { enabled: true, weight: 50, entryN: 55, exitM: 20, use2x: false },
        SPY: { enabled: false, weight: 0, entryN: 55, exitM: 20, use2x: false },
        "069500.KS": { enabled: true, weight: 50, entryN: 55, exitM: 20, use2x: false },
      },
    },
    modern_weekly_custom: {
      name: "지수별 차등 주봉 (미55/20 · 한40/15)",
      memo: "미국은 긴 추세(55/20), 코스피200은 짧은 사이클(40/15) + 샹들리에",
      timeframe: "weekly",
      atrPeriod: 14,
      atrMult: 2.0,
      breakoutBasis: "close",
      intradayStop: true,
      useChandelier: true,
      chandelierMult: 2.5,
      chandelierActivatePct: 15,
      useMaFilter: false,
      maPeriod: 40,
      sizingMode: "fixed",
      riskPct: 2.0,
      cashRate: 3.0,
      feePct: 0.1,
      assets: {
        QQQ: { enabled: true, weight: 35, entryN: 55, exitM: 20, use2x: false },
        SPY: { enabled: true, weight: 35, entryN: 55, exitM: 20, use2x: false },
        "069500.KS": { enabled: true, weight: 30, entryN: 40, exitM: 15, use2x: false },
      },
    },
    fast_weekly_40_15: {
      name: "모던 단축 주봉 (40/15)",
      memo: "현대 시장 속도 반영 40주 돌파 · 15주 이탈 (3대 지수 분산)",
      timeframe: "weekly",
      atrPeriod: 14,
      atrMult: 2.0,
      breakoutBasis: "close",
      intradayStop: true,
      useChandelier: false,
      chandelierMult: 2.5,
      chandelierActivatePct: 15,
      useMaFilter: false,
      maPeriod: 40,
      sizingMode: "fixed",
      riskPct: 2.0,
      cashRate: 3.0,
      feePct: 0.1,
      assets: {
        QQQ: { enabled: true, weight: 35, entryN: 40, exitM: 15, use2x: false },
        SPY: { enabled: true, weight: 35, entryN: 40, exitM: 15, use2x: false },
        "069500.KS": { enabled: true, weight: 30, entryN: 40, exitM: 15, use2x: false },
      },
    },
    turtle_daily_55_20: {
      name: "정통 터틀 일봉 (55/20 + 200MA)",
      memo: "일봉 55일 돌파 · 20일 이탈 · 2ATR 손절 · 200일선 필터",
      timeframe: "daily",
      atrPeriod: 20,
      atrMult: 2.0,
      breakoutBasis: "close",
      intradayStop: true,
      useChandelier: false,
      chandelierMult: 3.0,
      chandelierActivatePct: 15,
      useMaFilter: true,
      maPeriod: 200,
      sizingMode: "fixed",
      riskPct: 1.5,
      cashRate: 3.0,
      feePct: 0.1,
      assets: {
        QQQ: { enabled: true, weight: 40, entryN: 55, exitM: 20, use2x: false },
        SPY: { enabled: true, weight: 30, entryN: 55, exitM: 20, use2x: false },
        "069500.KS": { enabled: true, weight: 30, entryN: 55, exitM: 20, use2x: false },
      },
    },
    leveraged_weekly_2x: {
      name: "공격형 2X 추세추종 (1X시그널→2X매매)",
      memo: "시그널은 1X 지수 기준, 실제 매매는 2X 레버리지 ETF 적용",
      timeframe: "weekly",
      atrPeriod: 14,
      atrMult: 2.0,
      breakoutBasis: "close",
      intradayStop: true,
      useChandelier: true,
      chandelierMult: 2.5,
      chandelierActivatePct: 20,
      useMaFilter: false,
      maPeriod: 40,
      sizingMode: "fixed",
      riskPct: 2.0,
      cashRate: 3.0,
      feePct: 0.1,
      assets: {
        QQQ: { enabled: true, weight: 50, entryN: 55, exitM: 20, use2x: true },
        SPY: { enabled: false, weight: 0, entryN: 55, exitM: 20, use2x: true },
        "069500.KS": { enabled: true, weight: 50, entryN: 40, exitM: 15, use2x: true },
      },
    },
  };

  function getDefaultAssetConfig(overrides) {
    return Object.assign({
      enabled: true,
      weight: 100,
      timeframe: "weekly",
      entryN: 55,
      exitM: 20,
      use2x: false,
      atrPeriod: 14,
      atrMult: 2.0,
      breakoutBasis: "close",
      intradayStop: false,
      useChandelier: true,
      chandelierMult: 2.5,
      chandelierActivatePct: 15,
      useMaFilter: false,
      maPeriod: 40,
    }, overrides || {});
  }

  function resolveAssetConfig(assetCfg, globalCfg) {
    const a = assetCfg || {};
    const g = globalCfg || {};
    const timeframe = a.timeframe || g.timeframe || "weekly";
    return {
      enabled: a.enabled !== undefined ? !!a.enabled : true,
      weight: Number(a.weight ?? 100),
      timeframe,
      entryN: Math.max(2, Number(a.entryN ?? 55)),
      exitM: Math.max(2, Number(a.exitM ?? 20)),
      use2x: !!a.use2x,
      atrPeriod: Math.max(2, Number(a.atrPeriod ?? g.atrPeriod ?? 14)),
      atrMult: Math.max(0.5, Number(a.atrMult ?? g.atrMult ?? 2.0)),
      breakoutBasis: a.breakoutBasis || g.breakoutBasis || "close",
      intradayStop: a.intradayStop !== undefined ? a.intradayStop !== false : g.intradayStop !== false,
      useChandelier: a.useChandelier !== undefined ? !!a.useChandelier : !!g.useChandelier,
      chandelierMult: Math.max(0.5, Number(a.chandelierMult ?? g.chandelierMult ?? 2.5)),
      chandelierActivatePct: Number(a.chandelierActivatePct ?? g.chandelierActivatePct ?? 15),
      useMaFilter: a.useMaFilter !== undefined ? !!a.useMaFilter : !!g.useMaFilter,
      maPeriod: Math.max(5, Number(a.maPeriod ?? g.maPeriod ?? (timeframe === "weekly" ? 40 : 200))),
    };
  }

  function getSummaryTimeframe(config) {
    const cfg = config || {};
    const tfs = new Set();
    for (const m of CORE_ASSETS) {
      const a = cfg.assets && cfg.assets[m.ticker];
      if (a && a.enabled) {
        tfs.add(a.timeframe || cfg.timeframe || "weekly");
      }
    }
    if (tfs.size === 0) return cfg.timeframe || "weekly";
    if (tfs.size === 1) return Array.from(tfs)[0];
    return "mixed";
  }

  function getDefaultConfig() {
    return {
      name: "기본 추세추종",
      memo: "",
      timeframe: "weekly",
      atrPeriod: 14,
      atrMult: 2.0,
      breakoutBasis: "close",
      intradayStop: false,
      useChandelier: true,
      chandelierMult: 2.5,
      chandelierActivatePct: 15,
      useMaFilter: false,
      maPeriod: 40,
      sizingMode: "fixed",
      riskPct: 2.0,
      cashRate: 3.0,
      feePct: 0.1,
      initialCapital: 100000000,
      assets: {
        QQQ: getDefaultAssetConfig({ entryN: 55, exitM: 20 }),
        SPY: getDefaultAssetConfig({ entryN: 55, exitM: 20 }),
        "069500.KS": getDefaultAssetConfig({ entryN: 40, exitM: 15 }),
      },
    };
  }

  /**
   * Compact array [date, o, h, l, c, v] -> object array
   */
  function unpackCandles(rawTickerObj) {
    if (!rawTickerObj || !Array.isArray(rawTickerObj.candles)) return [];
    const out = [];
    for (let i = 0; i < rawTickerObj.candles.length; i++) {
      const c = rawTickerObj.candles[i];
      if (Array.isArray(c)) {
        out.push({
          date: c[0],
          open: c[1],
          high: c[2],
          low: c[3],
          close: c[4],
          volume: c[5] || 0,
        });
      } else if (c && c.date) {
        out.push(c);
      }
    }
    return out;
  }

  /**
   * ISO week key (YYYY-Www) using UTC math (Monday ~ Sunday)
   */
  function getIsoWeekKey(dateStr) {
    const parts = dateStr.split("-");
    const d = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
    const dayNum = d.getUTCDay() || 7; // Mon=1 .. Sun=7
    d.setUTCDate(d.getUTCDate() + 4 - dayNum); // Thursday of ISO week
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
    return d.getUTCFullYear() + "-W" + String(weekNo).padStart(2, "0");
  }

  function getDayOfWeekUTC(dateStr) {
    const parts = dateStr.split("-");
    return new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))).getUTCDay();
  }

  function daysBetween(d1, d2) {
    const t1 = Date.parse(d1 + "T00:00:00Z");
    const t2 = Date.parse(d2 + "T00:00:00Z");
    return Math.max(0, Math.round((t2 - t1) / 86400000));
  }

  /**
   * Resample daily candles to Weekly (Monday-Friday ISO week)
   */
  function resampleToWeekly(dailyCandles) {
    if (!dailyCandles || dailyCandles.length === 0) return [];
    const weeks = [];
    let curKey = null;
    let curBar = null;

    for (let i = 0; i < dailyCandles.length; i++) {
      const d = dailyCandles[i];
      const wk = getIsoWeekKey(d.date);
      if (wk !== curKey) {
        if (curBar) weeks.push(curBar);
        curKey = wk;
        curBar = {
          date: d.date,
          startDate: d.date,
          weekKey: wk,
          open: d.open,
          high: d.high,
          low: d.low,
          close: d.close,
          volume: d.volume || 0,
          dayCount: 1,
        };
      } else {
        curBar.date = d.date;
        if (d.high > curBar.high) curBar.high = d.high;
        if (d.low < curBar.low) curBar.low = d.low;
        curBar.close = d.close;
        curBar.volume += d.volume || 0;
        curBar.dayCount += 1;
      }
    }
    if (curBar) weeks.push(curBar);

    // Mark if the very last week is potentially still in progress (Mon~Thu)
    if (weeks.length > 0) {
      const last = weeks[weeks.length - 1];
      const dow = getDayOfWeekUTC(last.date);
      last.isPartial = dow >= 1 && dow <= 4;
    }
    return weeks;
  }

  function getBarsForTimeframe(rawTickerObj, timeframe) {
    const daily = unpackCandles(rawTickerObj);
    return timeframe === "weekly" ? resampleToWeekly(daily) : daily;
  }

  /**
   * Compute indicators on bars (strictly shift(1) for Donchian channels)
   */
  function computeIndicators(bars, entryN, exitM, atrPeriod, maPeriod, breakoutBasis) {
    const n = bars.length;
    const donchianHigh = new Array(n).fill(null);
    const donchianLow = new Array(n).fill(null);
    const atr = new Array(n).fill(null);
    const sma = new Array(n).fill(null);

    const tr = new Array(n).fill(0);
    let trSum = 0;

    for (let i = 0; i < n; i++) {
      const b = bars[i];
      if (i === 0) {
        tr[i] = b.high - b.low;
      } else {
        const pc = bars[i - 1].close;
        tr[i] = Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
      }

      // Wilder's ATR
      if (i < atrPeriod) {
        trSum += tr[i];
        if (i === atrPeriod - 1) {
          atr[i] = trSum / atrPeriod;
        }
      } else {
        atr[i] = (atr[i - 1] * (atrPeriod - 1) + tr[i]) / atrPeriod;
      }

      // Donchian Upper: strictly previous entryN bars [i - entryN .. i - 1]
      if (i >= entryN) {
        let mx = -Infinity;
        for (let k = i - entryN; k < i; k++) {
          const val = breakoutBasis === "high" ? bars[k].high : bars[k].close;
          if (val > mx) mx = val;
        }
        donchianHigh[i] = mx;
      }

      // Donchian Lower: strictly previous exitM bars [i - exitM .. i - 1]
      if (i >= exitM) {
        let mn = Infinity;
        for (let k = i - exitM; k < i; k++) {
          const val = breakoutBasis === "high" ? bars[k].low : bars[k].close;
          if (val < mn) mn = val;
        }
        donchianLow[i] = mn;
      }

      // SMA (for optional Market Regime Filter)
      if (maPeriod > 0 && i >= maPeriod - 1) {
        let s = 0;
        for (let k = i - maPeriod + 1; k <= i; k++) {
          s += bars[k].close;
        }
        sma[i] = s / maPeriod;
      }
    }

    return { donchianHigh, donchianLow, atr, sma };
  }

  /**
   * Run single-asset trend-following state machine on full history
   * Returns bar-by-bar state, trade list, and latest live signal snapshot
   */
  function runAssetSignals(bars, assetCfg, globalCfg) {
    const ac = resolveAssetConfig(assetCfg, globalCfg);
    const entryN = ac.entryN;
    const exitM = ac.exitM;
    const atrPeriod = ac.atrPeriod;
    const atrMult = ac.atrMult;
    const breakoutBasis = ac.breakoutBasis;
    const intradayStop = ac.intradayStop;
    const useChandelier = ac.useChandelier;
    const chandelierMult = ac.chandelierMult;
    const chandelierActivatePct = ac.chandelierActivatePct;
    const useMaFilter = ac.useMaFilter;
    const maPeriod = ac.maPeriod;

    const ind = computeIndicators(bars, entryN, exitM, atrPeriod, maPeriod, breakoutBasis);
    const states = new Array(bars.length);
    const trades = [];

    let inPos = false;
    let entryPrice = 0;
    let entryDate = "";
    let entryIdx = -1;
    let entryAtr = 0;
    let initialStop = 0;
    let highestSinceEntry = 0;
    let pendingAction = null; // 'BUY' | 'EXIT' | 'STOP' | 'CHANDELIER' -> executed at next bar's Open
    let pendingAtr = 0;

    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      const dHigh = ind.donchianHigh[i];
      const dLow = ind.donchianLow[i];
      const curAtr = ind.atr[i];
      const prevAtr = i > 0 ? ind.atr[i - 1] : curAtr;
      const curSma = ind.sma[i];
      const maPass = !useMaFilter || (curSma != null && b.close > curSma);

      let action = null; // actual execution on bar i
      let execPrice = b.open;
      let activeChandelier = null;
      let activeStopLine = null;
      let exitedThisBar = false;

      // 1. Execute pending signal from previous bar's close at this bar's Open
      if (pendingAction === "BUY" && !inPos) {
        inPos = true;
        action = "BUY";
        entryPrice = b.open;
        entryDate = b.date;
        entryIdx = i;
        entryAtr = pendingAtr || curAtr || 0;
        initialStop = Math.max(0, entryPrice - atrMult * entryAtr);
        highestSinceEntry = b.open;
        execPrice = entryPrice;
        pendingAction = null;
        pendingAtr = 0;
      } else if (pendingAction && pendingAction !== "BUY" && inPos) {
        action = pendingAction;
        execPrice = b.open;
        const retPct = ((execPrice / entryPrice) - 1) * 100;
        trades.push({
          entryDate,
          exitDate: b.date,
          entryPrice,
          exitPrice: execPrice,
          returnPct: retPct,
          reason: action,
          holdingBars: i - entryIdx,
        });
        inPos = false;
        exitedThisBar = true;
        entryPrice = 0;
        entryDate = "";
        entryIdx = -1;
        entryAtr = 0;
        initialStop = 0;
        highestSinceEntry = 0;
        pendingAction = null;
      }

      // 2. While in position: check intraday immediate stop-loss, or end-of-bar exit signal for next bar's Open
      if (inPos) {
        const peakGainPct = ((highestSinceEntry / entryPrice) - 1) * 100;
        if (useChandelier && prevAtr != null && peakGainPct >= chandelierActivatePct) {
          activeChandelier = Math.max(0, highestSinceEntry - chandelierMult * prevAtr);
        }

        const stopCandidates = [initialStop];
        if (dLow != null) stopCandidates.push(dLow);
        if (activeChandelier != null) stopCandidates.push(activeChandelier);
        activeStopLine = Math.max.apply(null, stopCandidates);

        let intradayExited = false;
        if (intradayStop) {
          if (b.low <= initialStop) {
            action = "STOP";
            execPrice = Math.min(b.open, initialStop);
            intradayExited = true;
          } else if (activeChandelier != null && b.low <= activeChandelier) {
            action = "CHANDELIER";
            execPrice = Math.min(b.open, activeChandelier);
            intradayExited = true;
          }
        }

        if (intradayExited) {
          const retPct = ((execPrice / entryPrice) - 1) * 100;
          trades.push({
            entryDate,
            exitDate: b.date,
            entryPrice,
            exitPrice: execPrice,
            returnPct: retPct,
            reason: action,
            holdingBars: i - entryIdx,
          });
          inPos = false;
          exitedThisBar = true;
          entryPrice = 0;
          entryDate = "";
          entryIdx = -1;
          entryAtr = 0;
          initialStop = 0;
          highestSinceEntry = 0;
          pendingAction = null;
        } else {
          // End-of-bar exit checks -> scheduled for NEXT bar's Open
          const exitCheckPrice = breakoutBasis === "high" ? b.low : b.close;
          if (!intradayStop && b.close <= initialStop) {
            pendingAction = "STOP";
          } else if (!intradayStop && activeChandelier != null && b.close <= activeChandelier) {
            pendingAction = "CHANDELIER";
          } else if (dLow != null && exitCheckPrice < dLow) {
            pendingAction = "EXIT";
          }

          if (b.high > highestSinceEntry) highestSinceEntry = b.high;
          const newPeakGain = ((highestSinceEntry / entryPrice) - 1) * 100;
          if (useChandelier && curAtr != null && newPeakGain >= chandelierActivatePct) {
            activeChandelier = Math.max(0, highestSinceEntry - chandelierMult * curAtr);
          }
          const nextCandidates = [initialStop];
          if (dLow != null) nextCandidates.push(dLow);
          if (activeChandelier != null) nextCandidates.push(activeChandelier);
          activeStopLine = Math.max.apply(null, nextCandidates);
        }
      } else if (!exitedThisBar) {
        // 3. Not in position: check breakout at bar close -> scheduled for NEXT bar's Open
        if (dHigh != null && curAtr != null && maPass) {
          const triggerVal = breakoutBasis === "high" ? b.high : b.close;
          if (triggerVal > dHigh) {
            pendingAction = "BUY";
            pendingAtr = curAtr;
          }
        }
      }

      states[i] = {
        date: b.date,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        inPos,
        action,
        pendingAction,
        execPrice,
        donchianHigh: dHigh,
        donchianLow: dLow,
        atr: curAtr,
        sma: curSma,
        maPass,
        entryPrice: inPos ? entryPrice : null,
        entryDate: inPos ? entryDate : null,
        entryAtr: inPos ? entryAtr : null,
        initialStop: inPos ? initialStop : null,
        chandelierStop: inPos ? activeChandelier : null,
        activeStopLine,
        holdingBars: inPos ? i - entryIdx : 0,
      };
    }

    return { states, trades, ind };
  }

  /**
   * Build live signal snapshot for a single asset
   */
  function buildLiveSnapshot(assetMeta, bars, assetCfg, globalCfg, execBars) {
    const ac = resolveAssetConfig(assetCfg, globalCfg);
    const res = runAssetSignals(bars, ac, globalCfg);
    const len = res.states.length;
    if (len === 0) return null;

    const last = res.states[len - 1];
    const prev = len >= 2 ? res.states[len - 2] : last;
    const lastBar = bars[len - 1];

    // Next-bar breakout / exit reference (including current latest bar for upcoming session!)
    const entryN = ac.entryN;
    const exitM = ac.exitM;
    const basis = ac.breakoutBasis;
    const atrMult = ac.atrMult;

    let nextDonchianHigh = -Infinity;
    for (let k = Math.max(0, len - entryN); k < len; k++) {
      const v = basis === "high" ? bars[k].high : bars[k].close;
      if (v > nextDonchianHigh) nextDonchianHigh = v;
    }
    let nextDonchianLow = Infinity;
    for (let k = Math.max(0, len - exitM); k < len; k++) {
      const v = basis === "high" ? bars[k].low : bars[k].close;
      if (v < nextDonchianLow) nextDonchianLow = v;
    }

    let status = last.inPos ? "HOLD" : "CASH";
    const pendingSig = last.pendingAction;
    if (pendingSig === "BUY") status = "BUY";
    else if (pendingSig === "STOP") status = "STOP";
    else if (pendingSig === "CHANDELIER") status = "CHANDELIER";
    else if (pendingSig === "EXIT") status = "EXIT";

    const currentPrice = last.close;
    const changePct = prev.close > 0 ? ((currentPrice / prev.close) - 1) * 100 : 0;
    const breakoutLine = isFinite(nextDonchianHigh) && nextDonchianHigh > 0 ? nextDonchianHigh : last.donchianHigh;
    const distToBreakoutPct = breakoutLine > 0 && currentPrice > 0 ? ((breakoutLine / currentPrice) - 1) * 100 : 0;

    // Effective stop line for the upcoming session (if holding: max of initialStop, nextDonchianLow, chandelierStop)
    const projectedStop = last.atr != null ? Math.max(0, currentPrice - atrMult * last.atr) : nextDonchianLow;
    let liveActiveStop = last.activeStopLine;
    if (last.inPos) {
      const cands = [];
      if (last.initialStop != null) cands.push(last.initialStop);
      if (isFinite(nextDonchianLow)) cands.push(nextDonchianLow);
      if (last.chandelierStop != null) cands.push(last.chandelierStop);
      if (cands.length > 0) liveActiveStop = Math.max.apply(null, cands);
    }
    const effectiveStop = last.inPos ? liveActiveStop : Math.max(isFinite(nextDonchianLow) ? nextDonchianLow : 0, projectedStop);
    const distToStopPct = currentPrice > 0 && effectiveStop > 0 ? ((effectiveStop / currentPrice) - 1) * 100 : 0;

    // Channel gauge position (0% = lower line, 100% = upper breakout line)
    const lowerRef = last.inPos ? effectiveStop : nextDonchianLow;
    const upperRef = nextDonchianHigh;
    let channelPosPct = 50;
    if (upperRef > lowerRef) {
      channelPosPct = Math.max(0, Math.min(100, ((currentPrice - lowerRef) / (upperRef - lowerRef)) * 100));
    }

    const unrealizedPct = last.inPos && last.entryPrice > 0 ? ((currentPrice / last.entryPrice) - 1) * 100 : 0;

    // Execution ticker (e.g. QLD when use2x=true) open position prices for accurate history table display
    let execEntryPrice = last.entryPrice;
    let execCurrentPrice = currentPrice;
    let execUnrealizedPct = unrealizedPct;
    if (ac.use2x && Array.isArray(execBars) && execBars.length > 0) {
      execCurrentPrice = execBars[execBars.length - 1].close;
      if (last.inPos && last.entryDate) {
        const entryBar = execBars.find((eb) => eb.date === last.entryDate || (ac.timeframe === "weekly" && eb.startDate === last.entryDate));
        if (entryBar && entryBar.open > 0) {
          execEntryPrice = entryBar.open;
          execUnrealizedPct = ((execCurrentPrice / execEntryPrice) - 1) * 100;
        }
      }
    }

    return {
      ticker: assetMeta.ticker,
      execTicker: ac.use2x ? assetMeta.pair2x : assetMeta.ticker,
      name: assetMeta.name,
      etfLabel: ac.use2x ? assetMeta.etf2xName : assetMeta.etfName,
      market: assetMeta.market,
      color: assetMeta.color,
      enabled: ac.enabled,
      weight: ac.weight,
      timeframe: ac.timeframe,
      entryN,
      exitM,
      atrPeriod: ac.atrPeriod,
      atrMult: ac.atrMult,
      breakoutBasis: ac.breakoutBasis,
      intradayStop: ac.intradayStop,
      useChandelier: ac.useChandelier,
      use2x: ac.use2x,
      status,
      pendingAction: last.pendingAction,
      lastAction: last.action,
      inPos: last.inPos,
      latestDate: last.date,
      isPartialWeek: !!lastBar.isPartial,
      currentPrice,
      prevClose: prev.close,
      changePct,
      donchianHigh: nextDonchianHigh,
      donchianLow: nextDonchianLow,
      prevDonchianHigh: last.donchianHigh,
      prevDonchianLow: last.donchianLow,
      distToBreakoutPct,
      atr: last.atr,
      atrPct: last.atr && currentPrice > 0 ? (last.atr / currentPrice) * 100 : 0,
      sma: last.sma,
      maPass: last.maPass,
      entryDate: last.entryDate,
      entryPrice: last.entryPrice,
      unrealizedPct,
      execEntryPrice,
      execCurrentPrice,
      execUnrealizedPct,
      holdingBars: last.holdingBars,
      initialStop: last.initialStop,
      chandelierStop: last.chandelierStop,
      effectiveStop,
      distToStopPct,
      channelPosPct,
      recentTrades: res.trades.slice(-5).reverse(),
      states: res.states,
    };
  }

  /**
   * Run full multi-asset portfolio backtest
   */
  function runPortfolioBacktest(rawDataMap, config, periodOpt) {
    const cfg = Object.assign(getDefaultConfig(), config || {});
    const initialCapital = Math.max(100000, Number(cfg.initialCapital) || 100000000);
    const cashRate = Math.max(0, Number(cfg.cashRate) || 0) / 100;
    const feeRate = Math.max(0, Number(cfg.feePct) || 0) / 100;
    const sizingMode = cfg.sizingMode || "fixed";
    const riskPct = Math.max(0.2, Number(cfg.riskPct) || 2.0) / 100;

    // 1. Identify enabled assets & resolve per-asset configs
    const enabledMetas = CORE_ASSETS.filter((m) => cfg.assets && cfg.assets[m.ticker] && cfg.assets[m.ticker].enabled);
    if (enabledMetas.length === 0) {
      return { error: "최소 1개 이상의 지수를 활성화해 주세요." };
    }

    const resolvedAssets = {};
    for (const m of enabledMetas) {
      resolvedAssets[m.ticker] = resolveAssetConfig(cfg.assets[m.ticker], cfg);
    }

    const allWeekly = enabledMetas.every((m) => resolvedAssets[m.ticker].timeframe === "weekly");
    const masterTf = allWeekly ? "weekly" : "daily";

    let totalWeight = enabledMetas.reduce((acc, m) => acc + Math.max(0, Number(resolvedAssets[m.ticker].weight) || 0), 0);
    if (totalWeight <= 0) totalWeight = enabledMetas.length * 100;

    // 2. Prepare signal bars & execution bars for each enabled asset
    const assetData = {};
    let earliestCommonStart = "1900-01-01";
    let latestCommonEnd = "9999-12-31";

    for (const meta of enabledMetas) {
      const aCfg = resolvedAssets[meta.ticker];
      const assetTf = aCfg.timeframe;
      const sigRaw = rawDataMap[meta.ticker];
      const execTicker = aCfg.use2x ? meta.pair2x : meta.ticker;
      const execRaw = rawDataMap[execTicker];

      if (!sigRaw || !sigRaw.candles || sigRaw.candles.length < 60) {
        return { error: `${meta.ticker} 시세 데이터가 부족합니다.` };
      }
      if (!execRaw || !execRaw.candles || execRaw.candles.length < 60) {
        return { error: `${execTicker} 시세 데이터가 부족합니다.` };
      }

      const sigBars = getBarsForTimeframe(sigRaw, assetTf);
      const execBars = execTicker === meta.ticker ? sigBars : getBarsForTimeframe(execRaw, assetTf);
      const sigRes = runAssetSignals(sigBars, aCfg, cfg);

      // Find first warmed-up bar date
      const firstValidIdx = sigRes.states.findIndex((s) => s.donchianHigh != null && s.atr != null);
      const warmupDate = firstValidIdx >= 0 ? sigRes.states[firstValidIdx].date : sigBars[0].date;
      const execStartDate = execBars[0].date;
      const assetStart = warmupDate > execStartDate ? warmupDate : execStartDate;

      if (assetStart > earliestCommonStart) earliestCommonStart = assetStart;
      const assetEnd = sigBars[sigBars.length - 1].date < execBars[execBars.length - 1].date
        ? sigBars[sigBars.length - 1].date
        : execBars[execBars.length - 1].date;
      if (assetEnd < latestCommonEnd) latestCommonEnd = assetEnd;

      // Valuation bars on master timeline & signal event map
      const sigMap = new Map();
      const valMap = new Map();
      let valBars;
      let timelineBars;

      if (masterTf === "weekly") {
        // Pure weekly mode (identical to legacy weekly timeline)
        valBars = execBars;
        timelineBars = sigBars;
        const wExecMap = new Map();
        for (let i = 0; i < execBars.length; i++) {
          wExecMap.set(execBars[i].weekKey, execBars[i]);
          valMap.set(execBars[i].weekKey, execBars[i]);
        }
        for (let i = 0; i < sigRes.states.length; i++) {
          const wk = sigBars[i].weekKey;
          sigMap.set(wk, { state: sigRes.states[i], execBar: wExecMap.get(wk) });
        }
      } else {
        // Daily master timeline (all daily OR mixed daily + weekly)
        const dailyExecBars = unpackCandles(execRaw);
        const dailySigBars = unpackCandles(sigRaw);
        valBars = dailyExecBars;
        timelineBars = dailySigBars;
        for (let i = 0; i < dailyExecBars.length; i++) {
          valMap.set(dailyExecBars[i].date, dailyExecBars[i]);
        }

        if (assetTf === "daily") {
          for (let i = 0; i < sigRes.states.length; i++) {
            const dKey = sigBars[i].date;
            sigMap.set(dKey, { state: sigRes.states[i], execBar: valMap.get(dKey) });
          }
        } else {
          // Weekly asset mapped onto daily master timeline
          const wExecMap = new Map();
          for (let i = 0; i < execBars.length; i++) {
            wExecMap.set(execBars[i].weekKey, execBars[i]);
          }
          for (let i = 0; i < sigRes.states.length; i++) {
            const st = sigRes.states[i];
            if (!st.action) continue;
            const wBar = sigBars[i];
            const wExec = wExecMap.get(wBar.weekKey);
            const isOpenExec = st.action === "BUY" || st.action === "EXIT" || !aCfg.intradayStop;
            const eventDate = isOpenExec ? (wBar.startDate || wBar.date) : wBar.date;
            sigMap.set(eventDate, { state: st, execBar: wExec || valMap.get(eventDate) });
          }
        }
      }

      assetData[meta.ticker] = {
        meta,
        cfg: aCfg,
        execTicker,
        weightNorm: (Math.max(0, Number(aCfg.weight) || 0) / totalWeight),
        sigBars,
        execBars,
        valBars,
        timelineBars,
        sigRes,
        sigMap,
        valMap,
      };
    }

    // 3. Determine backtest date window from periodOpt
    let simStartDate = earliestCommonStart;
    let simEndDate = latestCommonEnd;

    if (periodOpt) {
      if (periodOpt.mode === "custom") {
        if (periodOpt.startDate && periodOpt.startDate > simStartDate) simStartDate = periodOpt.startDate;
        if (periodOpt.endDate && periodOpt.endDate < simEndDate) simEndDate = periodOpt.endDate;
      } else if (periodOpt.years && periodOpt.years > 0) {
        const endParts = simEndDate.split("-").map(Number);
        const startYear = endParts[0] - periodOpt.years;
        const calcStart = `${startYear}-${String(endParts[1]).padStart(2, "0")}-${String(endParts[2]).padStart(2, "0")}`;
        if (calcStart > simStartDate) simStartDate = calcStart;
      }
    }

    // 4. Build unified sorted timeline of keys (weekKey or date)
    const keyToDate = new Map();
    for (const meta of enabledMetas) {
      const ad = assetData[meta.ticker];
      for (let i = 0; i < ad.timelineBars.length; i++) {
        const b = ad.timelineBars[i];
        if (b.date >= simStartDate && b.date <= simEndDate) {
          const key = masterTf === "weekly" ? b.weekKey : b.date;
          const prevDate = keyToDate.get(key);
          if (!prevDate || b.date > prevDate) keyToDate.set(key, b.date);
        }
      }
    }

    const timelineKeys = Array.from(keyToDate.keys()).sort();
    if (timelineKeys.length < 10) {
      return { error: "선택한 기간의 유효 데이터가 부족합니다. 기간을 넓혀주세요." };
    }

    // 5. Simulate portfolio step-by-step
    let cash = initialCapital;
    const holdings = {}; // ticker -> { shares, entryPrice, entryDate, entryCost, sigEntryPrice }
    const lastPrice = {}; // ticker -> last known exec close
    for (const meta of enabledMetas) {
      holdings[meta.ticker] = null;
      lastPrice[meta.ticker] = null;
    }

    const equityCurve = [];
    const drawdownCurve = [];
    const portfolioTrades = [];
    let peakEquity = initialCapital;
    let maxDrawdown = 0;
    let exposedBarsSum = 0;
    let totalInvestedRatioSum = 0;
    let exitReasonCounts = { EXIT: 0, STOP: 0, CHANDELIER: 0 };

    // Benchmark trackers (normalized to initialCapital)
    const benchStartPrices = {};
    for (const m of CORE_ASSETS) {
      const bRaw = rawDataMap[m.ticker];
      if (bRaw) {
        const bBars = getBarsForTimeframe(bRaw, masterTf);
        const bMap = new Map();
        for (let i = 0; i < bBars.length; i++) {
          bMap.set(masterTf === "weekly" ? bBars[i].weekKey : bBars[i].date, bBars[i].close);
        }
        benchStartPrices[m.ticker] = { map: bMap, start: null, last: null };
      }
    }
    const benchCurves = {
      selectedBH: [],
      QQQ: [],
      SPY: [],
      "069500.KS": [],
    };
    const selectedBHStart = {};

    const isSimple = cfg.compoundingMode === "simple";
    let cumInterest = 0;
    let prevDateStr = null;

    for (let t = 0; t < timelineKeys.length; t++) {
      const key = timelineKeys[t];
      const dateStr = keyToDate.get(key);

      // Accrue cash parking interest for elapsed days
      if (prevDateStr && cashRate > 0) {
        const dt = daysBetween(prevDateStr, dateStr);
        if (dt > 0) {
          if (isSimple) {
            let curInvestedCost = 0;
            for (const meta of enabledMetas) {
              const h = holdings[meta.ticker];
              if (h) curInvestedCost += h.entryCost;
            }
            const idlePrincipal = Math.max(0, initialCapital - curInvestedCost);
            if (idlePrincipal > 0) {
              const inc = idlePrincipal * (Math.pow(1 + cashRate, dt / 365) - 1);
              cash += inc;
              cumInterest += inc;
            }
          } else if (cash > 0) {
            const inc = cash * (Math.pow(1 + cashRate, dt / 365) - 1);
            cash += inc;
            cumInterest += inc;
          }
        }
      }
      prevDateStr = dateStr;

      // Update latest execution prices
      for (const meta of enabledMetas) {
        const ad = assetData[meta.ticker];
        const vb = ad.valMap.get(key);
        if (vb) lastPrice[meta.ticker] = vb.close;
        else if (lastPrice[meta.ticker] == null) {
          // Find nearest prior exec price
          for (let k = ad.valBars.length - 1; k >= 0; k--) {
            if (ad.valBars[k].date <= dateStr) {
              lastPrice[meta.ticker] = ad.valBars[k].close;
              break;
            }
          }
        }
      }

      // First process EXITS to free up cash
      for (const meta of enabledMetas) {
        const ad = assetData[meta.ticker];
        const sigEntry = ad.sigMap.get(key);
        const st = sigEntry ? sigEntry.state : null;
        const eb = sigEntry ? sigEntry.execBar : ad.valMap.get(key);
        const h = holdings[meta.ticker];
        if (!st || !h) continue;

        if (st.action === "EXIT" || st.action === "STOP" || st.action === "CHANDELIER") {
          let sellPrice = lastPrice[meta.ticker];
          if (!ad.cfg.use2x && st.execPrice > 0) {
            sellPrice = st.execPrice;
          } else if (ad.cfg.use2x && eb) {
            const isOpenExec = st.action === "EXIT" || !ad.cfg.intradayStop;
            sellPrice = isOpenExec ? eb.open : eb.close;
          }
          const proceeds = h.shares * sellPrice * (1 - feeRate);
          const retPct = ((proceeds / h.entryCost) - 1) * 100;
          cash += proceeds;

          exitReasonCounts[st.action] = (exitReasonCounts[st.action] || 0) + 1;
          portfolioTrades.push({
            ticker: meta.ticker,
            execTicker: ad.execTicker,
            name: meta.name,
            timeframe: ad.cfg.timeframe,
            entryDate: h.entryDate,
            exitDate: dateStr,
            entryPrice: h.entryPrice,
            exitPrice: sellPrice,
            returnPct: retPct,
            profit: proceeds - h.entryCost,
            reason: st.action,
          });
          holdings[meta.ticker] = null;
        }
      }

      // Current total portfolio equity before new entries
      let curEquity = cash;
      for (const meta of enabledMetas) {
        const h = holdings[meta.ticker];
        if (h && lastPrice[meta.ticker]) {
          curEquity += h.shares * lastPrice[meta.ticker];
        }
      }

      // Next process ENTRIES
      for (const meta of enabledMetas) {
        const ad = assetData[meta.ticker];
        const sigEntry = ad.sigMap.get(key);
        const st = sigEntry ? sigEntry.state : null;
        if (!st || holdings[meta.ticker]) continue;

        if (st.action === "BUY" && lastPrice[meta.ticker] > 0) {
          const eb = sigEntry.execBar || ad.valMap.get(key);
          const buyPrice = eb && eb.open > 0 ? eb.open : lastPrice[meta.ticker];
          let targetWeight = ad.weightNorm;
          if (sizingMode === "atr_risk" && st.atr > 0 && st.close > 0) {
            const stopDistPct = (ad.cfg.atrMult * st.atr) / st.close;
            if (stopDistPct > 0.005) {
              targetWeight = Math.min(ad.weightNorm, riskPct / stopDistPct);
            }
          }

          const allocAmount = isSimple
            ? (initialCapital * targetWeight)
            : Math.min(cash, curEquity * targetWeight);
          if (allocAmount > 1000) {
            const netInvest = allocAmount * (1 - feeRate);
            const shares = netInvest / buyPrice;
            cash -= allocAmount;
            holdings[meta.ticker] = {
              shares,
              entryPrice: buyPrice,
              entryDate: dateStr,
              entryCost: allocAmount,
            };
          }
        }
      }

      // End-of-bar valuation
      let investedVal = 0;
      let unrealizedPnl = 0;
      let activeCount = 0;
      for (const meta of enabledMetas) {
        const h = holdings[meta.ticker];
        if (h && lastPrice[meta.ticker]) {
          const mv = h.shares * lastPrice[meta.ticker];
          investedVal += mv;
          unrealizedPnl += (mv * (1 - feeRate)) - h.entryCost;
          activeCount++;
        }
      }
      const totalVal = cash + investedVal;
      if (activeCount > 0) exposedBarsSum++;
      totalInvestedRatioSum += totalVal > 0 ? investedVal / totalVal : 0;

      if (totalVal > peakEquity) peakEquity = totalVal;
      const dd = peakEquity > 0 ? ((totalVal / peakEquity) - 1) * 100 : 0;
      if (dd < maxDrawdown) maxDrawdown = dd;

      equityCurve.push({
        date: dateStr,
        value: totalVal,
        investedPct: totalVal > 0 ? (investedVal / totalVal) * 100 : 0,
        unrealizedPnl,
        cumInterest,
      });
      drawdownCurve.push({ date: dateStr, dd });

      // Benchmarks
      for (const m of CORE_ASSETS) {
        const bObj = benchStartPrices[m.ticker];
        if (!bObj) continue;
        const p = bObj.map.get(key);
        if (p != null) bObj.last = p;
        if (bObj.start == null && bObj.last != null) bObj.start = bObj.last;
        const bVal = bObj.start && bObj.last ? initialCapital * (bObj.last / bObj.start) : initialCapital;
        benchCurves[m.ticker].push(bVal);
      }

      // Selected Target-Weight B&H
      let selBH = 0;
      for (const meta of enabledMetas) {
        const lp = lastPrice[meta.ticker];
        if (selectedBHStart[meta.ticker] == null && lp > 0) selectedBHStart[meta.ticker] = lp;
        const ratio = selectedBHStart[meta.ticker] && lp ? lp / selectedBHStart[meta.ticker] : 1;
        selBH += initialCapital * assetData[meta.ticker].weightNorm * ratio;
      }
      benchCurves.selectedBH.push(selBH);
    }

    // 6. Compute summary KPIs
    const finalValue = equityCurve[equityCurve.length - 1].value;
    const totalReturnPct = ((finalValue / initialCapital) - 1) * 100;
    const actualDays = Math.max(1, daysBetween(equityCurve[0].date, equityCurve[equityCurve.length - 1].date));
    const years = actualDays / 365.25;
    const cagr = years > 0 ? (Math.pow(finalValue / initialCapital, 1 / years) - 1) * 100 : 0;
    const calmar = Math.abs(maxDrawdown) > 0.01 ? cagr / Math.abs(maxDrawdown) : 0;

    // Sharpe Ratio (annualized from bar returns)
    const barReturns = [];
    for (let i = 1; i < equityCurve.length; i++) {
      barReturns.push((equityCurve[i].value / equityCurve[i - 1].value) - 1);
    }
    const meanR = barReturns.length > 0 ? barReturns.reduce((a, b) => a + b, 0) / barReturns.length : 0;
    const varR = barReturns.length > 1
      ? barReturns.reduce((a, b) => a + Math.pow(b - meanR, 2), 0) / (barReturns.length - 1)
      : 0;
    const stdR = Math.sqrt(varR);
    const periodsPerYear = masterTf === "weekly" ? 52 : 252;
    const rfPerBar = cashRate / periodsPerYear;
    const sharpe = stdR > 0 ? ((meanR - rfPerBar) / stdR) * Math.sqrt(periodsPerYear) : 0;

    // Trade stats (including open unrealized trades excluded from closed stats)
    const wins = portfolioTrades.filter((tr) => tr.returnPct > 0);
    const losses = portfolioTrades.filter((tr) => tr.returnPct <= 0);
    const winRate = portfolioTrades.length > 0 ? (wins.length / portfolioTrades.length) * 100 : 0;
    const grossProfit = wins.reduce((a, b) => a + b.profit, 0);
    const grossLoss = Math.abs(losses.reduce((a, b) => a + b.profit, 0));
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : (grossProfit > 0 ? 9.99 : 0);
    const avgWinPct = wins.length > 0 ? wins.reduce((a, b) => a + b.returnPct, 0) / wins.length : 0;
    const avgLossPct = losses.length > 0 ? losses.reduce((a, b) => a + b.returnPct, 0) / losses.length : 0;
    const avgInvestedPct = equityCurve.length > 0 ? (totalInvestedRatioSum / equityCurve.length) * 100 : 0;
    const timeInMarketPct = equityCurve.length > 0 ? (exposedBarsSum / equityCurve.length) * 100 : 0;

    // Benchmark KPI helper
    function calcBenchStats(curveArr) {
      if (!curveArr || curveArr.length < 2) return { cagr: 0, mdd: 0, finalValue: initialCapital, totalReturnPct: 0 };
      let pk = curveArr[0];
      let md = 0;
      for (let i = 0; i < curveArr.length; i++) {
        if (curveArr[i] > pk) pk = curveArr[i];
        const d = ((curveArr[i] / pk) - 1) * 100;
        if (d < md) md = d;
      }
      const fv = curveArr[curveArr.length - 1];
      const tr = ((fv / initialCapital) - 1) * 100;
      const cg = years > 0 ? (Math.pow(fv / initialCapital, 1 / years) - 1) * 100 : 0;
      return { cagr: cg, mdd: md, finalValue: fv, totalReturnPct: tr };
    }

    // Per-asset chart series (trimmed to simStartDate..simEndDate)
    const assetCharts = {};
    for (const meta of enabledMetas) {
      const ad = assetData[meta.ticker];
      assetCharts[meta.ticker] = {
        meta,
        execTicker: ad.execTicker,
        timeframe: ad.cfg.timeframe,
        states: ad.sigRes.states.filter((s) => s.date >= simStartDate && s.date <= simEndDate),
      };
    }

    return {
      config: cfg,
      masterTimeframe: masterTf,
      startDate: equityCurve[0].date,
      endDate: equityCurve[equityCurve.length - 1].date,
      years,
      initialCapital,
      finalValue,
      totalReturnPct,
      cagr,
      mdd: maxDrawdown,
      sharpe,
      calmar,
      totalTrades: portfolioTrades.length,
      winRate,
      profitFactor,
      avgWinPct,
      avgLossPct,
      avgInvestedPct,
      timeInMarketPct,
      exitReasonCounts,
      equityCurve,
      drawdownCurve,
      benchCurves,
      benchStats: {
        selectedBH: calcBenchStats(benchCurves.selectedBH),
        QQQ: calcBenchStats(benchCurves.QQQ),
        SPY: calcBenchStats(benchCurves.SPY),
        "069500.KS": calcBenchStats(benchCurves["069500.KS"]),
      },
      trades: portfolioTrades,
      assetCharts,
    };
  }

  /**
   * Compute live signal dashboard snapshots for all 3 core assets
   */
  function getLiveDashboard(rawDataMap, config) {
    const cfg = Object.assign(getDefaultConfig(), config || {});
    const snapshots = [];

    for (const meta of CORE_ASSETS) {
      const raw = rawDataMap[meta.ticker];
      if (!raw || !raw.candles) continue;
      const aCfg = resolveAssetConfig(cfg.assets && cfg.assets[meta.ticker], cfg);
      const bars = getBarsForTimeframe(raw, aCfg.timeframe);
      const execRaw = aCfg.use2x ? rawDataMap[meta.pair2x] : null;
      const execBars = execRaw && execRaw.candles ? getBarsForTimeframe(execRaw, aCfg.timeframe) : null;
      const snap = buildLiveSnapshot(meta, bars, aCfg, cfg, execBars);
      if (snap) snapshots.push(snap);
    }

    return { config: cfg, snapshots };
  }

  global.TrendEngine = {
    CORE_ASSETS,
    STRATEGY_PRESETS,
    getDefaultAssetConfig,
    resolveAssetConfig,
    getSummaryTimeframe,
    getDefaultConfig,
    unpackCandles,
    resampleToWeekly,
    getBarsForTimeframe,
    computeIndicators,
    runAssetSignals,
    runPortfolioBacktest,
    getLiveDashboard,
  };
})(window);
