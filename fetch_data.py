import os
import json
import time
import urllib.request
import urllib.parse
from datetime import datetime, timezone

DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
os.makedirs(DATA_DIR, exist_ok=True)

# 실제 ETF 상장 이후(range=max) 전체 데이터를 수집합니다.
# 지수 1X(시그널 및 현물 매매용) + 2X 레버리지(레버리지 매핑 모드용) + 파킹 참고 ETF
DEFAULT_TICKERS = {
    "QQQ": {
        "name": "Invesco QQQ Trust (나스닥100 1X)",
        "short": "나스닥100",
        "market": "US",
        "leverage": 1,
        "pair2x": "QLD",
    },
    "SPY": {
        "name": "SPDR S&P 500 ETF (S&P500 1X)",
        "short": "S&P500",
        "market": "US",
        "leverage": 1,
        "pair2x": "SSO",
    },
    "069500.KS": {
        "name": "KODEX 200 (코스피200 1X)",
        "short": "코스피200",
        "market": "KR",
        "leverage": 1,
        "pair2x": "122630.KS",
    },
    "QLD": {
        "name": "ProShares Ultra QQQ (나스닥100 2X)",
        "short": "나스닥 2X",
        "market": "US",
        "leverage": 2,
        "pair1x": "QQQ",
    },
    "SSO": {
        "name": "ProShares Ultra S&P500 (S&P500 2X)",
        "short": "S&P 2X",
        "market": "US",
        "leverage": 2,
        "pair1x": "SPY",
    },
    "122630.KS": {
        "name": "KODEX 레버리지 (코스피200 2X)",
        "short": "코스피 2X",
        "market": "KR",
        "leverage": 2,
        "pair1x": "069500.KS",
    },
    "SGOV": {
        "name": "iShares 0-3M Treasury (초단기채 파킹)",
        "short": "초단기채",
        "market": "US",
        "leverage": 0,
    },
}


