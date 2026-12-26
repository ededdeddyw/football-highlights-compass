"""GSC（Search Console）+ GA4 を API で取得し、日次 SEO レポートを生成する。

GitHub Actions のスケジュール（毎朝）で実行する想定。ローカルでも実行可。
これにより「スクショを貼る」運用が不要になり、Claude はレポート起点で改善を回せる。

必要な環境変数:
  GOOGLE_APPLICATION_CREDENTIALS … サービスアカウント JSON キーのパス
  GSC_SITE_URL    … 例 "https://pet-er.jp/"（GSC プロパティ URL・末尾スラッシュ）
  GA4_PROPERTY_ID … 例 "541301582"（GA4 プロパティ ID・数字のみ）

出力:
  docs/seo_daily_report.md      … 最新スナップショット + 推移 + 自動ハイライト（毎回上書き）
  docs/seo_metrics_history.csv  … 主要指標の履歴（毎回1行追記・推移用）
  docs/seo_category_history.csv … クラブ/リーグ vs W杯国別ページの表示回数履歴（毎回1行追記）

依存（Actions でインストール）:
  google-api-python-client google-auth google-analytics-data
"""
from __future__ import annotations

import csv
import datetime
import os
import traceback
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
REPORT = BASE / "docs" / "seo_daily_report.md"
HISTORY = BASE / "docs" / "seo_metrics_history.csv"
# W杯終了後、クラブ/リーグの通年コンテンツへ集客の比重が移っていくかを追う専用の履歴。
# 既存の seo_metrics_history.csv はフォーマット互換のため触らず、別ファイルに追記する。
CATEGORY_HISTORY = BASE / "docs" / "seo_category_history.csv"

SITE = os.environ.get("GSC_SITE_URL", "").strip()
GA4 = os.environ.get("GA4_PROPERTY_ID", "").strip()

GSC_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly"
GA_SCOPE = "https://www.googleapis.com/auth/analytics.readonly"


def _sa_credentials(scopes):
    from google.oauth2 import service_account

    key = os.environ.get("GOOGLE_APPLICATION_CREDENTIALS", "")
    if not key or not Path(key).exists():
        raise RuntimeError("GOOGLE_APPLICATION_CREDENTIALS が未設定/不在")
    return service_account.Credentials.from_service_account_file(key, scopes=scopes)


# ── GSC ──────────────────────────────────────────────────────────
def _gsc_service():
    from googleapiclient.discovery import build

    return build("searchconsole", "v1", credentials=_sa_credentials([GSC_SCOPE]), cache_discovery=False)


def _gsc_query(service, start, end, dimensions=None, row_limit=1, page_contains=None):
    body = {"startDate": start, "endDate": end, "rowLimit": row_limit}
    if dimensions:
        body["dimensions"] = dimensions
    if page_contains:
        body["dimensionFilterGroups"] = [
            {"filters": [{"dimension": "page", "operator": "contains", "expression": page_contains}]}
        ]
    return service.searchanalytics().query(siteUrl=SITE, body=body).execute()


def _gsc_totals(service, start, end, page_contains=None):
    r = _gsc_query(service, start, end, dimensions=None, row_limit=1, page_contains=page_contains)
    rows = r.get("rows", [])
    if not rows:
        return {"clicks": 0, "impressions": 0, "ctr": 0.0, "position": 0.0}
    row = rows[0]
    return {
        "clicks": int(row.get("clicks", 0)),
        "impressions": int(row.get("impressions", 0)),
        "ctr": float(row.get("ctr", 0.0)),
        "position": float(row.get("position", 0.0)),
    }


def _gsc_rows(service, start, end, dim, limit=15, fetch_limit=1000):
    # APIのrowLimitは返却件数の上限であって並び順の保証ではない（クリック0が並ぶ場合、
    # 実質キーの内部順＝アルファベット順寄りになり、表示回数が多い行が上位15件に入らないことがある）。
    # そのため広めに取得してから「クリック優先・次点で表示回数」で確実にソートする。
    r = _gsc_query(service, start, end, dimensions=[dim], row_limit=fetch_limit)
    rows = []
    for row in r.get("rows", []):
        keys = row.get("keys", [""])
        rows.append({
            "key": keys[0],
            "clicks": int(row.get("clicks", 0)),
            "impressions": int(row.get("impressions", 0)),
            "position": float(row.get("position", 0.0)),
        })
    rows.sort(key=lambda x: (-x["clicks"], -x["impressions"]))
    return rows[:limit]