def fetch_ticker_data(ticker: str, info: dict) -> dict:
    # Yahoo v8 chart API는 range=max + interval=1d 요청 시 월봉(1mo)으로 자동 다운그레이드되므로
    # 반드시 period1(1990-01-01) ~ period2(현재) 명시적 타임스탬프 + interval=1d로 요청해야 일봉 전체가 수집됩니다.
    period1 = 631152000  # 1990-01-01 UTC
    period2 = int(time.time()) + 86400
    url = (
        f"https://query1.finance.yahoo.com/v8/finance/chart/"
        f"{urllib.parse.quote(ticker)}?period1={period1}&period2={period2}&interval=1d&events=div,split"
    )
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
            )
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8"))

        chart = data.get("chart", {}).get("result", [])
        if not chart:
            print(f"[-] No chart data for {ticker}")
            return None

        res0 = chart[0]
        timestamps = res0.get("timestamp", [])
        indicators = res0.get("indicators", {})
        quote = indicators.get("quote", [{}])[0]
        adj_list = indicators.get("adjclose", [{}])
        adjcloses = adj_list[0].get("adjclose", []) if adj_list else []

        opens = quote.get("open", [])
        highs = quote.get("high", [])
        lows = quote.get("low", [])
        closes = quote.get("close", [])
        volumes = quote.get("volume", [])

        meta = res0.get("meta", {})
        reg_price = meta.get("regularMarketPrice")
        reg_time = meta.get("regularMarketTime")
        tz_offset = meta.get("gmtoffset", 0) or 0

        # 중복 날짜 제거용 딕셔너리 (시장 로컬 날짜 기준)
        by_date = {}
        for i in range(len(timestamps)):
            c = closes[i] if i < len(closes) else None
            if c is None or c <= 0:
                if i == len(timestamps) - 1 and reg_price and reg_price > 0:
                    c = reg_price
                else:
                    continue

            o = opens[i] if (i < len(opens) and opens[i] is not None and opens[i] > 0) else c
            h = highs[i] if (i < len(highs) and highs[i] is not None and highs[i] > 0) else max(o, c)
            l = lows[i] if (i < len(lows) and lows[i] is not None and lows[i] > 0) else min(o, c)
            v = volumes[i] if (i < len(volumes) and volumes[i] is not None) else 0

            # 배당 재투자(Total Return) 정밀 반영을 위해 adjclose 비율로 OHLC 스케일 보정
            # 최신일은 adjclose == close 이므로 현재 시세와 100% 일치
            adj_c = adjcloses[i] if (i < len(adjcloses) and adjcloses[i] is not None and adjcloses[i] > 0) else c
            ratio = adj_c / c if c > 0 else 1.0
            if ratio <= 0 or ratio > 5.0:
                ratio = 1.0

            o_adj = o * ratio
            h_adj = max(h * ratio, o_adj, adj_c)
            l_adj = min(l * ratio, o_adj, adj_c)

            # 시장 로컬 타임존 기준으로 날짜 변환 (한국/미국 날짜 어긋남 방지)
            local_ts = timestamps[i] + tz_offset
            dt_str = datetime.fromtimestamp(local_ts, tz=timezone.utc).strftime("%Y-%m-%d")

            decimals = 2 if info.get("market") == "KR" else 4
            by_date[dt_str] = [
                dt_str,
                round(float(o_adj), decimals),
                round(float(h_adj), decimals),
                round(float(l_adj), decimals),
                round(float(adj_c), decimals),
                int(v),
            ]

        # meta의 최신 거래가가 아직 배열에 반영 안 된 경우 안전 보정
        if reg_price and reg_price > 0 and reg_time:
            meta_dt = datetime.fromtimestamp(reg_time + tz_offset, tz=timezone.utc).strftime("%Y-%m-%d")
            decimals = 2 if info.get("market") == "KR" else 4
            if meta_dt not in by_date and (not by_date or meta_dt > max(by_date.keys())):
                p = round(float(reg_price), decimals)
                by_date[meta_dt] = [meta_dt, p, p, p, p, 0]

        cleaned = [by_date[k] for k in sorted(by_date.keys())]

        return {
            "ticker": ticker,
            "name": info["name"],
            "short": info["short"],
            "market": info["market"],
            "leverage": info["leverage"],
            "updated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "data_count": len(cleaned),
            "start_date": cleaned[0][0] if cleaned else "",
            "end_date": cleaned[-1][0] if cleaned else "",
            # compact array format: [date, open, high, low, close, volume]
            "candles": cleaned,
        }
    except Exception as e:
        print(f"[!] Error fetching {ticker}: {e}")
        return None


def main():
    print(f"Fetching MAX historical ETF data for Trend Signal ({len(DEFAULT_TICKERS)} tickers)...")
    manifest = {}

    for ticker, info in DEFAULT_TICKERS.items():
        print(f" -> Fetching {ticker} ({info['name']})...", end=" ", flush=True)
        t_data = fetch_ticker_data(ticker, info)
        if t_data and t_data["candles"]:
            filename = f"{ticker.replace('.', '_')}.json"
            filepath = os.path.join(DATA_DIR, filename)
            with open(filepath, "w", encoding="utf-8") as f:
                json.dump(t_data, f, ensure_ascii=False, separators=(",", ":"))
            manifest[ticker] = {
                "name": info["name"],
                "short": info["short"],
                "market": info["market"],
                "leverage": info["leverage"],
                "filename": filename,
                "data_count": t_data["data_count"],
                "start_date": t_data["start_date"],
                "end_date": t_data["end_date"],
            }
            print(f"OK ({t_data['data_count']:,} days, {t_data['start_date']} ~ {t_data['end_date']})")
        else:
            print("FAILED")
        time.sleep(0.8)

    manifest_path = os.path.join(DATA_DIR, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print(f"\n[+] All datasets saved to {DATA_DIR}/, manifest generated.")


if __name__ == "__main__":
    main()