def _gsc_daily(service, start, end):
    """日別の合計。7日合計では見えない「いつ変わったか」を特定するため。"""
    r = _gsc_query(service, start, end, dimensions=["date"], row_limit=100)
    return sorted(r.get("rows", []), key=lambda x: x["keys"][0])


def _gsc_compare(service, today, dim):
    """直近7日と、その前の7日を行単位で比較する（期間は重ならない）。

    GSC は直近2〜3日が未確定のため、3日前を終端にして両期間を同じ条件に揃える。
    """
    def period(offset):
        end = today - datetime.timedelta(days=offset)
        start = end - datetime.timedelta(days=6)
        rows = _gsc_rows(service, start.isoformat(), end.isoformat(), dim, limit=None, fetch_limit=25000)
        return {x["key"]: x for x in rows}

    cur, prev = period(3), period(10)
    zero = {"clicks": 0, "impressions": 0, "position": None}
    return [{"key": k, "cur": cur.get(k, zero), "prev": prev.get(k, zero)} for k in cur.keys() | prev.keys()]


def _gsc_index_counts(service):
    """サイトマップの submitted/indexed（インデックス件数の目安）。best-effort。"""
    try:
        lst = service.sitemaps().list(siteUrl=SITE).execute()
    except Exception:
        return None
    submitted = indexed = 0
    for sm in lst.get("sitemap", []):
        for c in sm.get("contents", []):
            submitted += int(c.get("submitted", 0) or 0)
            indexed += int(c.get("indexed", 0) or 0)
    return {"submitted": submitted, "indexed": indexed}


# ── GA4 ──────────────────────────────────────────────────────────
def _ga_client():
    from google.analytics.data_v1beta import BetaAnalyticsDataClient

    return BetaAnalyticsDataClient(credentials=_sa_credentials([GA_SCOPE]))


def _ga_report(client, dimensions, metrics, start="28daysAgo", end="today", limit=15):
    from google.analytics.data_v1beta.types import (
        DateRange, Dimension, Metric, RunReportRequest,
    )

    req = RunReportRequest(
        property=f"properties/{GA4}",
        date_ranges=[DateRange(start_date=start, end_date=end)],
        dimensions=[Dimension(name=d) for d in dimensions],
        metrics=[Metric(name=m) for m in metrics],
        limit=limit,
    )
    resp = client.run_report(req)
    rows = []
    for row in resp.rows:
        rows.append({
            "dims": [dv.value for dv in row.dimension_values],
            "mets": [mv.value for mv in row.metric_values],
        })
    return rows


# ── レポート組み立て ──────────────────────────────────────────────
def _fmt_pct(x):
    return f"{x * 100:.1f}%"


def _load_history():
    if not HISTORY.exists():
        return []
    with HISTORY.open(encoding="utf-8") as f:
        return list(csv.DictReader(f))


def _append_history(row):
    fields = ["date", "clicks7", "impr7", "ctr7", "pos7", "indexed", "ga_users28", "ga_sessions28", "ga_engage28"]
    exists = HISTORY.exists()
    HISTORY.parent.mkdir(parents=True, exist_ok=True)
    with HISTORY.open("a", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        if not exists:
            w.writeheader()
        w.writerow({k: row.get(k, "") for k in fields})


def _load_category_history():
    if not CATEGORY_HISTORY.exists():
        return []
    with CATEGORY_HISTORY.open(encoding="utf-8") as f:
        return list(csv.DictReader(f))


def _append_category_history(row):
    fields = ["date", "club_league_impr7", "club_league_clicks7", "wc_country_impr7", "wc_country_clicks7"]
    exists = CATEGORY_HISTORY.exists()
    CATEGORY_HISTORY.parent.mkdir(parents=True, exist_ok=True)
    with CATEGORY_HISTORY.open("a", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        if not exists:
            w.writeheader()
        w.writerow({k: row.get(k, "") for k in fields})


def _delta(cur, prev):
    if prev in ("", None):
        return ""
    try:
        d = float(cur) - float(prev)
    except ValueError:
        return ""
    if abs(d) < 1e-9:
        return "→"
    return f"↑{d:g}" if d > 0 else f"↓{abs(d):g}"


def _diagnostic_lines(gsc, ga):
    """急落・急伸の原因を特定するためのセクション。"""
    out = []

    def table(title, header, rows):
        out.append(f"## {title}")
        if rows:
            out.append("| " + " | ".join(header) + " |")
            out.append("|---|" + "---:|" * (len(header) - 1))
            out.extend("| " + " | ".join(str(c) for c in row) + " |" for row in rows)
        else:
            out.append("（データなし）")
        out.append("")

    def pos(x):
        return "-" if x["position"] is None else f"{x['position']:.1f}"

    def cmp_rows(rows):
        return [[
            (x["key"].replace(SITE.rstrip("/"), "") or "/").replace("|", "\\|"),
            f"{x['prev']['clicks']}→{x['cur']['clicks']}",
            f"{x['prev']['impressions']}→{x['cur']['impressions']}",
            f"{pos(x['prev'])}→{pos(x['cur'])}",
        ] for x in rows]

    table("📅 GSC 日別（直近21日・末尾2〜3日は未確定）", ["日付", "クリック", "表示", "平均順位"], [
        [x["keys"][0], int(x["clicks"]), int(x["impressions"]), f"{x['position']:.1f}"]
        for x in gsc.get("daily", [])])
    for name, key in (("ページ", "cmp_page"), ("クエリ", "cmp_query")):
        rows = gsc.get(key, [])
        header = [name, "クリック", "表示", "平均順位"]
        lost = sorted((x for x in rows if x["cur"]["clicks"] < x["prev"]["clicks"]),
                      key=lambda x: (x["cur"]["clicks"] - x["prev"]["clicks"], -x["prev"]["impressions"], x["key"]))
        table(f"📉 クリックが減った{name}（前の7日→直近7日・3日前まで）", header, cmp_rows(lost[:15]))
        grown = sorted((x for x in rows if x["cur"]["impressions"] > x["prev"]["impressions"]),
                       key=lambda x: (x["prev"]["impressions"] - x["cur"]["impressions"], x["key"]))
        table(f"📊 表示が増えた{name}（前の7日→直近7日・3日前まで）", header, cmp_rows(grown[:15]))
    table("🤖 Direct の内訳（GA・7日）", ["国 / ブラウザ / OS", "セッション", "エンゲージ"], [
        [" / ".join(x["dims"][1:]), x["mets"][0], x["mets"][1]] for x in ga.get("direct", [])])
    return out


def main():
    today = datetime.date.today()
    end = today.isoformat()
    d7 = (today - datetime.timedelta(days=7)).isoformat()
    d28 = (today - datetime.timedelta(days=28)).isoformat()

    errors = []
    gsc = {"t7": None, "t28": None, "queries": [], "pages": [], "index": None, "cat": None}
    ga = {"channels": [], "pages": [], "totals": None}

    # GSC
    svc = None
    try:
        svc = _gsc_service()
        gsc["t7"] = _gsc_totals(svc, d7, end)
        gsc["t28"] = _gsc_totals(svc, d28, end)
        gsc["queries"] = _gsc_rows(svc, d28, end, "query", 15)
        gsc["pages"] = _gsc_rows(svc, d28, end, "page", 15)
        gsc["index"] = _gsc_index_counts(svc)
    except Exception as e:  # noqa: BLE001
        errors.append("GSC: " + str(e))
        traceback.print_exc()

    # GSC カテゴリ別（クラブ/リーグの通年ページ vs W杯国別ページ）
    # W杯終了後、通年コンテンツへ集客の比重が移っていくかを追う。取得失敗時も他セクションは維持する。
    if svc is not None:
        try:
            club = _gsc_totals(svc, d7, end, page_contains="/club/")
            league = _gsc_totals(svc, d7, end, page_contains="/league/")
            country = _gsc_totals(svc, d7, end, page_contains="/country/")
            gsc["cat"] = {
                "club_league_clicks": club["clicks"] + league["clicks"],
                "club_league_impr": club["impressions"] + league["impressions"],
                "wc_country_clicks": country["clicks"],
                "wc_country_impr": country["impressions"],
            }
        except Exception as e:  # noqa: BLE001
            errors.append("GSC(カテゴリ別): " + str(e))
            traceback.print_exc()

    # 急変の原因調査用（日別推移・ページ/クエリの前週比較）
    if svc is not None:
        try:
            gsc["daily"] = _gsc_daily(svc, (today - datetime.timedelta(days=21)).isoformat(), end)
            gsc["cmp_page"] = _gsc_compare(svc, today, "page")
            gsc["cmp_query"] = _gsc_compare(svc, today, "query")
        except Exception as e:  # noqa: BLE001
            errors.append("GSC(前週比較): " + str(e))
            traceback.print_exc()

    # GA4
    cli = None
    try:
        cli = _ga_client()
        ga["channels"] = _ga_report(
            cli, ["sessionDefaultChannelGroup"],
            ["sessions", "engagedSessions", "averageSessionDuration"], limit=10)
        ga["pages"] = _ga_report(
            cli, ["pagePath"], ["screenPageViews", "activeUsers", "userEngagementDuration"], limit=15)
        tot = _ga_report(cli, [], ["activeUsers", "sessions", "engagementRate", "averageSessionDuration"], limit=1)
        ga["totals"] = tot[0]["mets"] if tot else None
    except Exception as e:  # noqa: BLE001
        errors.append("GA4: " + str(e))
        traceback.print_exc()

    # Direct の内訳（botとみられる大量アクセスの切り分け用）
    if cli is not None:
        try:
            rows = _ga_report(
                cli, ["sessionDefaultChannelGroup", "country", "browser", "operatingSystem"],
                ["sessions", "engagedSessions"], start="7daysAgo", limit=1000)
            ga["direct"] = sorted(
                (x for x in rows if x["dims"][0] == "Direct"), key=lambda x: -int(x["mets"][0]))[:10]
        except Exception as e:  # noqa: BLE001
            errors.append("GA4(Direct内訳): " + str(e))
            traceback.print_exc()

    # 履歴に追記
    t7 = gsc["t7"] or {}
    idx = gsc["index"] or {}
    ga_tot = ga["totals"] or []
    hist_row = {
        "date": end,
        "clicks7": t7.get("clicks", ""),
        "impr7": t7.get("impressions", ""),
        "ctr7": round(t7.get("ctr", 0.0), 4) if t7 else "",
        "pos7": round(t7.get("position", 0.0), 1) if t7 else "",
        "indexed": idx.get("indexed", ""),
        "ga_users28": ga_tot[0] if len(ga_tot) > 0 else "",
        "ga_sessions28": ga_tot[1] if len(ga_tot) > 1 else "",
        "ga_engage28": ga_tot[2] if len(ga_tot) > 2 else "",
    }
    prev = _load_history()
    prev_row = prev[-1] if prev else {}
    _append_history(hist_row)
    history = _load_history()

    cat = gsc.get("cat")
    if cat:
        _append_category_history({
            "date": end,
            "club_league_impr7": cat["club_league_impr"],
            "club_league_clicks7": cat["club_league_clicks"],
            "wc_country_impr7": cat["wc_country_impr"],
            "wc_country_clicks7": cat["wc_country_clicks"],
        })
    cat_history = _load_category_history()

    # レポート Markdown
    lines = []
    lines.append("# SEO 日次レポート（自動生成）")
    lines.append("")
    lines.append("> `scripts/fetch_seo_metrics.py`（GitHub Actions 毎朝）が自動生成。")
    lines.append("> Claude はこのファイルを読んで改善案を出す。手動編集は次回実行で上書きされる。")
    lines.append(f"> 最終更新: {end}")
    if errors:
        lines.append("")
        lines.append("**⚠️ 取得エラー**: " + " / ".join(errors))
    lines.append("")

    # ハイライト
    lines.append("## 📌 ハイライト（前回比）")
    if gsc["t7"]:
        lines.append(f"- クリック(7日): **{t7['clicks']}** {_delta(t7['clicks'], prev_row.get('clicks7'))}")
        lines.append(f"- 表示(7日): **{t7['impressions']}** {_delta(t7['impressions'], prev_row.get('impr7'))}")
        lines.append(f"- 平均順位(7日): **{t7['position']:.1f}** {_delta(round(t7['position'],1), prev_row.get('pos7'))}（数字が小さいほど上位）")
        lines.append(f"- CTR(7日): **{_fmt_pct(t7['ctr'])}**")
    if idx:
        lines.append(f"- サイトマップ indexed: **{idx.get('indexed','?')}** / submitted {idx.get('submitted','?')} {_delta(idx.get('indexed',''), prev_row.get('indexed'))}")
        if idx.get('indexed', 0) in (0, '0') and gsc["t7"] and t7['impressions'] > 0:
            lines.append("  - ※ この`indexed`はSitemaps APIの`contents.indexed`値で、実際のインデックス状況とは無関係に0のまま張り付くことが多い既知の癖（表示/クリックが出ている＝実際は概ねインデックス済み）。実態を見るならGSCの「インデックス作成」カバレッジレポートを参照。")
    if ga["totals"]:
        lines.append(f"- GA ユーザー(28日): **{ga_tot[0]}** / セッション {ga_tot[1] if len(ga_tot)>1 else '?'}")
    lines.append("")

    # GSC 上位クエリ
    lines.append("## 🔎 検索クエリ 上位（28日）")
    if gsc["queries"]:
        lines.append("| クエリ | クリック | 表示 | 平均順位 |")
        lines.append("|---|---:|---:|---:|")
        for q in gsc["queries"]:
            lines.append(f"| {q['key']} | {q['clicks']} | {q['impressions']} | {q['position']:.1f} |")
    else:
        lines.append("（データなし）")
    lines.append("")

    # GSC 上位ページ
    lines.append("## 📄 表示された上位ページ（28日）")
    if gsc["pages"]:
        lines.append("| ページ | クリック | 表示 | 平均順位 |")
        lines.append("|---|---:|---:|---:|")
        for p in gsc["pages"]:
            path = p["key"].replace(SITE.rstrip("/"), "") or "/"
            lines.append(f"| {path} | {p['clicks']} | {p['impressions']} | {p['position']:.1f} |")
    else:
        lines.append("（データなし）")
    lines.append("")

    # GA チャネル
    lines.append("## 🚪 流入チャネル（GA・28日）")
    if ga["channels"]:
        lines.append("| チャネル | セッション | エンゲージ | 平均滞在(秒) |")
        lines.append("|---|---:|---:|---:|")
        for c in ga["channels"]:
            m = c["mets"]
            dur = f"{float(m[2]):.0f}" if len(m) > 2 else "?"
            lines.append(f"| {c['dims'][0]} | {m[0]} | {m[1] if len(m)>1 else '?'} | {dur} |")
    else:
        lines.append("（データなし・GA未接続なら設定を確認）")
    lines.append("")

    # GA ページ
    lines.append("## 👀 よく見られたページ（GA・28日）")
    if ga["pages"]:
        lines.append("| ページ | 表示 | ユーザー | 合計滞在(秒) |")
        lines.append("|---|---:|---:|---:|")
        for p in ga["pages"]:
            m = p["mets"]
            lines.append(f"| {p['dims'][0]} | {m[0]} | {m[1] if len(m)>1 else '?'} | {m[2] if len(m)>2 else '?'} |")
    else:
        lines.append("（データなし）")
    lines.append("")

    # 推移（履歴末尾10行）
    lines.append("## 📈 推移（直近）")
    lines.append("| 日付 | クリック7 | 表示7 | 順位7 | indexed | GAユーザー28 |")
    lines.append("|---|---:|---:|---:|---:|---:|")
    for h in history[-10:]:
        lines.append(f"| {h.get('date','')} | {h.get('clicks7','')} | {h.get('impr7','')} | {h.get('pos7','')} | {h.get('indexed','')} | {h.get('ga_users28','')} |")
    lines.append("")

    # クラブ/リーグ（通年）vs W杯国別ページ（W杯閉幕後、通年コンテンツへ比重が移るかを追う）
    lines.append("## 🔄 クラブ/リーグ vs W杯国別ページ（7日・表示回数）")
    if cat:
        lines.append("| カテゴリ | 表示 | クリック | CTR |")
        lines.append("|---|---:|---:|---:|")
        cl_ctr = cat["club_league_clicks"] / cat["club_league_impr"] if cat["club_league_impr"] else 0.0
        wc_ctr = cat["wc_country_clicks"] / cat["wc_country_impr"] if cat["wc_country_impr"] else 0.0
        lines.append(f"| クラブ/リーグ（/club/・/league/） | {cat['club_league_impr']} | {cat['club_league_clicks']} | {_fmt_pct(cl_ctr)} |")
        lines.append(f"| W杯国別（/country/） | {cat['wc_country_impr']} | {cat['wc_country_clicks']} | {_fmt_pct(wc_ctr)} |")
        lines.append("")
        if cat_history:
            lines.append("| 日付 | クラブ/リーグ表示7 | W杯国別表示7 |")
            lines.append("|---|---:|---:|")
            for h in cat_history[-10:]:
                lines.append(f"| {h.get('date','')} | {h.get('club_league_impr7','')} | {h.get('wc_country_impr7','')} |")
    else:
        lines.append("（データなし・GSC取得に失敗した可能性）")
    lines.append("")

    lines.extend(_diagnostic_lines(gsc, ga))

    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"wrote {REPORT} (errors={len(errors)})")
    # エラーがあっても部分レポートは出す。全滅時のみ非0で失敗通知。
    if errors and not gsc["t7"] and not ga["channels"]:
        raise SystemExit("GSC/GA どちらも取得失敗: " + " / ".join(errors))


if __name__ == "__main__":
    main()
