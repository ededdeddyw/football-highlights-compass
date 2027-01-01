// 純Node生成（Playwright/サーバ不要）
// site/index.html を直接パースして
//  - site/article.css（Gizmodo風・個別ページ共通CSS）
//  - site/match/<id>.html（試合ページ・リデザイン）
//  - site/country/<slug>.html, site/club/<slug>.html（国/クラブ個別ページ＋歴史）
//  - site/sitemap.xml
//  - index.html 内 ENTITY_PAGES マップを注入
// を生成する。
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { COUNTRIES, CLUBS, DEEP } from './entities.mjs';

const DOMAIN = 'https://highlight-compass.com';
// GitHub Pages ミラー(ededdeddyw.github.io)に来た人・クローラーを本番ドメインへ集約。
// 本番(highlight-compass.com)では発火しない。AdSense/GAより前に置き、ミラー側で広告を読ませない。
const CANON_REDIRECT = `<script>(function(){try{if(location.hostname==='ededdeddyw.github.io'){var p=location.pathname.replace(/^\\/football-highlights-compass/,'')||'/';location.replace('https://highlight-compass.com'+p+location.search+location.hash);}}catch(e){}})();</script>\n`;
const TODAY = new Date().toISOString().slice(0,10);   // ビルド実行日（動的）
const html = readFileSync('site/index.html', 'utf8');
// 動画ID→YouTubeでの実際の公開日時（scripts/fetch-video-dates.mjs が取得）。
let VIDEO_DATES = {};
try { if (existsSync('data/video-dates.json')) VIDEO_DATES = JSON.parse(readFileSync('data/video-dates.json','utf8')); }
catch(e){ console.warn('video-dates読込失敗:', e.message); }

// ---------- W杯スケジュール（P2でデータ投入。無くてもフォールバックで動く） ----------
let SCHEDULE = [];
try { if (existsSync('data/wc2026-schedule.json')) SCHEDULE = (JSON.parse(readFileSync('data/wc2026-schedule.json','utf8')).matches)||[]; }
catch(e){ console.warn('schedule読込失敗:', e.message); }
const SCHED_BY_VID = new Map(), SCHED_BY_TEAMS = new Map();
for (const s of SCHEDULE){ if(s.videoId) SCHED_BY_VID.set(s.videoId, s); if(s.home?.ja && s.away?.ja) SCHED_BY_TEAMS.set([s.home.ja,s.away.ja].sort().join('|'), s); }
function schedFor(m){
  if (m.id && SCHED_BY_VID.has(m.id)) return SCHED_BY_VID.get(m.id);
  if (m.league==='wc' && m.teams && m.teams.length===2){ const k=[...m.teams].sort().join('|'); if(SCHED_BY_TEAMS.has(k)) return SCHED_BY_TEAMS.get(k); }
  return null;
}

// ---------- クラブ紋章（TheSportsDB・slug→URL。無いクラブは国旗フォールバック） ----------
let CREST = {};
try { if (existsSync('data/club-crests.json')) CREST = JSON.parse(readFileSync('data/club-crests.json','utf8')); } catch(e){ console.warn('crest読込失敗:', e.message); }
// クラブのオーナー・資本・経営の特色（実在の資本情報＝正確性重視・時点つき）。data/club-owners.json（slug→情報）。
let OWNERS = {}, OWNERS_UPDATED = '';
try { if (existsSync('data/club-owners.json')) { const oj = JSON.parse(readFileSync('data/club-owners.json','utf8')); OWNERS = oj.clubs||{}; OWNERS_UPDATED = oj.updated||''; } } catch(e){ console.warn('owners読込失敗:', e.message); }
// クラブ別ニュース（Google News RSS／scripts/fetch-club-news.mjs が生成）。slug→{name,updated,items:[{t,u,src,d}]}。
// ネタバレ配慮：見出しに結果が含まれ得るため、クラブページでは「結果注意」ラベル＋既定折りたたみで表示する。
let CLUB_NEWS = {};
try { if (existsSync('data/club-news.json')) CLUB_NEWS = JSON.parse(readFileSync('data/club-news.json','utf8')); } catch(e){ console.warn('club-news読込失敗:', e.message); }
// クラブ概要（Wikipedia日本語版の導入部）＋安定した事実。scripts/fetch-club-info.mjs が生成。slug→{title,wikiUrl,extract,founded,stadium,capacity,website,updated}。
// 出典明示（CC BY-SA）でWikipediaへリンクしつつクラブページのGEO/滞在時間を底上げする。
let CLUB_INFO = {};
try { if (existsSync('data/club-info.json')) CLUB_INFO = JSON.parse(readFileSync('data/club-info.json','utf8')); } catch(e){ console.warn('club-info読込失敗:', e.message); }
// 選手別ニュース（Google News RSS／scripts/fetch-player-news.mjs）。slug→{name,updated,items:[{t,u,src,d}]}。
let PLAYER_NEWS = {};
try { if (existsSync('data/player-news.json')) PLAYER_NEWS = JSON.parse(readFileSync('data/player-news.json','utf8')); } catch(e){ console.warn('player-news読込失敗:', e.message); }
// 選手概要（Wikipedia日本語版導入部）。scripts/fetch-player-info.mjs。slug→{title,wikiUrl,extract,updated}。
let PLAYER_INFO = {};
try { if (existsSync('data/player-info.json')) PLAYER_INFO = JSON.parse(readFileSync('data/player-info.json','utf8')); } catch(e){ console.warn('player-info読込失敗:', e.message); }
// リーグ概要（Wikipedia日本語版導入部）。scripts/fetch-league-info.mjs。code→{jp,title,wikiUrl,extract,updated}。
let LEAGUE_INFO = {};
try { if (existsSync('data/league-info.json')) LEAGUE_INFO = JSON.parse(readFileSync('data/league-info.json','utf8')); } catch(e){ console.warn('league-info読込失敗:', e.message); }
// 代表（ナショナルチーム）の歴史・概要（Wikipedia日本語版・fetch-country-info.mjs が生成）。name→{title,wikiUrl,extract,updated}。出典明記で掲載。
let COUNTRY_INFO = {};
try { if (existsSync('data/country-info.json')) COUNTRY_INFO = JSON.parse(readFileSync('data/country-info.json','utf8')); } catch(e){ console.warn('country-info読込失敗:', e.message); }
// 代表の概要（英語・en.wikipedia）。英語版 /en/ 代表ページ用。slug→{title,wikiUrl,extract,updated}。
let COUNTRY_INFO_EN = {};
try { if (existsSync('data/country-info-en.json')) COUNTRY_INFO_EN = JSON.parse(readFileSync('data/country-info-en.json','utf8')); } catch(e){ console.warn('country-info-en読込失敗:', e.message); }
// クラブの概要（英語・en.wikipedia）。英語版 /en/ クラブページ用。slug→{title,wikiUrl,extract,updated}。
let CLUB_INFO_EN = {};
try { if (existsSync('data/club-info-en.json')) CLUB_INFO_EN = JSON.parse(readFileSync('data/club-info-en.json','utf8')); } catch(e){ console.warn('club-info-en読込失敗:', e.message); }
// 選手の概要（英語・en.wikipedia）。英語版 /en/ 選手ページ用。slug→{title,wikiUrl,extract,updated}。
let PLAYER_INFO_EN = {};
try { if (existsSync('data/player-info-en.json')) PLAYER_INFO_EN = JSON.parse(readFileSync('data/player-info-en.json','utf8')); } catch(e){ console.warn('player-info-en読込失敗:', e.message); }
// 有名ダービー/ライバル（data/club-derbies.json）。slug→[{opp, name}] に展開（相互）。クラブページに表示。
const DERBIES_BY_SLUG = {};
try {
  const SLUG2NAME = {}; for(const [n,i] of Object.entries(CLUBS)) SLUG2NAME[i.slug] = n;
  const dj = existsSync('data/club-derbies.json') ? JSON.parse(readFileSync('data/club-derbies.json','utf8')) : {};
  for(const [a,b,name] of (dj.derbies||[])){
    if(!SLUG2NAME[a] || !SLUG2NAME[b]) continue;   // 掲載クラブに無いペアは除外
    (DERBIES_BY_SLUG[a]=DERBIES_BY_SLUG[a]||[]).push({ opp:b, oppName:SLUG2NAME[b], name });
    (DERBIES_BY_SLUG[b]=DERBIES_BY_SLUG[b]||[]).push({ opp:a, oppName:SLUG2NAME[a], name });
  }
} catch(e){ console.warn('club-derbies読込失敗:', e.message); }
// Wikipedia概要の折りたたみ節（クラブ/選手共用）。出典＋リンク必須（CC BY-SA）。
function aboutBlock(name, rec, factsHtml){
  if(!rec || !rec.extract || rec.extract.length < 30) return '';
  const css = `<style>.clabout{margin-top:22px}.clabout>summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:8px;font-size:1.18em;font-weight:800;color:var(--ink);padding-top:14px;border-top:2px solid var(--ink)}.clabout>summary::-webkit-details-marker{display:none}.clabout-body{font-size:14px;line-height:1.85;margin:12px 0 4px}.clabout-facts{font-size:12.5px;color:var(--muted);margin:6px 0}</style>`;
  return `${css}<div class="cl-wrap"><details class="clabout" open><summary>📖 ${esc(name)}とは<span class="mc-ico"></span></summary>
    <p class="clabout-body">${esc(rec.extract)}</p>${factsHtml||''}
    <p class="stand-note">出典: <a href="${escA(rec.wikiUrl)}" target="_blank" rel="noopener">Wikipedia「${esc(rec.title)}」</a>（CC BY-SA）。最新の詳細はリンク先で。</p></details></div>`;
}
// クラブ/選手ニュースの折りたたみ節を組み立てる共通ヘルパ（結果注意ラベル＋既定折りたたみ＋外部リンク）。
function newsBlock(title, rec){
  if(!rec || !rec.items || !rec.items.length) return '';
  const rel = iso => { if(!iso) return ''; const d=Math.floor((Date.now()-new Date(iso).getTime())/86400000); if(isNaN(d))return''; return d<=0?'今日':d===1?'昨日':d<7?`${d}日前`:d<30?`${Math.floor(d/7)}週間前`:`${Math.floor(d/30)}か月前`; };
  const rows = rec.items.slice(0,8).map(it=>`<li class="clnews-i"><a href="${escA(it.u)}" target="_blank" rel="noopener nofollow">${esc(it.t)}</a><span class="clnews-m">${it.src?esc(it.src):''}${it.d?` ・ ${rel(it.d)}`:''}</span></li>`).join('');
  const upd = rec.updated ? new Date(rec.updated).toISOString().slice(0,10) : '';
  const css = `<style>.clnews-list{list-style:none;margin:12px 0 4px;padding:0}.clnews-i{padding:9px 2px;border-bottom:1px solid var(--line);display:flex;flex-direction:column;gap:3px}.clnews-i a{color:var(--accent);text-decoration:none;font-weight:700;font-size:14px;line-height:1.5}.clnews-i a:hover{text-decoration:underline}.clnews-m{color:var(--muted);font-size:11.5px}.clnews-warn{font-size:11px;font-weight:600;color:#b45309;background:#fef3c7;border-radius:4px;padding:1px 7px;margin-left:2px}:root:not([data-theme="light"]) .clnews-warn{background:#3a2c07;color:#fcd34d}@media(prefers-color-scheme:dark){:root:not([data-theme="light"]) .clnews-warn{background:#3a2c07;color:#fcd34d}}:root[data-theme="dark"] .clnews-warn{background:#3a2c07;color:#fcd34d}</style>`;
  return `${css}<div class="cl-wrap" style="margin-top:20px"><details class="m-collapse clnews"><summary>📰 ${esc(title)} <span class="clnews-warn">結果・スコアに触れる場合あり</span><span class="mc-ico"></span></summary>
    <ul class="clnews-list">${rows}</ul>
    <p class="stand-note">出典: Google ニュース（各媒体の見出し・リンク）。見出しは外部サイトへ移動します。${upd?`更新: ${upd}`:''}</p></details></div>`;
}
// 監督の系譜・師弟マップ（師弟関係は歴史的事実で安定／『現在』は時点つき）。data/lineage.json。
let LINEAGE = { trees: [] }, LINEAGE_UPDATED = '';
try { if (existsSync('data/lineage.json')) { const lj = JSON.parse(readFileSync('data/lineage.json','utf8')); LINEAGE = { trees: lj.trees||[] }; LINEAGE_UPDATED = lj.updated||''; } } catch(e){ console.warn('lineage読込失敗:', e.message); }
// 選手のスキルセット・持ち味（数値評価はしない方針＝言葉で強み＋代表的スーパープレー）。data/player-skills.json（slug→情報）。
let PLAYER_SKILLS = {};
try { if (existsSync('data/player-skills.json')) { PLAYER_SKILLS = JSON.parse(readFileSync('data/player-skills.json','utf8')).players||{}; } } catch(e){ console.warn('player-skills読込失敗:', e.message); }

// ---------- スコア（videoId→"2-3" 等。実結果ベースで data/scores.json に手動記録。ネタバレOFF時のみ各一覧で表示） ----------
let SCORES = {};
try { if (existsSync('data/scores.json')) SCORES = JSON.parse(readFileSync('data/scores.json','utf8')); } catch(e){ console.warn('scores読込失敗:', e.message); }

// ---------- エンティティ解説（name→独自の1段落。Web検証で data/entity-sections.json に記録。国・クラブの本文に追記） ----------
let SECTIONS = {};
try { if (existsSync('data/entity-sections.json')) SECTIONS = JSON.parse(readFileSync('data/entity-sections.json','utf8')); } catch(e){ console.warn('sections読込失敗:', e.message); }

// ---------- 試合ページの独自記事（ネタバレなしの前フリ）。data/match-previews.json は {id:{text,...}}。scripts/enrich-matches.mjs が生成 ----------
let PREVIEWS = {};
try { if (existsSync('data/match-previews.json')) PREVIEWS = JSON.parse(readFileSync('data/match-previews.json','utf8')); } catch(e){ console.warn('previews読込失敗:', e.message); }
// 記事の有無（新形式=points配列 / 旧形式=text いずれも可）
const hasPreview = id => { const p=PREVIEWS[id]; return !!(p && ((Array.isArray(p.points)&&p.points.length) || (typeof p.text==='string'&&p.text.trim()))); };
// 注目ポイントのアイコン。生成側は下記キーだけを使う。キー→絵柄はここで一元管理（後でSVGへ差し替えも容易）。
const POINT_ICONS = {
  speed:'🏃', goal:'🎯', shield:'🛡️', playmaker:'🧠', keeper:'🧤', duel:'⚔️',
  history:'🏆', nation:'🌍', tactics:'📋', star:'⭐', stakes:'🔥', pace:'⚡',
  key:'🗝️', bond:'🤝', transfer:'✈️', ticket:'🎫', venue:'🏟️', rising:'📈',
  set_piece:'🚩', header:'🎽', wall:'🧱', clock:'⏱️',
};
// アイコン決定：生成側のキーを優先。未指定/不明なら見出し・本文のキーワードから推定し、最後は ⚽。
const ICON_KW = [
  [/スピード|快足|俊足|速さ|ドリブル突破|快速/, 'speed'],
  [/決定力|得点力|ゴール|フィニッシュ|点取り|エースストライカー/, 'goal'],
  [/司令塔|組み立て|ゲームメイク|中盤の要|パスワーク/, 'playmaker'],
  [/守護神|キーパー|GK/, 'keeper'],
  [/守備|堅守|守り|ブロック|粘り強い守/, 'shield'],
  [/因縁|遺恨|ライバル|激突|対立/, 'duel'],
  [/歴史|前回|過去|伝統|実績|常連|旋風/, 'history'],
  [/対比|スタイル|かみ合わせ|戦術/, 'tactics'],
  [/北欧|アフリカ|南米|欧州|両国|国や地域/, 'nation'],
  [/突破|進出|勝ち上がり|懸か|大一番|節目|星取り|初戦|一発勝負/, 'stakes'],
  [/移籍|所属クラブ/, 'transfer'],
  [/会場|開催|スタジアム|環境|大舞台/, 'venue'],
  [/セットプレー|コーナー|FK|フリーキック/, 'set_piece'],
  [/空中戦|高さ|ヘディング/, 'header'],
  [/スター|注目のスター|看板/, 'star'],
  [/鍵|カギ|要となる/, 'key'],
];
function iconFor(pt){
  const k = String(pt.icon||'').trim();
  if (POINT_ICONS[k]) return POINT_ICONS[k];
  const t = (pt.title||'') + ' ' + (pt.body||'');
  for (const [re,key] of ICON_KW) if (re.test(t)) return POINT_ICONS[key];
  return '⚽';
}
// 動画ラベル（span.lbl）に含まれるスコア表記（例 0-4）をネタバレとして隠す（spoiler-cover＝既定display:none・タップで表示）。
// 例:「Highlights | Tunisia 0-4 Japan | …」→ 0-4 を隠す。サイト全体でネタバレ防止方針を一貫させる。
const maskLblScores = h => String(h||'').replace(/(<span class="lbl">)([^<]*)/g,
  (mm,a,txt)=> a + txt.replace(/(\d+\s*[-–]\s*\d+)/g,'<span class="spoiler-cover">$1</span>'));
// 記事HTML：新形式は「見どころ」見出し＋各ポイント(アイコン＋小見出し＋説明)。旧形式(text)は段落描画にフォールバック。
function renderPreview(id){
  const p = PREVIEWS[id]; if(!p) return '';
  if (Array.isArray(p.points) && p.points.length){
    const lead = (typeof p.lead==='string' && p.lead.trim()) ? `<p class="read-lead">${esc(p.lead.trim())}</p>` : '';
    const items = p.points.map(pt=>`<div class="read-pt"><span class="read-ic" aria-hidden="true">${iconFor(pt)}</span><div class="read-tx"><h3 class="read-h">${esc(String(pt.title||'').trim())}</h3><p>${esc(String(pt.body||'').trim())}</p></div></div>`).join('');
    return `<section class="match-read"><h2 class="lined">試合の見どころ</h2>${lead}<div class="read-pts">${items}</div></section>`;
  }
  if (typeof p.text==='string' && p.text.trim()){
    const ps = p.text.trim().split(/\n\n+/).map(x=>x.trim()).filter(Boolean).map(x=>`<p>${esc(x)}</p>`).join('');
    return `<section class="match-read"><h2 class="lined">試合の見どころと背景</h2>${ps}</section>`;
  }
  return '';
}

// ---------- アフィリエイト（DAZN）。data/affiliate.json の daznUrl に成果リンクを設定。空なら通常リンクにフォールバック ----------
let AFFILIATE = {};
try { if (existsSync('data/affiliate.json')) AFFILIATE = JSON.parse(readFileSync('data/affiliate.json','utf8')); } catch(e){ console.warn('affiliate読込失敗:', e.message); }

// ---------- 広告（Google AdSense）。data/ads.json の adSlot に広告ユニットIDを設定。空なら __AD_SLOT__ のまま＝空枠ガードで非表示 ----------
let ADS = {};
try { if (existsSync('data/ads.json')) ADS = JSON.parse(readFileSync('data/ads.json','utf8')); } catch(e){ console.warn('ads読込失敗:', e.message); }
const AD_CLIENT = (ADS.adClient||'ca-pub-7948789271209448').trim();
const AD_SLOT = (ADS.adSlot||'').trim() || '__AD_SLOT__';   // 空なら placeholder のまま（スクリプトが枠を自動非表示）

// ---------- アクセス解析（Google Analytics 4）。data/analytics.json の ga4MeasurementId に G-XXXX を設定。空なら出力なし ----------
let ANALYTICS = {};
try { if (existsSync('data/analytics.json')) ANALYTICS = JSON.parse(readFileSync('data/analytics.json','utf8')); } catch(e){ console.warn('analytics読込失敗:', e.message); }
const GA4_ID = (ANALYTICS.ga4MeasurementId||'').trim();
const GA = GA4_ID ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${GA4_ID}"></script>\n<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${GA4_ID}');</script>` : '';

// ---------- W杯グループ戦の公式結果（matchId→"H-A" ホーム-アウェイ順）。順位表を全72試合準拠にする。Web検証で記録 ----------
let WCRESULTS = {};
try { if (existsSync('data/wc-results.json')) WCRESULTS = JSON.parse(readFileSync('data/wc-results.json','utf8')); } catch(e){ console.warn('wc-results読込失敗:', e.message); }

// ---------- W杯 決勝トーナメントの対戦カード（data/wc-knockout.json）。r32等の home/away/result/videoId。結果はネタバレ防止で既定隠し ----------
let WCKO = {};
try { if (existsSync('data/wc-knockout.json')) WCKO = JSON.parse(readFileSync('data/wc-knockout.json','utf8')); } catch(e){ console.warn('wc-knockout読込失敗:', e.message); }
// 決勝T videoId→{home,away,result} マップ（試合カードのスコアを wc-knockout.json から自動導出。scores.json 手動記録は不要）
const KO_BY_VID = new Map();
for (const k of Object.keys(WCKO)){ if(!Array.isArray(WCKO[k])) continue; for (const f of WCKO[k]){ if(f && f.videoId && f.result) KO_BY_VID.set(f.videoId, { home:f.home, away:f.away, result:f.result }); } }
// 決勝T videoId→ラウンド、およびラウンド→並び用日付。KOはスケジュール日付を持たないため、
// 一覧ソート/カルーセル選定で「グループ戦より新しく・ラウンドが進むほど新しい」順に並ぶよう合成日付を与える（表示用ではなく並び替え専用）。
const KO_ROUND_BY_VID = new Map();
for (const k of Object.keys(WCKO)){ if(!Array.isArray(WCKO[k])) continue; for (const f of WCKO[k]){ if(f && f.videoId) KO_ROUND_BY_VID.set(f.videoId, k); } }
const KO_SORT_DATE = { r32:'2026-06-30', r16:'2026-07-05', qf:'2026-07-10', sf:'2026-07-14', third:'2026-07-18', final:'2026-07-19' };
// 実効日付：スケジュール日付を優先、無ければ決勝Tの合成日付
function effDate(m){ const s=schedFor(m); const d=(s&&(s.koUTC||s.dateLocal)||'').slice(0,10); if(d) return d; if(m&&m.id&&KO_ROUND_BY_VID.has(m.id)) return KO_SORT_DATE[KO_ROUND_BY_VID.get(m.id)]||''; return ''; }
// DAZN訴求CTA。アフィリリンク設定時は rel="sponsored"＋「PR」表記（ステマ規制対応）。未設定時は公式リンク(nofollow)。
function daznCta(context){ return streamCta('_dazn', context); }
// 配信サービス（日本で当該大会を配信＝視聴導線）。アフィリンクがあれば成果リンク＋PR、無ければ公式リンク(nofollow)。
const STREAM = {
  dazn:  { name:'DAZN',   key:'daznUrl',  official:'https://www.dazn.com/ja-JP/' },
  unext: { name:'U-NEXT', key:'unextUrl', official:'https://video.unext.jp/' },
  wowow: { name:'WOWOW',  key:'wowowUrl', official:'https://www.wowow.co.jp/' },
};
// 大会コード → 日本での主要配信サービス。
const LEAGUE_SERVICE = { pl:'unext', laliga:'unext', eredivisie:'unext', cl:'wowow', el:'wowow', conference:'wowow', sa:'dazn', bl:'dazn', ligue1:'dazn', j1:'dazn', j2:'dazn', j3:'dazn', belgium:'dazn', nations:'dazn', acl:'dazn', jpn:'dazn', carabao:'dazn' };
// 大会コード → 大会固有の補足FAQ（仕組み・方式など安定した事実のみ。ハブFAQ＝可視ブロック＋FAQPage構造化データに合流）。
// 「ネーションズリーグとは」「リーグA B C」等の情報系クエリ・AI引用の受け皿を厚くする（最大流入ページ対策）。
const LEAGUE_FAQ = {
  nations: [
    { q:'UEFAネーションズリーグとは？仕組みを教えて', a:'UEFAネーションズリーグは、欧州各国代表が実力の近いチーム同士で戦えるようUEFAが創設した公式の国際大会です。参加国はランクに応じてリーグA・B・C・Dに分かれ、各リーグ内のグループでホーム・アンド・アウェーの総当たりを行います。中身の薄い親善試合に代わる真剣勝負の場として、2018-19シーズンに始まりました。' },
    { q:'ネーションズリーグに昇格・降格はある？リーグA/B/C/Dの違いは？', a:'あります。リーグA（最上位）からD（最下位）まで実力別に分かれ、各大会の成績に応じて上位リーグへの昇格・下位リーグへの降格が行われます。最上位リーグAの各グループ首位国は決勝ラウンド（準々決勝〜準決勝・決勝）に進み、大会の優勝国を決めます。' },
  ],
  cl: [
    { q:'チャンピオンズリーグの新方式「リーグフェーズ」とは？', a:'2024-25シーズンから、UEFAチャンピオンズリーグは従来のグループステージを廃止し、36クラブによる「リーグフェーズ」に変わりました。各クラブは異なる8クラブと対戦し（ホーム4・アウェー4）、全体で1つの順位表を争います。上位8クラブが決勝トーナメント（ベスト16）へ直接進出、9〜24位はプレーオフに回り、25位以下は敗退となります。' },
    { q:'チャンピオンズリーグは何チームで、いつ行われる？', a:'2024-25シーズン以降は36クラブが参加し、例年9月に開幕して翌年5〜6月の決勝まで行われます。リーグフェーズ（第1〜8節）のあと、決勝トーナメントを勝ち上がったクラブが優勝を争います。' },
  ],
  el: [
    { q:'ヨーロッパリーグの新方式とは？チャンピオンズリーグとの違いは？', a:'UEFAヨーロッパリーグも2024-25シーズンから36クラブの「リーグフェーズ」制に変わりました。チャンピオンズリーグに次ぐ欧州2番手のクラブ大会で、リーグフェーズ上位8クラブがベスト16へ直接進出、9〜24位はプレーオフに回ります。優勝クラブは翌季のチャンピオンズリーグ出場権を得られます。' },
  ],
  conference: [
    { q:'UEFAカンファレンスリーグとは？ヨーロッパリーグとの違いは？', a:'UEFAカンファレンスリーグは、チャンピオンズリーグ・ヨーロッパリーグに次ぐ欧州3番目のクラブ大会で、2021-22シーズンに新設されました。2024-25シーズンからはCL・ELと同じく36クラブの「リーグフェーズ」制となり、1つの順位表で上位を争います。上位8クラブがベスト16へ直接進出し、9〜24位はプレーオフに回ります。優勝クラブには翌季のヨーロッパリーグ出場権が与えられます。' },
  ],
  acl: [
    { q:'AFCチャンピオンズリーグ（エリート）とは？', a:'AFCチャンピオンズリーグエリート（ACLE）は、アジアサッカー連盟（AFC）が主催するアジア最高峰のクラブ大会です。2024-25シーズンに名称と方式が刷新され、アジアを東地区・西地区に分けてリーグステージを戦い、上位クラブが決勝トーナメントに進みます。Jリーグ勢も出場します。' },
  ],
  carabao: [
    { q:'カラバオカップ（EFLカップ）とは？', a:'カラバオカップは、正式名称をEFLカップというイングランドのカップ戦です（スポンサー名からカラバオカップと呼ばれます）。プレミアリーグとEFL所属クラブが参加する一発勝負のノックアウト方式で、勝ち上がったクラブが優勝を争います。' },
  ],
  j1: [
    { q:'J1リーグは何クラブ・何試合ですか？', a:'J1リーグ（明治安田J1リーグ）は20クラブで構成され、ホーム・アンド・アウェーの総当たりで各クラブ全38節（38試合）を戦います。勝点制（勝利3・引き分け1）で順位を争い、成績上位のクラブや天皇杯優勝クラブには翌季のAFCチャンピオンズリーグ（ACL）エリートの出場権が与えられます。' },
    { q:'Jリーグが「秋春制」になったのはいつから？', a:'2026-27シーズン（2026年8月開幕・2027年6月閉幕予定）から、Jリーグは欧州の主要リーグと同じ「秋春制」に移行しました。移行期にあたる2026年前半には、特別大会「明治安田J1百年構想リーグ」が開催されました。' },
    { q:'J1・J2・J3の違いは？', a:'JリーグはJ1（1部）・J2（2部）・J3（3部）の3部制で、成績に応じた昇格・降格で各カテゴリーがつながっています。J1が国内最高峰のカテゴリーです。仕組みの詳細はJリーグ完全ガイドで解説しています。' },
  ],
  j2: [
    { q:'J2リーグとは？J1との違いは？', a:'J2リーグ（明治安田J2リーグ）は、JリーグのJ1に次ぐ2部カテゴリーです。1部のJ1、3部のJ3との間で成績に応じた昇格・降格があり、シーズンを通して昇格・残留を争います。' },
    { q:'J2からJ1へ昇格するには？', a:'J2の上位クラブがJ1へ昇格します。上位の一部は自動昇格し、続く順位のクラブは昇格プレーオフで最後の枠を争うのが基本的な仕組みです（対象順位やプレーオフ方式はシーズンの大会規定により変わることがあります）。' },
  ],
  jpn: [
    { q:'日本代表が出場する主な大会は？', a:'日本代表（サッカー男子日本代表）は、FIFAワールドカップとそのアジア予選、AFCアジアカップ、キリンカップ、国際親善試合（代表ウィーク）などに出場します。なお、欧州各国代表が争うUEFAネーションズリーグには、UEFA加盟国の大会のため日本代表は出場しません。' },
    { q:'日本代表戦のハイライトはどこで見られますか？', a:'国際親善試合やキリンカップなどは、大会・主催者によって放送・配信が異なります。当サイトでは公式・権利元が公開している日本代表戦のハイライトのみを、スコアを隠したネタバレ防止表示でまとめ、試合ページから公式映像へ移動できます。' },
  ],
};
// リーグコード → 詳説ガイドの slug（ハブページから「完全ガイド」へ内部リンク）。GUIDES に対応エントリがあること。
const LEAGUE_GUIDE = {
  nations:{ slug:'uefa-nations-league-guide', tag:'リーグABCD・昇降格・決勝ラウンド' },
  cl:     { slug:'uefa-champions-league-guide', tag:'新方式リーグフェーズ・決勝トーナメント・歴代王者' },
  el:     { slug:'uefa-europa-league-guide', tag:'新方式リーグフェーズ・決勝トーナメント・CLとの違い' },
  conference:{ slug:'uefa-conference-league-guide', tag:'リーグフェーズ・ELとの関係・新設の狙い' },
};
// リーグコード → 関連する解説記事（複数）。ハブ（流入面）から関連記事へ内部リンクし、話題クラスタの網羅性・回遊・順位を強化する。
// slug は data/articles.json / インラインGUIDES に実在する必要がある（存在チェックは描画側で行う）。
const LEAGUE_RELATED_GUIDES = {
  nations: [
    { slug:'nations-league-past-winners', label:'ネーションズリーグ 歴代優勝国' },
    { slug:'world-cup-qualifying-europe', label:'ワールドカップ欧州予選の仕組み（NL連動）' },
    { slug:'fifa-international-match-calendar', label:'代表ウィーク（国際マッチデー）とは' },
  ],
  cl: [
    { slug:'champions-league-finals-history', label:'チャンピオンズリーグ 歴代決勝・優勝クラブ一覧' },
    { slug:'champions-league-past-winners', label:'チャンピオンズリーグ 歴代優勝クラブ' },
    { slug:'uefa-conference-league-guide', label:'UEFAカンファレンスリーグとは（欧州3番手の大会）' },
  ],
  el: [
    { slug:'europa-league-finals-history', label:'ヨーロッパリーグ 歴代決勝・優勝クラブ一覧' },
    { slug:'uefa-conference-league-guide', label:'UEFAカンファレンスリーグとは（欧州3番手の大会）' },
  ],
  conference: [
    { slug:'uefa-europa-league-guide', label:'UEFAヨーロッパリーグ完全ガイド' },
    { slug:'uefa-champions-league-guide', label:'UEFAチャンピオンズリーグ完全ガイド' },
  ],
  jpn: [
    { slug:'japan-world-cup-history', label:'日本代表 ワールドカップの歴史' },
    { slug:'asian-cup-explained', label:'AFCアジアカップとは（日本最多4回優勝）' },
    { slug:'fifa-ranking-explained', label:'FIFAランキングとは' },
  ],
  pl: [
    { slug:'premier-league-big-six', label:'プレミアリーグの「ビッグ6」とは' },
    { slug:'famous-derbies-world', label:'世界の有名なダービー' },
  ],
  laliga: [
    { slug:'famous-derbies-world', label:'世界の有名なダービー（エル・クラシコ）' },
  ],
  sa: [
    { slug:'famous-derbies-world', label:'世界の有名なダービー（ミラノダービー）' },
  ],
  carabao: [
    { slug:'premier-league-guide', label:'プレミアリーグ完全ガイド' },
    { slug:'premier-league-big-six', label:'プレミアリーグの「ビッグ6」とは' },
  ],
  j1: [
    { slug:'j-league-guide', label:'Jリーグ完全ガイド（J1・J2・J3の仕組み・秋春制）' },
    { slug:'afc-champions-league-guide', label:'AFCチャンピオンズリーグとは（Jクラブが挑むアジア王者決定戦）' },
  ],
  j2: [
    { slug:'j-league-guide', label:'Jリーグ完全ガイド（昇格・降格・昇格プレーオフ）' },
  ],
  bl: [
    { slug:'bundesliga-guide', label:'ブンデスリーガ完全ガイド（昇降格・入れ替え戦・50+1ルール）' },
  ],
};
// ハブ上部の編集リード（検索意図に直接応える導入文＝薄いdek一行を補強し、滞在・網羅感・順位を底上げ）。code→HTML。
const HUB_INTRO = {
  carabao: `<div class="post-body">
    <p><strong>カラバオカップ</strong>（<strong>カラバオ杯</strong>）は、正式名称を<strong>EFLカップ</strong>というイングランドのリーグカップです。プレミアリーグとEFL（チャンピオンシップ〜リーグ2）の計92クラブが参加し、<strong>一発勝負のノックアウト方式</strong>で優勝を争います。決勝はウェンブリー・スタジアムで行われ、優勝クラブには翌シーズンの欧州カップ戦の出場権が与えられます。</p>
    <p>下の「最新のハイライト」から各試合の公式ハイライトへ進めます。結果・スコアは既定で隠しているため、録画観戦前でも安心してご覧いただけます。</p>
  </div>`,
  nations: `<div class="post-body">
    <p><strong>UEFAネーションズリーグ</strong>は、欧州各国代表が<strong>実力の近い相手と公式戦でガチンコ勝負</strong>できるようUEFAが創設した国際大会です。中身の薄くなりがちな親善試合に代わる真剣勝負として、強豪国同士の好カードを2年に一度のサイクルで楽しめます。このページでは、公式・権利元がYouTube等で公開する<strong>ハイライトをネタバレ防止</strong>（スコアは既定で非表示）でまとめています。</p>
    <p>参加国は実力別に<strong>リーグA・B・C・D</strong>の4階層へ分けられ、各グループで昇格・降格を争います。下の「リーグ・グループ別で見る」から各グループの試合ハイライトへ、「歴代優勝国」から大会の歩みへたどれます。仕組みの詳細は<a href="../guide/uefa-nations-league-guide.html">UEFAネーションズリーグ完全ガイド</a>、歴代王者は<a href="../guide/nations-league-past-winners.html">歴代優勝国・決勝成績一覧</a>で解説しています。日本国内のライブ・見逃し配信はDAZNが中心です。</p>
  </div>`,
  j1: `<div class="post-body">
    <p><strong>J1リーグ</strong>（明治安田J1リーグ）は、日本サッカーの最高峰カテゴリーです。20クラブがホーム・アンド・アウェーの総当たりで各クラブ全38節を戦い、<strong>2026-27シーズンからは欧州と同じ「秋春制」</strong>（8月開幕・翌年6月閉幕）に移行しました。このページでは、公式・権利元がYouTube等で公開する<strong>ハイライトをネタバレ防止</strong>（スコアは既定で非表示）でまとめています。</p>
    <p>日本国内のライブ・見逃し配信は<strong>DAZN</strong>が中心です。Jリーグの仕組みは<a href="../guide/j-league-guide.html">Jリーグ完全ガイド</a>、Jクラブが挑むアジアの大会は<a href="../league/afc-champions-league.html">AFCチャンピオンズリーグ</a>でも扱っています。</p>
  </div>`,
  jpn: `<div class="post-body">
    <p><strong>日本代表</strong>（サッカー男子日本代表）は、FIFAワールドカップやAFCアジアカップ、キリンカップ、国際親善試合（代表ウィーク）などで世界と戦う日本のナショナルチームです。このページでは、公式・権利元が公開する日本代表戦の<strong>ハイライトをネタバレ防止</strong>（スコアは既定で非表示）でまとめています。</p>
    <p>欧州各国代表が争う<a href="../league/nations-league.html">UEFAネーションズリーグ</a>には、UEFA加盟国の大会のため日本代表は出場しません。日本代表の歩みは<a href="../guide/japan-world-cup-history.html">日本代表 ワールドカップの歴史</a>で振り返れます。</p>
  </div>`,
};
// ハブtitleの末尾に足す大会固有の語（「ハイライト動画」系クエリに加え、大会特有の検索語との一致度を上げる）。
const HUB_TITLE_TAIL = { nations:'・リーグA〜D', carabao:'・カラバオ杯' };
// ハブの meta description を大会固有の検索語で上書き（「カラバオ杯」等の実クエリが11〜20位＝あと一歩のため）。未指定は共通文。
const HUB_DESC = {
  carabao: 'カラバオカップ（カラバオ杯・EFLカップ）の公式ハイライト動画・試合日程・結果を掲載。プレミア勢も参戦するイングランドのリーグカップを、公式映像のみ・ネタバレ防止表示でチェックできます。',
};
// クラブページ等で使う「日本語リーグ名 → コード」。LEAGUE_HUBS はこの関数より後で定義されるため遅延生成。
let _label2code = null;
function labelToCode(label){ if(!_label2code){ try { _label2code = Object.fromEntries(LEAGUE_HUBS.map(h=>[h.clubLabel, h.code])); } catch { _label2code = {}; } } return _label2code[label]; }
function streamCta(codeOrService, context){
  const svcId = codeOrService==='_dazn' ? 'dazn' : (LEAGUE_SERVICE[codeOrService] || 'dazn');
  const s = STREAM[svcId];
  const aff = (AFFILIATE[s.key]||'').trim();
  const url = aff || s.official;
  const rel = aff ? 'sponsored nofollow noopener' : 'nofollow noopener';
  const pr = aff ? '<span class="dc-pr">PR</span>' : '';
  // GA4クリック計測：提携リンク導入前から「どの大会・サービスのCTAが押されているか」を可視化し、収益化の判断材料にする。
  // 自己完結のonclick（gtag未読込でも握りつぶす）＝どのページ種別のCTAでも確実に発火する。
  const ctx = String(codeOrService||'').replace(/[^a-z0-9_]/gi,'') || 'other';
  const track = `onclick="try{if(window.gtag)gtag('event','stream_cta_click',{service:'${svcId}',competition:'${ctx}',affiliate:${aff?'true':'false'}});}catch(e){}"`;
  return `<aside class="dazn-cta">${pr}<div class="dc-txt"><b>フル・見逃し配信を観るなら</b><span>${esc(context||`ハイライトの先は、${s.name}で全試合フル＆見逃し配信。`)}</span></div><a class="dc-btn" href="${url}" target="_blank" rel="${rel}" data-svc="${svcId}" data-ctx="${esc(ctx)}" ${track}>▶ ${s.name}で観る</a></aside>`;
}

// ---------- 構造化データ（JSON-LD）ヘルパ ----------
const ORG = {"@type":"Organization","name":"Football Highlights Compass","url":DOMAIN+"/","logo":DOMAIN+"/apple-touch-icon.png"};
// 配列なら @graph でまとめる
const ld = x => Array.isArray(x) ? {"@context":"https://schema.org","@graph":x} : x;
// パンくず（表示用 crumb() と同じ並びから生成）。items:[{name,url?}]
// 全 ListItem に item(URL) を必須付与（Google: 末尾以外は必須／無いと「itemがありません」エラー）。url未指定はトップにフォールバック。
function crumbLd(items){ return {"@type":"BreadcrumbList","itemListElement":items.map((it,i)=>({"@type":"ListItem","position":i+1,"name":it.name,"item":it.url||DOMAIN+'/'}))}; }
// 試合一覧の ItemList
function itemListLd(ms){ return {"@type":"ItemList","itemListElement":ms.slice(0,30).map((mm,i)=>({"@type":"ListItem","position":i+1,"name":mm.ttl,"item":`${DOMAIN}/match/${mm.id}.html`}))}; }
// FAQ 構造化データ（GEO/リッチリザルト用）。items=[{q,a}]。回答はプレーンテキスト。
function faqLd(items){ return {"@type":"FAQPage","mainEntity":items.filter(x=>x&&x.q&&x.a).map(x=>({"@type":"Question","name":x.q,"acceptedAnswer":{"@type":"Answer","text":x.a}}))}; }
// 可視FAQブロック（本文にも出す＝AIが抽出しやすく、Googleのリッチリザルト要件＝可視も満たす）
function faqBlock(items){ const v=items.filter(x=>x&&x.q&&x.a); if(!v.length) return ''; return `<h2 class="lined">よくある質問</h2><div class="faq">${v.map(x=>`<details class="faq-q"><summary>${esc(x.q)}</summary><div class="faq-a">${esc(x.a)}</div></details>`).join('')}</div>`; }
// FAQの装飾（共有article.cssを増やさずページ内インラインで。ハブ以外＝クラブ等で使用）
const FAQ_STYLE = `<style>.faq{margin:10px 0}.faq-q{border-bottom:1px solid var(--line);padding:9px 2px}.faq-q summary{cursor:pointer;font-weight:700;font-size:14px}.faq-a{color:var(--muted);font-size:13.5px;margin-top:6px;line-height:1.75}</style>`;

const CANON = ['久保建英','鈴木彩艶','南野拓実','堂安律','守田英正','佐野海舟','伊藤洋輝','菅原由勢','藤田譲瑠チマ','川﨑颯太','長田澪','鎌田大地','上田綺世','伊東純也'];
const LG = { wc:'FIFAワールドカップ26', jl:'Jリーグ2026', laliga:'ラ・リーガ', seriea:'セリエA', ligue1:'リーグアン', bundes:'ブンデスリーガ', portugal:'ポルトガルリーグ', other:'' };
// 欧州リーグのハブページ定義（clubLabel は entities.mjs の CLUBS[].league 表記に一致させる）
const LEAGUE_HUBS = [
  { name:'プレミアリーグ', slug:'premier-league', code:'pl', clubLabel:'プレミアリーグ', country:'イングランド', blurb:'イングランド1部リーグ。世界最高峰の人気と競争力を誇り、多くの日本人選手も在籍します。' },
  { name:'ラ・リーガ', slug:'laliga', code:'laliga', clubLabel:'ラ・リーガ', country:'スペイン', blurb:'スペイン1部リーグ。世界屈指の技術レベルで知られ、日本人選手も活躍しています。' },
  { name:'セリエA', slug:'serie-a', code:'sa', clubLabel:'セリエA', country:'イタリア', blurb:'イタリア1部リーグ。堅守と戦術の伝統で知られます。' },
  { name:'ブンデスリーガ', slug:'bundesliga', code:'bl', clubLabel:'ブンデスリーガ', country:'ドイツ', blurb:'ドイツ1部リーグ。多くの日本人選手が在籍してきたリーグです。' },
  { name:'リーグアン', slug:'ligue-1', code:'ligue1', clubLabel:'リーグアン', country:'フランス', blurb:'フランス1部リーグ。' },
  { name:'プリメイラ・リーガ', slug:'primeira-liga', code:'primeira', clubLabel:'プリメイラ・リーガ', country:'ポルトガル', blurb:'ポルトガル1部リーグ。' },
  { name:'UEFAチャンピオンズリーグ', slug:'champions-league', code:'cl', clubLabel:'チャンピオンズリーグ', country:'ヨーロッパ', blurb:'ヨーロッパ最高峰のクラブ大会。2024-25シーズンから36チームのリーグフェーズ（第1〜8節）＋決勝トーナメント方式で行われます。' },
  { name:'エールディヴィジ', slug:'eredivisie', code:'eredivisie', clubLabel:'エールディヴィジ', country:'オランダ', blurb:'オランダ1部リーグ。育成と攻撃的なスタイルで知られ、多くの日本人選手が在籍しています。' },
  { name:'J1リーグ', slug:'j1-league', code:'j1', clubLabel:'J1リーグ', country:'日本', blurb:'明治安田J1リーグ（日本1部）。DAZN公式ハイライトを掲載します。' },
  { name:'J2リーグ', slug:'j2-league', code:'j2', clubLabel:'J2リーグ', country:'日本', blurb:'明治安田J2リーグ（日本2部）。DAZN公式ハイライトを掲載します。' },
  { name:'J3リーグ', slug:'j3-league', code:'j3', clubLabel:'J3リーグ', country:'日本', blurb:'明治安田J3リーグ（日本3部）。DAZN公式ハイライトを掲載します。' },
  { name:'ベルギー・プロリーグ', slug:'belgian-pro-league', code:'belgium', clubLabel:'ベルギー・プロリーグ', country:'ベルギー', blurb:'ベルギー・プロリーグ（ジュピラー・プロリーグ）。伊東純也ら日本人選手が多数在籍。DAZN公式ハイライトを掲載します。' },
  { name:'UEFAネーションズリーグ', slug:'nations-league', code:'nations', clubLabel:'UEFAネーションズリーグ', country:'ヨーロッパ', blurb:'UEFAネーションズリーグ（欧州各国代表）。DAZN公式ハイライトを掲載します。' },
  { name:'UEFAヨーロッパリーグ', slug:'europa-league', code:'el', clubLabel:'UEFAヨーロッパリーグ', country:'ヨーロッパ', blurb:'UEFAヨーロッパリーグ（欧州2番手のクラブ大会）。久保建英ら日本人選手も出場。WOWOW公式ハイライトを掲載します。' },
  { name:'UEFAカンファレンスリーグ', slug:'conference-league', code:'conference', clubLabel:'UEFAカンファレンスリーグ', country:'ヨーロッパ', blurb:'UEFAカンファレンスリーグ（欧州3番手のクラブ大会）。WOWOW公式ハイライトを掲載します。' },
  { name:'AFCチャンピオンズリーグ', slug:'afc-champions-league', code:'acl', clubLabel:'AFCチャンピオンズリーグ', country:'アジア', blurb:'AFCチャンピオンズリーグ（アジア王者決定戦）。Jリーグ勢が出場。DAZN公式ハイライトを掲載します。' },
  { name:'日本代表', slug:'japan-national-team', code:'jpn', clubLabel:'日本代表', country:'日本', blurb:'日本代表（キリンカップ・国際親善試合）。DAZN公式ハイライトを掲載します。' },
  { name:'EFLカップ（カラバオ）', slug:'carabao-cup', code:'carabao', clubLabel:'EFLカップ（カラバオ）', country:'イングランド', blurb:'EFLカップ（カラバオカップ）。イングランドのカップ戦。DAZN公式ハイライトを掲載します。' },
];
// リーグJSONに「結果確定済み（スコア入り）」の試合があるコード集合。順位表を出せる＝ハブを建てる根拠にする。
// （byTeamの旧試合が無いPLも、league-pl-*.json に結果があればハブを生成できるようにする）
const LEAGUE_HAS_DATA = new Set();
// スコア付き完了試合、または公式ハイライト(videoId)がある＝ハブを建てる根拠。J1等の動画ファースト（スコア非公開）にも対応。
try { for(const f of readdirSync('data').filter(n=>/^league-[a-z0-9]+-\d{4}\.json$/.test(n))){ const j=JSON.parse(readFileSync(`data/${f}`,'utf8')); if(j.code && (j.matches||[]).some(m=> (m.finished && /^\d+\s*-\s*\d+$/.test(m.score||'')) || m.videoId )) LEAGUE_HAS_DATA.add(j.code); } } catch(e){}
const esc = s => (s||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const escA = s => (s||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;');

// 国旗（COUNTRIES から name→iso）
const ISO = {}; for (const [n,c] of Object.entries(COUNTRIES)) ISO[n]=c.iso;
function flagImg(name){ const c=ISO[name]; return c?`<img class="flag" src="https://flagcdn.com/w40/${c}.png" srcset="https://flagcdn.com/w80/${c}.png 2x" alt="" loading="lazy">`:''; }

// 決勝トーナメント：勝者判定（result 'H-A'、同点は pk で決着。未消化は null）
function koWin(m){ if(!m) return null; const r=String(m.result||'').match(/^(\d+)-(\d+)$/); if(!r) return null; const h=+r[1],a=+r[2]; if(h!==a) return h>a?m.home:m.away; const p=String(m.pk||'').match(/^(\d+)-(\d+)$/); if(!p) return null; return (+p[1])>(+p[2])?m.home:m.away; }

// トーナメント表（ブラケット）。組み合わせは wc-knockout.json の勝者を辿って確定できる範囲だけ結線し、
// 未消化は「未定」プレースホルダ。勝ち上がり＝ネタバレのため R16 以降は既定で伏せる（spoiler-cover）。
function koBracket(seedMap){
  seedMap = seedMap || {};
  const R32=WCKO.r32||[], R16=WCKO.r16||[], QF=WCKO.qf||[], SF=WCKO.sf||[], FIN=WCKO.final||[], THIRD=WCKO.third||[];
  const w32=R32.map(koWin);
  // 各R16の供給元R32を勝者一致で特定 → R32列を「供給ペア順」に並べ替え（結線が交差しない）
  const usedF=new Set();
  const feedOf=(teams)=>teams.map(t=>{ const i=R32.findIndex((m,ix)=>!usedF.has(ix)&&w32[ix]===t); if(i>=0)usedF.add(i); return i; });
  const order=[];
  R16.forEach(m=>feedOf([m.home,m.away]).forEach(i=>{ if(i>=0)order.push(i); }));
  R32.forEach((_,i)=>{ if(!order.includes(i)) order.push(i); });   // 供給先未定のR32は末尾へ
  const at=(arr,i)=> (i<arr.length ? arr[i] : undefined);
  const teamLink=(name)=> name ? (PAGE_OF[name]?`<a href="../${PAGE_OF[name]}">${flagImg(name)}${esc(name)}</a>`:`${flagImg(name)}${esc(name)}`) : `<span class="br-tbd">未定</span>`;
  const scOf=(m)=>(m&&/^\d+-\d+$/.test(String(m.result||'')))?String(m.result):'';
  const goalsOf=(m)=>{ const sc=scOf(m); if(!sc) return [null,null]; return sc.split('-'); };
  // ハイライトへの導線はブラケット下の「対戦カード」一覧に集約（表内に▶は置かず名前の可読性を優先）
  // 1チーム行：シード（組・順位）＋国旗＋名前＋得点（PKは括弧）。得点/勝敗強調は spoiler-cover（既定は伏せる）
  const trow=(m,side,covered)=>{ const name=m?m[side]:null; const w=m?koWin(m):null;
    const win=!!(w&&name&&w===name), lose=!!(w&&name&&w!==name);
    const g=goalsOf(m)[side==='home'?0:1];
    const pkm=String(m&&m.pk||'').match(/^(\d+)-(\d+)$/);
    const pk=pkm?`<span class="br-pk2">(${side==='home'?pkm[1]:pkm[2]})</span>`:'';
    const seedTxt=(name&&seedMap[name])?esc(seedMap[name]):'';
    const nm=covered?`<span class="br-ph">？</span><span class="br-real spoiler-cover">${teamLink(name)}</span>`:teamLink(name);
    const seed=seedTxt?`<span class="br-seed spoiler-cover">${seedTxt}</span>`:'';
    return `<span class="br-team${win?' br-win':''}${lose?' br-lose':''}"><span class="br-info"><span class="br-nm">${nm}</span>${seed}</span>${g!=null?`<span class="br-g spoiler-cover">${esc(g)}${pk}</span>`:''}</span>`; };
  const cell=(m,covered)=>{ const clk=(m&&m.videoId)?` br-clk" data-hl="${esc(m.videoId)}" title="クリックで下のハイライトへ`:'';
    return `<div class="br-cell"><div class="br-match${covered?' br-adv':''}${clk}"><div class="br-rows">${trow(m,'home',covered)}${trow(m,'away',covered)}</div></div></div>`; };
  const col=(title,cells)=>`<div class="br-round"><h4 class="br-h">${title}</h4><div class="br-body">${cells.join('')}</div></div>`;
  // 左右対称・中央収束型。左半分＝R16の前半4枠(＋その供給R32 8試合)、右半分＝後半4枠。
  const L = col('ラウンド32', order.slice(0,8).map(i=>cell(R32[i],false)))
          + col('ベスト16', [0,1,2,3].map(i=>cell(at(R16,i),true)))
          + col('準々決勝', [0,1].map(i=>cell(at(QF,i),true)))
          + col('準決勝', [0].map(i=>cell(at(SF,i),true)));
  const R = col('準決勝', [1].map(i=>cell(at(SF,i),true)))
          + col('準々決勝', [2,3].map(i=>cell(at(QF,i),true)))
          + col('ベスト16', [4,5,6,7].map(i=>cell(at(R16,i),true)))
          + col('ラウンド32', order.slice(8,16).map(i=>cell(R32[i],false)));
  const center = `<div class="br-center">
      <div class="br-trophy" aria-hidden="true">🏆</div>
      <div class="br-h br-h-final">決勝</div>
      ${cell(at(FIN,0),true)}
      <div class="br-third"><div class="br-h">3位決定戦</div>${cell(at(THIRD,0),true)}</div>
    </div>`;
  return `<div class="bracket-wrap"><div class="bracket2">
    <div class="br-side br-left">${L}</div>
    ${center}
    <div class="br-side br-right">${R}</div>
  </div></div>`;
}

function leagueOf(t){
  if(/グループ|ワールドカップ/.test(t)) return 'wc';
  if(/Jリーグ|オールスター/.test(t)) return 'jl';
  if(/ラ・リーガ/.test(t)) return 'laliga';
  if(/セリエA/.test(t)) return 'seriea';
  if(/リーグアン/.test(t)) return 'ligue1';
  if(/ブンデスリーガ|DFBポカール/.test(t)) return 'bundes';
  if(/ポルトガル/.test(t)) return 'portugal';
  return 'other';
}

// ---------- index.html から動的データ抽出 ----------
function slice(start, end){ const a=html.indexOf(start); if(a<0) return ''; const b=html.indexOf(end, a+start.length); return html.slice(a+start.length, b<0?undefined:b); }

// JL_PLAYERS
let JL_PLAYERS = {};
{ const block = slice('/*JL_PLAYERS_START*/','/*JL_PLAYERS_END*/'); const a=block.indexOf('{'), b=block.lastIndexOf('}'); if(a>=0&&b>a){ try{ JL_PLAYERS = JSON.parse(block.slice(a,b+1)); }catch(e){ console.warn('JL_PLAYERS parse fail', e.message); } } }

// SPOILER_ALT
const SPOILER_ALT = {};
{ const block = slice('var SPOILER_ALT = {','};'); const re=/'([A-Za-z0-9_-]{6,})'\s*:\s*\{\s*clean:\s*'([^']+)'\s*,\s*spoiler:\s*'([^']+)'\s*\}/g; let m; while((m=re.exec(block))) SPOILER_ALT[m[1]]={clean:m[2],spoiler:m[3]}; }

// EXTRA arrays
const parseObjs = s => (s.match(/\{[^{}]*\}/g)||[]).map(o=>({ ttl:(o.match(/ttl:"([^"]*)"/)||[])[1]||'', meta:(o.match(/meta:"([^"]*)"/)||[])[1]||'', jp:(o.match(/jp:"([^"]*)"/)||[])[1]||'', id:(o.match(/id:"([^"]*)"/)||[])[1]||'' }));
function extra(name){ return parseObjs(slice('const '+name+' = [', '\n];')); }
// 自動検知ぶん（inject-wc.mjs → EXTRA_WC_AUTO／watch-knockout.mjs → EXTRA_WC_KO_AUTO）も合流
function extraAutoVar(name){ const m = html.match(new RegExp(name+'\\s*=\\s*(\\[[\\s\\S]*?\\]);')); return m ? parseObjs(m[1]) : []; }
const EXTRA_WC = [...extra('EXTRA_WC'), ...extraAutoVar('EXTRA_WC_AUTO'), ...extraAutoVar('EXTRA_WC_KO_AUTO')], EXTRA_JL = extra('EXTRA_JL'), EXTRA_CLUB = extra('EXTRA_CLUB');

// mkMatch / emb 移植（EXTRA の body 再構築用）
function escJ(s){return (s||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;');}
function mkBody(m){
  const jp = m.jp ? '<b>日本人選手：</b>'+m.jp+'。' : '';
  const lu = (JL_PLAYERS[m.id] && JL_PLAYERS[m.id].length) ? '<div class="lineup"><b>出場選手：</b>'+JL_PLAYERS[m.id].join('・')+'<span class="src2">／データ：Jリーグ公式</span></div>' : '';
  // 埋め込み再生が禁止（DAZN等のライセンス動画はシンジケーション不可＝YouTube上では再生できるが外部iframeでは不可）の場合、
  // JS(iframe API)がonErrorを検知して .embedwrap.failed にし、ネタバレなしの「YouTubeで見る」カードへ自動で差し替える。
  // JS/APIが効かない環境でも詰まないよう、常時表示の小さなフォールバックリンク(.ytalt)も併置する。サムネは出さない（ネタバレ防止）。
  const emb = (id,cls,txt,geo)=> '<div class="source"><div class="source-head"><span class="tag '+cls+'">'+txt+'</span><span class="name">DAZN Japan（YouTube）</span><span class="geo">'+geo+'</span></div><div class="embedwrap"><iframe id="ytf_'+id+'" src="https://www.youtube-nocookie.com/embed/'+id+'?enablejsapi=1" loading="lazy" title="'+escJ(m.ttl)+'" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe><a class="ytfb" href="https://www.youtube.com/watch?v='+id+'" target="_blank" rel="noopener"><span class="ytfb-ic">▶</span><span class="ytfb-tx">この試合をYouTubeで見る<small>DAZN Japan 公式・日本で再生できます</small></span></a></div><a class="ytalt" href="https://www.youtube.com/watch?v='+id+'" target="_blank" rel="noopener">うまく再生できないときは ▶ YouTubeで見る（日本で再生可）</a></div>';
  const sp = SPOILER_ALT[m.id]; let sources, note='';
  if (sp){
    note = '<div class="dualnote">🟢 ネタバレ控えめ版 と ⚠️ ネタバレあり版、両方あります。お好みでどうぞ。</div>';
    sources = emb(sp.clean,'clean','🟢 ネタバレ控えめ（RECAP・タイトルに結果なし）','日本から視聴可') + emb(sp.spoiler,'spoiler','⚠️ ネタバレあり（ハイライト・結果が映る）','日本から視聴可');
  } else { sources = emb(m.id,'embed','▶ 埋め込みOK（DAZN Japan）','日本から視聴可'); }
  return '<div class="body"><ul class="facts"><li><b>ソース：</b>DAZN Japan 公式YouTube。'+jp+'<b>スコア：</b>公式映像でご確認ください（ネタバレ防止）。</li></ul>'+ note + '<div class="sources">'+sources+'</div>'+lu+'</div>';
}

// 静的 details.match（EXTRA定義より前のHTMLのみ）
function staticMatches(){
  const region = html.slice(0, html.indexOf('const EXTRA_WC'));
  const re = /<details class="match">([\s\S]*?)<\/details>/g; const out=[]; let m;
  while((m=re.exec(region))){
    const blk = m[1];
    const ttl = ((blk.match(/<div class="ttl">([\s\S]*?)<\/div>/)||[])[1]||'').replace(/<[^>]+>/g,'').trim();
    const meta = ((blk.match(/<div class="meta">([\s\S]*?)<\/div>/)||[])[1]||'').replace(/<[^>]+>/g,'').trim();
    const bi = blk.indexOf('<div class="body">');
    let body=''; if(bi>=0){ const inner = blk.slice(bi+'<div class="body">'.length); const last = inner.lastIndexOf('</div>'); body = inner.slice(0, last); }
    out.push({ ttl, meta, body: '<div class="body">'+body+'</div>' });
  }
  return out;
}

// すべての試合レコードへ正規化
function norm(m){
  const body = m.body || mkBody(m);
  const id = (body.match(/embed\/([A-Za-z0-9_-]{6,})/)||[])[1] || m.id || '';
  const league = leagueOf(m.ttl+' '+m.meta+' '+body.replace(/<[^>]+>/g,' '));
  // チーム・選手解析
  let mt=m.ttl, prefix=null;
  if (mt.includes('─')){ const p=mt.split('─'); prefix=p[0].trim(); mt=p.slice(1).join('─').trim(); }
  const teams = mt.split(/\s*vs\s*/i).map(s=>s.trim()).filter(Boolean);
  const factsBlock = (body.match(/<ul class="facts">([\s\S]*?)<\/ul>/)||[])[1]||'';
  const factsText = factsBlock.replace(/<[^>]+>/g,' ');
  const players = CANON.filter(p => m.ttl.includes(p) || factsText.includes(p));
  let jpNote=''; const fm = factsText.match(/日本人選手：([^。<]*)/); if (fm) jpNote=fm[1].trim();
  let topic=''; const tm = m.meta.match(/[・/]\s*([^・/]*(?:弾|ゴール|アシスト|勝|敗|ドロー|無失点|セーブ|MOM|優勝|首位|ダービー|決定|突破|快勝|大勝|初[^・/]*)[^・/]*)\s*$/); if (tm) topic=tm[1].trim();
  const dual = /class="dualnote"/.test(body);
  const lineup = /class="lineup"/.test(body);
  // スコア：data/scores.json 優先、次に決勝T（wc-knockout.json）から自動導出（カードのチーム表示順に合わせて向き補正）
  let score = SCORES[id] || '';
  if(!score && id && KO_BY_VID.has(id)){
    const ko = KO_BY_VID.get(id); const r = String(ko.result).match(/^(\d+)-(\d+)$/);
    if(r){ if(teams.length===2 && teams[0]===ko.away && teams[1]===ko.home) score = r[2]+'-'+r[1]; else score = r[1]+'-'+r[2]; }
  }
  if(!score){ const sm = body.match(/<div class="score">([\s\S]*?)<\/div>/); if(sm){ const ns = (sm[1].match(/<span class="n">([^<]*)<\/span>/g)||[]).map(x=>x.replace(/<[^>]+>/g,'').trim()); if(ns.length>=2) score = ns[0]+'-'+ns[1]; } }
  // W杯の試合動画は wc-results.json から自動補完（scores.json 未登録でも必ず出す）。カードのチーム表示順に合わせて向き補正
  if(!score && id){
    let s = SCHED_BY_VID.get(id);
    if(!s && league==='wc' && teams.length===2){ const k=[...teams].sort().join('|'); s = SCHED_BY_TEAMS.get(k); }
    if(s && s.matchId && WCRESULTS[s.matchId]){
      const r = String(WCRESULTS[s.matchId]).match(/^(\d+)-(\d+)$/);
      if(r){ const h=s.home&&s.home.ja, a=s.away&&s.away.ja;
        if(teams[0]===a && teams[1]===h) score = r[2]+'-'+r[1];            // タイトルがアウェイ先
        else { if(teams[0]!==h) console.warn('WCスコア向き不明・H-A既定:', id, m.ttl); score = r[1]+'-'+r[2]; }
      }
    }
  }
  return { id, ttl:m.ttl, mt, prefix, meta:m.meta, league, teams, players, jpNote, topic, dual, lineup, body, score };
}

const all = [...staticMatches().map(norm), ...EXTRA_WC.map(norm), ...EXTRA_JL.map(norm), ...EXTRA_CLUB.map(norm)];
// id 重複排除（先勝ち）
const seenId=new Set(); const data=[];
for(const m of all){ const key=m.id||m.ttl; if(seenId.has(key))continue; seenId.add(key); data.push(m); }

// 関連（チーム別・選手別）
const byTeam={}, byPlayer={};
data.forEach(m=>{ m.teams.forEach(t=>{ (byTeam[t]=byTeam[t]||[]).push(m); }); m.players.forEach(p=>{ (byPlayer[p]=byPlayer[p]||[]).push(m); }); });

// 欧州リーグハブ：所属クラブ（CLUBS）の試合を集約。試合があるリーグだけ採用（薄いページ回避）
function leagueMatches(clubLabel){
  const clubsIn = Object.entries(CLUBS).filter(([,i])=>i.league===clubLabel).map(([n])=>n);
  const seen=new Set(), ms=[];
  clubsIn.forEach(c=> (byTeam[c]||[]).forEach(m=>{ if(m.id&&!seen.has(m.id)){ seen.add(m.id); ms.push(m); } }));
  return { clubsIn, ms };
}
const LEAGUE_LIST = LEAGUE_HUBS.filter(h=> leagueMatches(h.clubLabel).ms.length>0 || LEAGUE_HAS_DATA.has(h.code));
function leagueNavHtml(prefix){ return LEAGUE_LIST.length ? `<nav class="nav-guides nav-eu" aria-label="欧州リーグ"><div class="ng-h">🇪🇺 欧州リーグ</div>${LEAGUE_LIST.map(h=>`<a href="${prefix}league/${h.slug}.html">${esc(h.name)}</a>`).join('')}</nav>` : ''; }
function relatedMatches(m){
  const seen=new Set([m.id]); const rel=[];
  const add=(x,why)=>{ if(x&&x.id&&!seen.has(x.id)){ seen.add(x.id); rel.push({m:x,why}); } };
  // ① 同じ日本人選手 ② 同じ国・クラブ（最も関連が強い）
  m.players.forEach(p=> (byPlayer[p]||[]).forEach(x=>add(x,p)));
  m.teams.forEach(t=> (byTeam[t]||[]).forEach(x=>add(x,t)));
  // ③ W杯は同じグループの試合で補完
  if(m.league==='wc'){ const g=(schedFor(m)||{}).group; if(g){ data.forEach(x=>{ if(x.league==='wc' && (schedFor(x)||{}).group===g) add(x,`グループ${g}`); }); } }
  // ④ それでも少なければ同じ大会・リーグの試合で補完
  const lgName = LG[m.league]||'同じ大会';
  if(rel.length<12) data.forEach(x=>{ if(x.league===m.league) add(x,lgName); });
  return rel.slice(0,12);
}
function entityMatches(name){ return (byTeam[name]||[]).filter(m=>m.id); }
// 個別ページの有無（試合ページ→ハブページの内部リンク用に先に確定）
const PAGE_OF = {};
for(const [n,info] of Object.entries(COUNTRIES)) if(entityMatches(n).length) PAGE_OF[n]=`country/${info.slug}.html`;
for(const [n] of Object.entries(CLUBS)) PAGE_OF[n]=`club/${CLUBS[n].slug}.html`;

// 選手プロフィール（data/players.json）。顔写真なしで成立する一枚絵。クラブ名→所属選手の逆引きも作る。
let PLAYERS = [];
try { PLAYERS = (JSON.parse(readFileSync('data/players.json','utf8')).players)||[]; } catch(e){ PLAYERS = []; }
// 日本人選手の判定（iso未設定＝従来の日本人選手。iso!=='jp'＝海外の主要選手）。
// 「日本人選手」と明示する面（リーグハブの注目選手・選手ニュースまとめ・海外組の最新ハイライト等）は
// この判定で日本人のみに限定し、海外スターを日本人と誤表記しないようにする。
const isJP = p => ((p && p.iso) || 'jp') === 'jp';
const PLAYERS_BY_CLUB = {};
for(const p of PLAYERS){ if(p.club) (PLAYERS_BY_CLUB[p.club]=PLAYERS_BY_CLUB[p.club]||[]).push(p); }
// 選手名→プロフィール（試合ページ等から選手プロフィールへ内部リンクするための逆引き）
const PLAYER_BY_NAME = {};
for(const p of PLAYERS){ PLAYER_BY_NAME[p.name] = p; }

// ========================= 共通パーツ =========================
const HEAD = (o)=>`<!DOCTYPE html>
<html lang="ja"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
${CANON_REDIRECT}<title>${esc(o.title)}</title>
<meta name="description" content="${escA(o.desc)}">
<meta name="robots" content="${o.robots||'index,follow,max-image-preview:large'}"><meta name="theme-color" content="#0c1657">
<link rel="canonical" href="${o.url}">
${GA?GA+'\n':''}<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-7948789271209448" crossorigin="anonymous"></script>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="preconnect" href="https://i.ytimg.com"><link rel="dns-prefetch" href="https://i.ytimg.com">
<link rel="preconnect" href="https://flagcdn.com"><link rel="dns-prefetch" href="https://flagcdn.com">
<link rel="dns-prefetch" href="https://r2.thesportsdb.com">
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;700;900&display=swap" rel="stylesheet">
<link rel="icon" type="image/svg+xml" href="../favicon.svg"><link rel="apple-touch-icon" href="../apple-touch-icon.png">
<meta property="og:type" content="${o.ogtype||'article'}"><meta property="og:site_name" content="Football Highlights Compass"><meta property="og:locale" content="ja_JP">
<meta property="og:title" content="${escA(o.ogtitle||o.title)}"><meta property="og:description" content="${escA(o.desc)}">
<meta property="og:url" content="${o.url}"><meta property="og:image" content="${o.ogimg}"><meta property="og:image:alt" content="${escA(o.ogtitle||o.title)}">${o.ogimg.includes('ytimg')?'<meta property="og:image:width" content="480"><meta property="og:image:height" content="360">':o.ogimg.endsWith('/og.png')?'<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">':''}
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escA(o.ogtitle||o.title)}"><meta name="twitter:image" content="${o.ogimg}"><meta name="twitter:image:alt" content="${escA(o.ogtitle||o.title)}"><meta name="twitter:description" content="${escA(o.desc)}">
${o.published?`<meta property="article:published_time" content="${o.published}">`:''}${o.modified?`<meta property="article:modified_time" content="${o.modified}">`:''}
${o.jsonld?`<script type="application/ld+json">${JSON.stringify(ld(o.jsonld))}</script>`:''}
<link rel="stylesheet" href="../article.css?v=${CSS_VER}">
<script>try{if(localStorage.getItem('fhc_spoiler')==='0')document.documentElement.className+=' spoiler-off';}catch(e){}</script>
</head><body>`;

const TOPBAR = `<nav class="topbar"><div class="tinner">
  <a class="brand" href="../"><img src="../favicon.svg" alt="" width="26" height="26"><span>Football Highlights Compass</span></a>
  <a class="tback" href="../">← トップ</a>
</div></nav>`;

// クリック時の演出（Loading…→Go!）。a.mcard クリックを横取りして同じ演出で遷移
const BOOM = `<div class="boom" id="boom" aria-hidden="true"><div class="boom-bg"></div><div class="boom-center"><div class="boom-load">Loading…</div><div class="boom-stamp"><b>Go!</b></div><div class="boom-sub"></div></div></div>
<script>(function(){var rm=window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches;var b=document.getElementById('boom');if(!b)return;var s=b.querySelector('.boom-sub');function go(h,l){if(rm){location.href=h;return;}s.textContent=l||'';b.className='boom go phase-load';void b.offsetWidth;setTimeout(function(){b.classList.remove('phase-load');b.classList.add('phase-go');},420);setTimeout(function(){b.classList.add('leaving');},760);setTimeout(function(){location.href=h;},860);}document.addEventListener('click',function(e){var a=e.target.closest('a.mcard');if(!a)return;if(e.metaKey||e.ctrlKey||e.shiftKey||e.button===1)return;e.preventDefault();var t=a.querySelector('.mttl');go(a.getAttribute('href'),t?t.textContent.trim():'');});window.addEventListener('pageshow',function(){b.className='boom';});}())</script>`;

// モバイルでは details.m-collapse の open を外して既定で折りたたむ（PC・no-JSは展開のまま＝SEO/アクセシビリティ維持）
const COLLAPSE_JS = `<script>(function(){try{var w=window.innerWidth||document.documentElement.clientWidth||0;if(w&&w<=700){document.querySelectorAll('details.m-collapse[open]').forEach(function(d){d.removeAttribute('open');});}}catch(e){}})();</script>`;
// 埋め込み再生の失敗（DAZN等のシンジケーション不可）を YouTube IFrame API のonErrorで検知し、
// .embedwrap.failed を付けて「YouTubeで見る」カードへ差し替える。JS/API不達でも .ytalt が常時あるので詰まない。
const YTFB = `<script>(function(){var fr=[].slice.call(document.querySelectorAll('.embedwrap iframe[id^="ytf_"]'));if(!fr.length)return;function fail(f){var w=f.closest('.embedwrap');if(w)w.classList.add('failed');}window.onYouTubeIframeAPIReady=function(){fr.forEach(function(f){try{new YT.Player(f.id,{events:{onError:function(){fail(f);}}});}catch(e){}});};var s=document.createElement('script');s.src='https://www.youtube.com/iframe_api';(document.head||document.body).appendChild(s);})();</script>`;
// 連続再生（ビンジ）トグル：ONにすると動画が終わるたびに data-binge-next の次ページへ自動遷移し、到着後に自動再生。
const BINGE_TOGGLE = `<button id="bingeToggle" class="binge-toggle" type="button" aria-pressed="false">🔁 連続再生：OFF</button>`;
// 動画プレイヤー統合スクリプト（YTFBのフォールバック＋連続再生）。ハイライトを持つ試合ページで YTFB の代わりに使う。
const PLAYER_JS = `<script>(function(){
  var KEY='fhc_binge';
  function on(){try{return localStorage.getItem(KEY)==='1'}catch(e){return false}}
  function setOn(v){try{localStorage.setItem(KEY,v?'1':'0')}catch(e){}}
  var bar=document.querySelector('.spoilerbar');
  var nextHref=bar?(bar.getAttribute('data-binge-next')||''):'';
  var btn=document.getElementById('bingeToggle');
  var players=[];
  if(nextHref){ var fl=document.createElement('div'); fl.className='binge-flag'; fl.textContent='🔁 連続再生中 — 動画が終わると次の試合へ'; document.body.appendChild(fl); }
  function reveal(){document.documentElement.classList.add('spoiler-off');}
  function goNext(){ if(on()&&nextHref){ location.href=nextHref; } }
  function playAll(){ reveal(); players.forEach(function(p){ try{p.playVideo();}catch(e){} }); }
  function reflect(){ if(btn){ var o=on(); btn.setAttribute('aria-pressed',o?'true':'false'); btn.textContent=o?'🔁 連続再生：ON':'🔁 連続再生：OFF'; btn.classList.toggle('is-on',o);} document.body.classList.toggle('binge-on',on()); }
  if(btn){ btn.addEventListener('click',function(){ var o=!on(); setOn(o); reflect(); if(o) playAll(); }); }
  reflect();
  var frames=[].slice.call(document.querySelectorAll('.embedwrap iframe[id^="ytf_"]'));
  if(!frames.length) return;
  function fail(f){ var w=f.closest('.embedwrap'); if(w)w.classList.add('failed'); }
  window.onYouTubeIframeAPIReady=function(){
    frames.forEach(function(f){ try{
      var p=new YT.Player(f.id,{events:{
        onReady:function(e){ if(on()){ reveal(); try{e.target.playVideo();}catch(x){} } },
        onError:function(){ fail(f); if(on()) goNext(); },
        onStateChange:function(e){ if(e.data===0 && on()) goNext(); }
      }});
      players.push(p);
    }catch(e){} });
  };
  var s=document.createElement('script'); s.src='https://www.youtube.com/iframe_api'; (document.head||document.body).appendChild(s);
})();</script>`;
// 見どころドロワー（モバイル）：FABタップで body.read-open→右カラムがスライドイン。背景/✕/リンクタップで閉じる。
const READ_DRAWER_JS = `<script>(function(){var f=document.getElementById('readFab'),b=document.getElementById('readBackdrop');if(!f)return;function op(){document.body.classList.add('read-open');}function cl(){document.body.classList.remove('read-open');}f.addEventListener('click',op);if(b)b.addEventListener('click',cl);document.addEventListener('click',function(e){if(e.target.closest('.read-close'))cl();if(e.target.closest('.col-read a[href]'))cl();});}());</script>`;
// 右カラム(見どころ)をドロワー化：中身があればヘッダ(✕)付きaside＋FAB＋backdropを返す。空なら従来の空aside。
function readDrawer(content){
  if(!content) return { aside:'<aside class="col-right col-read"></aside>', fab:'' };
  return {
    aside:`<aside class="col-right col-read"><div class="read-drawer-head"><span>👀 見どころ</span><button class="read-close" type="button" aria-label="閉じる">✕</button></div>${content}</aside>`,
    fab:`<button class="read-fab" id="readFab" type="button">👀 見どころを見る</button><div class="read-backdrop" id="readBackdrop"></div>`
  };
}
// 長い一覧をモバイルで折りたためるセクション。title はプレーンテキスト見出し
function collapsible(title, content){ return `<details class="m-collapse" open><summary>${title}<span class="mc-ico"></span></summary>${content}</details>`; }

const FOOTER = (extra='')=>`<footer class="post-foot">
  ${extra}
  <p>掲載は公式・権利元が公開している映像のみ。無断転載・切り抜きは扱いません。動画は各権利元の公式プレイヤーで再生されます。</p>
  <p><a href="../">▶ トップで他の試合を探す（W杯・Jリーグ・日本人所属クラブ）</a></p>
  <p>ガイド：<a href="../guide/world-cup-2026-how-to-watch.html">W杯26を日本から観る方法</a> ／ <a href="../guide/kubo-takefusa-highlights.html">久保建英 ハイライトまとめ</a></p>
  <p><a href="../about.html">このサイトについて</a> ／ <a href="../privacy.html">プライバシーポリシー</a> ／ <a href="../contact.html">お問い合わせ</a></p>
  <p class="cc">© 2026 Football Highlights Compass — 公式映像の発見サイト</p>
</footer></article>${COLLAPSE_JS}${BOOM}</body></html>`;

// 試合ページ用：メニューボタン付きトップバー
const TOPBAR_NAV = `<nav class="topbar"><div class="tinner">
  <button class="menu-btn" id="menuBtn" aria-label="ナビを開く">☰</button>
  <a class="brand" href="../"><img src="../favicon.svg" alt="" width="26" height="26"><span>Football Highlights Compass</span></a>
  <a class="tback" href="../">← トップ</a>
</div></nav>`;

// 試合ページ用：左の横断ナビ（トップと同内容を ../ プレフィックスで）
function subSideNav(){
  const ls = [...new Set(SCHEDULE.filter(s=>s.stage==='group' && s.group).map(s=>s.group))].sort();
  const groups = ls.map(L=>`<a href="../group/${L.toLowerCase()}.html" title="グループ${L}のハイライト・順位">${L}</a>`).join('');
  return `<div class="side-head"><b>⚽ 横断ナビ</b><button class="menu-close" id="menuClose" aria-label="閉じる">×</button></div>
  <nav class="nav-guides" aria-label="最新ハイライト">
    <div class="ng-h">🆕 最新ハイライト</div>
    <a href="../latest/">最新ハイライト（全大会・新着順）</a>
    <a href="../country/latest.html">🏴 代表・ネーションズリーグの最新</a>
    <a href="../player/latest.html">🇯🇵 日本人選手の最新</a>
  </nav>
  <nav class="nav-guides" aria-label="ガイド">
    <div class="ng-h">📘 ガイド</div>
    <a href="../guide/world-cup-2026-how-to-watch.html">W杯26を日本から観る方法</a>
    <a href="../guide/kubo-takefusa-highlights.html">久保建英 ハイライトまとめ</a>
    <a href="../guide/suzuki-zion-highlights.html">鈴木彩艶 ハイライトまとめ</a>
    <a href="../guide/minamino-takumi-highlights.html">南野拓実 ハイライトまとめ</a>
    <a href="../guide/doan-ritsu-highlights.html">堂安律 ハイライトまとめ</a>
  </nav>
  <nav class="nav-guides nav-wc" aria-label="ワールドカップ26">
    <div class="ng-h">⚽ ワールドカップ26</div>
    <a class="wc-ko" href="../group/knockout.html">🏆 決勝トーナメント（進出国・日程）</a>
    <div class="wc-groups">${groups}</div>
  </nav>
  ${leagueNavHtml('../')}`;
}

// 試合ページ用：モバイルメニュー開閉＋ネタバレ防止ON/OFFトグル（localStorage連動・ページに即反映）
const NAVJS = `<div class="nav-backdrop" id="navBackdrop"></div>
<script>(function(){var mb=document.getElementById('menuBtn'),mc=document.getElementById('menuClose'),bd=document.getElementById('navBackdrop');function o(){document.body.classList.add('nav-open');}function c(){document.body.classList.remove('nav-open');}mb&&mb.addEventListener('click',o);mc&&mc.addEventListener('click',c);bd&&bd.addEventListener('click',c);function sOn(){try{return localStorage.getItem('fhc_spoiler')!=='0';}catch(e){return true;}}var ST=document.getElementById('spoilerToggle');function paint(){if(!ST)return;var on=sOn();ST.className='spoiler-toggle'+(on?' on':'');ST.setAttribute('aria-pressed',on?'true':'false');ST.textContent=on?'🟢 ネタバレ防止：ON':'⚪ ネタバレ防止：OFF';}if(ST){paint();ST.addEventListener('click',function(){try{localStorage.setItem('fhc_spoiler',sOn()?'0':'1');}catch(e){}document.documentElement.classList.toggle('spoiler-off',!sOn());paint();});}})();</script>`;

function crumb(items){ return `<nav class="crumb">${items.map((it,i)=> it.href?`<a href="${it.href}">${esc(it.label)}</a>`:`<span>${esc(it.label)}</span>`).join('<i>›</i>')}</nav>`; }

// 試合カード（関連・一覧用）
function matchCard(m, sub){
  const t = titleWithFlags(m);
  const thumb = m.id?`https://i.ytimg.com/vi/${m.id}/hqdefault.jpg`:'';
  const sc = m.score?`<span class="mscore">${esc(m.score)}</span>`:'';
  return `<a class="mcard" href="../match/${m.id}.html">
    <span class="mthumb">${thumb?`<img src="${thumb}" alt="" loading="lazy">`:''}<span class="mplay">▶</span>${sc}</span>
    <span class="mttl">${t}</span>${sub?`<span class="msub">${esc(sub)}</span>`:''}</a>`;
}
function titleWithFlags(m){
  if(m.league==='wc' && m.teams.length===2) return (flagImg(m.teams[0])||'')+' '+esc(m.teams[0])+' <em>vs</em> '+(flagImg(m.teams[1])||'')+' '+esc(m.teams[1]);
  if(m.prefix) return `<span class="mpre">${esc(m.prefix)}</span> `+esc(m.mt);
  return esc(m.ttl);
}

// ========================= article.css =========================
const CSS = `:root{
  --bg:#f3f5fb; --paper:#ffffff; --ink:#16203a; --ink2:#33405e; --muted:#5f6b86; --soft:#8a95b2;
  --line:#e4e9f5; --line2:#d3dcf0; --accent:#1b2a78; --accent2:#2746c9; --warn:#b9760a; --red:#e11d48;
  --pill:#eef2fd; --card2:#f4f7fe;
}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);
  font-family:"Helvetica Neue",Helvetica,Arial,"Noto Sans JP","Hiragino Kaku Gothic ProN","Yu Gothic UI",sans-serif;
  line-height:1.8;-webkit-font-smoothing:antialiased;font-feature-settings:"palt" 1}
a{color:var(--accent2)}
img{max-width:100%}
/* topbar */
.topbar{position:sticky;top:0;z-index:40;background:rgba(255,255,255,.86);backdrop-filter:saturate(1.4) blur(10px);border-bottom:1px solid var(--line)}
.tinner{max-width:1040px;margin:0 auto;display:flex;align-items:center;gap:12px;padding:9px 18px}
.brand{display:flex;align-items:center;gap:9px;text-decoration:none;color:var(--accent);font-weight:800;font-size:14px;letter-spacing:.01em;min-width:0}
.brand img{border-radius:6px;flex:0 0 auto}
.brand span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tback{margin-left:auto;font-size:13px;text-decoration:none;color:var(--muted);white-space:nowrap}
.tback:hover{color:var(--accent2)}
.topbar .menu-btn{display:none;background:none;border:1px solid var(--line2);color:var(--accent);width:34px;height:34px;border-radius:8px;font-size:17px;line-height:1;cursor:pointer;align-items:center;justify-content:center;flex:0 0 auto}
/* ===== 試合ページ等の3カラムシェル（左ナビ／本文／右サイド） ===== */
.appgrid{max-width:1240px;margin:14px auto 0;padding:0 18px;display:grid;grid-template-columns:230px minmax(0,1fr) 300px;grid-template-areas:"left main right";gap:22px;align-items:start}
/* 試合ページ：画面幅を目いっぱい使い、右カラムに見どころを置く（ハイライトを見ながら読める） */
.appgrid-match{max-width:1520px;grid-template-columns:200px minmax(0,1fr) 460px}
/* ネタバレON/OFFはトップバー(高さ45px)の下に固定してスクロール追従 */
.spoilerbar{position:sticky;top:45px;z-index:38;background:var(--bg);border-bottom:1px solid var(--line)}
.spoilerbar-in{max-width:1500px;margin:0 auto;padding:8px 18px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.spoilerbar .spoiler-toggle{width:auto;margin:0;padding:8px 16px;font-size:13px}
.sb-note{font-size:12px;color:var(--muted)}
/* 「この試合」タグ（動画の上） */
.match-tags{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:4px 0 14px}
.match-tags .mt-h{font-size:12px;color:var(--muted);font-weight:700;margin-right:2px}
.match-tags a{font-size:12.5px;font-weight:700;color:var(--accent);text-decoration:none;padding:5px 12px;border-radius:999px;border:1px solid var(--line);border-left:3px solid var(--accent2);background:var(--card2)}
.match-tags a:hover{border-color:var(--accent2)}
/* 右カラムの見どころ：上部に追従。内部スクロールは付けない（ページと一緒にスクロール） */
.appgrid-match .col-right{top:104px}
.col-read{padding:14px 16px}
.col-read .match-read{margin:0}
.col-read .match-read>h2.lined{margin-top:0}
.col-left{grid-area:left}.col-main{grid-area:main;min-width:0}.col-right{grid-area:right}
.col-left,.col-right{position:sticky;top:64px;align-self:start;background:var(--paper);border:1px solid var(--line);border-radius:14px;padding:14px;box-shadow:0 2px 10px rgba(20,30,90,.05)}
.col-left{max-height:calc(100vh - 78px);overflow:auto;overscroll-behavior:contain}
.col-main .post{max-width:none;margin:0;padding:6px 0 60px}
.side-head{display:flex;align-items:center;justify-content:space-between;margin:0 0 10px}
.side-head b{font-size:13px;letter-spacing:.03em;color:var(--ink)}
.side-head .menu-close{display:none;background:none;border:0;font-size:22px;line-height:1;color:var(--muted);cursor:pointer}
.col-right .side-h{font-size:11px;color:var(--muted);letter-spacing:.04em;margin:14px 2px 7px;font-weight:700}
.nav-guides{margin:0 0 14px;padding:0 0 12px;border-bottom:1px solid var(--line)}
.nav-guides:last-child{border-bottom:0;margin-bottom:0;padding-bottom:0}
.nav-guides .ng-h{font-size:11px;color:var(--muted);letter-spacing:.04em;margin:0 2px 7px}
.nav-guides a{display:block;font-size:12.5px;font-weight:700;color:var(--accent);text-decoration:none;padding:6px 9px;border-radius:8px;border:1px solid var(--line);border-left:3px solid var(--accent2);background:var(--card2);margin:5px 0;line-height:1.4}
.nav-guides a:hover{border-color:var(--accent2)}
.nav-wc .wc-ko{border-left-color:var(--red)}
.nav-wc .wc-groups{display:grid;grid-template-columns:repeat(6,1fr);gap:5px;margin:7px 2px 2px}
.nav-wc .wc-groups a{display:block;text-align:center;font-size:12.5px;font-weight:800;padding:7px 0;margin:0;border:1px solid var(--line);border-left:1px solid var(--line);border-radius:8px;background:var(--card2);color:var(--accent)}
.nav-wc .wc-groups a:hover{border-color:var(--accent2);color:var(--accent2)}
.spoiler-toggle{width:100%;margin:0 0 12px;padding:13px 12px;border-radius:11px;border:1px solid var(--line2);background:var(--card2);color:var(--ink);font-size:14px;font-weight:800;cursor:pointer;text-align:center;letter-spacing:.02em;line-height:1.4}
.spoiler-toggle.on{background:rgba(16,185,129,.13);border-color:rgba(16,185,129,.42);color:#047857}
.spoiler-toggle:hover{border-color:var(--accent2)}
/* 連続再生（ビンジ）トグル＋ONインジケータ */
.binge-toggle{width:auto;margin:0;padding:8px 16px;border-radius:11px;border:1px solid var(--line2);background:var(--card2);color:var(--ink);font-size:13px;font-weight:800;cursor:pointer;letter-spacing:.02em;line-height:1.4}
.binge-toggle:hover{border-color:var(--accent2)}
.binge-toggle.is-on{background:rgba(59,130,246,.14);border-color:rgba(59,130,246,.45);color:#1d4ed8}
body.binge-on .embedwrap{outline:3px solid rgba(59,130,246,.55);outline-offset:2px;border-radius:8px}
body.binge-on .video-veil{display:none!important}
.binge-flag{display:none}
body.binge-on .binge-flag{display:flex;align-items:center;gap:8px;position:fixed;left:50%;transform:translateX(-50%);bottom:16px;z-index:60;background:#1d4ed8;color:#fff;padding:9px 16px;border-radius:999px;font-size:13px;font-weight:800;box-shadow:0 6px 20px rgba(29,78,216,.4)}
@media (max-width:700px){ .binge-toggle{width:100%;font-size:16.5px;padding:15px 12px;font-weight:900;border-radius:12px} }
.nav-backdrop{display:none;position:fixed;inset:0;background:rgba(8,14,40,.5);z-index:55}
/* 見どころ＝モバイルは右スライドドロワー（タップで開閉）。デスクトップは従来どおり右カラム常時表示 */
.read-fab{display:none}
.read-backdrop{display:none;position:fixed;inset:0;background:rgba(8,14,40,.5);z-index:55}
.read-drawer-head{display:none}
@media(max-width:1080px){
  .appgrid-match .col-right{position:fixed;top:0;right:0;width:min(88%,360px);height:100%;max-height:none;overflow:auto;z-index:60;border-radius:0;transform:translateX(100%);transition:transform .22s;box-shadow:-8px 0 26px rgba(20,30,90,.2)}
  body.read-open .appgrid-match .col-right{transform:translateX(0)}
  body.read-open .read-backdrop{display:block}
  body.read-open{overflow:hidden}
  .appgrid-match .read-drawer-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:2px 0 12px;font-weight:900;font-size:16px}
  .read-close{border:1px solid var(--line2);background:var(--card2);border-radius:9px;width:36px;height:36px;font-size:16px;cursor:pointer;flex:none}
  /* 右上に固定＝スクロールしても常に追従（右端に貼り付くタブ形） */
  .read-fab{display:inline-flex;align-items:center;gap:6px;position:fixed;right:0;top:118px;z-index:52;background:#2746c9;color:#fff;border:0;border-radius:999px 0 0 999px;padding:11px 15px 11px 17px;font-size:14px;font-weight:900;box-shadow:-4px 6px 18px rgba(20,30,90,.32);cursor:pointer}
}
/* ネタバレ防止バー：モバイルは横幅いっぱい＋大きく目立たせる */
@media(max-width:700px){
  .spoilerbar-in{padding:8px 10px}
  .spoilerbar .sb-note{display:none}
  .spoilerbar .spoiler-toggle{width:100%;font-size:16.5px;padding:15px 12px;font-weight:900;border-radius:12px}
}
@media(max-width:1080px){
  .appgrid{grid-template-columns:1fr;grid-template-areas:"right" "main";gap:14px}
  .col-right{position:static;max-height:none;overflow:visible}
  .col-left{position:fixed;top:0;left:0;width:min(86%,330px);height:100%;max-height:none;z-index:60;border-radius:0;transform:translateX(-100%);transition:transform .22s;padding:16px 16px 40px}
  body.nav-open .col-left{transform:translateX(0)}
  body.nav-open .nav-backdrop{display:block}
  body.nav-open{overflow:hidden}
  .side-head .menu-close{display:flex}
  .topbar .menu-btn{display:flex}
}
/* article shell */
.post{max-width:860px;margin:0 auto;padding:18px 20px 70px}
/* 国・クラブの個別ページは横幅を活かす：上部を2カラム（左=本文+深掘り / 右=ファクト+関連）、試合一覧は全幅 */
.post.entity{max-width:1160px}
.ent-grid{display:grid;grid-template-columns:minmax(0,1fr) 326px;gap:32px;align-items:start;margin:2px 0 10px}
.ent-main{min-width:0}
.ent-side{position:sticky;top:14px}
.ent-side .factcard{margin:0 0 14px}
.ent-side h2{font-size:15px;font-weight:800;margin:16px 0 8px;border:none;padding:0;color:var(--ink)}
.ent-side .chips{margin:6px 0 0}
.side-guides{margin:14px 0 0}
.side-guides .guide-link{display:block;font-size:13px;font-weight:700;color:var(--accent);text-decoration:none;background:var(--paper);border:1px solid var(--line2);border-left:3px solid var(--accent2);border-radius:9px;padding:9px 12px;margin:6px 0;line-height:1.45}
.side-guides .guide-link:hover{background:var(--card2)}
@media(max-width:880px){.post.entity{max-width:860px}.ent-grid{grid-template-columns:1fr;gap:0}.ent-side{position:static;margin-top:8px}}
.crumb{font-size:12px;color:var(--soft);margin:6px 0 18px;display:flex;flex-wrap:wrap;align-items:center;gap:2px}
.crumb a{color:var(--muted);text-decoration:none}.crumb a:hover{color:var(--accent2)}
.crumb i{font-style:normal;margin:0 7px;color:var(--line2)}
.kicker{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:var(--accent2);margin:0 0 10px}
.kicker .flag{height:15px}
.headline{font-size:33px;line-height:1.28;font-weight:900;letter-spacing:.01em;margin:0 0 14px;color:var(--ink)}
.headline em{font-style:normal;color:var(--soft);font-weight:700;font-size:.7em;margin:0 4px;vertical-align:.05em}
.headline .flag{height:24px;border-radius:3px;vertical-align:-3px;box-shadow:0 0 0 .5px rgba(0,0,0,.12)}
.headline .mpre{display:inline-block;color:var(--accent2);font-size:.62em;font-weight:800;letter-spacing:.04em;margin-right:6px}
.dek{font-size:18px;line-height:1.75;color:var(--ink2);margin:0 0 18px;font-weight:500}
.byline{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;font-size:13px;color:var(--muted);padding:13px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line);margin:0 0 22px}
.byline .b{display:inline-flex;align-items:center;gap:5px}
.byline .lg{font-weight:800;color:var(--accent)}
/* body prose */
.post-body{font-size:16.5px;line-height:1.95}
.post-body p{margin:0 0 18px}
/* 試合の見どころ（注目ポイント集）：小見出し＋短い説明のカード列 */
.match-read{margin:22px 0 8px}
.read-lead{font-size:16px;line-height:1.9;color:var(--ink2);margin:0 0 14px}
.read-pts{display:flex;flex-direction:column;gap:12px}
.read-pt{display:flex;gap:12px;align-items:flex-start;background:var(--card2);border:1px solid var(--line2);border-left:3px solid var(--accent2);border-radius:10px;padding:12px 16px}
.read-ic{flex:0 0 auto;width:36px;height:36px;display:flex;align-items:center;justify-content:center;font-size:20px;line-height:1;background:var(--paper);border:1px solid var(--line2);border-radius:9px}
.read-tx{min-width:0;flex:1 1 auto}
.read-pt .read-h{font-size:15.5px;font-weight:800;color:var(--ink);margin:0 0 4px;line-height:1.45}
.read-pt p{font-size:14px;line-height:1.7;color:var(--ink2);margin:0}
.post-body h2{font-size:21px;font-weight:900;letter-spacing:.01em;margin:34px 0 12px;padding-top:6px}
.post-body h2.lined{border-top:2px solid var(--ink);padding-top:14px}
.warn-strip{display:flex;gap:10px;align-items:flex-start;background:#fff8ec;border:1px solid #f0dcb4;border-left:3px solid var(--warn);border-radius:10px;padding:11px 13px;font-size:13.5px;color:#7a5410;margin:0 0 22px}
/* ===== 試合本文の埋め込みコンポーネント（index と共通の見た目） ===== */
.score{font-size:26px;font-weight:900;margin:6px 0 4px;letter-spacing:.02em}
.score .n{color:var(--accent)}
ul.facts{margin:10px 0 18px;padding-left:20px;font-size:15.5px;line-height:1.9}
ul.facts li{margin:5px 0}
.sources{display:grid;gap:14px;margin:14px 0}
.source{border:1px solid var(--line2);border-radius:14px;background:var(--paper);overflow:hidden;box-shadow:0 2px 10px rgba(20,30,90,.05)}
.source:first-child{box-shadow:0 8px 26px rgba(20,30,90,.12)}
.source-head{display:flex;align-items:center;gap:9px;padding:11px 14px;font-size:13px;flex-wrap:wrap}
.source-head .name{font-weight:800}
.source-head .geo{color:var(--muted)}
.tag{font-size:11px;font-weight:800;padding:3px 9px;border-radius:999px;white-space:nowrap;border:1px solid transparent}
.tag.embed,.tag.clean{background:rgba(37,99,235,.13);color:var(--accent);border-color:rgba(37,99,235,.34)}
.tag.link{background:rgba(59,130,246,.12);color:#1d4ed8;border-color:rgba(59,130,246,.34)}
.tag.blocked,.tag.spoiler{background:rgba(244,183,64,.14);color:var(--warn);border-color:rgba(244,183,64,.4)}
.dualnote{font-size:13px;color:var(--accent);margin:4px 0 10px;font-weight:700}
.embedwrap{position:relative;width:100%;aspect-ratio:16/9;background:#000;border-top:1px solid var(--line)}
.embedwrap iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
/* 埋め込み再生不可時のフォールバック（.failedはJSが付与）。ネタバレ防止のためサムネは出さない */
.embedwrap .ytfb{display:none;position:absolute;inset:0;flex-direction:column;align-items:center;justify-content:center;gap:10px;text-align:center;background:#0b0b0b;color:#fff;text-decoration:none;padding:16px}
.embedwrap.failed iframe{display:none}
.embedwrap.failed .ytfb{display:flex}
.ytfb-ic{width:54px;height:54px;border-radius:50%;background:#f00;color:#fff;display:flex;align-items:center;justify-content:center;font-size:22px;padding-left:3px}
.ytfb-tx{font-weight:700;font-size:15px;line-height:1.5}
.ytfb-tx small{display:block;font-weight:400;font-size:12px;opacity:.8;margin-top:3px}
.ytalt{display:block;font-size:12px;color:var(--muted);text-decoration:none;padding:7px 10px;border-top:1px solid var(--line);background:var(--card)}
.ytalt:hover{color:var(--accent);text-decoration:underline}
a.golink{display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit;padding:14px;border-top:1px solid var(--line)}
a.golink:hover{background:var(--card2)}
a.golink .play{flex:0 0 auto;width:44px;height:44px;border-radius:50%;display:grid;place-items:center;background:var(--red);color:#fff;font-size:15px}
a.golink .play.fifa{background:#326efd}a.golink .play.dazn{background:#f8f400;color:#111}
a.golink .lbl{font-size:14px}a.golink .lbl small{display:block;color:var(--muted);font-size:12px}
a.golink .go{margin-left:auto;color:var(--accent2);font-size:12.5px;white-space:nowrap}
.src{color:var(--muted);font-size:12.5px;margin-top:14px}.src a{color:var(--muted)}
.lineup{margin-top:14px;padding:12px 14px;background:var(--card2);border:1px solid var(--line);border-radius:12px;font-size:13.5px;line-height:2;color:var(--ink)}
.lineup .src2{color:var(--muted);font-size:11px;margin-left:6px}
/* fact card */
.factcard{background:var(--card2);border:1px solid var(--line2);border-radius:14px;padding:6px 18px;margin:24px 0;overflow-x:auto;-webkit-overflow-scrolling:touch}
.factcard table{width:100%;border-collapse:collapse;font-size:14.5px}
.factcard th{text-align:left;color:var(--muted);font-weight:700;white-space:nowrap;vertical-align:top;padding:10px 14px 10px 0;width:1%}
.factcard td{padding:10px 0;vertical-align:top}
.factcard tr+tr th,.factcard tr+tr td{border-top:1px solid var(--line)}
/* related cards */
.mcards{display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:13px;margin:14px 0 6px}
/* モバイルで過剰スクロールを抑える折りたたみ（PCは常時オープン、スマホは既定で閉じる：JSが open を外す） */
.m-collapse{margin:18px 0 6px}
.m-collapse>summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:8px;font-size:1.18em;font-weight:800;color:var(--ink);padding-top:14px;border-top:2px solid var(--ink)}
.m-collapse>summary::-webkit-details-marker{display:none}
.m-collapse>summary .mc-ico{margin-left:auto;font-size:12px;font-weight:800;color:var(--accent2);border:1px solid var(--line2);border-radius:8px;padding:4px 10px;white-space:nowrap;display:none}
@media(max-width:700px){
  .m-collapse>summary .mc-ico{display:inline-block}
  .m-collapse:not([open])>summary .mc-ico::before{content:'タップで開く ▾'}
  .m-collapse[open]>summary .mc-ico::before{content:'閉じる ▴'}
}
/* 紋章つきクラブチップ（リーグハブを華やかに） */
.clubchips{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 6px}
.clubchip{display:inline-flex;align-items:center;gap:7px;font-size:13px;text-decoration:none;padding:6px 13px 6px 8px;border-radius:999px;border:1px solid var(--line2);background:var(--paper);color:var(--ink)}
.clubchip:hover{border-color:var(--accent);color:var(--accent)}
.clubchip img{width:20px;height:20px;object-fit:contain;border-radius:4px}
.mcard{display:flex;flex-direction:column;text-decoration:none;color:inherit;background:var(--paper);border:1px solid var(--line2);border-radius:13px;overflow:hidden;box-shadow:0 2px 9px rgba(20,30,90,.06);transition:transform .09s,box-shadow .15s}
.mcard:hover{transform:translateY(-2px);box-shadow:0 9px 22px rgba(20,30,90,.15)}
.mthumb{position:relative;aspect-ratio:16/9;background:#0b1430;display:block}
.mthumb img{width:100%;height:100%;object-fit:cover;display:block}
.mplay{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:38px;height:38px;border-radius:50%;background:rgba(225,29,72,.92);color:#fff;display:flex;align-items:center;justify-content:center;font-size:14px;box-shadow:0 3px 12px rgba(0,0,0,.34)}
.mscore{position:absolute;right:6px;top:6px;display:none;font-size:13px;font-weight:900;color:#fff;background:rgba(11,22,87,.92);padding:3px 9px;border-radius:8px;letter-spacing:.04em;box-shadow:0 2px 8px rgba(0,0,0,.3)}
html.spoiler-off .mscore{display:inline-block}
/* ネタバレ防止中（既定）は結果に触れる要素を隠す。OFF（html.spoiler-off）または「タップで結果表示」で開示 */
html:not(.spoiler-off) .spoiler-cover{display:none!important}
.reveal-spoiler{display:none;align-items:center;gap:8px;font-size:14px;font-weight:800;padding:11px 16px;border-radius:10px;border:1px solid var(--line2);background:var(--card2);color:var(--accent);cursor:pointer;margin:2px 0 22px}
html:not(.spoiler-off) .reveal-spoiler{display:inline-flex}
/* 動画ベール：ネタバレ防止ON（既定）のとき動画の代わりに出す「タップで表示」カード。OFFで消えて動画が出る */
.video-veil{display:none;width:100%;text-align:left;align-items:center;gap:12px;padding:18px 16px;border-radius:12px;border:1px dashed var(--line2);background:var(--card2);color:var(--ink);cursor:pointer;line-height:1.55}
html:not(.spoiler-off) .video-veil{display:flex}
.video-veil .vv-ic{font-size:22px;flex:none}
.video-veil .vv-tx{font-weight:800;font-size:14.5px}
.video-veil .vv-tx small{display:block;font-weight:400;font-size:12px;color:var(--muted);margin-top:3px}
.video-veil:hover{border-color:var(--accent2);background:var(--paper)}
.mttl{padding:10px 12px 4px;font-size:13px;font-weight:700;line-height:1.46}
.mttl .flag{height:13px;border-radius:2px;vertical-align:-2px}
.mttl em{font-style:normal;color:var(--soft);font-size:.85em;margin:0 2px}
.mttl .mpre{display:block;color:var(--accent2);font-size:11px;font-weight:800;margin-bottom:1px}
.msub{padding:0 12px 11px;font-size:11.5px;color:var(--muted)}
.chips{display:flex;flex-wrap:wrap;gap:7px;margin:10px 0 6px}
.chips a{font-size:13px;text-decoration:none;padding:6px 13px;border-radius:999px;border:1px solid var(--line2);background:var(--paper);color:var(--ink)}
.chips a:hover{border-color:var(--accent);color:var(--accent)}
.chips a .flag{height:12px;vertical-align:-1px;margin-right:4px}
/* entity hero */
.ehero{position:relative;border-radius:18px;overflow:hidden;margin:0 0 22px;color:#fff;background:linear-gradient(120deg,#0c1657,#1b2a78 58%,#26368f);box-shadow:0 10px 30px rgba(16,26,86,.24)}
.ehero .ei{display:flex;align-items:center;gap:18px;padding:26px 24px}
.ehero .crest{flex:0 0 auto;width:74px;height:74px;border-radius:16px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.28);display:flex;align-items:center;justify-content:center;font-size:34px;overflow:hidden}
.ehero .crest img{width:46px;height:auto;border-radius:5px;box-shadow:0 1px 6px rgba(0,0,0,.4)}
.score .reveal-score{font-size:14.5px;font-weight:800;padding:8px 16px;border-radius:10px;border:1px solid var(--line2);background:var(--card2);color:var(--accent);cursor:pointer}
/* 深掘りセクション */
.deep{margin:6px 0 4px}
.form-card{display:flex;align-items:center;gap:20px;background:var(--card2);border:1px solid var(--line2);border-radius:14px;padding:14px 20px;margin:12px 0 16px}
.formsvg{width:138px;height:auto;flex:0 0 auto}
.formsvg .ln{fill:none;stroke:var(--line2);stroke-width:1.5}
.formsvg .dot{fill:var(--accent2);stroke:#fff;stroke-width:2}
.form-meta .form-no{font-size:30px;font-weight:900;letter-spacing:.06em;color:var(--accent);line-height:1}
.form-meta .form-cap{font-size:12px;color:var(--soft);margin-top:4px}
.form-meta .form-era{font-size:13.5px;color:var(--muted);font-weight:700;margin-top:8px}
.deep-style{font-size:15.5px;line-height:1.95;margin:0 0 8px}
.deep-h{font-size:13.5px;font-weight:800;color:var(--muted);margin:18px 0 9px;letter-spacing:.03em}
.legend-chip{font-size:13px;padding:6px 14px;border-radius:999px;border:1px solid var(--line2);background:var(--paper);color:var(--ink);display:inline-block}
.jp-time{list-style:none;padding:0;margin:0;display:grid;gap:8px}
.jp-time li{background:var(--paper);border:1px solid var(--line);border-left:3px solid var(--accent2);border-radius:10px;padding:10px 14px;font-size:14.5px}
.jp-time li b{color:var(--ink);font-weight:800}
.jp-time li span{color:var(--muted);font-size:13px;margin-left:10px}
@media(max-width:560px){.form-card{gap:14px;padding:12px 14px}.formsvg{width:112px}.form-meta .form-no{font-size:25px}}
/* クリック時の演出（Loading…→Go!）個別ページ用 */
.boom{position:fixed;inset:0;z-index:9999;display:none;align-items:center;justify-content:center;pointer-events:none}
.boom.go{display:flex}
.boom-bg{position:absolute;inset:0;opacity:0;background:radial-gradient(125% 125% at 50% 38%, rgba(22,34,108,.88), rgba(7,11,34,.97));backdrop-filter:blur(7px) saturate(1.15);-webkit-backdrop-filter:blur(7px) saturate(1.15)}
.boom.go .boom-bg{animation:boomBgIn .2s ease-out forwards}
.boom.leaving .boom-bg{animation:boomBgOut .34s ease-in forwards}
.boom-center{position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;gap:18px;text-align:center}
.boom-load{display:none;font-size:clamp(20px,5.4vw,33px);font-weight:800;letter-spacing:.16em;color:#dbe2fb}
.boom.phase-load .boom-load{display:block;animation:boomBlink .2s ease-in-out 2}
.boom-stamp{display:none;width:clamp(132px,33vw,184px);height:clamp(132px,33vw,184px);border-radius:50%;border:6px solid #ff463b;color:#ff564c;align-items:center;justify-content:center;transform:rotate(-9deg);box-shadow:0 0 0 2px rgba(255,70,59,.22) inset,0 12px 44px rgba(0,0,0,.45);text-shadow:0 1px 0 rgba(0,0,0,.18)}
.boom-stamp b{font-size:clamp(42px,12vw,72px);font-weight:900;letter-spacing:.02em}
.boom.phase-go .boom-stamp{display:flex;animation:boomStamp .42s cubic-bezier(.2,1.4,.35,1) forwards}
.boom-sub{display:none;font-size:clamp(13px,3.2vw,18px);font-weight:700;color:#aeb9e6;letter-spacing:.05em}
.boom.go .boom-sub{display:block;animation:boomSubIn .5s ease-out forwards}
@keyframes boomBgIn{from{opacity:0}to{opacity:1}}
@keyframes boomBgOut{from{opacity:1}to{opacity:0}}
@keyframes boomBlink{0%,100%{opacity:.18}50%{opacity:1}}
@keyframes boomStamp{0%{transform:scale(2.5) rotate(-17deg);opacity:0;filter:blur(3px)}55%{transform:scale(.9) rotate(-9deg);opacity:1;filter:blur(0)}72%{transform:scale(1.05) rotate(-9deg)}100%{transform:scale(1) rotate(-9deg);opacity:1}}
@keyframes boomSubIn{0%{opacity:0;transform:translateY(6px)}60%{opacity:1}100%{opacity:1;transform:none}}
@media(prefers-reduced-motion:reduce){.boom.go *{animation:none!important}}
.ehero h1{font-size:30px;font-weight:900;letter-spacing:.01em;margin:0 0 4px;line-height:1.2}
.ehero .esub{color:#cdd6f6;font-size:13.5px;font-weight:600}
.post-foot{margin-top:40px;padding-top:20px;border-top:1px solid var(--line);color:var(--muted);font-size:13.5px}
.post-foot p{margin:7px 0}.post-foot a{color:var(--accent2);text-decoration:none}
.post-foot .cc{color:var(--soft);font-size:12.5px;margin-top:14px}
@media(max-width:560px){
  .headline{font-size:27px}.dek{font-size:16.5px}.post{padding:14px 16px 60px}
  .ehero h1{font-size:24px}.ehero .ei{padding:20px 18px;gap:14px}.ehero .crest{width:60px;height:60px}.ehero .crest img{width:48px}
}
/* ページ表示時のフェードイン（カルーセル等からの切替を滑らかに） */
@keyframes pageIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
.post{animation:pageIn .42s cubic-bezier(.2,.7,.2,1) both}
@media(prefers-reduced-motion:reduce){.post{animation:none}}
/* 広告枠（レスポンシブ） */
.ad{margin:28px auto 6px;max-width:728px;text-align:center;min-height:100px}
.ad .adlabel{display:block;font-size:10px;letter-spacing:.08em;color:var(--muted);margin-bottom:4px}
.ad ins{display:block}
/* DAZN訴求CTA */
.dazn-cta{position:relative;display:flex;align-items:center;gap:16px;flex-wrap:wrap;background:linear-gradient(120deg,#0b1430,#16225f);color:#fff;border-radius:14px;padding:16px 20px;margin:20px 0;box-shadow:0 6px 20px rgba(12,22,87,.22)}
.dazn-cta .dc-txt{flex:1 1 200px;min-width:0}
.dazn-cta .dc-txt b{display:block;font-size:15.5px;font-weight:800;margin-bottom:3px}
.dazn-cta .dc-txt span{font-size:13px;color:#c4cef2;line-height:1.6}
.dazn-cta .dc-btn{flex:0 0 auto;background:#f8f400;color:#0b1430;font-weight:900;font-size:14.5px;text-decoration:none;padding:12px 22px;border-radius:10px;white-space:nowrap;box-shadow:0 3px 12px rgba(0,0,0,.25)}
.dazn-cta .dc-btn:hover{filter:brightness(1.05)}
.dazn-cta .dc-pr{position:absolute;top:7px;right:10px;font-size:9.5px;font-weight:800;letter-spacing:.06em;color:#9fb0e8;border:1px solid rgba(159,176,232,.5);border-radius:4px;padding:1px 5px}
.ent-side .dazn-cta{margin:14px 0 0;padding:14px 16px}
.ent-side .dazn-cta .dc-btn{padding:10px 16px;font-size:13.5px}
/* グループページ：順位表＆日程 */
.standings{width:100%;border-collapse:collapse;font-size:13.5px}
.standings th{color:var(--muted);font-weight:700;text-align:center;padding:7px 4px;border-bottom:2px solid var(--line2);font-size:12px}
.standings td{text-align:center;padding:8px 4px;border-bottom:1px solid var(--line)}
.standings td.st-team{text-align:left;white-space:nowrap}
.standings td.st-team a{color:var(--ink);text-decoration:none;font-weight:700}
.standings .flag{height:13px;vertical-align:-2px;margin-right:5px;border-radius:2px}
.note-sm{font-size:12px;color:var(--muted);margin:8px 2px 0;line-height:1.7}
.standings td.tbd{color:var(--soft);font-style:italic;text-align:center}
.ko-qual td.st-team a{font-weight:700}
/* ===== トーナメント表（ブラケット・左右対称／中央収束） ===== */
/* 既定（モバイル安全）：通常幅で内部横スクロール。ページ自体は横に伸びない */
.bracket-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch;margin:14px 0 4px;padding:2px 2px 12px;--g:16px;--brline:#d7b13a;scroll-snap-type:x proximity;overscroll-behavior-x:contain}
/* デスクトップのみ：記事幅(860px)を飛び出して画面いっぱいに使う（フルブリード・左右対称マージンで溢れ防止） */
@media(min-width:1000px){.bracket-wrap{width:100vw;margin-left:calc(50% - 50vw);margin-right:calc(50% - 50vw);padding:2px 24px 14px}}
.bracket2{display:flex;align-items:stretch;width:100%;max-width:1560px;min-width:1040px;margin:0 auto}
.br-round{scroll-snap-align:start}
/* モバイルのスクロール誘導（PCでは非表示） */
.br-hint{display:none}
@media(max-width:760px){.br-hint{display:block;font-size:12px;color:var(--accent2);background:rgba(39,70,201,.06);border-radius:7px;text-align:center;margin:2px 2px 8px;padding:5px 8px;font-weight:800}
  .bracket2{min-width:988px}.br-round{flex-basis:116px;min-width:116px}.br-team{font-size:11.5px}.br-seed{font-size:8.5px}.br-cell{min-height:76px}
  /* モバイルは列幅が狭いので国名は省略記号で切らず最大2行で折り返す（セルはflexで等高＝ブラケットの整列は保たれる）。
     .bracket2 前置で基底 .br-nm{white-space:nowrap} より詳細度を上げる（後方定義の基底に負けないため） */
  .bracket2 .br-nm{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.2}}
.br-side{display:flex;align-items:stretch;flex:1 1 0;min-width:0}
.br-round{display:flex;flex-direction:column;flex:1 1 0;min-width:118px}
.br-left .br-round{padding-right:var(--g)}
.br-right .br-round{padding-left:var(--g)}
.br-h{flex:0 0 auto;font-size:10.5px;font-weight:800;letter-spacing:.04em;color:var(--muted);text-align:center;margin:0 0 8px;padding-bottom:5px;border-bottom:1px solid var(--line)}
.br-body{flex:1 1 auto;display:flex;flex-direction:column}
.br-cell{flex:1 1 0;display:flex;align-items:center;position:relative;min-height:80px;padding:5px 0}
.br-match{width:100%;background:var(--paper);border:1px solid var(--line2);border-radius:9px;padding:5px 8px;position:relative;z-index:1;display:flex;align-items:center;gap:6px;box-shadow:0 1px 2px rgba(20,30,60,.05)}
.br-rows{flex:1 1 auto;min-width:0}
.br-team{display:flex;align-items:center;font-size:12.5px;font-weight:700;color:var(--ink2);line-height:1.3;padding:2.5px 0}
.br-team+.br-team{border-top:1px solid var(--line)}
.br-info{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;justify-content:center}
.br-nm{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.br-nm .flag{height:12px;width:auto;border-radius:2px;margin-right:5px;vertical-align:-1px}
.br-team a{color:inherit;text-decoration:none}
.br-team a:hover{color:var(--accent2)}
.br-seed{font-size:9px;font-weight:700;color:var(--soft);line-height:1.15;margin-top:1px;letter-spacing:.02em}
.br-g{flex:0 0 auto;margin-left:8px;min-width:12px;text-align:right;font-weight:800;color:var(--ink2);font-variant-numeric:tabular-nums}
.br-g .br-pk2{font-size:.82em;color:var(--muted);margin-left:1px}
html.spoiler-off .br-team.br-win .br-nm{color:#0b1430;font-weight:900}
html.spoiler-off .br-team.br-win .br-g{color:#0b1430}
html.spoiler-off .br-team.br-lose .br-nm,html.spoiler-off .br-team.br-lose .br-g{color:var(--soft);font-weight:600}
.br-tbd{color:var(--soft);font-weight:600}
.br-ph{color:var(--soft);font-weight:800}
html.spoiler-off .br-ph{display:none}
.br-hl{flex:0 0 auto;background:var(--accent2);color:#fff;font-size:10px;font-weight:800;width:20px;height:20px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;text-decoration:none;box-shadow:0 1px 2px rgba(20,30,60,.2)}
.br-hl:hover{background:var(--accent)}
/* コネクタ（金色）。左半分は右へ、右半分は左へ結線 */
.br-left .br-round:not(:last-child) .br-cell::after{content:"";position:absolute;left:100%;top:50%;width:var(--g);height:2px;background:var(--brline)}
.br-left .br-round:not(:last-child) .br-cell:nth-child(odd)::before{content:"";position:absolute;left:calc(100% + var(--g));top:50%;width:2px;height:100%;background:var(--brline)}
.br-left .br-round:last-child .br-cell::after{content:"";position:absolute;left:100%;top:50%;width:var(--g);height:2px;background:var(--brline)}
.br-right .br-round:not(:first-child) .br-cell::after{content:"";position:absolute;right:100%;top:50%;width:var(--g);height:2px;background:var(--brline)}
.br-right .br-round:not(:first-child) .br-cell:nth-child(odd)::before{content:"";position:absolute;right:calc(100% + var(--g));top:50%;width:2px;height:100%;background:var(--brline)}
.br-right .br-round:first-child .br-cell::after{content:"";position:absolute;right:100%;top:50%;width:var(--g);height:2px;background:var(--brline)}
/* 中央（決勝＋トロフィー＋3位決定戦） */
.br-center{display:flex;flex-direction:column;justify-content:center;align-items:stretch;flex:0 0 138px;min-width:138px;padding:0 6px}
.br-trophy{text-align:center;font-size:30px;line-height:1;margin-bottom:4px}
.br-h-final{color:var(--accent);border-bottom-color:var(--accent2)}
.br-center>.br-cell{flex:0 0 auto}
.br-center .br-match{border-color:var(--accent2);box-shadow:0 2px 10px rgba(39,70,201,.14)}
.br-third{margin-top:24px}
.br-third .br-match{border-color:var(--line2);box-shadow:none}
/* クリックで下のハイライト一覧へジャンプ */
.br-clk{cursor:pointer}
.br-clk:hover{border-color:var(--accent2);box-shadow:0 2px 10px rgba(39,70,201,.18)}
.gx-row.gx-flash{animation:gxFlash 1.6s ease}
@keyframes gxFlash{0%,100%{box-shadow:0 0 0 0 rgba(39,70,201,0)}18%{box-shadow:0 0 0 3px rgba(39,70,201,.5);border-color:var(--accent2)}}
.br-legend{font-size:12px;color:var(--muted);margin:8px 2px 0;line-height:1.7}
.gx-list{display:flex;flex-direction:column;gap:8px;margin:12px 0}
.gx-row{display:grid;grid-template-columns:54px 1fr auto auto;align-items:center;gap:12px;background:var(--paper);border:1px solid var(--line2);border-radius:11px;padding:11px 14px}
.gx-row .gx-rd{font-size:11.5px;color:var(--muted);font-weight:700}
.gx-row .gx-tm{font-size:14.5px;font-weight:700;color:var(--ink);min-width:0}
.gx-row .gx-tm em{font-style:normal;color:var(--soft);font-size:.85em;margin:0 4px}
.gx-row .gx-tm .flag{height:14px;vertical-align:-2px;margin:0 3px;border-radius:2px}
.gx-row .gx-meta{font-size:12px;color:var(--muted);white-space:nowrap}
.gx-row .gx-link{font-size:13px;font-weight:800;color:#fff;background:var(--accent2);padding:7px 13px;border-radius:8px;text-decoration:none;white-space:nowrap}
.gx-row .gx-soon{font-size:12px;color:var(--soft);white-space:nowrap}
.gx-row .gx-score{font-weight:800;color:var(--ink);margin:0 4px;font-variant-numeric:tabular-nums}
html.spoiler-off .gx-row .gx-vs{display:none}
@media(max-width:620px){.gx-row{grid-template-columns:1fr auto;gap:4px 10px}.gx-row .gx-rd{grid-column:1/-1}.gx-row .gx-meta{grid-column:1;font-size:11.5px}}
/* ===== クラブ図鑑ページ サイドレール（順位表／フォーメーション／基本データ＋最新ハイライト） ===== */
:root{--rl-paper:#ffffff;--rl-line:#e4e9f5;--rl-line2:#d3dcf0;--rl-ink:#16203a;--rl-ink2:#33405e;--rl-muted:#5f6b86;--rl-soft:#8a95b2;--rl-card:#f4f7fe;--rl-pill:#eef2fd;--rl-accent:#1b2a78;--rl-accent2:#2746c9;--rl-bg:#eef2f8}
@media(prefers-color-scheme:dark){:root{--rl-paper:#101f2e;--rl-line:#1e3346;--rl-line2:#264056;--rl-ink:#e4eef6;--rl-ink2:#c3d3e0;--rl-muted:#8ea3b4;--rl-soft:#6f8496;--rl-card:#0c1a27;--rl-pill:#12283a;--rl-accent:#8fc4ee;--rl-accent2:#4d9fe0;--rl-bg:#0a1622}}
:root[data-theme="light"]{--rl-paper:#ffffff;--rl-line:#e4e9f5;--rl-line2:#d3dcf0;--rl-ink:#16203a;--rl-ink2:#33405e;--rl-muted:#5f6b86;--rl-soft:#8a95b2;--rl-card:#f4f7fe;--rl-pill:#eef2fd;--rl-accent:#1b2a78;--rl-accent2:#2746c9;--rl-bg:#eef2f8}
:root[data-theme="dark"]{--rl-paper:#101f2e;--rl-line:#1e3346;--rl-line2:#264056;--rl-ink:#e4eef6;--rl-ink2:#c3d3e0;--rl-muted:#8ea3b4;--rl-soft:#6f8496;--rl-card:#0c1a27;--rl-pill:#12283a;--rl-accent:#8fc4ee;--rl-accent2:#4d9fe0;--rl-bg:#0a1622}
.cl-shell{max-width:1440px;margin:14px auto 0;padding:0 18px;display:grid;grid-template-columns:260px minmax(0,1fr) 300px;gap:22px;align-items:start}
.cl-center{min-width:0}
.cl-rail{display:flex;flex-direction:column;gap:14px;position:sticky;top:60px;align-self:start}
.rail-card{background:var(--rl-paper);border:1px solid var(--rl-line);border-radius:14px;padding:14px;box-shadow:0 2px 10px rgba(20,30,90,.05)}
.rail-h{font-size:14px;font-weight:800;color:var(--rl-ink);margin:0 0 11px;letter-spacing:.01em}
.rail-table{width:100%;border-collapse:collapse;font-size:12.5px}
.rail-table th{font-weight:700;color:var(--rl-muted);text-align:right;padding:3px 5px;border-bottom:1px solid var(--rl-line)}
.rail-table thead th:nth-child(2){text-align:left}
.rail-table td{padding:6px 5px;text-align:right;color:var(--rl-ink2);border-bottom:1px solid var(--rl-line);font-variant-numeric:tabular-nums}
.rail-table tbody tr:last-child td{border-bottom:none}
.rail-table td.rt-pos{color:var(--rl-soft);font-weight:700}
.rail-table td.rt-club{text-align:left;font-weight:700;color:var(--rl-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:118px}
.rail-table td.rt-pts{font-weight:800;color:var(--rl-ink)}
.rail-table tr.rt-me td{background:var(--rl-pill)}
.rail-table tr.rt-me td.rt-pos,.rail-table tr.rt-me td.rt-club,.rail-table tr.rt-me td.rt-pts{color:var(--rl-accent2)}
.rail-more{display:inline-block;margin-top:9px;font-size:12px;font-weight:800;color:var(--rl-accent2);text-decoration:none}
.rail-more:hover{text-decoration:underline}
.rail-upd{font-size:11px;color:var(--rl-soft);margin-top:7px}
.rail-form{display:flex;align-items:center;gap:14px}
.rail-form .formsvg{flex:0 0 auto}
.rail-form-no{font-size:22px;font-weight:900;color:var(--rl-ink);letter-spacing:.05em}
.rail-form-cap{font-size:11px;color:var(--rl-muted);margin-top:3px;font-weight:700;letter-spacing:.02em}
.rail-facts{width:100%;border-collapse:collapse;font-size:12.5px}
.rail-facts th{text-align:left;color:var(--rl-muted);font-weight:700;padding:6px 10px 6px 0;vertical-align:top;white-space:nowrap}
.rail-facts td{text-align:left;color:var(--rl-ink2);padding:6px 0;line-height:1.6}
.rail-facts tr+tr th,.rail-facts tr+tr td{border-top:1px solid var(--rl-line)}
.rail-hl .hl-list{display:flex;flex-direction:column;gap:10px}
.hl-card{display:flex;gap:10px;text-decoration:none;color:inherit;border:1px solid var(--rl-line);border-radius:10px;overflow:hidden;background:var(--rl-card)}
.hl-card:hover{border-color:var(--rl-accent2)}
.hl-thumb{width:96px;height:54px;object-fit:cover;flex:0 0 auto;background:#000}
.hl-meta{padding:6px 9px 6px 2px;min-width:0;display:flex;flex-direction:column;justify-content:center}
.hl-date{font-size:11px;color:var(--rl-muted);font-weight:700;font-variant-numeric:tabular-nums}
.hl-opp{font-size:13px;font-weight:700;color:var(--rl-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
.hl-ha{font-size:10px;color:var(--rl-soft);border:1px solid var(--rl-line2);border-radius:4px;padding:0 4px;margin-left:3px;vertical-align:1px}
.rail-empty{font-size:12.5px;color:var(--rl-muted);margin:0}
.rail-tab{display:none}
.rail-ovl{display:none}
.rail-close{display:none}
@media(max-width:1099px){
  .cl-shell{display:block;max-width:900px;padding:0 16px}
  .cl-rail{position:fixed;top:0;bottom:0;width:min(86%,340px);z-index:70;overflow:auto;background:var(--rl-bg);padding:16px;box-shadow:0 0 34px rgba(8,14,40,.32);transition:transform .24s ease;gap:14px}
  .cl-rail-left{left:0;transform:translateX(-102%)}
  .cl-rail-right{right:0;transform:translateX(102%)}
  body.rail-left-open .cl-rail-left{transform:none}
  body.rail-right-open .cl-rail-right{transform:none}
  .rail-tab{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;position:fixed;top:50%;transform:translateY(-50%);z-index:60;width:34px;padding:13px 0;border:none;cursor:pointer;font-size:16px;line-height:1;color:#fff;background:var(--rl-accent2);box-shadow:0 2px 10px rgba(20,30,90,.25)}
  .rail-tab span{font-size:10.5px;font-weight:800;writing-mode:vertical-rl;letter-spacing:.14em}
  .rail-tab-left{left:0;border-radius:0 10px 10px 0}
  .rail-tab-right{right:0;border-radius:10px 0 0 10px}
  .rail-ovl{position:fixed;inset:0;background:rgba(8,14,40,.5);z-index:65;opacity:0;pointer-events:none;transition:opacity .24s}
  body.rail-left-open .rail-ovl,body.rail-right-open .rail-ovl{opacity:1;pointer-events:auto}
  .rail-close{display:flex;align-items:center;justify-content:center;margin:0 0 12px auto;width:36px;height:36px;border:1px solid var(--rl-line2);background:var(--rl-paper);border-radius:9px;font-size:19px;line-height:1;cursor:pointer;color:var(--rl-ink)}
}`;
// article.css のキャッシュバスター。CSS内容が変わると値が変わり、ブラウザが必ず新しいCSSを読む
const CSS_VER = createHash('md5').update(CSS).digest('hex').slice(0,8);

// 広告枠（slot は AdSense 管理画面で作成した広告ユニットIDに置換する）
const AD = `<div class="ad"><span class="adlabel">広告</span><ins class="adsbygoogle" style="display:block" data-ad-client="${AD_CLIENT}" data-ad-slot="${AD_SLOT}" data-ad-format="auto" data-full-width-responsive="true"></ins><script>(function(){var i=document.currentScript.previousElementSibling;if(i&&i.getAttribute('data-ad-slot')==='__AD_SLOT__'){var b=i.closest('.ad');if(b)b.style.display='none';}else{(adsbygoogle=window.adsbygoogle||[]).push({});}})();</script></div>`;

mkdirSync('site/match', { recursive:true });
mkdirSync('site/country', { recursive:true });
mkdirSync('site/club', { recursive:true });
mkdirSync('site/player', { recursive:true });
writeFileSync('site/article.css', CSS);

// ========================= 試合ページ =========================
const slugs=[]; const noindexSlugs=new Set();
// 指数化された試合ページから、その大会の「名場面」ページへ誘導する1行リンク（該当大会のみ／薄いnoindexページには出さない）。
const MOMENTS_PAGE = {
  cl:{href:'../guide/champions-league-finals-history.html', label:'UEFAチャンピオンズリーグの名場面・歴代決勝'},
  el:{href:'../guide/europa-league-finals-history.html', label:'UEFAヨーロッパリーグの名場面・歴代決勝'},
  nations:{href:'../league/nations-league.html', label:'ネーションズリーグの名場面'},
  wc:{href:'../guide/world-cup-winners-history.html', label:'ワールドカップの名場面・歴代優勝'},
  pl:{href:'../league/premier-league.html', label:'プレミアリーグの名場面'},
  laliga:{href:'../league/laliga.html', label:'ラ・リーガの名場面'},
  sa:{href:'../league/serie-a.html', label:'セリエAの名場面'},
  bl:{href:'../league/bundesliga.html', label:'ブンデスリーガの名場面'},
  ligue1:{href:'../league/ligue-1.html', label:'リーグアンの名場面'},
  j1:{href:'../league/j1-league.html', label:'Jリーグの名場面'},
};
// buildMatch は別系統の大会コード（LGマップ: bundes/seriea/jl…）を使うため、名場面マップのキー(bl/sa/j1)へ正規化する。
const MOMENTS_ALIAS = { bundes:'bl', seriea:'sa', jl:'j1' };
const momentsLink = code => { const mm = MOMENTS_PAGE[MOMENTS_ALIAS[code]||code]; return mm ? `<p class="moments-link" style="margin:10px 2px 0"><a href="${mm.href}">▶ ${esc(mm.label)}・公式ハイライトを見る</a></p>` : ''; };
// buildMatch の other バケット対策：大会コードで判別できなくても、両クラブが確実にプレミア所属ならプレミアの名場面へ。
// 下部リーグ等の混在を誤判定しないよう「両チームともCLUBS登録かつleague=プレミアリーグ」のときだけ出す。
const plMomentsLinkByTeams = teams => (Array.isArray(teams) && teams.length>=2 && teams.every(t=>CLUBS[t] && CLUBS[t].league==='プレミアリーグ')) ? momentsLink('pl') : '';
function buildMatch(m){
  if(!m.id || slugs.includes(m.id)) return; slugs.push(m.id);
  const lg = LG[m.league]||''; const teamsTxt = m.teams.join(' vs ');
  // タイトル/メタ専用ラベル（検索語「2026」に寄せる。本文/ナビの「26」表記は温存）
  const lgSeo = m.league==='wc' ? 'FIFAワールドカップ2026' : lg;
  const sched = schedFor(m);
  // 独自記事（前フリ）を持つ試合は「充実ページ」として扱う（thin判定から除外）。
  const enriched = hasPreview(m.id);
  // 内容の薄いページ（独自記事が無く、W杯以外で日本人選手・見どころ・出場選手いずれも無い＝定型のみ）はnoindex（scaled content対策）
  const thin = !enriched && m.league!=='wc' && !m.players.length && !m.topic && !m.lineup;
  if(thin) noindexSlugs.add(m.id);
  // dek（統一フォーマットのリード文）：[任意の見どころ。][対戦（大会）の公式ハイライトです。]
  let hook = '';
  if (m.players.length){
    const act = (m.jpNote||'').match(/[（(]([^）)]+)[）)]/);
    const a = act ? act[1].replace(/先発|フル出場|途中出場|出場|復帰/g,'').trim() : '';
    hook = `${m.players.join('・')}が${a||'出場'}`;
  } // 結果に触れる m.topic は dek（リード文）に出さない＝ネタバレ防止。見どころは下のfactカードに控えめ版で格納
  const dek = `${hook?hook+'。':''}${teamsTxt||m.mt}${lg?`（${lg}）`:''}の公式ハイライトです。`;
  // description（meta/og/twitter/JSON-LDに波及）には結果に触れる m.topic を入れない＝検索スニペットでのネタバレ防止
  const desc = `${teamsTxt||m.mt}${lgSeo?'（'+lgSeo+'）':''}のハイライト動画はこちら。${m.players.length?m.players.join('・')+'の出場シーンも。':''}日本から観られる公式映像をネタバレ防止でご案内。試合日程・見どころも。`.slice(0,120);
  // fact card
  const facts=[];
  if(lg) facts.push(['大会', lg]);
  facts.push(['対戦', teamsTxt||m.mt]);
  if(m.meta) facts.push(['節・日程', m.meta]);
  if(sched?.venue) facts.push(['会場', `${sched.venue}（${sched.city||''}${sched.country?'・'+sched.country:''}）`]);
  if(sched?.koJST) facts.push(['キックオフ', sched.koJST.replace('T',' ').replace(/:00\+09:00$/,'（日本時間）')]);
  if(m.players.length) facts.push(['日本人選手', m.jpNote||m.players.join('・')]);
  if(m.topic) facts.push(['見どころ', m.topic]);
  const factHtml = `<div class="factcard"><table>${facts.map(f=>`<tr${f[0]==='見どころ'?' class="spoiler-cover"':''}><th>${esc(f[0])}</th><td>${esc(String(f[1]))}</td></tr>`).join('')}</table></div>`;
  // チーム/国のハブページへの内部リンク
  const teamLinks = m.teams.map(t=> PAGE_OF[t] ? `<a href="../${PAGE_OF[t]}">${m.league==='wc'?flagImg(t):''}${esc(t)}</a>` : '').filter(Boolean);
  const teamHtml = teamLinks.length ? `<h2>チーム・${m.league==='wc'?'国':'クラブ'}を深掘り</h2><div class="chips">${teamLinks.join('')}</div>` : '';
  // 出場した日本人選手にプロフィールがあれば内部リンク（試合→選手ページの導線）
  const playerLinks = (m.players||[]).map(nm=> PLAYER_BY_NAME[nm] ? `<a href="../player/${PLAYER_BY_NAME[nm].slug}.html">${esc(nm)}<small style="opacity:.6"> ${esc(PLAYER_BY_NAME[nm].pos)}</small></a>` : '').filter(Boolean);
  const playerHtml = playerLinks.length ? `<h2>出場選手を深掘り</h2><div class="chips">${playerLinks.join('')}</div>` : '';
  // related
  const rel = relatedMatches(m);
  const relHtml = rel.length ? collapsible('関連する試合', `<div class="mcards">${rel.map(r=>matchCard(r.m, r.why)).join('')}</div>`) : '';
  const ogimg = m.id?`https://i.ytimg.com/vi/${m.id}/hqdefault.jpg`:`${DOMAIN}/og.png`;
  const url = `${DOMAIN}/match/${m.id}.html`;
  const catLabel = lg||'試合';
  // 日付（スケジュール優先・無ければ動画の実公開日）。どちらも不明なら日付を作らず、uploadDate必須のVideoObjectごと出さない。
  const upDate = sched?.koUTC || (sched?.dateLocal ? sched.dateLocal+'T12:00:00+09:00' : VIDEO_DATES[m.id]);
  // @graph: VideoObject ＋（W杯のみ）SportsEvent/BroadcastEvent ＋ BreadcrumbList
  const graph = [
    ...(upDate ? [{"@type":"VideoObject","name":m.ttl+"｜公式ハイライト","description":desc,"thumbnailUrl":ogimg,"uploadDate":upDate,"embedUrl":m.id?`https://www.youtube.com/embed/${m.id}`:url,"contentUrl":url,"publisher":ORG}] : []),
    crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:catLabel,url:`${DOMAIN}/?league=${m.league}`},{name:m.mt,url}])
  ];
  if (sched && upDate){
    const evName = `${sched.home?.ja||m.teams[0]||''} vs ${sched.away?.ja||m.teams[1]||''}`.trim();
    const start = sched.koUTC || sched.dateLocal || upDate;
    // endDate（開始+2時間・startが解釈できる時のみ）
    let endDate; try { const d = new Date(start); if(!isNaN(d.getTime())) endDate = new Date(d.getTime() + 2*3600*1000).toISOString(); } catch {}
    // 入れ子Event(superEvent/BroadcastEvent)は必須項目(startDate/location)を欠きGSCエラー源のため排除。
    // メインの SportsEvent を必須(startDate/location)＋推奨(endDate/description/image/organizer)完備の妥当な1件にする。
    const ev = {
      "@type":"SportsEvent","name":evName,"sport":"Soccer",
      "startDate":start,
      ...(endDate?{endDate}:{}),
      "eventStatus":"https://schema.org/EventScheduled",
      "eventAttendanceMode":"https://schema.org/OfflineEventAttendanceMode",
      "description":desc,
      "image":[ogimg],
      "organizer":{"@type":"Organization","name":"FIFA","url":"https://www.fifa.com/"},
      // location は必須。venueがあれば会場、無ければ開催国（カナダ・メキシコ・アメリカ）にフォールバック
      "location": sched.venue
        ? {"@type":"Place","name":sched.venue,"address":{"@type":"PostalAddress","addressLocality":sched.city||'',"addressCountry":sched.country||''}}
        : {"@type":"Place","name":"FIFAワールドカップ2026 開催地","address":{"@type":"PostalAddress","addressCountry":["CA","MX","US"]}}
    };
    if(sched.home?.ja) ev.homeTeam={"@type":"SportsTeam","name":sched.home.ja};
    if(sched.away?.ja) ev.awayTeam={"@type":"SportsTeam","name":sched.away.ja};
    graph.push(ev);
  }
  // ネタバレ防止中（html:not(.spoiler-off)）は結果に触れる要素を隠す。本文の .score / 得点 / トピック に spoiler-cover を付与
  const bodyHtml = maskLblScores(m.body.replace(/^<div class="body"[^>]*>/,'').replace(/<\/div>\s*$/,'')
    .replace(/<div class="score">/g,'<div class="score spoiler-cover">')
    .replace(/<li>(<b>得点：<\/b>)/g,'<li class="spoiler-cover">$1')
    .replace(/<li>(<b>トピック：<\/b>)/g,'<li class="spoiler-cover">$1'));
  const hasSpoiler = /spoiler-cover/.test(bodyHtml) || !!m.topic;
  const spoilerBar = hasSpoiler ? `<button class="reveal-spoiler" type="button" onclick="document.documentElement.classList.add('spoiler-off')">🟢 ネタバレ防止中：タップで結果（スコア・得点者・見どころ）を表示</button>` : '';
  const head = HEAD({
    title:`${m.ttl} ハイライト動画${lgSeo?'｜'+lgSeo:''} - Football Highlights Compass`,
    ogtitle:`${m.ttl} ハイライト動画${lgSeo?'｜'+lgSeo:''}`, desc, url, ogimg, ogtype:'video.other',
    robots: thin?'noindex,follow':undefined,
    published:upDate, modified:`${TODAY}T12:00:00+09:00`, jsonld:graph
  });
  // ネタバレON/OFFはページ上部に固定（スクロール追従）。「この試合」タグは動画の上へ。見どころは右カラムへ。
  const spoilerToggleBtn = `<button id="spoilerToggle" class="spoiler-toggle" type="button" aria-pressed="true">🟢 ネタバレ防止：ON</button>`;
  const bingeNext = NEXT[m.id] || '';
  const matchTags = `<div class="match-tags"><span class="mt-h">この試合</span><a href="../?league=${m.league}">${esc(lg||'試合')}の一覧</a><a href="../group/knockout.html">🏆 W杯 決勝トーナメント</a><a href="../search.html">🔍 検索</a><a href="../">他の試合を探す</a></div>`;
  const sideRead = renderPreview(m.id);                 // 右カラムに置く見どころ（あれば）
  const sideContent = sideRead || relHtml || '';        // 見どころが無い試合は関連試合を右に
  const bottomRel = sideRead ? relHtml : '';            // 見どころがある試合は関連を下に残す
  const footerInner = `<footer class="post-foot">
    ${m.lineup?'<p>出場選手データ：Jリーグ公式。</p>':''}
    <p>掲載は公式・権利元が公開している映像のみ。無断転載・切り抜きは扱いません。動画は各権利元の公式プレイヤーで再生されます。</p>
    <p><a href="../">▶ トップで他の試合を探す（W杯・Jリーグ・日本人所属クラブ）</a></p>
    <p><a href="../about.html">このサイトについて</a> ／ <a href="../privacy.html">プライバシーポリシー</a> ／ <a href="../contact.html">お問い合わせ</a></p>
    <p class="cc">© 2026 Football Highlights Compass — 公式映像の発見サイト</p>
  </footer>`;
  const out = head + TOPBAR_NAV
  + `<div class="spoilerbar" data-binge-next="${bingeNext}"><div class="spoilerbar-in">${spoilerToggleBtn}${bingeNext?BINGE_TOGGLE:''}<span class="sb-note">タップで結果（スコア・得点者・見どころ）の表示を切り替えます。</span></div></div>`
  + `<div class="appgrid appgrid-match">
  <aside class="col-left" id="navSidebar">${subSideNav()}</aside>
  <main class="col-main"><article class="post">
  ${crumb([{label:'トップ',href:'../'},{label:catLabel,href:`../?league=${m.league}`},{label:m.mt}])}
  <p class="kicker">${m.league==='wc'&&m.teams.length===2?flagImg(m.teams[0])+flagImg(m.teams[1]):'⚽'} ${esc(lg||'公式ハイライト')}</p>
  <h1 class="headline">${titleWithFlags(m)}</h1>
  <p class="dek">${esc(dek)}</p>
  <div class="byline"><span class="b lg">${esc(lg||'')}</span>${m.meta?`<span class="b">📅 ${esc(m.meta)}</span>`:''}${m.players.length?`<span class="b">🇯🇵 ${esc(m.players.join('・'))}</span>`:''}</div>
  ${matchTags}
  <div class="post-body">${bodyHtml}</div>
  ${sideRead}
  ${daznCta('この試合のフル・見逃し配信もDAZNで。ハイライトの先まで楽しめます。')}
  ${hasPreview(m.id)?AD:''}
  ${factHtml}
  ${teamHtml}
  ${playerHtml}
  ${relHtml}
  ${!thin?(momentsLink(m.league)||plMomentsLinkByTeams(m.teams)):''}
  ${footerInner}
  </article></main>
  ${readDrawer('').aside}
</div>${readDrawer('').fab}` + NAVJS + COLLAPSE_JS + PLAYER_JS + READ_DRAWER_JS + BOOM + `</body></html>`;
  writeFileSync(`site/match/${m.id}.html`, out);
}
// 連続再生（ビンジ）の「次の動画」チェーン。同じ大会（m.league）内でループする。league版は各リーグ生成時に追記。
const NEXT = {};
(function(){
  const byLg = {};
  for (const m of data) { if (!m.id) continue; (byLg[m.league] = byLg[m.league] || []).push(m.id); }
  for (const lg in byLg) { const c = byLg[lg]; if (c.length < 2) continue; c.forEach((id, i) => { NEXT[id] = c[(i + 1) % c.length] + '.html'; }); }
})();
data.forEach(buildMatch);

// ========================= 五大リーグ 全試合ページ（Phase2） =========================
// data/league-<code>-<season>.json（fetch-league.mjs 生成）から、動画の有無に関わらず全試合ページを作る。
// 安定スラッグ（bl-2526-mdN-home-away）でURL固定＝後で動画/記事が付いてもURLが変わらない。
// 現状は記事/動画が揃うまで noindex（薄コンテンツのindex回避＝AdSense対策）。結果はマスクしてネタバレ防止。
const LEAGUE_META = {
  bl:     { jp: 'ブンデスリーガ', hub: 'league/bundesliga.html' },
  pl:     { jp: 'プレミアリーグ', hub: 'league/premier-league.html' },
  sa:     { jp: 'セリエA',       hub: 'league/serie-a.html' },
  laliga: { jp: 'ラ・リーガ',     hub: 'league/laliga.html' },
  ligue1: { jp: 'リーグアン',     hub: 'league/ligue-1.html' },
  cl:     { jp: 'チャンピオンズリーグ', hub: 'league/champions-league.html' },
  eredivisie: { jp: 'エールディヴィジ', hub: 'league/eredivisie.html' },
  j1:     { jp: 'J1リーグ',       hub: 'league/j1-league.html' },
  j2:     { jp: 'J2リーグ',       hub: 'league/j2-league.html' },
  j3:     { jp: 'J3リーグ',       hub: 'league/j3-league.html' },
  belgium:{ jp: 'ベルギー・プロリーグ', hub: 'league/belgian-pro-league.html' },
  nations:{ jp: 'UEFAネーションズリーグ', hub: 'league/nations-league.html' },
  el:     { jp: 'UEFAヨーロッパリーグ', hub: 'league/europa-league.html' },
  conference:{ jp: 'UEFAカンファレンスリーグ', hub: 'league/conference-league.html' },
  acl:    { jp: 'AFCチャンピオンズリーグ', hub: 'league/afc-champions-league.html' },
  jpn:    { jp: '日本代表', hub: 'league/japan-national-team.html' },
  carabao:{ jp: 'EFLカップ（カラバオ）', hub: 'league/carabao-cup.html' },
};
const TEAM_SLUG = { 'バイエルン':'bayern','レバークーゼン':'leverkusen','フランクフルト':'frankfurt','ドルトムント':'dortmund','ライプツィヒ':'leipzig','シュツットガルト':'stuttgart','フライブルク':'freiburg','ボルシアMG':'gladbach','ウォルフスブルク':'wolfsburg','マインツ':'mainz','アウクスブルク':'augsburg','ブレーメン':'bremen','ホッフェンハイム':'hoffenheim','ウニオン・ベルリン':'union-berlin','ハイデンハイム':'heidenheim','ザンクトパウリ':'st-pauli','ケルン':'koln','ハンブルガーSV':'hamburg' };
const teamSlug = ja => TEAM_SLUG[ja] || String(ja).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') || 'x';
let leagueCount = 0;
const LEAGUE_IDX = [];   // enrich（見どころ生成）用：リーグ試合もmatches-indexに載せる
const LEAGUE_SITEMAP = new Map();   // sitemap用：slug → {videoId, date, title}
function leagueSlug(mt, L){ const hs = mt.homeSlug || teamSlug(mt.home), as = mt.awaySlug || teamSlug(mt.away); return `${L.code}-2526-${mt.matchday!=null?`md${mt.matchday}-`:''}${hs}-${as}`; }
function buildLeagueMatch(mt, L, seasonLbl, allMatches){
  if (!mt.home || !mt.away) return;   // matchday無し（キリンカップ等のカップ戦）もページ化する。節番号はnaraで出し分け。
  const slug = leagueSlug(mt, L);
  const bingeNext = NEXT[slug] || '';
  if (slugs.includes(slug)) return; slugs.push(slug); leagueCount++;
  LEAGUE_IDX.push({ id:slug, teams:[mt.home, mt.away], league:L.code, leagueName:L.jp, meta:`${mt.matchday!=null?`第${mt.matchday}節 / `:''}${seasonLbl}`, players:[], hasPreview:hasPreview(slug) });
  if (!hasPreview(slug)) noindexSlugs.add(slug);   // 独自の見どころ記事が無い試合ページ（動画＋定型文のみ）はnoindex＝大量生成・低品質コンテンツ対策（AdSense「有用性の低いコンテンツ」対応）。見どころ記事が付けば指数化
  // teamsTxt: 「対」区切り。実クエリは「○○ 対 ○○」表記が主流（「vs」だと高表示でもスニペット一致度が下がりCTRが伸びない例を確認：
  // laliga-2526-md32-atletico-madrid-athletic＝表示979・クリック0、query「アスレティック・ビルバオ 対 アトレティコ・マドリード 試合経過」＝表示943・クリック0、いずれも平均順位7〜8位）。
  const teamsTxt = `${mt.home} 対 ${mt.away}`;
  const nara = mt.matchday!=null ? `第${mt.matchday}節` : '';
  const url = `${DOMAIN}/match/${slug}.html`;
  const ogimg = mt.videoId ? `https://i.ytimg.com/vi/${mt.videoId}/hqdefault.jpg` : `${DOMAIN}/og.png`;
  LEAGUE_SITEMAP.set(slug, { videoId: mt.videoId || '', date: (mt.dateUTC || '').slice(0, 10) || TODAY, title: `${teamsTxt}｜${L.jp} ${nara}` });
  // 未開催（キックオフ前・動画なし）の試合は結果もハイライトもまだ無い。「試合経過・結果とハイライト動画」と案内すると
  // 実際の内容と食い違うため、日程・見どころの案内に切り替える。キックオフ後の次のビルドで通常の文言へ自動で戻る。
  const upcoming = !mt.finished && !mt.videoId && !!mt.dateUTC && Date.parse(mt.dateUTC) > Date.now();
  const upWhat = hasPreview(slug) ? '日程・見どころ' : '日程';
  const upDay = upcoming ? mt.dateUTC.slice(0,10).split('-').map(Number) : null;
  const upDayTxt = upDay ? `${upDay[0]}年${upDay[1]}月${upDay[2]}日` : '';
  const dek = upcoming ? `${teamsTxt}（${L.jp} ${nara}・${seasonLbl}）は${upDayTxt}（現地）に開催予定です。公式ハイライトは試合後、公開され次第掲載します。` : `${teamsTxt}（${L.jp} ${nara}・${seasonLbl}）の公式ハイライト。結果はネタバレ防止で隠しています。`;
  // 検索クエリには「試合経過」「結果」等スコアを知りたい意図も多い。「マスク/隠す」を前面に出すとCTRを下げるため、
  // スニペットは結果情報がある旨を伝えつつ、ネタバレ防止は「選べる機能」として添える（表示は既定で隠したまま＝機能自体は不変）。
  // 「試合経過」は実際の検索クエリで頻出（例:高表示・0クリックの「○○対○○ 試合経過」）。「試合結果・経過」だと
  // 中黒で分断され完全一致しないため、title/descは「試合経過」を連続表記にしてスニペットの一致度・CTRを上げる。
  const desc = upcoming ? `${teamsTxt}の${upWhat}。${L.jp} ${nara}（${seasonLbl}）は${upDayTxt}（現地）に開催予定。公式ハイライト動画は試合後、公開され次第掲載します。`.slice(0,120) : `${teamsTxt}の試合経過・結果とハイライト動画。${L.jp} ${nara}（${seasonLbl}）の公式映像のみ掲載。スコアはネタバレ防止で表示切替できます。`.slice(0,120);
  // 動画：あればembed＋フォールバック、無ければ「準備中＋YouTube検索」
  let videoBlock;
  if (mt.videoId){
    // 公式ハイライトはタイトル/サムネに結果が映る場合があるため、既定は隠す（ネタバレ防止）。
    // 上部トグルまたは下のベールをタップすると表示（ユーザーが自分で開く）。
    const emb = `<div class="source"><div class="source-head"><span class="tag embed">▶ 公式ハイライト</span><span class="name">YouTube</span><span class="geo">日本で再生可</span></div><div class="embedwrap"><iframe id="ytf_${mt.videoId}" src="https://www.youtube-nocookie.com/embed/${mt.videoId}?enablejsapi=1" loading="lazy" title="${escA(teamsTxt)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe><a class="ytfb" href="https://www.youtube.com/watch?v=${mt.videoId}" target="_blank" rel="noopener"><span class="ytfb-ic">▶</span><span class="ytfb-tx">この試合をYouTubeで見る<small>公式ハイライト</small></span></a></div><a class="ytalt" href="https://www.youtube.com/watch?v=${mt.videoId}" target="_blank" rel="noopener">うまく再生できないときは ▶ YouTubeで見る</a></div>`;
    videoBlock = `<button class="video-veil" type="button" onclick="try{localStorage.setItem('fhc_spoiler','0')}catch(e){};document.documentElement.classList.add('spoiler-off');this.blur();"><span class="vv-ic">🙈▶</span><span class="vv-tx">ハイライト動画はネタバレ防止で隠しています<small>タップで表示（結果が映る場合があります）</small></span></button><div class="spoiler-cover">${emb}</div>`;
  } else {
    const q = encodeURIComponent(`${mt.home} ${mt.away} ハイライト ${L.jp}`);
    videoBlock = `<div class="source"><div class="source-head"><span class="tag link">🔎 動画準備中</span><span class="name">公式ハイライト</span></div><a class="ytalt" href="https://www.youtube.com/results?search_query=${q}" target="_blank" rel="noopener">公式ハイライトが公開され次第ここに掲載します。今すぐ探す ▶ YouTubeで検索</a></div>`;
  }
  const dateTxt = mt.dateUTC ? mt.dateUTC.slice(0,10) : '';
  const facts = [['大会', L.jp], ['対戦', teamsTxt], ['節', `${nara}・${seasonLbl}`]];
  if (dateTxt) facts.push(['開催日', dateTxt]);
  const resultRow = (mt.finished && mt.score) ? `<tr class="spoiler-cover"><th>結果</th><td>${esc(mt.home)} ${esc(mt.score.replace('-','−'))} ${esc(mt.away)}</td></tr>` : '';
  const factHtml = `<div class="factcard"><table>${facts.map(f=>`<tr><th>${esc(f[0])}</th><td>${esc(String(f[1]))}</td></tr>`).join('')}${resultRow}</table></div>`;
  const hubHref = L.hub ? `<a href="../${L.hub}">${esc(L.jp)}の一覧</a>` : '';
  const matchTags = `<div class="match-tags"><span class="mt-h">この試合</span>${hubHref}<a href="../search.html">🔍 検索</a><a href="../">他の試合を探す</a></div>`;
  const spoilerToggleBtn = `<button id="spoilerToggle" class="spoiler-toggle" type="button" aria-pressed="true">🟢 ネタバレ防止：ON</button>`;
  const sideRead = renderPreview(slug);
  // 試合ページFAQ（FAQPageリッチリザルト＝SERP占有面積UPでCTR底上げ。回答はネタバレ配慮でスコアは出さない）
  const mfaq = upcoming ? [
    { q:`${teamsTxt}のハイライト動画はどこで見られる？`, a:`「${teamsTxt}」（${L.jp} ${nara}）はこれから開催される試合です。公式・権利元のハイライト動画が公開され次第、この試合ページに掲載します。` },
  ] : [
    { q:`${teamsTxt}のハイライト動画はどこで見られる？`, a:`公式・権利元がYouTube等で公開している「${teamsTxt}」（${L.jp} ${nara}）のハイライトを、この試合ページにまとめています。公式映像のみ・ネタバレ防止表示に対応。` },
    { q:`${teamsTxt}（${L.jp} ${nara}）の試合結果・スコアは？`, a:`結果はこの試合ページに掲載しています。スコアは既定ではネタバレ防止のため非表示ですが、ページ上部の「ネタバレ防止：ON/OFF」で表示に切り替えられます。` },
    { q:`${teamsTxt}の試合経過・速報は？`, a:`${teamsTxt}（${L.jp} ${nara}）の結果・スコアはこの試合ページで確認できます（「ネタバレ防止：OFF」に切り替えると一覧でも表示）。公式ハイライト動画で試合の流れも振り返れます。` },
  ];
  if(dateTxt) mfaq.push({ q:`${teamsTxt}の試合はいつ開催？`, a:`${dateTxt}に${mt.finished?'開催されました':'開催予定です'}（${L.jp} ${nara}・${seasonLbl}）。` });
  // 対戦クラブの図鑑ページへの内部リンク（在庫がある場合＝内部リンク網の強化）
  const clubChips = [mt.home, mt.away].map(nm=> CLUBS[nm] ? `<a href="../club/${CLUBS[nm].slug}.html">${esc(nm)}</a>` : '').filter(Boolean).join('');
  // 対戦クラブに所属する日本人選手のプロフィール（ハイライト導線）へ内部リンク
  const jpPlayers = [];
  for (const nm of [mt.home, mt.away]) for (const p of jpPlayersFor(nm)) if(!jpPlayers.some(x=>x.slug===p.slug)) jpPlayers.push(p);
  const playerChips = jpPlayers.slice(0,8).map(p=>`<a href="../player/${p.slug}.html">${esc(p.name)}<small style="opacity:.6"> ${esc(p.pos||'')}</small></a>`).join('');
  // 両クラブの「他の公式ハイライト」試合ページへ内部リンク（この試合を除く・新しい順）
  const hsSlug = mt.homeSlug||teamSlug(mt.home), asSlug = mt.awaySlug||teamSlug(mt.away);
  const clubHl = []; const seenHl = new Set([slug]);
  for (const cs of [hsSlug, asSlug]) for (const r of (CLUB_MATCHES[cs]||[])) if(!seenHl.has(r.slug)){ seenHl.add(r.slug); clubHl.push(r); }
  clubHl.sort((a,b)=>String(b.dateUTC).localeCompare(String(a.dateUTC)));
  const clubHlChips = clubHl.slice(0,8).map(r=>`<a href="${r.slug}.html">${r.ha==='H'?'vs':'@'} ${esc(r.opp)}</a>`).join('');
  // 同じ節の他の試合へ内部リンク（試合ページ同士を密に相互リンク＝クロール性・回遊・各ページの権威分配を強化）
  const sameMdChips = (allMatches||[])
    .filter(o => o && o.matchday === mt.matchday && o.home && o.away && !(o.home === mt.home && o.away === mt.away))
    .slice(0, 12)
    .map(o => `<a href="${leagueSlug(o, L)}.html">${esc(o.home)} vs ${esc(o.away)}</a>`)
    .join('');
  // 「第N節まとめ」ページへの内部リンク（節の全試合・結果へ着地）
  const seasonStart = parseInt(seasonLbl, 10);
  const mdHref = (Number.isFinite(seasonStart) && mt.matchday!=null) ? `../matchday/${L.code}-${seasonStart}-md${mt.matchday}.html` : '';
  const upDate = mt.dateUTC || VIDEO_DATES[mt.videoId];   // 不明なら VideoObject を出さない（ビルド日で代用しない）
  const head = HEAD({
    title: upcoming ? `${teamsTxt} ${upWhat}｜${L.jp} ${nara}（${seasonLbl}）` : `${teamsTxt} 試合経過・結果とハイライト動画｜${L.jp} ${nara}`,
    ogtitle: upcoming ? `${teamsTxt} ${upWhat}｜${L.jp} ${nara}` : `${teamsTxt} 試合結果・ハイライト｜${L.jp} ${nara}`, desc, url, ogimg, ogtype:'video.other',
    robots:hasPreview(slug)?undefined:'noindex,follow', published:`${TODAY}T12:00:00+09:00`, modified:`${TODAY}T12:00:00+09:00`,
    // 動画付きの試合ページには VideoObject を付与＝Google の動画リッチ結果（検索にサムネイル表示）の対象にしCTRを底上げ。FAQPageも付与しSERP占有UP。
    jsonld:[
      ...(mt.videoId && upDate ? [{"@type":"VideoObject","name":`${teamsTxt}｜${L.jp} ${nara} 公式ハイライト`,"description":desc,"thumbnailUrl":ogimg,"uploadDate":upDate,"embedUrl":`https://www.youtube.com/embed/${mt.videoId}`,"contentUrl":url,"publisher":ORG}] : []),
      // SportsEvent：どの代表/クラブが・いつ・どの大会で対戦したかを機械可読に（AIアシスタント・検索の試合理解＋「○○対○○」系クエリに有効）。スコアは含めずネタバレ配慮。
      ...(mt.dateUTC ? [{"@type":"SportsEvent","name":`${mt.home} vs ${mt.away}`,"sport":"Association football","startDate":mt.dateUTC,"url":url,"homeTeam":{"@type":"SportsTeam","name":mt.home},"awayTeam":{"@type":"SportsTeam","name":mt.away},"superEvent":{"@type":"SportsEvent","name":`${L.jp} ${seasonLbl}`}}] : []),
      crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:L.jp,url:`${DOMAIN}/${L.hub||''}`},{name:teamsTxt,url}]),
      faqLd(mfaq)
    ]
  });
  const out = head + TOPBAR_NAV
  + `<div class="spoilerbar" data-binge-next="${bingeNext}"><div class="spoilerbar-in">${spoilerToggleBtn}${bingeNext?BINGE_TOGGLE:''}<span class="sb-note">タップで結果（スコア）の表示を切り替えます。</span></div></div>`
  + `<div class="appgrid appgrid-match">
  <aside class="col-left" id="navSidebar">${subSideNav()}</aside>
  <main class="col-main"><article class="post">
  ${crumb([{label:'トップ',href:'../'},{label:L.jp,href:L.hub?`../${L.hub}`:'../'},{label:teamsTxt}])}
  <p class="kicker">⚽ ${esc(L.jp)} ${esc(nara)}</p>
  <h1 class="headline">${esc(teamsTxt)}</h1>
  <p class="dek">${esc(dek)}</p>
  ${matchTags}
  <div class="post-body"><div class="body">${upcoming?'':'<ul class="facts"><li><b>ソース：</b>公式ハイライト（YouTube）。<b>スコア：</b>公式映像でご確認ください（ネタバレ防止）。</li></ul>'}<div class="sources">${videoBlock}</div></div></div>
  ${sideRead}
  ${streamCta(L.code)}
  ${hasPreview(slug)?AD:''}
  ${factHtml}
  ${clubChips?`<h2 class="lined">クラブを深掘り</h2><div class="chips">${clubChips}</div>`:''}
  ${playerChips?`<h2 class="lined">この試合に関わる日本人選手</h2><div class="chips">${playerChips}</div>`:''}
  ${clubHlChips?`<h2 class="lined">両クラブの他のハイライト</h2><div class="chips">${clubHlChips}</div>`:''}
  ${sameMdChips?`<h2 class="lined">${esc(L.jp)} ${esc(nara)}の他の試合</h2><div class="chips">${sameMdChips}</div>`:''}
  ${mdHref?`<p style="margin:8px 2px 0"><a href="${mdHref}">▶ ${esc(L.jp)} ${esc(nara)}の全試合・結果をまとめて見る</a></p>`:''}
  ${hasPreview(slug)?momentsLink(L.code):''}
  ${FAQ_STYLE}${faqBlock(mfaq)}
  ${footer1()}
  </article></main>
  ${readDrawer('').aside}
</div>${readDrawer('').fab}` + NAVJS + COLLAPSE_JS + PLAYER_JS + READ_DRAWER_JS + BOOM + `</body></html>`;
  writeFileSync(`site/match/${slug}.html`, out);
}
function footer1(){ return `<footer class="post-foot"><p>掲載は公式・権利元が公開している映像のみ。動画は各権利元の公式プレイヤーで再生されます。</p><p><a href="../">▶ トップで他の試合を探す</a></p><p><a href="../about.html">このサイトについて</a> ／ <a href="../privacy.html">プライバシーポリシー</a> ／ <a href="../contact.html">お問い合わせ</a></p><p class="cc">© 2026 Football Highlights Compass</p></footer>`; }

// ========================= プレシーズン（親善試合）試合ページ =========================
// data/preseason-<season>.json（fetch-preseason.mjs 生成）から親善試合のページを作る。
// 安定スラッグ（preseason-<season>-home-away-YYYYMMDD）でURL固定。
// 五大リーグ試合ページと同じく、見どころ記事/動画が揃うまでnoindex・結果はネタバレマスク。
let preseasonCount = 0;
function preseasonSlug(mt, season){ const d=(mt.dateUTC||'').slice(0,10).replace(/-/g,'') || TODAY.replace(/-/g,''); return `preseason-${season}-${mt.homeSlug}-${mt.awaySlug}-${d}`; }
function buildPreseasonMatch(mt, season){
  if(!mt.home || !mt.away) return;
  const slug = preseasonSlug(mt, season);
  if (slugs.includes(slug)) return; slugs.push(slug); preseasonCount++;
  LEAGUE_IDX.push({ id:slug, teams:[mt.home, mt.away], league:'preseason', leagueName:'プレシーズン', meta:'親善試合', players:[], hasPreview:hasPreview(slug) });
  if (!hasPreview(slug)) noindexSlugs.add(slug);   // 独自の見どころ記事が無い親善試合ページはnoindex（動画＋定型のみ＝薄い。AdSense対応）
  const teamsTxt = `${mt.home} 対 ${mt.away}`;   // 「対」区切り＝実クエリ表記に合わせCTR改善（buildLeagueMatch同様）
  const url = `${DOMAIN}/match/${slug}.html`;
  const ogimg = mt.videoId ? `https://i.ytimg.com/vi/${mt.videoId}/hqdefault.jpg` : `${DOMAIN}/og.png`;
  LEAGUE_SITEMAP.set(slug, { videoId: mt.videoId||'', date:(mt.dateUTC||'').slice(0,10)||TODAY, title:`${teamsTxt}｜プレシーズン親善試合` });
  const dateTxt = mt.dateUTC ? mt.dateUTC.slice(0,10) : '';
  const dek = `${teamsTxt}（プレシーズン親善試合）の公式ハイライト。結果はネタバレ防止で隠しています。`;
  const desc = `${teamsTxt}のプレシーズン親善試合、結果とハイライト動画をチェック。公式映像のみ掲載、ネタバレ防止表示にも切替可能。`.slice(0,120);
  let videoBlock;
  if (mt.videoId){
    const emb = `<div class="source"><div class="source-head"><span class="tag embed">▶ 公式ハイライト</span><span class="name">YouTube</span><span class="geo">日本で再生可</span></div><div class="embedwrap"><iframe id="ytf_${mt.videoId}" src="https://www.youtube-nocookie.com/embed/${mt.videoId}?enablejsapi=1" loading="lazy" title="${escA(teamsTxt)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe><a class="ytfb" href="https://www.youtube.com/watch?v=${mt.videoId}" target="_blank" rel="noopener"><span class="ytfb-ic">▶</span><span class="ytfb-tx">この試合をYouTubeで見る<small>公式ハイライト</small></span></a></div><a class="ytalt" href="https://www.youtube.com/watch?v=${mt.videoId}" target="_blank" rel="noopener">うまく再生できないときは ▶ YouTubeで見る</a></div>`;
    videoBlock = `<button class="video-veil" type="button" onclick="try{localStorage.setItem('fhc_spoiler','0')}catch(e){};document.documentElement.classList.add('spoiler-off');this.blur();"><span class="vv-ic">🙈▶</span><span class="vv-tx">ハイライト動画はネタバレ防止で隠しています<small>タップで表示（結果が映る場合があります）</small></span></button><div class="spoiler-cover">${emb}</div>`;
  } else {
    const q = encodeURIComponent(`${mt.home} ${mt.away} ハイライト`);
    videoBlock = `<div class="source"><div class="source-head"><span class="tag link">🔎 動画準備中</span><span class="name">公式ハイライト</span></div><a class="ytalt" href="https://www.youtube.com/results?search_query=${q}" target="_blank" rel="noopener">公式ハイライトが公開され次第ここに掲載します。今すぐ探す ▶ YouTubeで検索</a></div>`;
  }
  const facts = [['大会','プレシーズン親善試合'], ['対戦', teamsTxt]];
  if (dateTxt) facts.push(['開催日', dateTxt]);
  if (mt.venue) facts.push(['会場', mt.venue]);
  const resultRow = (mt.finished && mt.score) ? `<tr class="spoiler-cover"><th>結果</th><td>${esc(mt.home)} ${esc(mt.score.replace('-','−'))} ${esc(mt.away)}</td></tr>` : '';
  const factHtml = `<div class="factcard"><table>${facts.map(f=>`<tr><th>${esc(f[0])}</th><td>${esc(String(f[1]))}</td></tr>`).join('')}${resultRow}</table></div>`;
  // 追跡中クラブなら関連クラブページへのリンク
  const clubLinks = [mt.home, mt.away].filter(n=>CLUBS[n]).map(n=>`<a href="../club/${CLUBS[n].slug}.html">${esc(n)}のクラブページ</a>`).join(' ／ ');
  const matchTags = `<div class="match-tags"><span class="mt-h">この試合</span>${clubLinks?`<span>${clubLinks}</span>`:''}<a href="../search.html">🔍 検索</a><a href="../">他の試合を探す</a></div>`;
  const spoilerToggleBtn = `<button id="spoilerToggle" class="spoiler-toggle" type="button" aria-pressed="true">🟢 ネタバレ防止：ON</button>`;
  const sideRead = renderPreview(slug);
  const head = HEAD({
    title:`${teamsTxt} 結果・ハイライト｜プレシーズン親善試合 - Football Highlights Compass`,
    ogtitle:`${teamsTxt} 結果・ハイライト｜プレシーズン親善試合`, desc, url, ogimg, ogtype:'video.other',
    robots:hasPreview(slug)?undefined:'noindex,follow', published:`${TODAY}T12:00:00+09:00`, modified:`${TODAY}T12:00:00+09:00`,
    jsonld:[ crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:teamsTxt,url}]) ]
  });
  const out = head + TOPBAR_NAV
  + `<div class="spoilerbar"><div class="spoilerbar-in">${spoilerToggleBtn}<span class="sb-note">タップで結果（スコア）の表示を切り替えます。</span></div></div>`
  + `<div class="appgrid appgrid-match">
  <aside class="col-left" id="navSidebar">${subSideNav()}</aside>
  <main class="col-main"><article class="post">
  ${crumb([{label:'トップ',href:'../'},{label:teamsTxt}])}
  <p class="kicker">⚽ プレシーズン親善試合</p>
  <h1 class="headline">${esc(teamsTxt)}</h1>
  <p class="dek">${esc(dek)}</p>
  ${matchTags}
  <div class="post-body"><div class="body"><ul class="facts"><li><b>ソース：</b>公式ハイライト（YouTube）。<b>スコア：</b>公式映像でご確認ください（ネタバレ防止）。</li></ul><div class="sources">${videoBlock}</div></div></div>
  ${sideRead}
  ${daznCta('シーズン開幕後のフルマッチ・見逃し配信もDAZNで。')}
  ${hasPreview(slug)?AD:''}
  ${factHtml}
  ${footer1()}
  </article></main>
  ${readDrawer('').aside}
</div>${readDrawer('').fab}` + NAVJS + COLLAPSE_JS + PLAYER_JS + READ_DRAWER_JS + BOOM + `</body></html>`;
  writeFileSync(`site/match/${slug}.html`, out);
}

// buildLeagueMatch の相互リンク用の事前計算（試合ループより前に用意）。
// CLUB_JP_PLAYERS: クラブ日本語名 → 所属日本人選手[]（選手ページへ）。
// CLUB_MATCHES: クラブslug → そのクラブの「動画あり試合」[{slug,opp,ha,dateUTC}]（他ハイライトページへ）。
// クラブ名の表記ゆれ（例: players.json「ソシエダ」 vs 試合データ「レアル・ソシエダ」）を吸収するため
// 正規化＋包含マッチで「このクラブに所属する日本人選手」を引く。
const nrmClub = s => String(s||'').toLowerCase().replace(/[\s・･‐-―.,'’`()（）]/g,'');
const JP_CLUB_NRM = PLAYERS.filter(p=>p.club && isJP(p)).map(p=>({ p, k:nrmClub(p.club) })).filter(x=>x.k.length>=2);
const jpPlayersFor = team => { const b=nrmClub(team); if(!b) return []; return JP_CLUB_NRM.filter(x=> x.k===b || b.includes(x.k) || x.k.includes(b)).map(x=>x.p); };
const clubHasJP = team => jpPlayersFor(team).length>0;
const CLUB_MATCHES = {};
try {
  for (const f of readdirSync('data').filter(n=>/^league-[a-z0-9]+-\d{4}\.json$/.test(n))){
    let j; try { j=JSON.parse(readFileSync(`data/${f}`,'utf8')); } catch { continue; }
    const L={ code:j.code };
    for (const mt of (j.matches||[])){
      if(!mt.videoId || mt.matchday==null || !mt.home || !mt.away) continue;
      const s=leagueSlug(mt,L), hs=mt.homeSlug||teamSlug(mt.home), as=mt.awaySlug||teamSlug(mt.away);
      (CLUB_MATCHES[hs]=CLUB_MATCHES[hs]||[]).push({ slug:s, opp:mt.away, ha:'H', dateUTC:mt.dateUTC||'' });
      (CLUB_MATCHES[as]=CLUB_MATCHES[as]||[]).push({ slug:s, opp:mt.home, ha:'A', dateUTC:mt.dateUTC||'' });
    }
  }
  for (const k in CLUB_MATCHES) CLUB_MATCHES[k].sort((a,b)=>String(b.dateUTC).localeCompare(String(a.dateUTC)));
} catch(e){ console.warn('CLUB_MATCHES計算でエラー:', e.message); }

try {
  for (const f of readdirSync('data').filter(n=>/^league-[a-z0-9]+-\d{4}\.json$/.test(n))){
    const j = JSON.parse(readFileSync(`data/${f}`,'utf8'));
    const L = { code:j.code, jp:(LEAGUE_META[j.code]||{}).jp||j.jp||j.code, hub:(LEAGUE_META[j.code]||{}).hub };
    const seasonLbl = j.season ? `${j.season}-${String((+j.season+1)%100).padStart(2,'0')}` : j.season;   // 例 2025→2025-26 / 2026→2026-27
    // このリーグの「動画あり試合」を並び順でチェーン化（連続再生の次ページ）。
    { const c = (j.matches||[]).filter(mt=>mt.videoId && mt.matchday!=null && mt.home && mt.away).map(mt=>leagueSlug(mt, L));
      if (c.length >= 2) c.forEach((s, i) => { NEXT[s] = c[(i + 1) % c.length] + '.html'; }); }
    (j.matches||[]).forEach(mt=>buildLeagueMatch(mt, L, seasonLbl, j.matches));
  }
  if (leagueCount) console.log(`リーグ試合ページ: ${leagueCount}`);
} catch(e){ console.warn('リーグページ生成でエラー:', e.message); }

// ===== クラブ図鑑ページ サイドレール用データ（リーグJSONから一度だけ計算） =====
// SLUG2LEAGUE: clubSlug -> leagueCode / RAIL_TABLE: code -> 順位表(pos付き) / CLUB_HL: clubSlug -> ハイライト新しい順
const SLUG2LEAGUE = {};
const RAIL_TABLE = {};
const CLUB_HL = {};
const CLUB_NEXT = {};
const DATA_SLUG_BY_JA = {};
const RAIL_UPDATED = {};
const LEAGUE_RECENT = {};   // code -> 動画あり試合（新しい順）。リーグハブの「最新ハイライト」用
const LEAGUE_UPCOMING = {}; // code -> 未消化試合（日付昇順）。リーグハブの「次節の試合日程」用
const MATCH_REDIR = {};     // videoId -> クリーンslug。旧「/match/<videoId>.html」URL（索引・ブックマーク由来）を正規ページへ404ページから誘導する
// SLUG2LEAGUE の優先度：国内リーグ(2) > リーグフェーズのある国際大会(1) > 勝ち抜き/代表戦(0＝順位の割当に使わない)。
// 同順位なら新しいシーズンのファイルを優先。従来はファイル名順で「最後に読んだ大会」が勝ち、
// CL/EL出場クラブの「今シーズン何位？」FAQ・順位レールが国内リーグ名のまま欧州大会の順位を表示していた（例: ポルト「プリメイラ・リーガ22位」）。
const RAIL_CUP_CODES = new Set(['cl','el','conference','acl']);
const RAIL_SKIP_CODES = new Set(['carabao','nations','jpn']);
const SLUG2LEAGUE_RANK = {};
const RAIL_TABLE_YEAR = {};
const RAIL_JA_RANK = {};
const RAIL_SLUG_BY_JA = {};   // 日本語名→データ側slug（順位引き当て専用。国内リーグ・最新シーズン優先。DATA_SLUG_BY_JA は英語名表示にも使うため別管理）
// 旧シーズンのファイルは -1（他に何も無いときだけの表示用フォールバック。順位表は最新シーズンなので行は引き当たらない）
const railPri = code => RAIL_SKIP_CODES.has(code) ? -2 : RAIL_CUP_CODES.has(code) ? 1 : 2;
const railBetter = (cur, pri, year) => !cur || cur.pri < pri || (cur.pri === pri && cur.year <= year);
const setSlugLeague = (slug, code, year, latest = true) => {
  const pri = latest ? railPri(code) : Math.min(railPri(code), -1);
  if (!railBetter(SLUG2LEAGUE_RANK[slug], pri, year)) return;
  SLUG2LEAGUE_RANK[slug] = { pri, year }; SLUG2LEAGUE[slug] = code;
};
const setRailJa = (ja, slug, code, year, latest = true) => {
  const pri = latest ? railPri(code) : Math.min(railPri(code), -1);
  if (!railBetter(RAIL_JA_RANK[ja], pri, year)) return;
  RAIL_JA_RANK[ja] = { pri, year }; RAIL_SLUG_BY_JA[ja] = slug;
};
// 同一大会は最新シーズンのファイルだけを順位の割当に使う（RAIL_TABLE も最新シーズンの表になるため）
const RAIL_LATEST_YEAR = {};
try { for (const f of readdirSync('data')) { const m = /^league-([a-z0-9]+)-(\d{4})\.json$/.exec(f); if (m && !(RAIL_LATEST_YEAR[m[1]] >= +m[2])) RAIL_LATEST_YEAR[m[1]] = +m[2]; } } catch(e){}
try {
  for (const f of readdirSync('data').filter(n=>/^league-[a-z0-9]+-\d{4}\.json$/.test(n))){
    let j; try { j = JSON.parse(readFileSync(`data/${f}`,'utf8')); } catch(e){ continue; }
    const code = j.code; if(!code) continue;
    const L = { code };
    const fileYear = +(/-(\d{4})\.json$/.exec(f)||[0,0])[1];
    if (j.updated) RAIL_UPDATED[code] = String(j.updated);
    const tbl = {};
    const row = (slug,name)=> tbl[slug] || (tbl[slug]={slug,name,played:0,w:0,d:0,l:0,gf:0,ga:0,gd:0,pts:0});
    for (const mt of (j.matches||[])){
      const hs = mt.homeSlug || teamSlug(mt.home), as = mt.awaySlug || teamSlug(mt.away);
      const latestFile = fileYear === RAIL_LATEST_YEAR[(/^league-([a-z0-9]+)-/.exec(f)||[])[1]];
      if (hs) { setSlugLeague(hs, code, fileYear, latestFile); if (mt.home) setRailJa(mt.home, hs, code, fileYear, latestFile); }
      if (as) { setSlugLeague(as, code, fileYear, latestFile); if (mt.away) setRailJa(mt.away, as, code, fileYear, latestFile); }
      if (hs && mt.home) DATA_SLUG_BY_JA[mt.home] = hs;   // 日本語名→データ側slug（クラブ図鑑slugとのズレを自動解決）
      if (as && mt.away) DATA_SLUG_BY_JA[mt.away] = as;
      if (mt.videoId){
        const ms = leagueSlug(mt, L);
        if(!MATCH_REDIR[mt.videoId]) MATCH_REDIR[mt.videoId] = ms;   // 旧videoId URL → 正規クリーンslug（404ページの自動リダイレクト用）
        (LEAGUE_RECENT[code]=LEAGUE_RECENT[code]||[]).push({ home:mt.home, away:mt.away, matchday:mt.matchday, dateUTC:mt.dateUTC||'', videoId:mt.videoId, ms, group:mt.group||'' });
        if (hs) (CLUB_HL[hs]=CLUB_HL[hs]||[]).push({ videoId:mt.videoId, dateUTC:mt.dateUTC||'', opp:mt.away, ha:'H', ms });
        if (as) (CLUB_HL[as]=CLUB_HL[as]||[]).push({ videoId:mt.videoId, dateUTC:mt.dateUTC||'', opp:mt.home, ha:'A', ms });
      }
      if (!mt.finished && mt.dateUTC){
        (LEAGUE_UPCOMING[code]=LEAGUE_UPCOMING[code]||[]).push({ home:mt.home, away:mt.away, matchday:mt.matchday, dateUTC:mt.dateUTC, homeSlug:hs, awaySlug:as });
      }
      const sc = /^(\d+)\s*-\s*(\d+)$/.exec(mt.score||'');
      if (mt.finished && sc && hs && as){
        const gh=+sc[1], ga=+sc[2], rh=row(hs,mt.home), ra=row(as,mt.away);
        rh.played++; ra.played++; rh.gf+=gh; rh.ga+=ga; ra.gf+=ga; ra.ga+=gh;
        if(gh>ga){ rh.w++; rh.pts+=3; ra.l++; }
        else if(gh<ga){ ra.w++; ra.pts+=3; rh.l++; }
        else { rh.d++; ra.d++; rh.pts++; ra.pts++; }
      }
    }
    const rows = Object.values(tbl);
    rows.forEach(r=>{ r.gd = r.gf - r.ga; });
    rows.sort((a,b)=> b.pts-a.pts || b.gd-a.gd || b.gf-a.gf || String(a.name).localeCompare(String(b.name),'ja'));
    rows.forEach((r,i)=>{ r.pos = i+1; });
    if (!RAIL_TABLE_YEAR[code] || RAIL_TABLE_YEAR[code] <= fileYear){ RAIL_TABLE[code] = rows; RAIL_TABLE_YEAR[code] = fileYear; }   // 同一大会の旧シーズンで上書きしない
  }
  for (const s in CLUB_HL){ CLUB_HL[s].sort((a,b)=> String(b.dateUTC).localeCompare(String(a.dateUTC))); }
  for (const c in LEAGUE_RECENT){ LEAGUE_RECENT[c].sort((a,b)=> String(b.dateUTC).localeCompare(String(a.dateUTC))); }
  for (const c in LEAGUE_UPCOMING){ LEAGUE_UPCOMING[c].sort((a,b)=> String(a.dateUTC).localeCompare(String(b.dateUTC))); }
  // CLUB_NEXT: クラブslug → 最も近い「今日以降」の試合（クラブページの左レール「次の試合」用）
  { const cut = new Date(`${TODAY}T00:00:00+09:00`).getTime();
    for (const c in LEAGUE_UPCOMING) for (const m of LEAGUE_UPCOMING[c]){
      const t = new Date(m.dateUTC).getTime(); if (isNaN(t) || t < cut) continue;
      if (m.homeSlug && !CLUB_NEXT[m.homeSlug]) CLUB_NEXT[m.homeSlug] = { opp:m.away, ha:'H', dateUTC:m.dateUTC, matchday:m.matchday, code:c };
      if (m.awaySlug && !CLUB_NEXT[m.awaySlug]) CLUB_NEXT[m.awaySlug] = { opp:m.home, ha:'A', dateUTC:m.dateUTC, matchday:m.matchday, code:c };
    } }
} catch(e){ console.warn('サイドレール用データ計算でエラー:', e.message); }

// 旧「/match/<videoId>.html」URL → 正規クリーンslug のリダイレクトマップを書き出す。
// 五大リーグ等の試合は過去にvideoId形式URLで存在した経緯があり、現在はクリーンslug（例 bl-2526-md4-…）に統一済み。
// 索引・ブックマーク由来の旧URLへのアクセスを 404ページ（site/404.html）が参照して正規ページへ自動誘導する。
try { writeFileSync('site/match-redirects.json', JSON.stringify(MATCH_REDIR)+'\n'); }
catch(e){ console.warn('match-redirects書込失敗:', e.message); }

// 得点王ランキング（data/topscorers-<code>.json ＝ fetch-scorers.mjs が football-data から取得）。code -> [{rank,name,team,goals,assists,apps,nat}]
const TOPSCORERS = {};
try { for(const f of readdirSync('data').filter(n=>/^topscorers-[a-z0-9]+\.json$/.test(n))){ let j; try{ j=JSON.parse(readFileSync(`data/${f}`,'utf8')); }catch{ continue; } if(j && j.code && Array.isArray(j.scorers)) TOPSCORERS[j.code]=j.scorers; } } catch(e){}

// 日付を日本時間の YYYY/MM/DD に（ネタバレ防止の右レール表示用）
function railJstYmd(iso){
  if(!iso) return '';
  const d = new Date(iso); if(isNaN(d.getTime())) return '';
  const t = new Date(d.getTime() + 9*3600*1000);
  return `${t.getUTCFullYear()}/${String(t.getUTCMonth()+1).padStart(2,'0')}/${String(t.getUTCDate()).padStart(2,'0')}`;
}
// 日程表示用：日本時間の「M/D(曜) HH:MM」。キックオフ時刻が0:00（＝時刻未確定）なら日付のみ。
function fixtureJst(iso){
  if(!iso) return '';
  const d = new Date(iso); if(isNaN(d.getTime())) return '';
  const t = new Date(d.getTime() + 9*3600*1000);
  const w = '日月火水木金土'[t.getUTCDay()];
  const hh = t.getUTCHours(), mm = t.getUTCMinutes();
  const base = `${t.getUTCMonth()+1}/${t.getUTCDate()}(${w})`;
  return (hh===0 && mm===0) ? base : `${base} ${String(hh).padStart(2,'0')}:${String(mm).padStart(2,'0')}`;
}
// クラブ図鑑のslug と 試合データ側slug がずれるクラブの別名対応（レールのデータ引き当て用）。
const RAIL_ALIAS = { 'fc-barcelona':'barcelona', 'real-sociedad':'real-sociedad-futbol',
  'bayern-munich':'bayern', 'borussia-dortmund':'dortmund', 'rb-leipzig':'leipzig',
  'eintracht-frankfurt':'frankfurt', 'mainz-05':'mainz', 'werder-bremen':'bremen',
  'as-monaco':'monaco', 'psg':'paris-saint-germain', 'marseille':'olympique-marseille',
  'ac-milan':'milan', 'inter':'internazionale-milano', 'as-roma':'roma', 'fiorentina':'acf-fiorentina',
  // J1：クラブ図鑑slug → 試合データ側の短縮slug（ハイライト/次の試合レールと本文グリッドの引き当て用）
  'vissel-kobe':'kobe', 'urawa-reds':'urawa', 'yokohama-f-marinos':'yokohama-fm',
  'kawasaki-frontale':'kawasaki', 'sanfrecce-hiroshima':'hiroshima', 'kashiwa-reysol':'kashiwa' };
// PAGE2DATA: クラブ図鑑slug → データ側slug を自動解決（既存一致→手動別名→日本語名一致 の順）。
// slug表記ゆれ（例: fc-barcelona→barca, olympique-lyonnais→olympique-lyon）でも順位表・ハイライト・次の試合の各レールが引き当たる。
const PAGE2DATA = {};
{
  // 現行シーズンの順位表slugのみを「有効slug集合」とする（CLUB_HL等の旧シーズンslugは混ぜない＝手動別名の誤ヒット防止）。
  const DATA_SLUGS = new Set();
  for (const c in RAIL_TABLE) for (const r of RAIL_TABLE[c]) DATA_SLUGS.add(r.slug);
  for (const [nm,info] of Object.entries(CLUBS)){
    const ps = info && info.slug; if(!ps || PAGE2DATA[ps]) continue;
    const byJa = RAIL_SLUG_BY_JA[nm] || DATA_SLUG_BY_JA[nm];   // 日本語名一致＝現行データ準拠でもっとも信頼できる（国内リーグ・最新シーズン優先）
    // 候補（slug一致→日本語名一致→手動別名）のうち、国内リーグの順位表にいるものを優先（同格なら従来の順）
    const cands = [ps, byJa, RAIL_ALIAS[ps]].filter(c => c && DATA_SLUGS.has(c));
    const pri = c => (SLUG2LEAGUE_RANK[c]||{pri:-9}).pri;
    const ds = cands.length ? cands.reduce((a,c) => pri(c) > pri(a) ? c : a) : (byJa || '');
    if (ds) PAGE2DATA[ps] = ds;
  }
}
const railSlug = s => PAGE2DATA[s] || RAIL_ALIAS[s] || s;
// 左レール：順位表（対象クラブ中心・前後数行）
function railStandings(clubSlug){
  clubSlug = railSlug(clubSlug);
  const code = SLUG2LEAGUE[clubSlug];
  const rows = code && !RAIL_SKIP_CODES.has(code) && RAIL_TABLE[code];
  if(!rows || !rows.length) return '';
  const idx = rows.findIndex(r=>r.slug===clubSlug);
  if(idx<0) return '';
  let lo = Math.max(0, idx-2), hi = Math.min(rows.length-1, idx+2);
  while(hi-lo<4 && (lo>0||hi<rows.length-1)){ if(lo>0) lo--; else hi++; }
  const body = rows.slice(lo,hi+1).map(r=>{
    const me = r.slug===clubSlug;
    return `<tr class="${me?'rt-me':''}"><td class="rt-pos">${r.pos}</td><td class="rt-club">${esc(r.name)}</td><td>${r.played}</td><td>${r.gd>0?'+':''}${r.gd}</td><td class="rt-pts">${r.pts}</td></tr>`;
  }).join('');
  const upd = RAIL_UPDATED[code] ? `<div class="rail-upd">更新 ${esc(String(RAIL_UPDATED[code]).slice(0,10))}</div>` : '';
  const hub = (LEAGUE_META[code]||{}).hub;
  const more = hub ? `<a class="rail-more" href="../${hub}">リーグ全体を見る →</a>` : '';
  return `<div class="rail-card"><div class="rail-h">📊 順位表（現在）</div><table class="rail-table"><thead><tr><th>#</th><th>クラブ</th><th>試</th><th>得失</th><th>点</th></tr></thead><tbody>${body}</tbody></table>${upd}${more}</div>`;
}
// 左レール：次の試合（CLUB_NEXT＝リーグJSONの未消化・最も近い試合）。共有CSSは増やさずインライン装飾。
function railNextMatch(clubSlug){
  clubSlug = railSlug(clubSlug);
  const n = CLUB_NEXT[clubSlug];
  if(!n) return '';
  const meta = LEAGUE_META[n.code] || {};
  const when = fixtureJst(n.dateUTC);
  const vs = n.ha==='H' ? 'vs' : '@';
  const md = n.matchday!=null ? `第${n.matchday}節` : '';
  const hub = meta.hub ? `<a class="rail-more" href="../${meta.hub}">日程をすべて見る →</a>` : '';
  return `<div class="rail-card"><div class="rail-h">⚽ 次の試合</div>`
    + `<div style="padding:2px 2px 4px"><div style="font-size:12px;color:var(--muted)">${esc(when)}${md?'・'+esc(md):''}</div>`
    + `<div style="font-weight:800;font-size:15px;margin-top:3px">${esc(vs)} ${esc(n.opp)}</div>`
    + `<div style="font-size:11.5px;color:var(--muted);margin-top:2px">${esc(meta.jp||'')}${n.ha==='H'?'（ホーム）':'（アウェイ）'}</div></div>${hub}</div>`;
}
// 左レール：フォーメーション（DEEP[name].formation があれば）
function railFormation(name){
  const d = DEEP[name];
  if(!d || !d.formation) return '';
  return `<div class="rail-card"><div class="rail-h">🧩 フォーメーション</div><div class="rail-form">${formationSVG(d.formation)}<div><div class="rail-form-no">${esc(d.formation)}</div><div class="rail-form-cap">代表的な布陣</div></div></div></div>`;
}
// 左レール：基本データ（CLUBS[name].info から簡潔に）
function railFacts(info, flag){
  const rows = [['国・リーグ', `${flag} ${esc(info.country)}／${esc(info.league)}`], ['創設', `${esc(String(info.founded))}年`]];
  if(info.stadium) rows.push(['本拠地', esc(info.stadium)]);
  if(info.honors) rows.push(['主なタイトル', esc(info.honors)]);
  return `<div class="rail-card"><div class="rail-h">📋 基本データ</div><table class="rail-facts">${rows.map(r=>`<tr><th>${r[0]}</th><td>${r[1]}</td></tr>`).join('')}</table></div>`;
}
// 右レール：最新ハイライト（新しい順・最大12・スコアは出さない）
function railHighlights(clubSlug){
  // ハイライトrailは従来の解決（RAIL_ALIAS）を維持。railSlugは現行シーズンslugを優先するため、
  // 旧シーズンに紐づく既存ハイライトが減る場合があり、ここでは既存挙動を変えない（次の試合・順位表のみ改善）。
  clubSlug = RAIL_ALIAS[clubSlug] || clubSlug;
  const hl = (CLUB_HL[clubSlug]||[]).slice(0,12);
  const head = `<div class="rail-h">🎬 最新ハイライト</div>`;
  if(!hl.length) return `<div class="rail-card">${head}<p class="rail-empty">まだハイライトはありません</p></div>`;
  const cards = hl.map(h=>`<a class="hl-card" href="../match/${h.ms}.html"><img class="hl-thumb" src="https://i.ytimg.com/vi/${h.videoId}/mqdefault.jpg" alt="" loading="lazy"><div class="hl-meta"><div class="hl-date">${railJstYmd(h.dateUTC)}</div><div class="hl-opp">${h.ha==='H'?'vs':'@'} ${esc(h.opp)}<span class="hl-ha">${h.ha}</span></div></div></a>`).join('');
  return `<div class="rail-card rail-hl">${head}<div class="hl-list">${cards}</div></div>`;
}
// ドロワー開閉（<1100px）。両ドロワーは排他、同じタブ再タップで閉じる。
const RAIL_JS = `<script>function clRail(s){var b=document.body.classList,L=b.contains('rail-left-open'),R=b.contains('rail-right-open');b.remove('rail-left-open');b.remove('rail-right-open');if(s==='left'&&!L)b.add('rail-left-open');if(s==='right'&&!R)b.add('rail-right-open');}document.addEventListener('keydown',function(e){if(e.key==='Escape')clRail('');});</script>`;

try {
  for (const f of readdirSync('data').filter(n=>/^preseason-\d{4}\.json$/.test(n))){
    const j = JSON.parse(readFileSync(`data/${f}`,'utf8'));
    (j.matches||[]).forEach(mt=>buildPreseasonMatch(mt, j.season || '2026'));
  }
  if (preseasonCount) console.log(`プレシーズン試合ページ: ${preseasonCount}`);
} catch(e){ console.warn('プレシーズンページ生成でエラー:', e.message); }

// scripts/enrich-matches.mjs（独自記事生成）用の機械可読な試合インデックスを書き出す。
// 生成側はこの一覧を入力に、記事未生成の試合だけをClaudeで前フリ記事化する。
try {
  const idx = data.filter(m=>m.id).map(m=>({
    id:m.id, teams:m.teams||[], league:m.league||'', leagueName:LG[m.league]||'',
    meta:m.meta||'', players:m.players||[], hasPreview: hasPreview(m.id)
  })).concat(LEAGUE_IDX);   // W杯/クラブ＋五大リーグ全試合
  writeFileSync('data/matches-index.json', JSON.stringify(idx,null,2)+'\n');
} catch(e){ console.warn('matches-index書込失敗:', e.message); }

// ========================= 国・クラブ個別ページ =========================
const ENTITY_PAGES = PAGE_OF; // name -> "country/slug.html"|"club/slug.html"

// フォーメーションをピッチ図(SVG)に描画（GK＋各ライン）。色はCSS変数で。
function formationSVG(form){
  const lines=(form||'').split('-').map(n=>parseInt(n,10)).filter(n=>n>0);
  if(!lines.length) return '';
  const W=200,H=268,top=46,bot=212,n=lines.length, dots=[[W/2,H-16]];
  lines.forEach((cnt,li)=>{ const y= n>1 ? bot-li*((bot-top)/(n-1)) : (top+bot)/2; for(let i=0;i<cnt;i++) dots.push([(i+1)/(cnt+1)*W,y]); });
  const pitch=`<rect class="ln" x="5" y="5" width="${W-10}" height="${H-10}" rx="10"/><line class="ln" x1="5" y1="${H/2}" x2="${W-5}" y2="${H/2}"/><circle class="ln" cx="${W/2}" cy="${H/2}" r="20"/><rect class="ln" x="${W/2-30}" y="5" width="60" height="30"/><rect class="ln" x="${W/2-30}" y="${H-35}" width="60" height="30"/>`;
  const cs=dots.map(([x,y])=>`<circle class="dot" cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="8" fill="#2746c9" stroke="#fff" stroke-width="2"/>`).join('');
  // fill/stroke はインライン属性でも持たせる：article.css 未読込（キャッシュ/file:///デプロイ漏れ）でも黒塗りにならない保険。CSSが読まれていれば .ln/.dot がテーマ色で上書きする。
  return `<svg class="formsvg" width="138" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="代表的なフォーメーション ${form}" fill="none" stroke="#d3dcf0" stroke-width="1.5">${pitch}${cs}</svg>`;
}
// 「深掘り」セクション（DEEPがある場合のみ）
function deepSection(name, isClub){
  const d = DEEP[name]; if(!d) return '';
  let h = '<h2 class="lined">深掘り</h2><div class="deep">';
  if(d.formation) h += `<div class="form-card">${formationSVG(d.formation)}<div class="form-meta"><div class="form-no">${esc(d.formation)}</div><div class="form-cap">代表的なフォーメーション</div>${d.era?`<div class="form-era">${esc(d.era)}</div>`:''}</div></div>`;
  if(d.style) h += `<p class="deep-style">${esc(d.style)}</p>`;
  if(d.legends&&d.legends.length) h += `<h3 class="deep-h">${isClub?'クラブのレジェンド':'歴代のレジェンド'}</h3><div class="chips">${d.legends.map(x=>`<span class="legend-chip">${esc(x)}</span>`).join('')}</div>`;
  if(d.jp&&d.jp.length) h += `<h3 class="deep-h">ゆかりの日本人選手</h3><ul class="jp-time">${d.jp.map(j=>`<li><b>${esc(j.name)}</b>${j.note?`<span>${esc(j.note)}</span>`:''}</li>`).join('')}</ul>`;
  return h+'</div>';
}

function buildCountry(name, info){
  const ms = entityMatches(name); if(!ms.length && !info) return;
  const slug = info.slug; const path=`country/${slug}.html`;
  const flag = flagImg(name);
  const url=`${DOMAIN}/${path}`;
  const ogimg = ms[0]?`https://i.ytimg.com/vi/${ms[0].id}/hqdefault.jpg`:`${DOMAIN}/og.png`;
  const dek = info.blurb[0]||'';
  // 検索結果スニペットは全国共通の定型文よりblurbの固有フック（優勝歴・伝説の一戦など）の方がCTRを稼ぎやすいため先頭に配置
  const hookSentence = (dek.match(/^[^。]*。/)||[dek])[0];
  const hook = hookSentence.length>68 ? hookSentence.slice(0,68)+'…' : hookSentence;
  const desc = `${hook}W杯2026 全${ms.length}試合の結果とハイライトを、公式映像のみ・ネタバレ防止で振り返れます。`.slice(0,120);
  const cgraph = [
    {"@type":"SportsTeam","name":name+"代表","sport":"Soccer","memberOf":{"@type":"SportsOrganization","name":info.confed},"sameAs":COUNTRY_INFO[name]?COUNTRY_INFO[name].wikiUrl:undefined},
    crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:'国（ワールドカップ）',url:`${DOMAIN}/?league=wc`},{name:name+'代表',url}])
  ];
  if(ms.length) cgraph.push(itemListLd(ms));
  // 国FAQ（GEO：歴代最高成績・連盟・ハイライト所在を事実Q&Aで。「〈国〉 ワールドカップ 最高成績」等のinformationalクエリ向け）
  const cfaq = [];
  cfaq.push({ q:`${name}代表のワールドカップ最高成績は？`, a:`${name}代表のW杯最高成績は${info.peak}です。所属連盟は${info.confed}${info.talent?`、主なタレントは${info.talent}`:''}。` });
  // 優勝経験国は「〈国〉 ワールドカップ 優勝回数」等の質問形クエリが急増することがあるため、文言に完全一致するFAQを追加
  const peakWinMatch = info.peak.match(/^優勝(\d+)?回?（(.+)）$/);
  if(peakWinMatch){
    const winCount = peakWinMatch[1] ? Number(peakWinMatch[1]) : 1;
    cfaq.push({ q:`${name}代表はワールドカップで何回優勝していますか？`, a:`${name}代表はこれまでにFIFAワールドカップで${winCount}回優勝しています（${peakWinMatch[2]}）。` });
  }
  if(ms.length) cfaq.push({ q:`${name}代表のハイライト動画はどこで見られる？`, a:`Football Highlights Compassが、公式・権利元が公開している${name}代表のFIFAワールドカップ2026ハイライト（全${ms.length}試合）を、スコアを隠したネタバレ防止表示でまとめています。` });
  cgraph.push(faqLd(cfaq));
  // W杯2026は閉幕済み。検索需要は「日程（これから）」→「結果・歴代・振り返り」へ移行しているため、titleから"試合日程"を外し
  // 「結果・歴代成績・ハイライト」を前面に出す。「国名 ワールドカップ 歴代」系のinformationalクエリにも噛み合わせる。
  // titleは検索結果でのピクセル幅切れ防止のためブランド名サフィックスを外し簡潔に（og:titleは従来通りの長さでOK）
  const peakInTitle = info.peak.length<=18 ? info.peak : null;
  const cTitle = peakInTitle
    ? `${name}代表｜歴代${peakInTitle}・W杯2026ハイライト`
    : `${name}代表｜W杯2026 結果・ハイライト・歴代成績`;
  const cOgTitle = peakInTitle
    ? `${name}代表｜歴代最高${peakInTitle}・W杯2026 結果とハイライト`
    : `${name}代表｜W杯2026 結果・ハイライト・歴代成績`;
  const head = HEAD({ title:cTitle, ogtitle:cOgTitle, desc, url, ogimg, modified:`${TODAY}T12:00:00+09:00`, jsonld:cgraph });
  const blurbHtml = info.blurb.map(p=>`<p>${esc(p)}</p>`).join('');
  const factHtml = `<div class="factcard"><table>
    <tr><th>所属連盟</th><td>${esc(info.confed)}</td></tr>
    <tr><th>W杯最高成績</th><td>${esc(info.peak)}</td></tr>
    ${info.talent?`<tr><th>主なタレント</th><td>${esc(info.talent)}</td></tr>`:''}
  </table></div>`;
  const list = ms.length?collapsible(`${esc(name)}の公式ハイライト（${ms.length}試合）`, `<div class="mcards">${ms.slice(0,30).map(m=>matchCard(m, m.meta)).join('')}</div>`):'';
  // 関連：同連盟の他国
  const sameConfed = Object.entries(COUNTRIES).filter(([n,i])=>n!==name && i.confed===info.confed && entityMatches(n).length>0).slice(0,12);
  const related = sameConfed.length?`<h2>同じ連盟の国</h2><div class="chips">${sameConfed.map(([n,i])=>`<a href="../country/${i.slug}.html">${flagImg(n)}${esc(n)}</a>`).join('')}</div>`:'';
  // W杯閉幕後は欧州クラブが新シーズン開幕。国別ページ（サイト最大の露出面）から新シーズンのクラブ/リーグ面へ内部リンクで送客し、権威を再分配する。
  const clubBridge = LEAGUE_LIST.length?`<h2>クラブのハイライトも</h2><p style="font-size:12px;margin:2px 0 8px;opacity:.75">W杯のあとは欧州クラブの新シーズン。公式ハイライトはこちら。</p><div class="chips">${LEAGUE_LIST.map(h=>`<a href="../league/${h.slug}.html">${esc(h.name)}</a>`).join('')}</div>`:'';
  const out = head + TOPBAR + `<article class="post entity">
  ${crumb([{label:'トップ',href:'../'},{label:'国（ワールドカップ）'},{label:name}])}
  <p class="kicker">${flag} ${esc(info.confed)}</p>
  <div class="ehero"><div class="ei"><span class="crest">${flag||'🌍'}</span><div><h1>${esc(name)}代表</h1><div class="esub">FIFAワールドカップ26 ／ 最高成績：${esc(info.peak)}</div></div></div></div>
  <p class="dek">${esc(dek)}</p>
  <div class="ent-grid">
    <div class="ent-main">
      <div class="post-body">${info.blurb.slice(1).map(p=>`<p>${esc(p)}</p>`).join('')}${SECTIONS[name]?`<h2 class="lined">${esc(name)}代表の歴史とW杯の歩み</h2><p>${esc(SECTIONS[name])}</p>`:''}</div>
      ${aboutBlock(name+'代表', COUNTRY_INFO[name])}
      ${deepSection(name,false)}
    </div>
    <aside class="ent-side">${factHtml}${guideLinksFor(name)}${streamCta(labelToCode(info.league)||'_dazn')}${related}${clubBridge}</aside>
  </div>
  ${AD}
  ${list}
  ${cfaq.length?`${FAQ_STYLE}${faqBlock(cfaq)}`:''}
  ` + FOOTER();
  writeFileSync(`site/${path}`, out);
}

function buildClub(name, info){
  const ms = entityMatches(name); const slug=info.slug; const path=`club/${slug}.html`;
  const flag = flagImg2(info.iso);
  const crestUrl = CREST[info.slug];
  const crestHtml = crestUrl ? `<img class="crestimg" src="${crestUrl}" alt="${escA(name)}のエンブレム" loading="lazy">` : (flag||'🛡️');
  const url=`${DOMAIN}/${path}`;
  const ogimg = crestUrl || (ms[0]?`https://i.ytimg.com/vi/${ms[0].id}/hqdefault.jpg`:`${DOMAIN}/og.png`);
  const dek = info.blurb[0]||'';
  // 検索結果スニペットは全クラブ共通の定型文よりblurbの固有フック（タイトル歴・著名選手など）の方がCTRを稼ぎやすいため先頭に配置（国ページと同じ手法）
  const hookSentence = (dek.match(/^[^。]*。/)||[dek])[0];
  const hook = hookSentence.length>60 ? hookSentence.slice(0,60)+'…' : hookSentence;
  const desc = `${hook}${info.league}の最新ハイライト動画・試合結果・順位表を、公式映像のみ・ネタバレ防止で。`.slice(0,120);
  const clgraph = [
    {"@type":"SportsTeam","name":name,"sport":"Soccer","foundingDate":String(info.founded),"location":info.country,"sameAs":CLUB_INFO[slug]?CLUB_INFO[slug].wikiUrl:undefined},
    crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:'クラブ',url:DOMAIN+'/'},{name:name,url}])
  ];
  if(ms.length) clgraph.push(itemListLd(ms));
  // クラブFAQ（GEO/リッチリザルト：順位・次の試合・ハイライト入手先を実データQ&Aで。AI検索が引用しやすい最新の事実）
  const cfaq = [];
  let cupStandLink = '';   // 欧州大会のリーグフェーズ順位でランクされるクラブ（例: ポルト）は大会ハブの順位表へ誘導（「クラブ 順位」クエリの意図に対応）
  { const ds = railSlug(slug); const code = SLUG2LEAGUE[ds]; const rows = code && RAIL_TABLE[code];
    const row = rows && rows.find(r=>r.slug===ds);
    // 国内リーグのデータが無いクラブは欧州大会等の表になるため、大会名はデータ側（LEAGUE_META）から取る
    const isCup = RAIL_CUP_CODES.has(code);
    const compName = (isCup && LEAGUE_META[code]) ? `${LEAGUE_META[code].jp}（リーグフェーズ）` : info.league;
    const cupHub = isCup ? (LEAGUE_HUBS.find(x=>x.code===code)||null) : null;
    if(row && !RAIL_SKIP_CODES.has(code)){
      // 大会全体の順位表はクラブページには無いので、カップ戦ランク時は大会ハブの順位表へ案内する（クラブページに表がある国内リーグとは文言を変える）
      const where = (cupHub && cupHub.slug && LEAGUE_META[code]) ? `最新の順位表は${LEAGUE_META[code].jp}の大会ページに掲載しています。` : `最新の順位表は${name}ページに掲載しています。`;
      cfaq.push({ q:`${name}は今シーズン何位？`, a:`${TODAY}時点で${compName}${row.pos}位（勝点${row.pts}・${row.played}試合・得失点差${row.gd>0?'+':''}${row.gd}）。${where}` });
      if(cupHub && cupHub.slug && LEAGUE_META[code]) cupStandLink = `<p style="margin:2px 0 10px"><a href="../league/${cupHub.slug}.html"><b>🏆 ${esc(LEAGUE_META[code].jp)} リーグフェーズ順位表（${esc(name)}は${row.pos}位）→</b></a></p>`;
    }
    const nx = CLUB_NEXT[ds];
    if(nx){ const mm=LEAGUE_META[nx.code]||{}; cfaq.push({ q:`${name}の次の試合はいつ？`, a:`次戦は${fixtureJst(nx.dateUTC)}（日本時間）、${nx.ha==='H'?'ホームで':'アウェイで'}${nx.opp}と対戦予定です${mm.jp?`（${mm.jp}${nx.matchday!=null?` 第${nx.matchday}節`:''}）`:''}。` }); }
    cfaq.push({ q:`${name}のハイライト動画はどこで見られる？`, a:`Football Highlights Compassが、公式・権利元が公開している${name}の試合ハイライトのみを、スコアを隠したネタバレ防止表示でまとめています。各試合ページから公式映像へ移動できます。` });
  }
  // オーナー・資本・経営の特色（data/club-owners.json）。他サイトにない“色”＝滞在時間・GEO引用に効く。
  const own = OWNERS[slug];
  const ownerSection = own ? `<div class="cl-wrap" style="margin-top:20px"><h2 class="lined">オーナー・経営の特色</h2>
    <div class="factcard"><table>
      <tr><th>現オーナー</th><td>${esc(own.owner)}</td></tr>
      ${own.since?`<tr><th>現体制</th><td>${esc(String(own.since))}年〜</td></tr>`:''}
      ${own.type?`<tr><th>資本の性格</th><td>${esc(own.type)}</td></tr>`:''}
    </table></div>
    ${own.character?`<p style="margin:10px 0 4px"><b>特色・傾向：</b>${esc(own.character)}</p>`:''}
    ${own.history?`<p style="font-size:13px;opacity:.85"><b>歴代オーナーの流れ：</b>${esc(own.history)}</p>`:''}
    <p class="stand-note">※ 資本情報は${esc(OWNERS_UPDATED||'公開情報')}時点にもとづく（売却等で変わる場合あり）。</p></div>` : '';
  if(own){ cfaq.push({ q:`${name}のオーナー（経営）は誰？どんな特色？`, a:`${own.owner}${own.since?`（${own.since}年〜）`:''}。${own.character||''}` }); }
  // 最新ニュース（data/club-news.json＝Google News RSS）。見出しは結果に触れ得るので「結果注意」ラベル＋既定折りたたみ。
  const news = CLUB_NEWS[slug];
  const newsSection = (news && news.items && news.items.length) ? (()=>{
    const rel = iso8601 => { if(!iso8601) return ''; const days = Math.floor((Date.now()-new Date(iso8601).getTime())/86400000); if(isNaN(days)) return ''; return days<=0?'今日':days===1?'昨日':days<7?`${days}日前`:days<30?`${Math.floor(days/7)}週間前`:`${Math.floor(days/30)}か月前`; };
    const rows = news.items.slice(0,8).map(it=>`<li class="clnews-i"><a href="${escA(it.u)}" target="_blank" rel="noopener nofollow">${esc(it.t)}</a><span class="clnews-m">${it.src?esc(it.src):''}${it.d?` ・ ${rel(it.d)}`:''}</span></li>`).join('');
    const upd = news.updated ? new Date(news.updated).toISOString().slice(0,10) : '';
    const css = `<style>.clnews-list{list-style:none;margin:12px 0 4px;padding:0}.clnews-i{padding:9px 2px;border-bottom:1px solid var(--line);display:flex;flex-direction:column;gap:3px}.clnews-i a{color:var(--accent);text-decoration:none;font-weight:700;font-size:14px;line-height:1.5}.clnews-i a:hover{text-decoration:underline}.clnews-m{color:var(--muted);font-size:11.5px}.clnews-warn{font-size:11px;font-weight:600;color:#b45309;background:#fef3c7;border-radius:4px;padding:1px 7px;margin-left:2px}:root:not([data-theme="light"]) .clnews-warn{background:#3a2c07;color:#fcd34d}@media(prefers-color-scheme:dark){:root:not([data-theme="light"]) .clnews-warn{background:#3a2c07;color:#fcd34d}}:root[data-theme="dark"] .clnews-warn{background:#3a2c07;color:#fcd34d}</style>`;
    return `${css}<div class="cl-wrap" style="margin-top:20px"><details class="m-collapse clnews"><summary>📰 ${esc(name)}の最新ニュース <span class="clnews-warn">結果・スコアに触れる場合あり</span><span class="mc-ico"></span></summary>
      <ul class="clnews-list">${rows}</ul>
      <p class="stand-note">出典: Google ニュース（各媒体の見出し・リンク）。見出しは外部サイトへ移動します。${upd?`更新: ${upd}`:''}</p></details></div>`;
  })() : '';
  // クラブ概要（Wikipedia日本語版の導入部）。手書きblurbに百科事典的な厚みを足す。CC BY-SA なので出典＋リンク必須。
  const cinfo = CLUB_INFO[slug];
  const infoSection = (cinfo && cinfo.extract && cinfo.extract.length >= 30) ? (()=>{
    const facts = [];
    if (cinfo.capacity) facts.push(`収容 ${Number(cinfo.capacity).toLocaleString('en-US')}人`);
    if (cinfo.website) facts.push(`<a href="${escA(String(cinfo.website).replace(/^http:\/\//i,'https://'))}" target="_blank" rel="noopener nofollow">公式サイト</a>`);
    const factLine = facts.length ? `<p class="clabout-facts">${facts.join('　・　')}</p>` : '';
    const css = `<style>.clabout{margin-top:22px}.clabout>summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:8px;font-size:1.18em;font-weight:800;color:var(--ink);padding-top:14px;border-top:2px solid var(--ink)}.clabout>summary::-webkit-details-marker{display:none}.clabout-body{font-size:14px;line-height:1.85;margin:12px 0 4px}.clabout-facts{font-size:12.5px;color:var(--muted);margin:6px 0}</style>`;
    return `${css}<div class="cl-wrap"><details class="clabout" open><summary>📖 ${esc(name)}とは<span class="mc-ico"></span></summary>
      <p class="clabout-body">${esc(cinfo.extract)}</p>${factLine}
      <p class="stand-note">出典: <a href="${escA(cinfo.wikiUrl)}" target="_blank" rel="noopener">Wikipedia「${esc(cinfo.title)}」</a>（CC BY-SA）。最新の詳細はリンク先で。</p></details></div>`;
  })() : '';
  // ライバル・ダービー（data/club-derbies.json）。相手クラブページへ相互リンク。
  const derbies = DERBIES_BY_SLUG[slug] || [];
  const derbySection = derbies.length ? `<div class="cl-wrap" style="margin-top:20px"><h2 class="lined">ライバル・ダービー</h2>
    <ul style="list-style:none;margin:8px 0 2px;padding:0">${derbies.map(d=>`<li style="padding:7px 2px;border-bottom:1px solid var(--line);font-size:14px"><b>${esc(d.name)}</b> — <a href="../club/${d.opp}.html">${esc(d.oppName)}</a></li>`).join('')}</ul></div>` : '';
  if(derbies.length){ cfaq.push({ q:`${name}のライバル（ダービー）は？`, a:`${derbies.map(d=>`${d.oppName}戦（${d.name}）`).join('、')}が知られています。` }); }
  if(cfaq.length) clgraph.push(faqLd(cfaq));
  // titleは検索結果でのピクセル幅切れ防止のためブランド名サフィックスを外し簡潔に（og:titleは従来通り）
  const head = HEAD({ title:`${name} 試合結果・順位・ハイライト動画｜${info.league}`, ogtitle:`${name}｜${info.league} 試合結果・ハイライト`, desc, url, ogimg, modified:`${TODAY}T12:00:00+09:00`, jsonld:clgraph });
  const factHtml = `<div class="factcard"><table>
    <tr><th>国・リーグ</th><td>${flag} ${esc(info.country)}／${esc(info.league)}</td></tr>
    <tr><th>創設</th><td>${esc(String(info.founded))}年</td></tr>
    <tr><th>本拠地</th><td>${esc(info.stadium)}</td></tr>
    ${info.honors?`<tr><th>主なタイトル</th><td>${esc(info.honors)}</td></tr>`:''}
  </table></div>`;
  const list = ms.length?collapsible(`${esc(name)}の公式ハイライト（${ms.length}試合）`, `<div class="mcards">${ms.slice(0,30).map(m=>matchCard(m, m.meta)).join('')}</div>`):'';
  const sameLeague = Object.entries(CLUBS).filter(([n,i])=>n!==name && i.league===info.league).slice(0,12);
  const leagueHub = LEAGUE_LIST.find(h=>h.clubLabel===info.league);
  const leagueLink = leagueHub?`<p style="margin:2px 0 10px"><a href="../league/${leagueHub.slug}.html"><b>🇪🇺 ${esc(leagueHub.name)} の試合一覧へ →</b></a></p>`:'';
  const clubPlayers = PLAYERS_BY_CLUB[name] || [];
  const playersBlock = clubPlayers.length?`<h2>このクラブの選手</h2><div class="chips">${clubPlayers.map(p=>`<a href="../player/${p.slug}.html">${esc(p.name)}<small style="opacity:.6"> ${esc(p.pos)}</small></a>`).join('')}</div>`:'';
  const related = cupStandLink + (leagueLink?leagueLink:'') + playersBlock + (sameLeague.length?`<h2>同じリーグのクラブ</h2><div class="chips">${sameLeague.map(([n,i])=>`<a href="../club/${i.slug}.html">${esc(n)}</a>`).join('')}</div>`:'');

  // 作り込み済みクラブ（data/clubs/<slug>.html）はリッチ版で出す：ヒーロー＋動画（ページ上部）＋文中イラスト＋既存の試合一覧/関連。
  const richFile = `data/clubs/${slug}.html`;
  if (existsSync(richFile)) {
    const rich = readFileSync(richFile, 'utf8');
    const vm = rich.match(/<!--VIDEO id=(\S+) title=(.*?)-->/);
    let embed = '';
    if (vm) {
      const vid = vm[1];
      embed = `<div class="source"><div class="source-head"><span class="tag embed">▶ 応援歌・雰囲気</span><span class="name">YouTube</span></div><div class="embedwrap"><iframe id="ytf_${vid}" src="https://www.youtube-nocookie.com/embed/${vid}?enablejsapi=1" loading="lazy" title="${escA(name)} 応援歌" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe><a class="ytfb" href="https://www.youtube.com/watch?v=${vid}" target="_blank" rel="noopener"><span class="ytfb-ic">▶</span><span class="ytfb-tx">YouTubeで見る<small>雰囲気動画</small></span></a></div><a class="ytalt" href="https://www.youtube.com/watch?v=${vid}" target="_blank" rel="noopener">うまく再生できないときは ▶ YouTubeで見る</a></div>`;
    }
    const dm = rich.match(/<!--DESC ([\s\S]*?)-->/);
    // meta description は検索スニペット用に実利先頭（ハイライト・結果・順位表）で統一。
    // クラブ固有の情緒テキスト(dm)は本文側(richBody)に残す。
    const rDesc = desc;
    const richBody = rich
      .replace(/<!--CLUB[\s\S]*?-->\s*/, '')
      .replace(/<!--VIDEO id=[\s\S]*?-->\s*/, '')
      .replace(/<!--DESC[\s\S]*?-->\s*/, '')
      .replace('<!--VIDEO-->', embed);
    // 「クラブ名 リーグ名」系クエリのCTR改善：非リッチ版（#70）と同様にtitleへリーグ名を明記
    // titleは検索結果でのピクセル幅切れ防止のため簡潔に（旧: 「（歴史・本拠地・スタイル） - Football Highlights Compass」を付与＝長すぎて表示上切れていた）
    const rHead = HEAD({ title:`${name} 試合結果・順位・ハイライト動画｜${info.league}`, ogtitle:`${name}｜${info.league} クラブ図鑑`, desc:rDesc, url, ogimg, modified:`${TODAY}T12:00:00+09:00`, jsonld:clgraph });
    // 左右のサイドレール（共通CSS/JS。data/clubs/*.html は変更せず、ここでシェルを被せる）
    const leftRail = railStandings(slug) + railNextMatch(slug) + railFormation(name) + railFacts(info, flag);
    const rightRail = railHighlights(slug);
    const rOut = rHead + TOPBAR + `<div class="cl-shell">
  <aside class="cl-rail cl-rail-left" id="railLeft" aria-label="クラブ情報"><button class="rail-close" type="button" onclick="clRail('')" aria-label="閉じる">×</button>${leftRail}</aside>
  <div class="cl-center"><article class="post entity">
  ${crumb([{label:'トップ',href:'../'},{label:'クラブ'},{label:name}])}
  ${richBody}
  ${AD}
  ${list?`<div class="cl-wrap" style="margin-top:26px">${list}</div>`:''}
  <div class="cl-wrap" style="margin-top:18px">${streamCta(labelToCode(info.league)||'_dazn')}</div>
  ${ownerSection}
  ${infoSection}
  ${derbySection}
  ${newsSection}
  ${related?`<div class="cl-wrap" style="margin-top:20px">${related}</div>`:''}
  ${cfaq.length?`<div class="cl-wrap" style="margin-top:18px">${FAQ_STYLE}${faqBlock(cfaq)}</div>`:''}
  ${YTFB}
  </article></div>
  <aside class="cl-rail cl-rail-right" id="railRight" aria-label="最新ハイライト"><button class="rail-close" type="button" onclick="clRail('')" aria-label="閉じる">×</button>${rightRail}</aside>
</div>
<button class="rail-tab rail-tab-left" type="button" aria-controls="railLeft" onclick="clRail('left')">📊<span>情報</span></button>
<button class="rail-tab rail-tab-right" type="button" aria-controls="railRight" onclick="clRail('right')">🎬<span>ハイライト</span></button>
<div class="rail-ovl" id="railOvl" onclick="clRail('')"></div>
` + FOOTER() + RAIL_JS;
    writeFileSync(`site/${path}`, rOut);
    return;
  }

  const out = head + TOPBAR + `<article class="post entity">
  ${crumb([{label:'トップ',href:'../'},{label:'クラブ'},{label:name}])}
  <p class="kicker">${flag} ${esc(info.league)}</p>
  <div class="ehero"><div class="ei"><span class="crest">${crestHtml}</span><div><h1>${esc(name)}</h1><div class="esub">${esc(info.country)} ／ ${esc(info.league)} ／ ${esc(String(info.founded))}年創設</div></div></div></div>
  <p class="dek">${esc(dek)}</p>
  <div class="ent-grid">
    <div class="ent-main">
      <div class="post-body">${info.blurb.slice(1).map(p=>`<p>${esc(p)}</p>`).join('')}${SECTIONS[name]?`<p>${esc(SECTIONS[name])}</p>`:''}</div>
      ${deepSection(name,true)}
    </div>
    <aside class="ent-side">${factHtml}${guideLinksFor(name)}${streamCta(labelToCode(info.league)||'_dazn')}${related}</aside>
  </div>
  ${AD}
  ${list}
  ${ownerSection}
  ${infoSection}
  ${derbySection}
  ${newsSection}
  ${cfaq.length?`${FAQ_STYLE}${faqBlock(cfaq)}`:''}
  ` + FOOTER();
  writeFileSync(`site/${path}`, out);
}
function flagImg2(iso){ return iso?`<img class="flag" src="https://flagcdn.com/w40/${iso}.png" srcset="https://flagcdn.com/w80/${iso}.png 2x" alt="" loading="lazy">`:''; }

// ========================= 選手プロフィール（一枚絵・顔写真なし） =========================
// ピッチ上のポジション座標（縦向きピッチ viewBox 0 0 100 150／上が攻撃方向）
const POS_XY = { GK:[50,138], CB:[50,116], RB:[80,113], LB:[20,113], DM:[50,96], CM:[50,80], AM:[50,60], RW:[80,54], LW:[20,54], FW:[50,40], ST:[50,40] };
const POS_JA = { GK:'GK', CB:'DF', RB:'DF', LB:'DF', DM:'MF', CM:'MF', AM:'MF', RW:'MF', LW:'MF', FW:'FW', ST:'FW' };
// クラブ配色（選手のテーマ色に流用）。無ければ既定。
const CLUB_THEME = {
  'ソシエダ':['#0067b1','#ffffff'], 'ブライトン':['#0057b8','#ffffff'], 'リバプール':['#c8102e','#f6c744'], 'アーセナル':['#ef0107','#f2e9c9'],
  'モナコ':['#e63946','#ffffff'], 'スポルティング':['#2fae5f','#ffffff'], 'バイエルン':['#dc052d','#ffffff'], 'フランクフルト':['#e1000f','#111114'],
  'パルマ':['#f9c200','#0a4aa0'], 'セレッソ大阪':['#e4007f','#ffffff'], 'ミラン':['#fb090b','#0a0a0a'], 'FC東京':['#0a2472','#e60012'],
  'ヴィッセル神戸':['#8e1728','#ffffff'], '名古屋グランパス':['#e60012','#ffd200'], '川崎フロンターレ':['#00a0e9','#0a0a0a'],
  'リーズ':['#1d428a','#ffcd00'], 'マインツ':['#c3141e','#ffffff'], '横浜F・マリノス':['#004098','#e60012'], '浦和レッズ':['#e60012','#111114']
};
function pitchPosSVG(posKey){
  const xy = POS_XY[posKey] || [50,80];
  const dots = Object.entries(POS_XY);
  return `<svg viewBox="0 0 100 150" width="132" role="img" aria-label="ポジション ${esc(posKey)}" style="background:#0b7a3b;border-radius:10px">
  <rect x="3" y="3" width="94" height="144" fill="none" stroke="#ffffff" stroke-width="1" opacity="0.7"/>
  <line x1="3" y1="75" x2="97" y2="75" stroke="#ffffff" stroke-width="1" opacity="0.7"/>
  <circle cx="50" cy="75" r="12" fill="none" stroke="#ffffff" stroke-width="1" opacity="0.7"/>
  <rect x="30" y="3" width="40" height="20" fill="none" stroke="#ffffff" stroke-width="1" opacity="0.7"/>
  <rect x="30" y="127" width="40" height="20" fill="none" stroke="#ffffff" stroke-width="1" opacity="0.7"/>
  ${dots.map(([k,c])=>`<circle cx="${c[0]}" cy="${c[1]}" r="2.4" fill="#ffffff" opacity="0.32"/>`).join('')}
  <circle cx="${xy[0]}" cy="${xy[1]}" r="6.5" fill="#ffd400" stroke="#0a0a0a" stroke-width="1.4"/>
</svg>`;
}
// ポジション別の「役割の目安」（個人の能力値ではなく、そのポジションに一般的に求められる要素）。捏造ではなく一般論の可視化。
const POS_ROLE = {
  GK: { role: 'ゴールキーパー（守護神）', traits: ['セービング', '反応', 'ハイボール処理', '配球'] },
  CB: { role: 'センターバック（中央の守備）', traits: ['対人守備', '空中戦', 'カバーリング', 'ビルドアップ'] },
  RB: { role: 'サイドバック（右）', traits: ['運動量', '守備', '攻撃参加', 'クロス'] },
  LB: { role: 'サイドバック（左）', traits: ['運動量', '守備', '攻撃参加', 'クロス'] },
  DM: { role: 'アンカー（中盤の底）', traits: ['ボール奪取', '配球', '展開', 'バランス'] },
  CM: { role: 'セントラルMF', traits: ['展開力', '運動量', '技術', '攻守の連結'] },
  AM: { role: '攻撃的MF（司令塔）', traits: ['創造性', 'スルーパス', '得点関与', 'ドリブル'] },
  RW: { role: '右ウイング', traits: ['ドリブル', 'スピード', '仕掛け', '得点関与'] },
  LW: { role: '左ウイング', traits: ['ドリブル', 'スピード', '仕掛け', '得点関与'] },
  ST: { role: 'センターフォワード', traits: ['決定力', '得点感覚', '駆け引き', 'ポストプレー'] },
  FW: { role: 'フォワード', traits: ['決定力', 'スピード', '得点感覚', '仕掛け'] },
};
// 本文用の「ポジションと役割」ビジュアル。拡大したピッチ図＋役割チップ（配色はクラブカラー）。全選手がposKeyを持つので必ず出る。
function roleViz(p, c1, c2) {
  const r = POS_ROLE[p.posKey] || POS_ROLE[p.pos] || null;
  const role = (r && r.role) || p.posDetail || p.pos || '';
  const traits = (r && r.traits) || [];
  const big = pitchPosSVG(p.posKey).replace('width="132"', 'width="150"');
  return `<div class="cl-wrap" style="margin-top:18px"><h2 class="lined">ポジションと役割</h2>
    <div style="display:flex;gap:18px;flex-wrap:wrap;align-items:center">
      <div style="flex:0 0 auto">${big}</div>
      <div style="flex:1;min-width:210px">
        <div style="font-weight:800;font-size:15px;margin:0 0 10px">${esc(role)}</div>
        <div class="chips">${traits.map(t => `<span style="display:inline-block;padding:5px 12px;margin:0 6px 6px 0;border-radius:999px;font-size:12.5px;font-weight:700;color:#fff;background:linear-gradient(135deg,${c1},${c2})">${esc(t)}</span>`).join('')}</div>
        <p style="font-size:11.5px;color:var(--muted);margin:8px 0 0;line-height:1.6">※ ${esc(p.pos)}（${esc(role)}）に一般的に求められる役割の目安です（個人の能力評価ではありません）。</p>
      </div>
    </div></div>`;
}
// 本文に差し込む「最新ハイライト」グリッド（サムネ付き）。所属クラブの公式ハイライト試合ページへリンク。
// 文字偏重を画像で解消する狙い。試合ページが実在するものだけ（デッドリンク防止）。
function playerHighlightsBody(p) {
  // 通常はクラブ図鑑slug。CLUBS未登録クラブ（例: ゲンク/イプスウィッチ）は選手ロスターの hlSlug で補う。
  const base = (p.club && CLUBS[p.club] ? CLUBS[p.club].slug : '') || p.hlSlug || '';
  if (!base) return '';
  const cs = RAIL_ALIAS[base] || base;
  const hl = (CLUB_HL[cs] || []).filter(h => h && h.ms && h.videoId && existsSync(`site/match/${h.ms}.html`)).slice(0, 6);
  if (!hl.length) return '';
  const cards = hl.map(h => `<a class="phl-card" href="../match/${h.ms}.html"><span class="phl-th"><img src="https://i.ytimg.com/vi/${h.videoId}/mqdefault.jpg" alt="" loading="lazy"><span class="phl-play" aria-hidden="true">▶</span></span><span class="phl-m">${h.ha === 'H' ? 'vs' : '@'} ${esc(h.opp)}</span></a>`).join('');
  const css = `<style>.phl-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin:8px 0 2px}.phl-card{display:block;text-decoration:none;color:inherit;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:var(--card2)}.phl-card:hover{border-color:var(--accent)}.phl-th{position:relative;display:block}.phl-th img{width:100%;height:auto;display:block;aspect-ratio:16/9;object-fit:cover}.phl-play{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:26px;color:#fff;text-shadow:0 2px 8px rgba(0,0,0,.6)}.phl-m{display:block;padding:7px 9px;font-size:12.5px;font-weight:700}</style>`;
  return `${css}<div class="cl-wrap" style="margin-top:18px"><h2 class="lined">${esc(p.name)}の最新ハイライト</h2>
    <p style="font-size:12px;color:var(--muted);margin:2px 0 8px">所属クラブ ${esc(p.club)} の公式ハイライト（スコアを隠したネタバレ防止つき）。サムネイルをタップすると試合ページで再生できます。</p>
    <div class="phl-grid">${cards}</div></div>`;
}
function buildPlayer(p){
  const slug=p.slug; const path=`player/${slug}.html`; const url=`${DOMAIN}/${path}`;
  const flag = flagImg2(p.iso||'jp');
  const club = p.club && CLUBS[p.club] ? p.club : '';
  const clubSlug = club ? CLUBS[club].slug : '';
  const clubLeague = club ? CLUBS[club].league : '';
  const theme = CLUB_THEME[p.club] || ['#0a2472','#e60012'];
  const [c1,c2] = theme;
  const posJa = POS_JA[p.posKey]||p.pos||'';
  const dek = (p.blurb&&p.blurb[0])||'';
  // 所属リーグのコード→日本の配信サービス名（視聴ガイド・FAQ用）。年齢は生年から概算。
  const pLeagueCode = clubLeague ? (LEAGUE_LIST.find(h=>h.clubLabel===clubLeague)||{}).code : '';
  const svcName = pLeagueCode ? (STREAM[LEAGUE_SERVICE[pLeagueCode]||'dazn']||{}).name : '';
  const ageNow = p.born ? (new Date().getFullYear() - Number(p.born)) : null;
  const desc = `${p.name}の経歴・ポジション・プレースタイルをピッチ図でわかりやすく紹介。${club?club+'（'+clubLeague+'）での歩みや背番号も。':''}所属クラブの最新ハイライト動画への導線つき。`.slice(0,120);
  const ogimg = clubSlug && CREST[clubSlug] ? CREST[clubSlug] : `${DOMAIN}/og.png`;
  // 選手FAQ（GEO：所属クラブ・次の試合・ハイライト所在を事実Q&Aで）＋所属クラブの次戦データ
  const nextC = clubSlug ? CLUB_NEXT[railSlug(clubSlug)] : null;
  const pfaq = [];
  if(club) pfaq.push({ q:`${p.name}の所属クラブは？`, a:`${p.name}は${club}（${clubLeague}）に所属しています。ポジションは${p.pos}${p.number?`、背番号は${p.number}`:''}。` });
  if(nextC){ const mm=LEAGUE_META[nextC.code]||{}; pfaq.push({ q:`${p.name}（${club}）の次の試合はいつ？`, a:`所属する${club}の次戦は${fixtureJst(nextC.dateUTC)}（日本時間）、${nextC.ha==='H'?'ホームで':'アウェイで'}${nextC.opp}と対戦予定です${mm.jp?`（${mm.jp}${nextC.matchday!=null?` 第${nextC.matchday}節`:''}）`:''}。` }); }
  if(club) pfaq.push({ q:`${p.name}のハイライト動画はどこで見られる？`, a:`所属クラブ${club}の公式ハイライトを、当サイトがスコアを隠したネタバレ防止表示でまとめています。このページ右の「最新ハイライト」から各試合の公式映像へ移動できます。` });
  { const ne = p.nat || (isJP(p)?'日本':''); if(ne) pfaq.push({ q:`${p.name}の国籍・代表は？`, a:`${p.name}の国籍は${ne}です。${ne}代表としてプレーしています。` }); }
  if(ageNow && ageNow>12 && ageNow<60) pfaq.push({ q:`${p.name}の年齢は？`, a:`${p.name}は${p.born}年生まれで、${TODAY.slice(0,4)}年時点でおよそ${ageNow}歳です。` });
  if(svcName && club) pfaq.push({ q:`${p.name}の試合を日本で見るには？`, a:`${p.name}が所属する${club}の試合（${clubLeague}）は、日本では主に${svcName}で生中継・見逃し配信されています。試合後の公式ハイライトは当サイトでネタバレ防止でまとめています。` });
  // スキルセット・持ち味（data/player-skills.json／数値評価はしない＝言葉で強み＋代表的スーパープレー）
  const sk = PLAYER_SKILLS[slug];
  const skillSection = sk ? `<div class="cl-wrap" style="margin-top:18px"><h2 style="margin:0 0 8px">スキルセット・持ち味</h2>
    ${sk.style?`<p class="dek" style="margin:0 0 10px">${esc(sk.style)}</p>`:''}
    ${Array.isArray(sk.strengths)&&sk.strengths.length?`<div class="chips">${sk.strengths.map(s=>`<span class="pl-badge" style="background:rgba(127,127,127,.14)">${esc(s)}</span>`).join('')}</div>`:''}
    ${sk.signature?`<p style="margin:10px 0 2px"><b>代表的なスーパープレー：</b>${esc(sk.signature)}</p>`:''}</div>` : '';
  if(sk){ pfaq.push({ q:`${p.name}のプレースタイル・強みは？`, a:`${sk.style||''}${Array.isArray(sk.strengths)&&sk.strengths.length?'強みは'+sk.strengths.join('、')+'。':''}${sk.signature?'代表的なプレーは'+sk.signature+'。':''}` }); }
  const jsonld = [
    {"@type":"Person","name":p.name,"alternateName":p.en||undefined,"nationality":p.natEn||"Japan","jobTitle":"サッカー選手","affiliation":club||undefined,"sameAs":PLAYER_INFO[slug]?PLAYER_INFO[slug].wikiUrl:undefined},
    crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:'選手',url:DOMAIN+'/player/'},{name:p.name,url}])
  ];
  if(pfaq.length) jsonld.push(faqLd(pfaq));
  const head = HEAD({ title:`${p.name}｜${club?club+'／':''}${p.pos}・経歴・最新ハイライト`, ogtitle:`${p.name}｜サッカー選手プロフィール`, desc, url, ogimg, modified:`${TODAY}T12:00:00+09:00`, jsonld });

  const hero = `<div class="pl-hero" style="background:linear-gradient(135deg,${c1} 0%,#0b1020 78%);color:#fff;border-radius:16px;padding:22px 22px 20px;position:relative;overflow:hidden">
    <div style="position:absolute;right:-30px;top:-30px;font-weight:900;font-size:150px;line-height:1;opacity:.14;color:${c2}">${p.number?esc(String(p.number)):'⚽'}</div>
    <div style="display:flex;gap:10px;align-items:center;font-size:13px;opacity:.9">${flag}<span>${esc(p.nat||'日本')} ／ ${esc(posJa)}</span>${club?`<span>／ ${esc(clubLeague)}</span>`:''}</div>
    <h1 style="margin:6px 0 2px;font-size:clamp(28px,6.4vw,44px);line-height:1.05">${esc(p.name)}</h1>
    <div style="opacity:.85;font-size:14px">${esc(p.kana||'')}${p.en?` ／ ${esc(p.en)}`:''}</div>
    ${PLAYER_INFO_EN[slug]?`<div style="margin-top:8px;font-size:13px"><a href="../en/player/${slug}.html" style="color:#fff;opacity:.92">🌐 English page →</a></div>`:''}
    <div style="margin-top:12px;display:flex;flex-wrap:wrap;gap:8px">
      ${p.number?`<span class="pl-badge" style="background:${c2};color:#0a0a0a">背番号 ${esc(String(p.number))}</span>`:''}
      <span class="pl-badge" style="background:rgba(255,255,255,.18)">${esc(p.pos)}${p.posDetail?`・${esc(p.posDetail)}`:''}</span>
      ${p.foot?`<span class="pl-badge" style="background:rgba(255,255,255,.18)">利き足 ${esc(p.foot)}</span>`:''}
    </div>
  </div>`;

  const lead = `<p class="dek" style="margin-top:14px">${esc(dek)}</p>`;
  const body = `<div class="post-body">${(p.blurb||[]).slice(1).map(t=>`<p>${esc(t)}</p>`).join('')}</div>`;

  const timeline = (p.career&&p.career.length)?`<div class="cl-wrap" style="margin-top:18px"><h2 style="margin:0 0 8px">経歴</h2>
    <ul class="pl-timeline" style="list-style:none;margin:0;padding:0;border-left:3px solid ${c1};padding-left:14px">
    ${p.career.map(c=>`<li style="margin:0 0 10px;position:relative"><span style="position:absolute;left:-20px;top:4px;width:9px;height:9px;border-radius:50%;background:${c1}"></span><b>${esc(c[0])}</b> <span style="opacity:.7;font-size:13px">${esc(c[1]||'')}</span></li>`).join('')}
    </ul></div>`:'';

  const factHtml = `<div class="factcard"><table>
    <tr><th>ポジション</th><td>${esc(p.pos)}${p.posDetail?`／${esc(p.posDetail)}`:''}</td></tr>
    ${p.foot?`<tr><th>利き足</th><td>${esc(p.foot)}</td></tr>`:''}
    ${p.born?`<tr><th>生年</th><td>${esc(String(p.born))}年</td></tr>`:''}
    ${club?`<tr><th>所属</th><td><a href="../club/${clubSlug}.html">${esc(club)}</a></td></tr>`:''}
    ${p.honors?`<tr><th>主な実績</th><td>${esc(p.honors)}</td></tr>`:''}
  </table></div>`;

  // 顔写真は権利処理が必要なため出さない。将来ライセンス取得後に公式埋め込みを差し込むスロット。
  const imgSlot = `<div class="rail-card"><div class="rail-h">📷 選手写真</div><p class="rail-empty" style="font-size:12px;line-height:1.6">写真は権利に配慮し、公式提供・ライセンス取得後に掲載予定です。いまはポジション図と経歴でご紹介します。</p></div>`;
  const posCard = `<div class="rail-card"><div class="rail-h">🎽 ポジション</div><div style="display:flex;gap:12px;align-items:center">${pitchPosSVG(p.posKey)}<div style="font-size:13px"><b>${esc(posJa)}</b><br>${esc(p.posDetail||p.pos)}</div></div></div>`;

  const clubLink = club?`<div class="cl-wrap" style="margin-top:18px"><h2 style="margin:0 0 8px">所属クラブ</h2><div class="chips"><a href="../club/${clubSlug}.html">${esc(club)}のクラブ図鑑 →</a></div></div>`:'';
  const otherPlayers = PLAYERS.filter(q=>q.slug!==slug && q.club===p.club);
  const teammates = otherPlayers.length?`<div class="cl-wrap" style="margin-top:14px"><h2 style="margin:0 0 8px">同じクラブの選手</h2><div class="chips">${otherPlayers.map(q=>`<a href="./${q.slug}.html">${esc(q.name)}</a>`).join('')}</div></div>`:'';
  // 所属リーグのハブへ（試合一覧）＋同リーグ／その他の選手へ相互リンク＝選手ページ同士のつながりを強化
  const plLeagueHub = clubLeague ? LEAGUE_LIST.find(h=>h.clubLabel===clubLeague) : null;
  const leagueLink = plLeagueHub?`<div class="cl-wrap" style="margin-top:14px"><div class="chips"><a href="../league/${plLeagueHub.slug}.html"><b>🇪🇺 ${esc(plLeagueHub.name)}の試合一覧へ →</b></a></div></div>`:'';
  const sameLeaguePlayers = clubLeague?PLAYERS.filter(q=>q.slug!==slug && q.club!==p.club && CLUBS[q.club] && CLUBS[q.club].league===clubLeague):[];
  const relPool = sameLeaguePlayers.length?sameLeaguePlayers:PLAYERS.filter(q=>q.slug!==slug && q.club!==p.club);
  const relatedPlayers = relPool.length?`<div class="cl-wrap" style="margin-top:14px"><h2 style="margin:0 0 8px">${sameLeaguePlayers.length?esc(clubLeague)+'の注目選手':'ほかの注目選手'}</h2><div class="chips">${relPool.slice(0,10).map(q=>`<a href="./${q.slug}.html">${esc(q.name)}<small style="opacity:.6"> ${esc(q.pos)}</small></a>`).join('')}</div></div>`:'';
  const backAll = `<div class="cl-wrap" style="margin-top:14px"><div class="chips"><a href="./">選手一覧へ →</a></div></div>`;
  // 視聴ガイド：この選手を日本で観るには（所属リーグ→配信サービス）。サイトの核＝「日本で見られる形で発見」を各選手ページでも補強。
  const watchGuide = (plLeagueHub && svcName) ? `<div class="cl-wrap" style="margin-top:18px"><h2 style="margin:0 0 8px">${esc(p.name)}を日本で観るには</h2>
    <p class="dek" style="margin:0 0 10px">${esc(p.name)}が所属する${esc(club)}の試合は<b>${esc(clubLeague)}</b>。日本では主に<b>${esc(svcName)}</b>で生中継・見逃し配信されています。試合後は各試合の<b>公式ハイライト</b>を、当サイトがスコアを隠したネタバレ防止表示でまとめています。</p>
    ${streamCta(plLeagueHub.code)}</div>` : '';
  // 同じ国の代表選手（海外スターの回遊強化。同クラブ=teammates、同リーグ=relatedPlayers とは別軸）。
  // 日本人選手は nat 未設定のことがあるため実効国籍で突き合わせる。
  const natOf = q => q.nat || (isJP(q) ? '日本' : '');
  const natEff = natOf(p);
  const sameNat = natEff ? PLAYERS.filter(q=>q.slug!==slug && natOf(q)===natEff) : [];
  const sameCountry = sameNat.length ? `<div class="cl-wrap" style="margin-top:14px"><h2 style="margin:0 0 8px">${esc(natEff)}の他の選手</h2><div class="chips">${sameNat.slice(0,12).map(q=>`<a href="./${q.slug}.html">${esc(q.name)}<small style="opacity:.6"> ${esc(q.pos)}</small></a>`).join('')}</div></div>` : '';
  // 移籍情報：この選手に確定移籍があればカードで表示（data/transfers.json）。移籍まとめガイドへ誘導。
  const myTransfer = (typeof TRANSFERS!=='undefined' && TRANSFERS && Array.isArray(TRANSFERS.transfers)) ? TRANSFERS.transfers.find(t=>t.slug===slug) : null;
  const transferBlock = myTransfer ? `<div class="cl-wrap" style="margin-top:18px"><h2 style="margin:0 0 8px">移籍情報（確定）</h2>
    <p class="dek" style="margin:0 0 6px"><b>${esc(myTransfer.window||'')}</b>：${esc(myTransfer.from||'')} → <b>${esc(myTransfer.to||'')}</b>${myTransfer.type?`（${esc(myTransfer.type)}）`:''}${myTransfer.fee?` ／ ${esc(myTransfer.fee)}`:''}</p>
    ${myTransfer.src?`<p style="font-size:12px;color:var(--muted);margin:0 0 8px">出典: <a href="${esc(myTransfer.src)}" target="_blank" rel="nofollow noopener">${esc(myTransfer.srcLabel||'公式/報道')}</a></p>`:''}
    <div class="chips"><a href="../guide/major-transfers-confirmed.html">▶ 主要選手の移籍まとめ（確定・出典つき）</a></div></div>` : '';

  const clubGuides = club?guideLinksFor(club):'';
  const leftRail = `<div class="rail-card"><div class="rail-h">📋 プロフィール</div>${factHtml}</div>${posCard}${clubSlug?railNextMatch(clubSlug):''}${imgSlot}${clubGuides}`;
  const rightRail = clubSlug ? railHighlights(clubSlug) : `<div class="rail-card"><div class="rail-h">🎬 最新ハイライト</div><p class="rail-empty">所属クラブのハイライトはこちら。</p></div>`;

  const out = head + TOPBAR + `<div class="cl-shell">
  <aside class="cl-rail cl-rail-left" id="railLeft" aria-label="選手情報"><button class="rail-close" type="button" onclick="clRail('')" aria-label="閉じる">×</button>${leftRail}</aside>
  <div class="cl-center"><article class="post entity">
  ${crumb([{label:'トップ',href:'../'},{label:'選手',href:'./'},{label:p.name}])}
  ${hero}
  ${lead}
  ${body}
  ${playerHighlightsBody(p)}
  ${transferBlock}
  ${roleViz(p, c1, c2)}
  ${skillSection}
  ${timeline}
  ${AD}
  ${watchGuide}
  ${clubLink}
  ${aboutBlock(p.name, PLAYER_INFO[p.slug])}
  ${newsBlock(p.name+'の最新ニュース', PLAYER_NEWS[p.slug])}
  ${teammates}
  ${leagueLink}
  ${relatedPlayers}
  ${sameCountry}
  ${pfaq.length?`<div class="cl-wrap" style="margin-top:16px">${FAQ_STYLE}${faqBlock(pfaq)}</div>`:''}
  ${backAll}
  </article></div>
  <aside class="cl-rail cl-rail-right" id="railRight" aria-label="所属クラブの最新ハイライト"><button class="rail-close" type="button" onclick="clRail('')" aria-label="閉じる">×</button>${rightRail}</aside>
</div>
<button class="rail-tab rail-tab-left" type="button" aria-controls="railLeft" onclick="clRail('left')">📋<span>情報</span></button>
<button class="rail-tab rail-tab-right" type="button" aria-controls="railRight" onclick="clRail('right')">🎬<span>ハイライト</span></button>
<div class="rail-ovl" id="railOvl" onclick="clRail('')"></div>
` + FOOTER() + RAIL_JS;
  writeFileSync(`site/${path}`, out);
}
function buildPlayerIndex(){
  const byLeague = {};
  for(const p of PLAYERS){ const lg = (p.club&&CLUBS[p.club])?CLUBS[p.club].league:'その他'; (byLeague[lg]=byLeague[lg]||[]).push(p); }
  const order = ['プレミアリーグ','ラ・リーガ','セリエA','ブンデスリーガ','リーグアン','Jリーグ（J1）','Jリーグ','その他'];
  const secs = order.filter(l=>byLeague[l]).map(l=>{
    const hub = LEAGUE_LIST.find(h=>h.clubLabel===l);
    const heading = hub?`<h2>${esc(l)} <a href="../league/${hub.slug}.html" style="font-size:13px;font-weight:600;opacity:.85">試合一覧 →</a></h2>`:`<h2>${esc(l)}</h2>`;
    return `${heading}<div class="chips">${byLeague[l].map(p=>`<a href="./${p.slug}.html">${esc(p.name)}<small style="opacity:.6"> ${esc(p.pos)}${p.club?` ・ ${esc(p.club)}`:''}</small></a>`).join('')}</div>`;
  }).join('');
  const url=`${DOMAIN}/player/`;
  const desc = `日本人サッカー選手のプロフィール一覧。海外組・Jリーグの選手を、ポジション・経歴・プレースタイルからネタバレなしで紹介。所属クラブの最新ハイライトへもすぐ。`.slice(0,120);
  const head = HEAD({ title:`選手プロフィール一覧｜Football Highlights Compass`, ogtitle:`選手プロフィール一覧`, desc, url, ogimg:`${DOMAIN}/og.png`, modified:`${TODAY}T12:00:00+09:00`, jsonld:[crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:'選手',url}])] });
  const out = head + TOPBAR + `<article class="post entity"><div class="cl-wrap">
  ${crumb([{label:'トップ',href:'../'},{label:'選手'}])}
  <h1>選手プロフィール</h1>
  <p class="dek">日本人選手と、海外の主要選手を、ポジション・経歴・プレースタイルからネタバレなしで紹介します。顔写真は権利に配慮し、公式・ライセンス取得後に掲載予定です。</p>
  <p style="margin:2px 0 6px"><a href="./latest.html" style="font-weight:700">🇯🇵 日本人選手の最新ハイライト（出場試合・新着順）→</a></p>
  ${Object.keys(PLAYER_NEWS).length?`<p style="margin:2px 0 6px"><a href="./news.html" style="font-weight:700">📰 日本人選手の最新ニュースまとめ →</a></p>`:''}
  ${(typeof TRANSFERS!=='undefined' && TRANSFERS && Array.isArray(TRANSFERS.transfers) && TRANSFERS.transfers.length)?`<p style="margin:2px 0 14px"><a href="../guide/major-transfers-confirmed.html" style="font-weight:700">🔁 主要選手の移籍まとめ（確定・出典つき）→</a></p>`:''}
  ${secs}
  ${AD}
  </div></article>` + FOOTER();
  writeFileSync('site/player/index.html', out);
}
// 日本人選手の最新ニュースまとめ（全選手のニュースを時系列にマージした「ウォッチ」フィード）。
// data/player-news.json を使用。結果に触れ得るため上部に注意バナーを置く。
function buildJpPlayersNews(){
  const feed = [];
  for(const p of PLAYERS){ if(!isJP(p)) continue; const rec = PLAYER_NEWS[p.slug]; if(!rec||!rec.items) continue;
    for(const it of rec.items.slice(0,4)) feed.push({ ...it, player:p.name, slug:p.slug, club:p.club||'' }); }
  feed.sort((a,b)=>(b.d||'').localeCompare(a.d||''));
  const top = feed.slice(0,60);
  const url=`${DOMAIN}/player/news.html`;
  const rel = iso => { if(!iso) return ''; const dd=Math.floor((Date.now()-new Date(iso).getTime())/86400000); if(isNaN(dd))return''; return dd<=0?'今日':dd===1?'昨日':dd<7?`${dd}日前`:dd<30?`${Math.floor(dd/7)}週間前`:`${Math.floor(dd/30)}か月前`; };
  const rows = top.map(it=>`<li class="jpn-i"><a class="jpn-t" href="${escA(it.u)}" target="_blank" rel="noopener nofollow">${esc(it.t)}</a><div class="jpn-m"><a class="jpn-p" href="./${it.slug}.html">${esc(it.player)}</a>${it.club?`<span class="jpn-c">${esc(it.club)}</span>`:''}<span class="jpn-s">${esc(it.src||'')}${it.d?` ・ ${rel(it.d)}`:''}</span></div></li>`).join('');
  const css = `<style>.jpn-warn{font-size:12.5px;font-weight:600;color:#b45309;background:#fef3c7;border-radius:8px;padding:8px 12px;margin:10px 0 16px}:root:not([data-theme="light"]) .jpn-warn{background:#3a2c07;color:#fcd34d}@media(prefers-color-scheme:dark){:root:not([data-theme="light"]) .jpn-warn{background:#3a2c07;color:#fcd34d}}:root[data-theme="dark"] .jpn-warn{background:#3a2c07;color:#fcd34d}.jpn-list{list-style:none;margin:0;padding:0}.jpn-i{padding:12px 2px;border-bottom:1px solid var(--line)}.jpn-t{color:var(--accent);text-decoration:none;font-weight:700;font-size:15px;line-height:1.5}.jpn-t:hover{text-decoration:underline}.jpn-m{display:flex;flex-wrap:wrap;gap:8px;align-items:baseline;margin-top:5px;font-size:12px}.jpn-p{color:var(--ink);font-weight:700;text-decoration:none}.jpn-p:hover{text-decoration:underline}.jpn-c{color:var(--muted)}.jpn-s{color:var(--muted)}</style>`;
  const desc = `久保建英・三笘薫ら日本人サッカー選手の最新ニュースをまとめて掲載。各選手の直近の話題を一覧で、出典元へすぐ移動できます。`.slice(0,120);
  const upd = TODAY;
  const head = HEAD({ title:`日本人選手 最新ニュースまとめ｜Football Highlights Compass`, ogtitle:`日本人選手 最新ニュースまとめ`, desc, url, ogimg:`${DOMAIN}/og.png`, modified:`${TODAY}T12:00:00+09:00`, jsonld:[crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:'選手',url:DOMAIN+'/player/'},{name:'最新ニュース',url}])] });
  const out = head + TOPBAR + `<article class="post entity"><div class="cl-wrap">
  ${crumb([{label:'トップ',href:'../'},{label:'選手',href:'./'},{label:'最新ニュース'}])}
  ${css}
  <h1>日本人選手 最新ニュース</h1>
  <p class="dek">海外組・Jリーグの日本人選手の直近ニュースをまとめました（新しい順）。見出しは各媒体の外部サイトへ移動します。</p>
  <div class="jpn-warn">⚠️ 見出しに試合結果・スコアが含まれる場合があります。ネタバレを避けたい方はご注意ください。</div>
  <ul class="jpn-list">${rows}</ul>
  <p class="stand-note">出典: Google ニュース（各媒体の見出し・リンク）。更新: ${upd}。毎日自動更新。</p>
  ${AD}
  </div></article>` + FOOTER();
  writeFileSync('site/player/news.html', out);
}

// ========================= 集客記事（ガイド）の定義（エンティティ生成より前に。関連ガイドの文脈リンク用） =========================
function cardGrid(ms){ return ms.length?`<div class="mcards">${ms.slice(0,30).map(m=>matchCard(m, m.meta)).join('')}</div>`:''; }
function playerGuide(slug, player, clubKey, clubLabel, leagueLabel, role){
  return { slug, entities:[clubKey],
    title:`${player} ハイライトまとめ｜${clubLabel}の最新ゴール・アシスト（2025-26）`,
    h1:`${player} 公式ハイライトまとめ（${clubLabel}／2025-26）`,
    dek:`${player}（${clubLabel}）の${leagueLabel}公式ハイライトを試合ごとにまとめました。`,
    desc:`${player}（${clubLabel}）の${leagueLabel}公式ハイライトまとめ。ゴール・アシストの試合を一覧で。公式映像のみ・ネタバレ防止。`,
    body(){
      const ms=(byPlayer[player]||[]).filter(m=>m.id); const club=PAGE_OF[clubKey];
      return `<div class="post-body"><p>${clubLabel}で${role}${player}の出場試合について、公式ハイライト（主に DAZN Japan）を試合ごとにまとめています。各試合はネタバレ防止に対応し、スコアは任意で表示できます。</p></div>
      ${collapsible(`${player} 出場試合のハイライト（${ms.length}試合）`, cardGrid(ms))}
      ${daznCta(`${clubLabel}＝${leagueLabel}のフル・見逃し配信はDAZNで。`)}
      ${club?`<p style="margin-top:14px"><a href="../${club}">▶ ${clubLabel}のクラブページ（歴史・所属日本人選手）</a></p>`:''}`;
    } };
}
// CL/EL 歴代決勝データ（data/*-finals.json、出典Wikipedia）。クラブ名はjaTeamHで可能な範囲で日本語化。
const CL_FINALS = (()=>{ try { return existsSync('data/cl-finals.json') ? JSON.parse(readFileSync('data/cl-finals.json','utf8')) : null; } catch(e){ return null; } })();
const EL_FINALS = (()=>{ try { return existsSync('data/el-finals.json') ? JSON.parse(readFileSync('data/el-finals.json','utf8')) : null; } catch(e){ return null; } })();
// ネーションズリーグ 歴代決勝（data/nations-finals.json、出典Wikipedia）。国名は日本語保持。
const NATIONS_FINALS = (()=>{ try { return existsSync('data/nations-finals.json') ? JSON.parse(readFileSync('data/nations-finals.json','utf8')) : null; } catch(e){ return null; } })();
// 各大会の名場面（data/iconic-moments.json）。切り抜き動画は貼らず事実テキストのみ＝確定記録でネタバレ対象外。
const ICONIC = (()=>{ try { return existsSync('data/iconic-moments.json') ? JSON.parse(readFileSync('data/iconic-moments.json','utf8')) : {}; } catch(e){ return {}; } })();
function iconicMomentsBlock(key, compLabel){
  const arr = (ICONIC && Array.isArray(ICONIC[key])) ? ICONIC[key] : null;
  if(!arr || !arr.length) return '';
  const css = `<style>.icm{margin:8px 0}.icm .im{padding:10px 2px 10px 0;border-bottom:1px solid var(--line)}.icm .im .yr{display:inline-block;min-width:3.6em;font-weight:800;color:var(--accent);font-variant-numeric:tabular-nums}.icm .im .tt{font-weight:800}.icm .im .ds{margin:4px 0 0;font-size:13.5px;color:var(--fg,inherit);line-height:1.7}</style>`;
  const ch = (ICONIC && ICONIC.channels && ICONIC.channels[key]) ? ICONIC.channels[key] : null;
  const chLink = ch ? `<p style="margin:8px 2px 0"><a href="${esc(ch.url)}" target="_blank" rel="nofollow noopener"><b>▶ ${esc(ch.name)}チャンネル（YouTube）で公式ハイライトを観る</b></a></p>` : '';
  return `${css}<h2 class="lined">${esc(compLabel||'')}の名場面・名勝負</h2>
  <div class="icm">${arr.map(m=>`<div class="im"><div><span class="yr">${esc(m.year||'')}</span> <span class="tt">${esc(m.title||'')}</span></div>${m.desc?`<p class="ds">${esc(m.desc)}</p>`:''}</div>`).join('')}</div>
  ${chLink}
  <p style="font-size:11.5px;color:var(--muted);margin:4px 2px">※ いずれも確定した歴史的記録で、現行試合のネタバレ防止とは別です。映像は公式・権利元が公開するものに限ります。上記は各大会の<strong>公式チャンネル</strong>へのリンクで、名場面を含む公式ハイライトを探せます。</p>`;
}
// ネーションズリーグ 歴代成績ページ本文（優勝一覧テーブル＋記録＋各大会メモ）。最大流入源の情報を厚くする。
function nationsFinalsBody(){
  const d = NATIONS_FINALS; if(!d || !Array.isArray(d.editions) || !d.editions.length) return '<div class="post-body"><p>データを準備中です。</p></div>';
  const ed = d.editions.slice().sort((a,b)=>String(b.season).localeCompare(String(a.season))); // 新しい順
  const cLink = ja => (typeof PAGE_OF!=='undefined' && PAGE_OF[ja]) ? `<a href="../${PAGE_OF[ja]}">${esc(ja)}</a>` : esc(ja);
  const css = `<style>.nlh{overflow-x:auto;margin:10px 0}.nlh table{border-collapse:collapse;width:100%;font-size:13px;min-width:460px}.nlh th,.nlh td{padding:7px 8px;border-bottom:1px solid var(--line);text-align:left;white-space:nowrap}.nlh th{color:var(--muted);font-weight:700;font-size:11.5px}.nlh td.win{font-weight:800}.nlh td.sc{font-variant-numeric:tabular-nums;color:var(--muted)}.nlrec{list-style:none;margin:8px 0;padding:0}.nlrec li{padding:7px 2px 7px 22px;border-bottom:1px solid var(--line);font-size:13.5px;position:relative}.nlrec li::before{content:'🏅';position:absolute;left:0;top:7px;font-size:12px}.nlnote{margin:8px 0}.nlnote .ed{font-weight:800;color:var(--accent);font-size:13px;margin:12px 2px 4px}.nlnote p{margin:2px 2px 8px;font-size:13.5px}</style>`;
  const rows = ed.map(e=>`<tr><td>${esc(e.season)}</td><td class="win">🏆 ${cLink(e.champion)}</td><td class="sc">${esc(e.score||'')}</td><td>${cLink(e.runnerUp)}</td><td>${e.third?cLink(e.third):''}</td><td>${esc(e.host||'')}</td></tr>`).join('');
  const notes = ed.map(e=>`<div class="ed">${esc(e.season)}：${esc(e.champion)}優勝</div>${e.note?`<p>${esc(e.note)}</p>`:''}`).join('');
  return `<div class="post-body">
    <p>UEFAネーションズリーグ（2018-19シーズン開幕）の<strong>歴代の決勝ラウンド結果</strong >を、優勝国・決勝スコア・準優勝・3位・開催地までまとめました。出典はWikipedia各大会ページです。スコアは確定した歴史記録で、現行試合のネタバレ防止とは別です。</p>
  </div>
  ${css}
  <h2 class="lined">歴代の優勝・決勝ラウンド成績</h2>
  <div class="nlh"><table><thead><tr><th>大会</th><th>優勝</th><th>決勝スコア</th><th>準優勝</th><th>3位</th><th>開催地</th></tr></thead><tbody>${rows}</tbody></table></div>
  ${Array.isArray(d.records)&&d.records.length?`<h2 class="lined">記録・トピック</h2><ul class="nlrec">${d.records.map(r=>`<li>${esc(r)}</li>`).join('')}</ul>`:''}
  <h2 class="lined">各大会のポイント</h2>
  <div class="nlnote">${notes}</div>
  <h2 class="lined">大会フォーマットのおさらい</h2>
  <div class="post-body"><p>ネーションズリーグは参加国を実力別にリーグA〜Dへ振り分け、グループ戦の成績で昇格・降格が決まります。最上位リーグAを勝ち上がった国が決勝ラウンド（ファイナル4）で優勝を争います。仕組みの詳細は<a href="./uefa-nations-league-guide.html">UEFAネーションズリーグ完全ガイド</a>で解説しています。</p>
  <p>当サイトでは各大会の公式ハイライトを<strong>スコアを隠したネタバレ防止表示</strong>で掲載しています。</p></div>
  ${iconicMomentsBlock('nations', 'UEFAネーションズリーグ')}
  <p style="margin-top:14px"><a href="../league/nations-league.html">▶ ネーションズリーグ（リーグA〜D・最新ハイライト）</a></p>`;
}
// 確定移籍データ（data/transfers.json）。記事本文は転載せず、事実＋出典リンクのみ。噂は載せない（確定のみ）。
const TRANSFERS = (()=>{ try { return existsSync('data/transfers.json') ? JSON.parse(readFileSync('data/transfers.json','utf8')) : null; } catch(e){ return null; } })();
// 収録選手の確定移籍まとめ本文を生成。選手ページ・移籍先クラブページへ内部リンク、出典は外部nofollow。
function transfersGuideBody(){
  const d = TRANSFERS; if(!d || !Array.isArray(d.transfers) || !d.transfers.length) return '<div class="post-body"><p>データを準備中です。</p></div>';
  const PL = (typeof PLAYERS!=='undefined' && Array.isArray(PLAYERS)) ? PLAYERS : [];
  const pset = new Set(PL.map(p=>p.slug));
  const clubLink = ja => { const c = (typeof CLUBS!=='undefined' && CLUBS[ja]) ? CLUBS[ja] : null; return c ? `<a href="../club/${c.slug}.html">${esc(ja)}</a>` : esc(ja); };
  const playerLink = (slug,name) => pset.has(slug) ? `<a href="../player/${slug}.html">${esc(name)}</a>` : esc(name);
  // 新しい順（date降順）。
  const rows = d.transfers.slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
  const byWin = {}; for(const t of rows){ const w=t.window||'その他'; (byWin[w]=byWin[w]||[]).push(t); }
  const winOrder = Object.keys(byWin).sort((a,b)=>String(byWin[b][0].date||'').localeCompare(String(byWin[a][0].date||'')));
  const css = `<style>.tfg{margin:10px 0}.tfg .win{font-weight:800;font-size:13px;color:var(--accent);margin:16px 2px 6px;border-bottom:1px solid var(--line);padding-bottom:4px}.tfg .tf{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 10px;padding:10px 2px;border-bottom:1px solid var(--line);font-size:14px}.tfg .tf .pl{font-weight:800}.tfg .tf .mv{color:var(--muted);font-variant-numeric:tabular-nums}.tfg .tf .mv b{color:var(--fg,inherit);font-weight:700}.tfg .tf .fee{font-size:12px;color:var(--muted)}.tfg .tf .tag{font-size:11px;font-weight:700;padding:1px 7px;border-radius:999px;background:var(--chip,rgba(127,127,127,.14));color:var(--muted)}.tfg .tf .src{font-size:11.5px}.tfg .tf .src a{color:var(--muted)}</style>`;
  const section = w => `<div class="win">${esc(w)}</div>` + byWin[w].map(t=>`<div class="tf">`+
    `<span class="pl">${playerLink(t.slug,t.name)}</span>`+
    `<span class="mv">${esc(t.from||'')} → <b>${clubLink(t.to)}</b></span>`+
    (t.type?`<span class="tag">${esc(t.type)}</span>`:'')+
    (t.fee?`<span class="fee">${esc(t.fee)}</span>`:'')+
    (t.src?`<span class="src">[<a href="${esc(t.src)}" target="_blank" rel="nofollow noopener">${esc(t.srcLabel||'出典')}</a>]</span>`:'')+
    `</div>`).join('');
  return `<div class="post-body">
    <p>当サイトが選手ページを用意している主要選手のうち、<strong>公式発表・一次報道で確認できた「確定移籍」だけ</strong>をまとめました。噂や交渉中の情報は扱いません。各移籍は<strong>出典リンク</strong>を併記し、選手名・移籍先クラブからは当サイトのプロフィール／最新ハイライトへたどれます。</p>
    <p style="font-size:12.5px;color:var(--muted)">※ 記事本文の転載はしていません（事実関係と出典リンクのみ）。移籍情報は確定後に随時追記します。最終更新: ${esc(d.updated||'')}。</p>
  </div>
  ${css}
  <h2 class="lined">確定移籍一覧（新しい順）</h2>
  <div class="tfg">${winOrder.map(section).join('')}</div>
  <p style="margin-top:14px"><a href="../player/">▶ 選手プロフィール一覧（経歴・プレースタイル・最新ハイライト）</a></p>`;
}
// 歴代決勝ガイドの本文を生成（優勝回数ランキング＋全決勝一覧）。jaTeamHは後方で定義されるが呼び出し時には解決済み。
function finalsGuideBody(d, compLabel, hubSlug, guideSlug){
  if(!d) return '<div class="post-body"><p>データを準備中です。</p></div>';
  const jt = (typeof jaTeamH==='function') ? jaTeamH : (x=>x);
  const titleRows = (d.titles||[]).map(([club,n])=>`<li><span class="rk-n">${esc(jt(club))}</span><span class="rk-v">${n}回</span></li>`).join('');
  const finals = (d.finals||[]).slice().sort((a,b)=>b[0]-a[0]);   // 新しい順
  const finalRows = finals.map(([yr,win,sc,ru])=>`<tr><td class="rk">${yr}</td><td class="tm"><b>${esc(jt(win))}</b></td><td style="color:var(--muted);font-variant-numeric:tabular-nums">${esc(sc)}</td><td class="tm">${esc(jt(ru))}</td></tr>`).join('');
  const css = `<style>.flrank{display:flex;gap:16px;flex-wrap:wrap;margin:8px 0}.flrank .rank-list{flex:1;min-width:220px;list-style:none;margin:0;padding:0;counter-reset:rk}.flrank .rank-list li{display:flex;align-items:baseline;gap:8px;padding:6px 2px;border-bottom:1px solid var(--line);font-size:13.5px;counter-increment:rk}.flrank .rank-list li::before{content:counter(rk);color:var(--muted);font-weight:800;min-width:1.5em}.flrank .rk-n{flex:1;font-weight:700}.flrank .rk-v{font-weight:800;color:var(--accent)}.fltab{overflow-x:auto;margin:8px 0}.fltab table{border-collapse:collapse;width:100%;font-size:13px;min-width:360px}.fltab th,.fltab td{padding:6px 8px;border-bottom:1px solid var(--line)}.fltab th{color:var(--muted);font-weight:700;font-size:11.5px;text-align:left}.fltab td.rk{color:var(--muted);width:3em;font-weight:700}.fltab td.tm{font-weight:600}</style>`;
  const half = Math.ceil((d.titles||[]).length/2);
  const col1 = (d.titles||[]).slice(0,half).map(([c,n])=>`<li><span class="rk-n">${esc(jt(c))}</span><span class="rk-v">${n}回</span></li>`).join('');
  const col2 = (d.titles||[]).slice(half).map(([c,n])=>`<li><span class="rk-n">${esc(jt(c))}</span><span class="rk-v">${n}回</span></li>`).join('');
  return `<div class="post-body"><p>${esc(compLabel)}（前身の大会時代を含む）の<strong>歴代決勝・優勝クラブ</strong>を一覧にまとめました。出典はWikipediaの決勝一覧で、クラブ名は可能な範囲で日本語表記にしています。</p></div>
    ${css}
    <h2 class="lined">優勝回数ランキング（全期間）</h2>
    <div class="flrank"><ol class="rank-list">${col1}</ol><ol class="rank-list" start="${half+1}">${col2}</ol></div>
    <h2 class="lined">歴代決勝一覧（新しい順）</h2>
    <div class="fltab"><table><thead><tr><th>年</th><th>優勝</th><th>スコア</th><th>準優勝</th></tr></thead><tbody>${finalRows}</tbody></table></div>
    <p class="stand-note" style="font-size:11.5px;color:var(--muted);margin:6px 2px">※ スコアは決勝のもの（延長・PK・2戦制の表記を含む）。歴代の確定記録であり、現行の動画のネタバレではありません。出典: ${esc(d.source||'Wikipedia')}。</p>
    ${iconicMomentsBlock(hubSlug, compLabel)}
    <p style="margin-top:14px"><a href="../league/${hubSlug}.html">▶ ${esc(compLabel)}（順位・最新ハイライト）</a></p>`;
}
const GUIDES = [
  { slug:'champions-league-finals-history', entities:[],
    title:'チャンピオンズリーグ 歴代決勝・優勝クラブ一覧（1956〜）',
    h1:'UEFAチャンピオンズリーグ 歴代決勝・優勝クラブ',
    dek:'UEFAチャンピオンズリーグ（欧州チャンピオンズカップ時代を含む）の歴代決勝と優勝クラブを一覧に。最多15回のレアル・マドリードから直近の王者まで、年度別の決勝カードとスコアでたどれます。',
    desc:'UEFAチャンピオンズリーグの歴代決勝・優勝クラブ一覧。最多15回のレアル・マドリードほか優勝回数ランキングと、1956年からの年度別の決勝（優勝・準優勝・スコア）。出典Wikipedia・ネタバレ防止方針。',
    body(){ return finalsGuideBody(CL_FINALS, 'UEFAチャンピオンズリーグ', 'champions-league', 'champions-league-finals-history'); } },
  { slug:'europa-league-finals-history', entities:[],
    title:'ヨーロッパリーグ 歴代決勝・優勝クラブ一覧（UEFAカップ時代含む）',
    h1:'UEFAヨーロッパリーグ 歴代決勝・優勝クラブ',
    dek:'UEFAヨーロッパリーグ（UEFAカップ時代を含む）の歴代決勝と優勝クラブを一覧に。最多7回のセビージャから直近の王者まで、年度別の決勝カードとスコアでたどれます。',
    desc:'UEFAヨーロッパリーグの歴代決勝・優勝クラブ一覧。最多7回のセビージャほか優勝回数ランキングと、1972年からの年度別の決勝（優勝・準優勝・スコア）。出典Wikipedia・ネタバレ防止方針。',
    body(){ return finalsGuideBody(EL_FINALS, 'UEFAヨーロッパリーグ', 'europa-league', 'europa-league-finals-history'); } },
  { slug:'nations-league-past-winners', entities:['ポルトガル','フランス','スペイン'],
    title:'ネーションズリーグ 歴代優勝国・決勝成績一覧｜UEFAネーションズリーグ',
    h1:'UEFAネーションズリーグ 歴代優勝国・決勝成績',
    dek:'UEFAネーションズリーグの歴代優勝国を、決勝スコア・準優勝・3位・開催地まで一覧に。2018-19のポルトガルから直近大会まで、大会の歩みと記録でたどれます。',
    desc:'UEFAネーションズリーグの歴代優勝国・決勝成績一覧。2018-19ポルトガルから直近まで、決勝スコア・準優勝・3位・開催地・得点王などの記録を網羅。出典Wikipedia・ネタバレ防止方針。',
    body(){ return nationsFinalsBody(); } },
  { slug:'major-transfers-confirmed', entities:[],
    title:'主要選手の移籍まとめ（確定・出典つき）｜最新の移籍情報',
    h1:'主要選手の移籍まとめ（確定・出典つき）',
    dek:'当サイトが紹介する主要選手のうち、公式発表・一次報道で確認できた「確定移籍」だけをまとめました。選手名・移籍先クラブから、プロフィールと最新ハイライトへたどれます。',
    desc:'サッカー主要選手の確定移籍まとめ。ロドリのバルセロナ移籍など、公式発表・一次報道で確認できた移籍だけを出典リンクつきで掲載。噂は扱いません。選手ページ・クラブの最新ハイライトへ内部リンク。',
    body(){ return transfersGuideBody(); } },
  { slug:'world-cup-2026-how-to-watch', entities:['日本'],
    title:'2026 FIFAワールドカップを日本から観る方法｜公式ハイライト全試合まとめ',
    h1:'2026 FIFAワールドカップを日本から観る方法と公式ハイライトまとめ',
    dek:'2026年北中米ワールドカップ（カナダ・メキシコ・アメリカ共催）を日本から視聴する方法と、公式ハイライトの探し方を整理しました。',
    desc:'2026 W杯を日本から観る方法（DAZN）と公式ハイライトの探し方。日本代表・注目試合の公式ハイライトへ最短で。公式映像のみ・ネタバレ防止。',
    body(){
      const wc = data.filter(m=>m.league==='wc'&&m.id); const jp = (byTeam['日本']||[]).filter(m=>m.id);
      return `<div class="post-body">
        <p>2026 FIFAワールドカップは6月から7月にかけて、カナダ・メキシコ・アメリカの3か国共催で開催されます。日本国内では <b>DAZN</b> が全試合をライブ配信し、試合後には公式ハイライト（MATCH RECAP）も公開されます。</p>
        <p>FIFA公式YouTubeでもハイライトが公開されますが、外部サイトへの埋め込みは許可されていないため、当サイトでは公式ページへのリンクで案内しています。一方 DAZN Japan のハイライトは日本から視聴でき、当サイトではその場で再生できます。1試合につき複数の公式ソースを並べているので、見やすい方を選べます。</p>
        <p>結果を知りたくない場合は、トップの「ネタバレ防止」をONにすると一覧・試合ページのスコアが隠れます。タイトルに結果が出ない MATCH RECAP も活用しています。</p>
      </div>
      ${jp.length?`<h2 class="lined">日本代表の試合</h2>${cardGrid(jp)}`:''}
      ${daznCta('W杯26の全試合フル・見逃し配信はDAZNで。')}
      ${(()=>{const ls=[...new Set(SCHEDULE.filter(s=>s.stage==='group'&&s.group).map(s=>s.group))].sort(); return ls.length?`<h2 class="lined">グループ別ページ・決勝トーナメント（順位・日程・ハイライト）</h2><div class="chips">${ls.map(L=>`<a href="../group/${L.toLowerCase()}.html">グループ${L}</a>`).join('')}<a href="../group/knockout.html">🏆 決勝トーナメント</a></div>`:'';})()}
      ${(()=>{const picks=[['モロッコ','歴代最高ベスト4（2022）'],['ウルグアイ','歴代最高優勝（1930/1950）'],['イングランド','歴代最高優勝（1966）'],['ベルギー','歴代最高ベスト4（1986・2018）']].filter(([n])=>PAGE_OF[n]); return picks.length?`<h2 class="lined">注目の代表チーム（歴代成績・日程・ハイライト）</h2><div class="chips">${picks.map(([n,c])=>`<a href="../${PAGE_OF[n]}">${flagImg(n)}${esc(n)}代表｜${esc(c)}</a>`).join('')}</div>`:'';})()}
      <h2 class="lined">ワールドカップ26の注目試合</h2>${cardGrid(wc)}
      <p style="margin-top:14px"><a href="../?league=wc">▶ ワールドカップ26の全試合を一覧で見る</a></p>`;
    } },
  { slug:'coaching-lineage',
    title:'サッカー名将の系譜・師弟マップ｜あの名将は誰の弟子？いま何を？',
    h1:'サッカー名将の系譜・師弟マップ',
    dek:'「あの名将は実は◯◯の弟子だった」——監督の師弟関係を系譜でたどり、いまどこで指揮を執っているか（2026年時点）まで一気にわかるマップです。',
    desc:'サッカー監督の師弟系譜（ミケルス→クライフ→グアルディオラ→アルテタ 等）と、名将たちの現在の職（2026年時点）をまとめて可視化。あの名将は誰の弟子か。',
    body(){
      const trees = LINEAGE.trees||[];
      if(!trees.length) return '<div class="post-body"><p>準備中です。</p></div>';
      const style = `<style>.lin-tree{margin:10px 0 6px}.lin-node{border:1px solid var(--line);border-radius:12px;padding:12px 14px;background:rgba(127,127,127,.06)}.lin-name{font-weight:800;font-size:15px}.lin-role{font-weight:600;font-size:12px;opacity:.72;margin-left:6px}.lin-note{font-size:13px;line-height:1.7;margin-top:4px}.lin-now{font-size:12.5px;margin-top:6px;font-weight:700}.lin-arrow{text-align:center;font-size:12px;opacity:.65;margin:6px 0}</style>`;
      const treesHtml = trees.map(t=>`
        <h2 class="lined">${esc(t.title)}</h2>
        <p style="font-size:12.5px;opacity:.75;margin:2px 0 6px">系譜：${esc(t.chain||'')}</p>
        <p class="dek" style="margin:0 0 10px">${esc(t.intro||'')}</p>
        <div class="lin-tree">${(t.people||[]).map((p,i)=>`
          <div class="lin-node"><div class="lin-name">${esc(p.name)}<span class="lin-role">${esc(p.role||'')}</span></div>
          ${p.note?`<div class="lin-note">${esc(p.note)}</div>`:''}
          ${p.now?`<div class="lin-now">📍 現在：${esc(p.now)}</div>`:''}</div>
          ${i<(t.people||[]).length-1?`<div class="lin-arrow">↓ 弟子へ</div>`:''}`).join('')}</div>`).join('');
      return style + `<div class="post-body"><p>サッカーの戦術や哲学は、名将から名将へと「師弟」で受け継がれてきました。いま活躍しているあの監督が、実は伝説的指導者の弟子だった——そんな系譜を辿れるマップです。各人物の<b>現在の役職も2026年時点で明記</b>しています（監督は異動が多いため）。</p></div>
      ${treesHtml}
      <p class="stand-note" style="margin-top:12px">※ 師弟関係は歴史的事実にもとづきます。「現在」の役職は${esc(LINEAGE_UPDATED||'')}時点の公開情報です（異動により変わる場合があります）。系譜は順次追加していきます。</p>`;
    } },
  playerGuide('kubo-takefusa-highlights','久保建英','ソシエダ','レアル・ソシエダ','ラ・リーガ','攻撃の中心を担う'),
  playerGuide('suzuki-zion-highlights','鈴木彩艶','パルマ','パルマ','セリエA','守護神を務める'),
  playerGuide('minamino-takumi-highlights','南野拓実','モナコ','ASモナコ','リーグアン','攻撃陣の一角を担う'),
  playerGuide('doan-ritsu-highlights','堂安律','フランクフルト','フランクフルト','ブンデスリーガ','攻撃を牽引する'),
  { slug:'avoid-spoilers-how-to-watch', entities:['日本'],
    title:'サッカーの結果を見ずにハイライトを楽しむ方法｜ネタバレ防止ガイド',
    h1:'サッカーの結果・スコアを見ずにハイライトを楽しむ方法',
    dek:'録画やタイムシフトで後から観るとき、SNSや通知でうっかり結果を知ってしまう——を防ぐための実践ガイド。スマホ・DAZN・YouTube・SNSでのネタバレ回避と、当サイトのネタバレ防止機能をまとめました。',
    desc:'サッカーの試合結果やスコアを見ずにハイライトだけ楽しむコツ。SNS・通知・YouTube・DAZNでのネタバレ回避術と、結果を隠したまま観られる当サイトのネタバレ防止機能を解説。',
    body(){
      return `<div class="post-body">
        <p>「試合はあとでゆっくり観たいのに、SNSや通知でスコアを知ってしまった」——サッカーの楽しみを大きく削ぐネタバレは、いくつかのポイントを押さえるだけでかなり防げます。ここでは端末・サービス別の実践的なコツと、結果を隠したままハイライトを観られる当サイトの機能を紹介します。</p>
        <h2 class="lined">① 通知とロック画面を止める</h2>
        <p>最初に効くのが<strong>プッシュ通知の停止</strong>です。観るまでの間だけ、ニュースアプリ・スポーツアプリ・SNSアプリの通知をオフにします。スマホの「集中モード（おやすみモード）」を使い、対象アプリの通知だけを一時的に止めておくと、ロック画面にスコアが出るのも防げます。</p>
        <h2 class="lined">② SNS・検索で結果を踏まない</h2>
        <p>X（旧Twitter）などでは、チーム名・大会名・「速報」「結果」といった語をミュートに設定しておくと、タイムラインに結果が流れにくくなります。検索でも「(チーム名) ハイライト」だけを狙い、「結果」「スコア」を付けない・関連ワードのサジェストを見ないのがコツ。動画サイトはサムネイルや概要にスコアが写ることがあるため、一覧をざっと流し見しないようにします。</p>
        <h2 class="lined">③ 配信・動画サービスの表示に注意</h2>
        <p>見逃し配信やハイライトの一覧では、サムネイルやタイトルに得点が入っていることがあります。目的の試合だけをまっすぐ開き、周辺のおすすめ・関連動画は極力見ないのが安全です。公式の「MATCH RECAP」系はタイトルに結果を出さないものも多く、ネタバレを避けやすい傾向があります。</p>
        <h2 class="lined">④ 当サイトのネタバレ防止機能を使う</h2>
        <p>当サイトは<strong>公式・権利元が公開する映像のみ</strong>を掲載し、<strong>ネタバレ防止</strong>を前提に設計しています。一覧・試合ページでは既定でスコア表記を伏せ、動画ラベルに含まれる得点（例：Team 0-3 Team）も隠しています。スコアは自分のタイミングでのみ確認でき、結果を知らないまま公式ハイライトへ最短でたどり着けます。</p>
        <p style="margin-top:6px">まずはリーグ別の一覧から、観たい試合だけを開いてみてください。</p>
      </div>
      ${LEAGUE_LIST.length?`<h2 class="lined">リーグ別ハイライト（ネタバレ防止つき）</h2><div class="chips">${LEAGUE_LIST.map(h=>`<a href="../league/${h.slug}.html">${esc(h.name)}</a>`).join('')}</div>`:''}
      ${daznCta('見逃し配信でじっくり観るならDAZN。観るまでは通知オフが安心。')}
      <p style="margin-top:14px"><a href="../">▶ トップでチーム・選手からハイライトを探す</a></p>`;
    } },
  { slug:'uefa-nations-league-guide',
    title:'ネーションズリーグとは？仕組み・リーグABCD・昇格降格・決勝ラウンドをわかりやすく解説',
    h1:'UEFAネーションズリーグ 完全ガイド',
    dek:'リーグA〜Dの仕組み、昇格・降格、決勝ラウンド（準々決勝〜決勝）、開催時期、W杯予選との関係、そして日本から公式ハイライトを観る方法まで、ネーションズリーグのすべてを1ページに整理しました。',
    desc:'UEFAネーションズリーグ（UNL）とは何か、仕組みをわかりやすく解説。欧州代表が実力別のリーグA/B/C/Dで戦う公式戦で、昇格・降格、決勝ラウンド、歴代優勝国、W杯予選との関係、日本から公式ハイライトを観る方法まで。公式映像のみ・ネタバレ防止。',
    faq:[
      { q:'ネーションズリーグとは何ですか？', a:'欧州各国代表が実力の近いチーム同士で真剣勝負を行えるようにUEFAが創設した公式の国際大会です。中身の薄くなりがちな親善試合に代わる公式戦として、2018-19シーズンに始まりました。' },
      { q:'ネーションズリーグはいつ開催されますか？', a:'2年に一度のサイクルで開催されます。偶数年の秋にグループステージ、翌奇数年（春〜初夏）に決勝ラウンドが行われます。' },
      { q:'リーグA・B・C・Dの違いは？', a:'参加する欧州各国代表を実力別に4階層へ分けたものです。リーグAが最上位で大会の優勝を争い、各階層はさらに複数グループに分かれます。成績に応じて上位リーグへの昇格・下位リーグへの降格があります。' },
      { q:'優勝国はどうやって決まりますか？', a:'最上位リーグAのグループ首位国などが決勝ラウンド（準々決勝〜決勝）に進み、ノックアウト方式で優勝を争います。' },
      { q:'ネーションズリーグは日本から観られますか？', a:'日本国内のライブ・見逃し配信はDAZNが中心です。当サイトは公式・権利元が公開するハイライトのみを、スコアを隠したネタバレ防止表示でまとめています。' },
    ],
    body(){
      const rec = (LEAGUE_RECENT['nations']||[]).filter(r=>r.ms).slice(0,12);
      const natPicks = ['ポルトガル','スペイン','フランス','イングランド','ドイツ','イタリア','オランダ','ベルギー','クロアチア'].filter(n=>PAGE_OF[n]);
      return `<div class="post-body">
        <p>UEFAネーションズリーグ（UEFA Nations League）は、欧州各国代表が<strong>実力の近いチーム同士で真剣勝負</strong>を行えるようにUEFA（欧州サッカー連盟）が創設した国際大会です。中身の薄くなりがちな親善試合に代わる公式戦として、<strong>2018-19シーズン</strong>に始まり、以後は2年に一度（偶数年の秋にグループステージ、翌奇数年に決勝ラウンド）のサイクルで開催されています。</p>
        <p>当サイトでは、この大会の公式ハイライトを<strong>ネタバレ防止</strong>（スコアは既定で非表示）でまとめています。本ガイドでは、はじめて観る方にもわかるように大会の仕組みを整理します。</p>
      </div>

      <h2 class="lined">リーグA・B・C・Dとは？（実力別の4階層）</h2>
      <div class="post-body">
        <p>ネーションズリーグ最大の特徴は、参加する欧州の全代表を<strong>ランク（実力）に応じて4つのリーグに分ける</strong>点です。</p>
        <ul>
          <li><strong>リーグA</strong>：最上位。欧州の強豪国が集まり、大会の優勝を争います。</li>
          <li><strong>リーグB</strong>：中上位。</li>
          <li><strong>リーグC</strong>：中位。</li>
          <li><strong>リーグD</strong>：最下位。比較的小規模な協会の代表が中心です。</li>
        </ul>
        <p>各リーグはさらに<strong>複数のグループ</strong>（おおむね1グループ4か国）に分かれ、グループ内で<strong>ホーム・アンド・アウェーの総当たり</strong>を戦います。同じくらいの実力同士でぶつかるため、どの階層でも競った好ゲームになりやすいのが狙いです。</p>
      </div>

      <h2 class="lined">昇格・降格の仕組み</h2>
      <div class="post-body">
        <p>ネーションズリーグには<strong>昇格と降格</strong>があります。各グループの成績上位国は一つ上のリーグへ昇格し、下位国は一つ下のリーグへ降格します（大会ごとに細かいルールの調整はあります）。これにより、好成績を収めればより強い相手と戦える階層へ上がっていける仕組みになっています。リーグAとBの間など、隣り合う階層の間で<strong>昇降格プレーオフ</strong>が行われる大会もあります。</p>
      </div>

      <h2 class="lined">決勝ラウンド（準々決勝〜決勝）</h2>
      <div class="post-body">
        <p>大会の王者は、最上位<strong>リーグAのグループ</strong>を勝ち上がった国によって決まります。2024-25大会からは、リーグAの各グループ首位・2位による<strong>準々決勝（ホーム&アウェーの2試合制）</strong>が翌年3月に行われ、勝ち上がった4か国が<strong>「ファイナル4」（準決勝・決勝を集中開催）</strong>に進んで優勝を争う方式になりました。決勝ラウンドは例年<strong>6月</strong>に開催されます。</p>
      </div>

      <h2 class="lined">開催時期（カレンダー）</h2>
      <div class="post-body">
        <p>ネーションズリーグは2年サイクルで、おおまかに次のように進みます。</p>
        <ul>
          <li><strong>偶数年の9月〜11月</strong>：グループステージ（各国のインターナショナルマッチ期間に実施）。</li>
          <li><strong>翌・奇数年の3月</strong>：リーグA準々決勝、各階層の昇降格プレーオフ。</li>
          <li><strong>翌・奇数年の6月</strong>：決勝ラウンド（ファイナル4）。</li>
        </ul>
        <p>クラブの公式戦が止まる代表ウィーク（いわゆるインターナショナルブレーク）に組み込まれるため、所属クラブで活躍する選手たちが各国代表のユニフォームで対戦する点も見どころです。</p>
      </div>

      <h2 class="lined">歴代優勝国</h2>
      <div class="post-body">
        <ul>
          <li><strong>2018-19</strong>：ポルトガル</li>
          <li><strong>2020-21</strong>：フランス</li>
          <li><strong>2022-23</strong>：スペイン</li>
          <li><strong>2024-25</strong>：ポルトガル</li>
        </ul>
      </div>

      <h2 class="lined">W杯・EURO予選との関係</h2>
      <div class="post-body">
        <p>ネーションズリーグの成績は、ワールドカップ予選やEURO（欧州選手権）予選の<strong>プレーオフ出場権</strong>に結びつく仕組みが用意されています。通常の予選でストレートに本大会出場を決められなかった国にとって、ネーションズリーグでの好成績が<strong>敗者復活の“救済ルート”</strong>になり得ます。単なる親善試合ではなく、本大会への道にもつながる真剣勝負だということです。</p>
      </div>

      <h2 class="lined">日本代表は出場する？</h2>
      <div class="post-body">
        <p>ネーションズリーグは<strong>UEFA（欧州）加盟国の大会</strong>であり、アジア（AFC）に所属する<strong>日本代表は出場しません</strong>。ただし、欧州のクラブでプレーする日本人選手にとっては、チームメイトや対戦相手の代表選手が出場する大会でもあります。日本代表の試合は<a href="../league/japan-national-team.html">日本代表ページ</a>、欧州クラブの日本人選手は<a href="../player/latest.html">日本人選手の最新ハイライト</a>からどうぞ。</p>
      </div>

      ${rec.length?`<h2 class="lined">ネーションズリーグ 最新のハイライト</h2><div class="chips">${rec.map(r=>`<a href="../match/${r.ms}.html">${esc(r.home)} vs ${esc(r.away)}<small style="opacity:.6"> 第${r.matchday}節</small></a>`).join('')}</div>`:''}
      ${natPicks.length?`<h2 class="lined">注目の代表チーム（日程・ハイライト）</h2><div class="chips">${natPicks.map(n=>`<a href="../${PAGE_OF[n]}">${flagImg(n)}${esc(n)}代表</a>`).join('')}</div>`:''}

      <h2 class="lined">公式ハイライトの観かた（ネタバレ防止）</h2>
      <div class="post-body">
        <p>当サイトは<strong>公式・権利元がYouTube等で公開するハイライトのみ</strong>を掲載し、スコアを隠した<strong>ネタバレ防止表示</strong>で整理しています。結果を知りたくないときは一覧・試合ページのスコアが伏せられ、好きなタイミングだけ表示できます。日本国内での代表戦のライブ・見逃し配信は主に<strong>DAZN</strong>が扱います。</p>
        <p style="margin-top:6px">まずは大会トップから、観たい試合だけを開いてみてください。</p>
      </div>
      ${daznCta('ネーションズリーグを含む代表戦の配信はDAZNで。観るまでは通知オフが安心。')}
      <p style="margin-top:14px"><a href="../league/nations-league.html">▶ UEFAネーションズリーグ（順位・最新ハイライト・グループ別）</a> ／ <a href="../country/latest.html">▶ 代表・ネーションズリーグの最新ハイライト</a></p>`;
    } },
  { slug:'uefa-champions-league-guide',
    title:'UEFAチャンピオンズリーグ完全ガイド｜新方式リーグフェーズ・決勝トーナメント・日本から観る方法',
    h1:'UEFAチャンピオンズリーグ 完全ガイド',
    dek:'2024-25シーズンから変わった新方式「リーグフェーズ」（36クラブ・1つの順位表）、決勝トーナメント、開催時期、歴代優勝クラブ、そして日本から公式ハイライトを観る方法まで、チャンピオンズリーグのすべてを1ページに整理しました。',
    desc:'UEFAチャンピオンズリーグの仕組みを完全解説。新方式リーグフェーズ（36クラブ・8試合・単一順位表）、決勝トーナメント、歴代優勝クラブ、日本から公式ハイライトを観る方法まで。公式映像のみ・ネタバレ防止。',
    body(){
      const rec = (LEAGUE_RECENT['cl']||[]).filter(r=>r.ms).slice(0,12);
      const clubPicks = ['レアル・マドリード','バルセロナ','マンチェスター・シティ','リバプール','アーセナル','バイエルン','パリ・サンジェルマン','インテル','ミラン'].filter(n=>CLUBS[n]);
      return `<div class="post-body">
        <p>UEFAチャンピオンズリーグ（UEFA Champions League、CL）は、欧州各国のリーグ上位クラブが集う<strong>ヨーロッパ最高峰のクラブ大会</strong>です。世界最高峰の選手が所属クラブのユニフォームで激突する、1年でもっとも注目を集める舞台のひとつです。</p>
        <p>当サイトでは、この大会の公式ハイライトを<strong>ネタバレ防止</strong>（スコアは既定で非表示）でまとめています。本ガイドでは、2024-25シーズンから大きく変わった新方式も含め、仕組みをわかりやすく整理します。</p>
      </div>

      <h2 class="lined">新方式「リーグフェーズ」とは？（2024-25〜）</h2>
      <div class="post-body">
        <p>2024-25シーズンから、チャンピオンズリーグは従来の「グループステージ（4チーム×8組）」を廃止し、<strong>36クラブによる「リーグフェーズ」</strong>に生まれ変わりました。ポイントは次の通りです。</p>
        <ul>
          <li>参加クラブが<strong>32→36</strong>に増加。</li>
          <li>各クラブは<strong>異なる8クラブと対戦</strong>（ホーム4試合・アウェー4試合）。総当たりではありません。</li>
          <li>全36クラブを<strong>1つの順位表</strong>で争います（グループ分けなし）。</li>
        </ul>
      </div>

      <h2 class="lined">決勝トーナメント進出のルール</h2>
      <div class="post-body">
        <p>リーグフェーズ（第1〜8節）の最終順位によって、その後の進み方が決まります。</p>
        <ul>
          <li><strong>1〜8位</strong>：決勝トーナメント（ベスト16）へ<strong>自動進出</strong>。</li>
          <li><strong>9〜24位</strong>：<strong>プレーオフ（2試合制）</strong>に回り、勝てばベスト16へ。</li>
          <li><strong>25〜36位</strong>：敗退（この大会での戦いを終えます）。</li>
        </ul>
        <p>ベスト16以降は、ベスト16 → 準々決勝 → 準決勝（いずれもホーム&アウェーの2試合制）を経て、<strong>決勝は中立地の1試合</strong>で王者が決まります。</p>
      </div>

      <h2 class="lined">開催時期（カレンダー）</h2>
      <div class="post-body">
        <ul>
          <li><strong>9月〜翌1月</strong>：リーグフェーズ（第1〜8節）。</li>
          <li><strong>2月</strong>：プレーオフ（9〜24位）。</li>
          <li><strong>3月〜5月</strong>：決勝トーナメント（ベスト16〜準決勝）。</li>
          <li><strong>5月下旬〜6月</strong>：決勝（中立地開催）。</li>
        </ul>
        <p>多くの試合が日本時間の深夜〜早朝に行われるため、<strong>後から公式ハイライトで振り返る</strong>楽しみ方とも相性のよい大会です。</p>
      </div>

      <h2 class="lined">歴代優勝クラブ（近年）</h2>
      <div class="post-body">
        <p>通算優勝回数では<strong>レアル・マドリード</strong>が群を抜いて最多で、「CLといえばマドリー」と語られるほどの存在です。近年の優勝クラブは次の通りです。</p>
        <ul>
          <li><strong>2021-22</strong>：レアル・マドリード</li>
          <li><strong>2022-23</strong>：マンチェスター・シティ</li>
          <li><strong>2023-24</strong>：レアル・マドリード</li>
          <li><strong>2024-25</strong>：パリ・サンジェルマン（クラブ史上初）</li>
          <li><strong>2025-26</strong>：パリ・サンジェルマン（2連覇）</li>
        </ul>
      </div>

      <h2 class="lined">ヨーロッパリーグ（EL）との違い</h2>
      <div class="post-body">
        <p>チャンピオンズリーグが欧州<strong>1番手</strong>のクラブ大会なのに対し、<a href="../league/europa-league.html">UEFAヨーロッパリーグ（EL）</a>は<strong>2番手</strong>の大会です。ELも2024-25シーズンから36クラブのリーグフェーズ制に変わりました。ELの優勝クラブは、翌シーズンのチャンピオンズリーグ出場権を得られます。</p>
      </div>

      ${rec.length?`<h2 class="lined">チャンピオンズリーグ 最新のハイライト</h2><div class="chips">${rec.map(r=>`<a href="../match/${r.ms}.html">${esc(r.home)} vs ${esc(r.away)}<small style="opacity:.6"> 第${r.matchday}節</small></a>`).join('')}</div>`:''}
      ${clubPicks.length?`<h2 class="lined">注目のクラブ（日程・ハイライト）</h2><div class="chips">${clubPicks.map(n=>`<a href="../club/${CLUBS[n].slug}.html">${esc(n)}</a>`).join('')}</div>`:''}

      <h2 class="lined">日本から観る方法・公式ハイライト（ネタバレ防止）</h2>
      <div class="post-body">
        <p>日本国内でのチャンピオンズリーグのライブ・見逃し配信は主に<strong>WOWOW</strong>が扱います。当サイトは<strong>公式・権利元がYouTube等で公開するハイライトのみ</strong>を掲載し、スコアを隠した<strong>ネタバレ防止表示</strong>で整理しています。結果を知りたくないときは一覧・試合ページのスコアが伏せられ、好きなタイミングだけ表示できます。</p>
        <p style="margin-top:6px">まずは大会トップから、観たい試合だけを開いてみてください。</p>
      </div>
      ${streamCta('cl')}
      <p style="margin-top:14px"><a href="../league/champions-league.html">▶ UEFAチャンピオンズリーグ（順位・最新ハイライト）</a> ／ <a href="../league/europa-league.html">▶ UEFAヨーロッパリーグ</a></p>`;
    } },
  { slug:'uefa-europa-league-guide',
    title:'UEFAヨーロッパリーグ完全ガイド｜新方式リーグフェーズ・決勝トーナメント・日本から観る方法',
    h1:'UEFAヨーロッパリーグ 完全ガイド',
    dek:'2024-25シーズンから変わった新方式「リーグフェーズ」（36クラブ・1つの順位表）、決勝トーナメント、CLとの違い、優勝のメリット、日本人選手、そして日本から公式ハイライトを観る方法まで、ヨーロッパリーグのすべてを1ページに整理しました。',
    desc:'UEFAヨーロッパリーグの仕組みを完全解説。新方式リーグフェーズ（36クラブ・単一順位表）、決勝トーナメント、CLとの違い、優勝でCL出場権、歴代優勝クラブ、日本から観る方法まで。公式映像のみ・ネタバレ防止。',
    body(){
      const rec = (LEAGUE_RECENT['el']||[]).filter(r=>r.ms).slice(0,12);
      // EL出場クラブ（＝EL試合に登場するチーム）に所属する日本人選手を導出（国内リーグ名では判定できないため）
      const elPlayers = []; { const seen=new Set();
        for(const r of (LEAGUE_RECENT['el']||[])) for(const t of [r.home,r.away]) for(const p of jpPlayersFor(t)) if(p&&p.slug&&!seen.has(p.slug)){ seen.add(p.slug); elPlayers.push(p); } }
      return `<div class="post-body">
        <p>UEFAヨーロッパリーグ（UEFA Europa League、EL）は、<a href="../guide/uefa-champions-league-guide.html">チャンピオンズリーグ</a>に次ぐ<strong>欧州2番手のクラブ大会</strong>です。各国リーグの上位〜中位クラブや、チャンピオンズリーグの予選・リーグフェーズで敗退したクラブなどが参加し、ヨーロッパの舞台で優勝を争います。</p>
        <p>当サイトでは、この大会の公式ハイライトを<strong>ネタバレ防止</strong>（スコアは既定で非表示）でまとめています。本ガイドでは、2024-25シーズンから変わった新方式も含め、仕組みをわかりやすく整理します。</p>
      </div>

      <h2 class="lined">新方式「リーグフェーズ」とは？（2024-25〜）</h2>
      <div class="post-body">
        <p>ヨーロッパリーグもチャンピオンズリーグと同様、2024-25シーズンから従来のグループステージを廃止し、<strong>36クラブによる「リーグフェーズ」</strong>に変わりました。</p>
        <ul>
          <li>各クラブは<strong>異なる8クラブと対戦</strong>（ホーム4試合・アウェー4試合）。総当たりではありません。</li>
          <li>全36クラブを<strong>1つの順位表</strong>で争います（グループ分けなし）。</li>
        </ul>
      </div>

      <h2 class="lined">決勝トーナメント進出のルール</h2>
      <div class="post-body">
        <p>リーグフェーズ（第1〜8節）の最終順位によって、その後の進み方が決まります（チャンピオンズリーグと同じ枠組みです）。</p>
        <ul>
          <li><strong>1〜8位</strong>：決勝トーナメント（ベスト16）へ<strong>自動進出</strong>。</li>
          <li><strong>9〜24位</strong>：<strong>プレーオフ（2試合制）</strong>に回り、勝てばベスト16へ。</li>
          <li><strong>25〜36位</strong>：敗退（この大会での戦いを終えます）。</li>
        </ul>
        <p>ベスト16以降はホーム&アウェーの2試合制で勝ち上がり、<strong>決勝は中立地の1試合</strong>で王者が決まります。</p>
      </div>

      <h2 class="lined">チャンピオンズリーグとの違い・優勝のメリット</h2>
      <div class="post-body">
        <p>ELはCLに次ぐ2番手の大会ですが、見どころとメリットは大きい大会です。</p>
        <ul>
          <li><strong>優勝クラブは、翌シーズンのチャンピオンズリーグ出場権</strong>を得られます。リーグ戦で上位に届かなかったクラブにとって、ELは“CLへの近道”にもなります。</li>
          <li>名門クラブの参戦も多く、好カードが揃います。</li>
        </ul>
        <p>CLの仕組みは<a href="../guide/uefa-champions-league-guide.html">チャンピオンズリーグ完全ガイド</a>で、ELの下に位置する欧州3番手の大会は<a href="../guide/uefa-conference-league-guide.html">UEFAカンファレンスリーグ完全ガイド</a>で詳しく解説しています。</p>
      </div>

      <h2 class="lined">開催時期（カレンダー）</h2>
      <div class="post-body">
        <ul>
          <li><strong>9月〜翌1月</strong>：リーグフェーズ（第1〜8節）。</li>
          <li><strong>2月</strong>：プレーオフ（9〜24位）。</li>
          <li><strong>3月〜5月</strong>：決勝トーナメント（ベスト16〜準決勝）。</li>
          <li><strong>5月下旬</strong>：決勝（中立地開催）。</li>
        </ul>
      </div>

      <h2 class="lined">歴代優勝クラブ（近年）</h2>
      <div class="post-body">
        <p>通算優勝回数では<strong>セビージャ</strong>が最多で、EL（旧UEFAカップ時代を含む）を得意とするクラブとして知られます。近年の優勝クラブは次の通りです。</p>
        <ul>
          <li><strong>2021-22</strong>：アイントラハト・フランクフルト</li>
          <li><strong>2022-23</strong>：セビージャ</li>
          <li><strong>2023-24</strong>：アタランタ</li>
          <li><strong>2024-25</strong>：トッテナム</li>
          <li><strong>2025-26</strong>：アストン・ヴィラ</li>
        </ul>
      </div>

      ${elPlayers.length?`<h2 class="lined">ヨーロッパリーグの日本人選手</h2><div class="chips">${elPlayers.slice(0,10).map(p=>`<a href="../player/${p.slug}.html">${esc(p.name)}<small style="opacity:.6"> ${esc(p.pos||'')}</small></a>`).join('')}</div>`:''}
      ${rec.length?`<h2 class="lined">ヨーロッパリーグ 最新のハイライト</h2><div class="chips">${rec.map(r=>`<a href="../match/${r.ms}.html">${esc(r.home)} vs ${esc(r.away)}<small style="opacity:.6"> 第${r.matchday}節</small></a>`).join('')}</div>`:''}

      <h2 class="lined">日本から観る方法・公式ハイライト（ネタバレ防止）</h2>
      <div class="post-body">
        <p>日本国内でのヨーロッパリーグのライブ・見逃し配信は主に<strong>WOWOW</strong>が扱います。当サイトは<strong>公式・権利元がYouTube等で公開するハイライトのみ</strong>を掲載し、スコアを隠した<strong>ネタバレ防止表示</strong>で整理しています。結果を知りたくないときは一覧・試合ページのスコアが伏せられ、好きなタイミングだけ表示できます。</p>
        <p style="margin-top:6px">まずは大会トップから、観たい試合だけを開いてみてください。</p>
      </div>
      ${streamCta('el')}
      <p style="margin-top:14px"><a href="../league/europa-league.html">▶ UEFAヨーロッパリーグ（順位・最新ハイライト）</a> ／ <a href="../league/champions-league.html">▶ UEFAチャンピオンズリーグ</a></p>`;
    } },
  { slug:'world-cup-winners-history', entities:['ブラジル','ドイツ','ウルグアイ','スペイン','イングランド'],
    title:'FIFAワールドカップ歴代優勝国一覧｜優勝回数ランキング・年度別の王者（1930〜）',
    h1:'FIFAワールドカップ 歴代優勝国 完全ガイド',
    dek:'FIFAワールドカップの歴代優勝国を、優勝回数ランキングと年度別一覧で整理しました。「どの国が何回優勝している？」「○○年の王者は？」がひと目でわかります。',
    desc:'FIFAワールドカップの歴代優勝国を完全網羅。優勝回数ランキング（ブラジル5回、ドイツ・イタリア4回ほか）と1930〜2026年の年度別優勝国一覧。各代表の公式ハイライトへも。',
    body(){
      // 優勝回数ランキング（1930〜2026の確定した歴史的事実）。pageが在庫にある国は代表ページへ内部リンク。
      const RANK = [
        { n:'ブラジル', c:5, yrs:'1958・1962・1970・1994・2002' },
        { n:'ドイツ', c:4, yrs:'1954・1974・1990・2014', note:'1954・1974・1990は西ドイツ' },
        { n:'イタリア', c:4, yrs:'1934・1938・1982・2006' },
        { n:'アルゼンチン', c:3, yrs:'1978・1986・2022' },
        { n:'ウルグアイ', c:2, yrs:'1930・1950' },
        { n:'フランス', c:2, yrs:'1998・2018' },
        { n:'スペイン', c:2, yrs:'2010・2026' },
        { n:'イングランド', c:1, yrs:'1966' },
      ];
      // 年度別の優勝国（第1回1930〜2026）。西ドイツ時代は注記つき。
      const YEARS = [
        ['1930','ウルグアイ'],['1934','イタリア'],['1938','イタリア'],['1950','ウルグアイ'],
        ['1954','西ドイツ'],['1958','ブラジル'],['1962','ブラジル'],['1966','イングランド'],
        ['1970','ブラジル'],['1974','西ドイツ'],['1978','アルゼンチン'],['1982','イタリア'],
        ['1986','アルゼンチン'],['1990','西ドイツ'],['1994','ブラジル'],['1998','フランス'],
        ['2002','ブラジル'],['2006','イタリア'],['2010','スペイン'],['2014','ドイツ'],
        ['2018','フランス'],['2022','アルゼンチン'],['2026','スペイン'],
      ];
      const cLink = nm => { const base = nm==='西ドイツ' ? 'ドイツ' : nm; const info = COUNTRIES[base]; return (info && info.slug && existsSync(`site/country/${info.slug}.html`)) ? `<a href="../country/${info.slug}.html">${flagImg(base)}${esc(nm)}</a>` : `${flagImg(base)}${esc(nm)}`; };
      const css = `<style>.wcw{border-collapse:collapse;width:100%;font-size:14px;margin:8px 0}.wcw th,.wcw td{padding:8px 10px;border-bottom:1px solid var(--line);text-align:left}.wcw th{color:var(--muted);font-weight:700;font-size:12px}.wcw td.c{font-weight:800;font-variant-numeric:tabular-nums;white-space:nowrap}.wcy{border-collapse:collapse;width:100%;font-size:14px;margin:8px 0}.wcy th,.wcy td{padding:7px 10px;border-bottom:1px solid var(--line);text-align:left}.wcy td.y{font-weight:800;font-variant-numeric:tabular-nums;width:4.5em}</style>`;
      return css + `<div class="post-body">
        <p>FIFAワールドカップ（W杯）は1930年の第1回大会から、4年に一度開催されてきたサッカーの世界一決定戦です。これまでに優勝したのは<strong>わずか8か国</strong>。本ガイドでは、<strong>優勝回数ランキング</strong>と<strong>年度別の優勝国一覧</strong>で、歴代の王者をまとめます（1930〜2026年の確定した記録）。</p>
      </div>

      <h2 class="lined">優勝回数ランキング</h2>
      <table class="wcw"><thead><tr><th>国</th><th>優勝回数</th><th>優勝年</th></tr></thead><tbody>
      ${RANK.map(r=>`<tr><td>${cLink(r.n)}</td><td class="c">${r.c}回</td><td>${esc(r.yrs)}${r.note?`<small style="opacity:.65"> ※${esc(r.note)}</small>`:''}</td></tr>`).join('')}
      </tbody></table>
      <p class="post-body" style="font-size:12.5px;opacity:.75">※ 現在のドイツは、1954・1974・1990年の西ドイツ時代の優勝を含めて通算4回としています。</p>

      <h2 class="lined">年度別の優勝国（1930〜2026）</h2>
      <table class="wcy"><thead><tr><th>開催年</th><th>優勝国</th></tr></thead><tbody>
      ${YEARS.map(([y,n])=>`<tr><td class="y">${y}</td><td>${cLink(n)}</td></tr>`).join('')}
      </tbody></table>

      <h2 class="lined">各代表の公式ハイライト</h2>
      <div class="post-body"><p>当サイトでは、公式・権利元が公開する各代表の公式ハイライトを、スコアを隠した<strong>ネタバレ防止表示</strong>でまとめています。代表ページから、歴代成績や公式ハイライトをご覧いただけます。</p></div>
      <div class="chips">${[...new Set(RANK.map(r=>r.n))].map(cLink).join('')}</div>
      ${iconicMomentsBlock('world-cup', 'FIFAワールドカップ')}
      <p style="margin-top:14px"><a href="../?league=wc">▶ FIFAワールドカップ26の試合一覧・ハイライト</a> ／ <a href="../guide/world-cup-2026-how-to-watch.html">▶ W杯26を日本から観る方法</a></p>`;
    } },
];
// データ駆動の独自記事（原稿は data/articles.json に分離＝build-site.mjs を肥大化させない）。
// 各記事は {slug,title,h1,dek,desc,body(HTML),entities?} で、GUIDES と同じ仕組みで /guide/<slug>.html に生成する。
try {
  if (existsSync('data/articles.json')) {
    const arts = JSON.parse(readFileSync('data/articles.json','utf8'));
    for (const a of (Array.isArray(arts) ? arts : (arts.articles||[]))) {
      if (!a || !a.slug || !a.h1 || !a.body) continue;
      if (GUIDES.some(g => g.slug === a.slug)) continue;   // slug衝突は既存GUIDESを優先
      GUIDES.push({ slug:a.slug, title:a.title||a.h1, h1:a.h1, dek:a.dek||'', desc:a.desc||a.dek||'', entities:a.entities||[], faq:Array.isArray(a.faq)?a.faq:[], body(){ return a.body; } });
    }
  }
} catch(e){ console.warn('articles.json読込失敗:', e.message); }
const guidesByEntity = {};
for(const g of GUIDES) (g.entities||[]).forEach(e=>{ (guidesByEntity[e]=guidesByEntity[e]||[]).push({slug:g.slug, h1:g.h1}); });
function guideLinksFor(name){ const gs=guidesByEntity[name]||[]; return gs.length?`<div class="side-guides"><div class="side-h">関連ガイド</div>${gs.map(x=>`<a class="guide-link" href="../guide/${x.slug}.html">📘 ${esc(x.h1)}</a>`).join('')}</div>`:''; }
// 実在するガイド slug の集合（リーグハブの関連記事リンクの存在チェック用。デッドリンク防止）。
const GUIDE_SLUGS = new Set(GUIDES.map(g=>g.slug));

let nc=0, ncl=0;
for(const [name,info] of Object.entries(COUNTRIES)){ if(entityMatches(name).length){ buildCountry(name,info); nc++; } }
for(const [name,info] of Object.entries(CLUBS)){ buildClub(name,info); ncl++; }
let npl=0; for(const p of PLAYERS){ buildPlayer(p); npl++; } if(PLAYERS.length){ buildPlayerIndex(); if(Object.keys(PLAYER_NEWS).length) buildJpPlayersNews(); }

// ========================= 欧州リーグ ハブページ =========================
mkdirSync('site/league', { recursive:true });
const leagueUrls = [];
function buildLeague(h){
  const { clubsIn, ms } = leagueMatches(h.clubLabel);
  const stand = RAIL_TABLE[h.code] || [];
  const recent = (LEAGUE_RECENT[h.code] || []).slice(0, 12);
  // 次節の試合日程：未消化試合のうち「今日以降（日本時間）」を最も近い節でまとめる
  const upCutoff = new Date(`${TODAY}T00:00:00+09:00`).getTime();
  const upFuture = (LEAGUE_UPCOMING[h.code] || []).filter(m=>{ const t=new Date(m.dateUTC).getTime(); return !isNaN(t) && t>=upCutoff; });
  const upMd = upFuture.length ? upFuture[0].matchday : null;
  const fixtures = (upMd!=null ? upFuture.filter(m=>m.matchday===upMd) : upFuture).slice(0, 12);
  if(!ms.length && !stand.length && !recent.length && !fixtures.length) return;   // 試合・順位表・最新ハイライト・日程のいずれも無ければ建てない
  const path=`league/${h.slug}.html`, url=`${DOMAIN}/${path}`;
  const clubChips = clubsIn.filter(c=>CLUBS[c]).map(c=>{ const cr=CREST[CLUBS[c].slug]; return `<a class="clubchip" href="../club/${CLUBS[c].slug}.html">${cr?`<img src="${cr}" alt="" loading="lazy">`:'🛡️'}${esc(c)}</a>`; }).join('');
  const others = LEAGUE_LIST.filter(x=>x.slug!==h.slug);
  const cross = others.length?`<h2 class="lined">他の欧州リーグ</h2><div class="chips">${others.map(x=>`<a href="../league/${x.slug}.html">${esc(x.name)}</a>`).join('')}<a href="../search.html">🔍 クラブ・選手・大会を検索</a></div>`:`<div class="chips"><a href="../search.html">🔍 クラブ・選手・大会を検索</a></div>`;
  // このリーグに所属する日本人選手 → 選手プロフィールへ相互リンク（リーグ→選手。新シーズンの検索需要に噛み合わせ、選手ページの内部リンクを増やす）
  const leaguePlayers = PLAYERS.filter(p=>p.club && isJP(p) && CLUBS[p.club] && CLUBS[p.club].league===h.clubLabel);
  const playerChips = leaguePlayers.length?`<h2 class="lined">注目の日本人選手</h2><div class="chips">${leaguePlayers.slice(0,12).map(p=>`<a href="../player/${p.slug}.html">${esc(p.name)}<small style="opacity:.6"> ${esc(p.pos)}</small></a>`).join('')}</div>`:'';
  const leagueStars = PLAYERS.filter(p=>p.club && !isJP(p) && CLUBS[p.club] && CLUBS[p.club].league===h.clubLabel);
  const starChips = leagueStars.length?`<h2 class="lined">このリーグの注目選手</h2><div class="chips">${leagueStars.slice(0,12).map(p=>`<a href="../player/${p.slug}.html">${esc(p.name)}<small style="opacity:.6"> ${esc(p.pos)}</small></a>`).join('')}</div>`:'';
  const ogimg = recent[0]?`https://i.ytimg.com/vi/${recent[0].videoId}/hqdefault.jpg`:(ms[0]?`https://i.ytimg.com/vi/${ms[0].id}/hqdefault.jpg`:`${DOMAIN}/og.png`);
  const desc = HUB_DESC[h.code] || `${h.name}（${h.country}）の順位表・最新ハイライト動画・試合結果・日程をまとめて掲載。公式映像のみ・ネタバレ防止表示に対応。`.slice(0,120);
  // 順位表（RAIL_TABLE=リーグJSONの結果から計算済み）。クラブ名は在庫があればクラブ図鑑へリンク。
  const hubCss = `<style>.stand-wrap{overflow-x:auto;margin:8px 0 4px}.stand{border-collapse:collapse;width:100%;font-size:13px;min-width:340px}.stand th,.stand td{padding:6px 8px;text-align:center;border-bottom:1px solid var(--line)}.stand th{color:var(--muted);font-weight:700;font-size:11.5px;white-space:nowrap}.stand td.tm{text-align:left;font-weight:700;white-space:nowrap}.stand td.tm a{color:var(--accent);text-decoration:none}.stand td.tm a:hover{text-decoration:underline}.stand td.rk{color:var(--muted);width:2em}.stand td.pts{font-weight:800}.stand tbody tr:hover{background:var(--card2)}.stand-note{font-size:11px;color:var(--muted);margin:4px 2px 0}.fx{list-style:none;margin:8px 0 4px;padding:0}.fx li{display:flex;gap:10px;align-items:baseline;padding:7px 4px;border-bottom:1px solid var(--line);font-size:13.5px;flex-wrap:wrap}.fx .fx-d{color:var(--muted);font-size:12px;min-width:6.8em;font-variant-numeric:tabular-nums}.fx .fx-m{font-weight:700}.fx .fx-m a{color:var(--accent);text-decoration:none}.fx .fx-m a:hover{text-decoration:underline}.fx .fx-m em{color:var(--muted);font-style:normal;font-weight:400;margin:0 4px}.faq{margin:6px 0 2px}.faq-q{border-bottom:1px solid var(--line);padding:9px 2px}.faq-q summary{cursor:pointer;font-weight:700;font-size:14px}.faq-a{color:var(--muted);font-size:13.5px;margin-top:6px;line-height:1.75}.rank2{display:flex;gap:16px;flex-wrap:wrap;margin:8px 0 2px}.rank-col{flex:1;min-width:210px}.rank-h{font-weight:800;font-size:13px;margin:4px 0 4px}.rank-list{margin:0;padding:0;list-style:none;counter-reset:rk}.rank-list li{display:flex;align-items:baseline;gap:8px;padding:6px 2px;border-bottom:1px solid var(--line);font-size:13px;counter-increment:rk}.rank-list li::before{content:counter(rk);color:var(--muted);font-weight:800;min-width:1.3em}.rk-n{flex:1;font-weight:700}.rk-n a{color:var(--accent);text-decoration:none}.rk-n a:hover{text-decoration:underline}.rk-v{color:var(--muted);font-weight:700;font-variant-numeric:tabular-nums}.scorer-list{margin:8px 0 2px;padding:0;list-style:none;counter-reset:sc}.scorer-list li{display:flex;align-items:baseline;gap:8px;padding:6px 2px;border-bottom:1px solid var(--line);font-size:13px;counter-increment:sc;flex-wrap:wrap}.scorer-list li::before{content:counter(sc);color:var(--muted);font-weight:800;min-width:1.4em}.scorer-list .sc-nm{font-weight:700}.scorer-list .sc-tm{color:var(--muted);font-size:12px;flex:1}.scorer-list .sc-tm a{color:var(--accent);text-decoration:none}.scorer-list .sc-tm a:hover{text-decoration:underline}.scorer-list .sc-g{font-weight:800;font-variant-numeric:tabular-nums}.scorer-list .sc-g small{font-weight:700;color:var(--muted)}.scorer-list .sc-a{color:var(--muted);font-size:11.5px}</style>`;
  // 次節の日程（未消化・日本時間）。クラブは在庫があればクラブ図鑑へリンク。将来試合なのでスコアは無し＝ネタバレ配慮不要。
  const fixTable = fixtures.length ? `<h2 class="lined">${esc(h.name)} 次の試合日程${upMd!=null?`（第${upMd}節）`:''}</h2>
  <ul class="fx">${fixtures.map(m=>{ const hs=CLUBS[m.home]&&CLUBS[m.home].slug, as=CLUBS[m.away]&&CLUBS[m.away].slug;
    const hn=hs?`<a href="../club/${hs}.html">${esc(m.home)}</a>`:esc(m.home); const an=as?`<a href="../club/${as}.html">${esc(m.away)}</a>`:esc(m.away);
    return `<li><span class="fx-d">${fixtureJst(m.dateUTC)}</span><span class="fx-m">${hn} <em>vs</em> ${an}</span></li>`; }).join('')}</ul>
  <p class="stand-note">※ 日本時間。日程・時刻は変更される場合があります。試合後は公式ハイライトを掲載します。</p>
  <p style="margin:6px 2px 0"><a href="../schedule/">▶ 欧州5大リーグ 今週の試合日程（全リーグ横断）</a></p>` : '';
  const standTable = stand.length ? `<h2 class="lined">${esc(h.name)} 順位表</h2>
  <div class="stand-wrap"><table class="stand"><thead><tr><th>#</th><th>クラブ</th><th title="試合数">試</th><th title="勝ち">勝</th><th title="引き分け">分</th><th title="負け">敗</th><th title="得失点差">得失</th><th title="勝点">点</th></tr></thead><tbody>
  ${stand.map(r=>{ const cs=CLUBS[r.name]&&CLUBS[r.name].slug; const nm=cs?`<a href="../club/${cs}.html">${esc(r.name)}</a>`:esc(r.name); return `<tr><td class="rk">${r.pos}</td><td class="tm">${nm}</td><td>${r.played}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td>${r.gd>0?'+':''}${r.gd}</td><td class="pts">${r.pts}</td></tr>`; }).join('')}
  </tbody></table></div>
  <p class="stand-note">※ 当サイト掲載の結果から集計。未消化・未取得の試合は反映されないことがあります。</p>` : '';
  // チーム別スタッツ・ランキング（順位表と同じ自前集計データから。攻撃力＝総得点／堅守＝総失点の少なさ）
  const rankBlock = (()=>{
    const pl = stand.filter(r=>r.played>0);
    if(pl.length<3) return '';
    const atk = [...pl].sort((a,b)=> b.gf-a.gf || b.gd-a.gd).slice(0,5);
    const def = [...pl].sort((a,b)=> a.ga-b.ga || b.gd-a.gd).slice(0,5);
    const li = (r,val,unit)=>{ const cs=CLUBS[r.name]&&CLUBS[r.name].slug; const nm=cs?`<a href="../club/${cs}.html">${esc(r.name)}</a>`:esc(r.name); return `<li><span class="rk-n">${nm}</span><span class="rk-v">${val}${unit}</span></li>`; };
    return `<h2 class="lined">${esc(h.name)} チーム別スタッツ</h2><div class="rank2">`
      + `<div class="rank-col"><div class="rank-h">⚔️ 攻撃力（総得点）</div><ol class="rank-list">${atk.map(r=>li(r,r.gf,'点')).join('')}</ol></div>`
      + `<div class="rank-col"><div class="rank-h">🛡️ 堅守（総失点の少なさ）</div><ol class="rank-list">${def.map(r=>li(r,r.ga,'失点')).join('')}</ol></div>`
      + `</div><p class="stand-note">※ 当サイト掲載の結果からの集計です（チーム単位）。</p>`;
  })();
  // 得点王ランキング（選手別・data/topscorers-<code>.json＝football-data由来）。累計スタッツなので順位表と同レベル（ネタバレ配慮不要）。
  const scList = TOPSCORERS[h.code] || [];
  const scorerBlock = scList.length ? `<h2 class="lined">${esc(h.name)} 得点ランキング</h2>
  <ol class="scorer-list">${scList.slice(0,10).map(s=>{
    const cs=CLUBS[s.team]&&CLUBS[s.team].slug; const tm=cs?`<a href="../club/${cs}.html">${esc(s.team)}</a>`:esc(s.team);
    const a=(s.assists!=null&&s.assists!=='')?`<span class="sc-a">${s.assists}A</span>`:'';
    return `<li><span class="sc-nm">${esc(s.name)}</span><span class="sc-tm">${tm}</span><span class="sc-g">${s.goals}<small>G</small></span>${a}</li>`;
  }).join('')}</ol>
  <p class="stand-note">※ 出典: football-data.org（${TODAY}時点の集計）。選手名は原語表記。</p>` : '';
  // 最新ハイライト（動画あり試合、新しい順）→ 各試合ページへ内部リンク
  const recentBlock = recent.length ? `<h2 class="lined">最新のハイライト</h2><div class="chips">${recent.map(r=>`<a href="../match/${r.ms}.html">${esc(r.home)} vs ${esc(r.away)}<small style="opacity:.6"> 第${r.matchday}節</small></a>`).join('')}</div>` : '';
  // リーグ・グループ別（ネーションズリーグ等、matchにgroup（例"A1"）がある場合のみ）。「ネーションズリーグ リーグA グループ」系クエリ＋回遊・網羅感を強化。
  let groupBlock = '';
  {
    const withGrp = (LEAGUE_RECENT[h.code]||[]).filter(r=>r.group && r.ms);
    if(withGrp.length){
      const byTier = {};
      for(const r of withGrp){ const tier=r.group[0], num=r.group.slice(1); (byTier[tier]=byTier[tier]||{}); (byTier[tier][num]=byTier[tier][num]||[]).push(r); }
      const sections = ['A','B','C','D'].filter(t=>byTier[t]).map(t=>{
        const grps = Object.keys(byTier[t]).sort((a,b)=>(+a)-(+b)).map(n=>{
          const ms2 = byTier[t][n].slice().sort((a,b)=>(a.matchday||0)-(b.matchday||0));
          // このグループの出場国（国ページがあればリンク）。「ネーションズリーグ リーグA 組み合わせ」系クエリ＋回遊を強化
          const gteams = [...new Set(ms2.flatMap(r=>[r.home,r.away]).filter(Boolean))];
          const teamsLine = gteams.length ? `<div class="nlg-teams">${gteams.map(tm=>PAGE_OF[tm]?`<a href="../${PAGE_OF[tm]}">${esc(tm)}</a>`:`<span>${esc(tm)}</span>`).join('')}</div>` : '';
          return `<div class="nlg-grp"><div class="nlg-gh">グループ${esc(n)}</div>${teamsLine}<div class="chips">${ms2.map(r=>`<a href="../match/${r.ms}.html">${esc(r.home)} vs ${esc(r.away)}<small style="opacity:.6"> 第${r.matchday}節</small></a>`).join('')}</div></div>`;
        }).join('');
        return `<div class="nlg-tier" id="nl-tier-${esc(t)}"><h3 class="nlg-th">リーグ${esc(t)}</h3>${grps}</div>`;
      }).join('');
      const tierNav = ['A','B','C','D'].filter(t=>byTier[t]).map(t=>`<a href="#nl-tier-${t}">リーグ${t}</a>`).join('');
      groupBlock = `<h2 class="lined">リーグ・グループ別で見る</h2><style>.nlg-tier{margin:10px 0 6px;scroll-margin-top:70px}.nlg-th{font-size:14px;font-weight:800;color:var(--accent);margin:12px 0 4px}.nlg-grp{margin:6px 0 10px}.nlg-gh{font-size:12px;font-weight:700;color:var(--muted);margin:4px 2px}.nlg-teams{display:flex;flex-wrap:wrap;gap:6px;margin:2px 2px 6px}.nlg-teams a,.nlg-teams span{font-size:12.5px;font-weight:700;padding:3px 9px;border:1px solid var(--line);border-radius:999px;color:var(--accent);text-decoration:none}.nlg-teams span{color:var(--muted);font-weight:600}.nlg-teams a:hover{background:var(--card2)}.nlg-nav{display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 10px}.nlg-nav a{font-weight:800;font-size:13px;padding:5px 12px;border:1px solid var(--line);border-radius:999px;color:var(--accent);text-decoration:none}.nlg-nav a:hover{background:var(--card2)}</style>${tierNav?`<div class="nlg-nav">${tierNav}</div>`:''}${sections}`;
    }
  }
  // 節別ページへのナビ（第1節〜）＝各節まとめページへの内部リンク網。現行シーズンの全節を列挙。
  const mdn = (typeof MDNAV!=='undefined') ? MDNAV[h.code] : null;
  const mdNavBlock = (mdn && mdn.mds && mdn.mds.length) ? `<h2 class="lined">節別で見る（${mdn.season}-${String((mdn.season+1)%100).padStart(2,'0')}）</h2><div class="chips">${mdn.mds.map(n=>`<a href="../matchday/${h.code}-${mdn.season}-md${n}.html">第${n}節</a>`).join('')}</div>` : '';
  // 過去シーズンのアーカイブ（歴代順位・結果・得点王）への内部リンク
  const histSeasons = (typeof HISTORY_BY_CODE!=='undefined' ? HISTORY_BY_CODE[h.code] : null) || [];
  const histBlock = histSeasons.length ? `<h2 class="lined">過去シーズン（歴代順位・結果・得点王）</h2><div class="chips">${histSeasons.map(x=>`<a href="../league/${h.slug}-${x.seasonLabel}.html">${esc(x.seasonLabel)} シーズン</a>`).join('')}</div>` : '';
  // FAQ（GEO/AI検索向け＝最新の事実をQ&Aで抽出しやすく。可視ブロック＋FAQPage構造化データ）
  const faqItems = [];
  if(stand.length){ const t=stand[0]; faqItems.push({ q:`${h.name}の首位はどこ？（現在の順位表）`, a:`${TODAY}時点で首位は${t.name}（勝点${t.pts}・${t.played}試合）。当サイト掲載の結果から集計した最新順位表を${h.name}ページに掲載しています。` }); }
  if(scList.length){ const t=scList[0]; faqItems.push({ q:`${h.name}の得点ランキング1位は？（今季）`, a:`${TODAY}時点の得点ランキング首位は${t.name}（${t.team}）で${t.goals}ゴールです。上位10名を${h.name}ページの得点ランキングに掲載しています。出典: football-data.org。` }); }
  if(fixtures.length){ const n=fixtures[0]; faqItems.push({ q:`${h.name}の次の試合はいつ？`, a:`直近は${fixtureJst(n.dateUTC)}（日本時間）に${n.home} vs ${n.away}${upMd!=null?`ほか第${upMd}節`:''}が予定されています。全リーグ横断の日程は /schedule/ でも確認できます。` }); }
  if(LEAGUE_FAQ[h.code]) for(const it of LEAGUE_FAQ[h.code]) faqItems.push(it);   // 大会固有の仕組み系FAQ（安定した事実）
  faqItems.push({ q:`${h.name}のハイライト動画はどこで見られる？`, a:`Football Highlights Compassが、公式・権利元がYouTube等で公開している${h.name}のハイライトのみを、スコアを隠したネタバレ防止表示でまとめています。試合ページから公式映像へ移動できます。` });
  const graph=[{"@type":"CollectionPage","name":h.name,"url":url,"inLanguage":"ja","isPartOf":{"@type":"WebSite","name":"Football Highlights Compass","url":DOMAIN+'/'}}, crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:'欧州リーグ',url:DOMAIN+'/'},{name:h.name,url}]), faqLd(faqItems)];
  graph.push(itemListLd(ms));
  // 「○○ ハイライト」「○○ 動画」は実クエリで11〜20位（あと一歩）に多いため、titleは「ハイライト動画」を
  // リーグ名の直後（先頭寄り）に置いて完全一致度を上げる（旧: 順位表・得点王が先でハイライトが後ろに埋没）。
  const head=HEAD({ title:`${h.name} ハイライト動画${stand.length?'・順位表':''}${scList.length?'・得点王':''}${HUB_TITLE_TAIL[h.code]||''}｜最新結果`, ogtitle:`${h.name} ハイライト動画${stand.length?'・順位表':''}${HUB_TITLE_TAIL[h.code]||''}`, desc, url, ogimg, modified:`${TODAY}T12:00:00+09:00`, jsonld:graph });
  const out = head + TOPBAR + `<article class="post entity">
  ${crumb([{label:'トップ',href:'../'},{label:'欧州リーグ'},{label:h.name}])}
  <p class="kicker">⚽ 欧州サッカー</p>
  <h1 class="headline">${esc(h.name)}｜公式ハイライト</h1>
  <p class="dek">${esc(h.blurb)}${['cl','nations','el','conference','acl','jpn','carabao'].includes(h.code)?'この大会':`${esc(h.country)}のトップリーグ`}の試合を、公式・権利元が公開するハイライトで掲載しています（公式映像のみ・ネタバレ防止）。新シーズンの試合も随時追加します。</p>
  ${HUB_INTRO[h.code]||''}
  ${(standTable||fixTable||faqItems.length)?hubCss:''}
  ${standTable}
  ${scorerBlock}
  ${rankBlock}
  ${fixTable}
  ${recentBlock}
  ${groupBlock}
  ${LEAGUE_GUIDE[h.code]?`<p style="margin:10px 2px 0"><a href="../guide/${LEAGUE_GUIDE[h.code].slug}.html">📘 ${esc(h.name)}の仕組みを完全ガイドで読む（${esc(LEAGUE_GUIDE[h.code].tag)}）</a></p>`:''}
  ${(()=>{ const rel=(LEAGUE_RELATED_GUIDES[h.code]||[]).filter(g=>GUIDE_SLUGS.has(g.slug)); return rel.length?`<div class="hub-guides"><h2 class="lined">関連する解説記事</h2><div class="chips">${rel.map(g=>`<a href="../guide/${g.slug}.html">📘 ${esc(g.label)}</a>`).join('')}</div></div>`:''; })()}
  ${(h.code==='nations' && typeof NATIONS_FINALS!=='undefined' && NATIONS_FINALS && Array.isArray(NATIONS_FINALS.editions) && NATIONS_FINALS.editions.length)?(()=>{ const ed=NATIONS_FINALS.editions.slice().sort((a,b)=>String(b.season).localeCompare(String(a.season))); const cl=ja=>PAGE_OF[ja]?`<a href="../${PAGE_OF[ja]}">${esc(ja)}</a>`:esc(ja); return `<div class="hub-guides"><h2 class="lined">歴代優勝国</h2><div class="chips">${ed.map(e=>`<span class="pl-badge" style="background:rgba(127,127,127,.14)">${esc(e.season)} 🏆 ${cl(e.champion)}</span>`).join('')}</div><p style="margin:8px 2px 0"><a href="../guide/nations-league-past-winners.html"><b>▶ 歴代優勝国・決勝成績の詳細（スコア・3位・開催地・記録）</b></a></p></div>`; })():''}
  ${mdNavBlock}
  ${histBlock}
  ${['pl','laliga','sa','bl','ligue1','j1','nations'].includes(h.code)?iconicMomentsBlock(h.code, h.name):''}
  ${clubChips?`<h2 class="lined">掲載クラブ</h2><div class="clubchips">${clubChips}</div>`:''}
  ${playerChips}
  ${starChips}
  ${streamCta(h.code)}
  ${AD}
  ${ms.length?collapsible(`${esc(h.name)}の公式ハイライト（${ms.length}試合）`, cardGrid(ms)):''}
  ${aboutBlock(h.name, LEAGUE_INFO[h.code])}
  ${faqBlock(faqItems)}
  ${cross}
  ` + FOOTER();
  writeFileSync(`site/${path}`, out);
  leagueUrls.push(url);
}

// ========================= 節（第N節）ページ =========================
// 各リーグ・各節の全試合を1ページに集約（結果はネタバレ防止・前後の節へ移動可）。従来は試合単位のページしか
// 無く「第N節まとめ」の着地ページが欠けていた。回遊性・網羅感・内部リンク網・「第N節/全試合」系クエリのSEOを強化。
mkdirSync('site/matchday', { recursive:true });
const MDNAV = {};            // code -> { season, mds:[N...], jp, hub }（現行シーズンのみ・ハブのナビ用）
const matchdayUrls = [];
const mdCss = `<style>.mdnav{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:12px 0}.mdnav-b{flex:0 0 auto;font-weight:700;font-size:13px;color:var(--accent);text-decoration:none;padding:6px 12px;border:1px solid var(--line);border-radius:999px}.mdnav-b:hover{background:var(--card2)}.mdnav-b.is-off{color:var(--muted);opacity:.4;border-style:dashed;pointer-events:none}.mdnav-c{font-weight:800;font-size:14px}.mdlist{list-style:none;margin:12px 0 4px;padding:0}.mdr{display:flex;align-items:center;gap:10px;padding:11px 8px;border-bottom:1px solid var(--line);text-decoration:none;color:inherit}.mdr:hover{background:var(--card2)}.mdr.is-plain{cursor:default}.mdr-d{color:var(--muted);font-size:12px;min-width:6.6em;font-variant-numeric:tabular-nums}.mdr-tm{flex:1;display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-weight:700;font-size:14px}.mdr-vs{color:var(--muted);font-weight:400;font-size:12px}.mdr-sc{font-weight:900;font-variant-numeric:tabular-nums}.mdr-hl{color:var(--accent);font-weight:800;font-size:12px;white-space:nowrap}.mdr-soon{color:var(--muted);font-size:12px;white-space:nowrap}.mdnote{font-size:11px;color:var(--muted);margin:6px 2px 0}</style>`;
try {
  const files = readdirSync('data').filter(n=>/^league-[a-z0-9]+-\d{4}\.json$/.test(n));
  const seasonsByCode = {};
  for (const f of files){ const m=/^league-([a-z0-9]+)-(\d{4})\.json$/.exec(f); if(m){ const c=m[1], s=+m[2]; if(!(c in seasonsByCode)||s>seasonsByCode[c]) seasonsByCode[c]=s; } }
  for (const f of files){
    let j; try { j = JSON.parse(readFileSync(`data/${f}`,'utf8')); } catch(e){ continue; }
    const code = j.code, meta = LEAGUE_META[code]; if(!code || !meta) continue;   // 定義済みリーグのみ
    const season = +(/(\d{4})\.json$/.exec(f)||[])[1] || +j.season;
    const seasonLbl = season ? `${season}-${String((season+1)%100).padStart(2,'0')}` : '';
    const L = { code, jp: meta.jp, hub: meta.hub };
    const byMd = new Map();
    for (const mt of (j.matches||[])){ if(mt.matchday==null||!mt.home||!mt.away) continue; if(!byMd.has(mt.matchday)) byMd.set(mt.matchday,[]); byMd.get(mt.matchday).push(mt); }
    const mds = [...byMd.keys()].sort((a,b)=>a-b);
    let lastPlayed = null;
    for (const m of mds){ if (byMd.get(m).some(mt=> mt.finished || mt.videoId)) lastPlayed = m; }   // 最新の実施済み節
    if (seasonsByCode[code] === season) MDNAV[code] = { season, mds, lastPlayed, jp: meta.jp, hub: meta.hub };
    for (let i=0;i<mds.length;i++){
      const md = mds[i];
      const list = byMd.get(md).slice().sort((a,b)=> String(a.dateUTC||'').localeCompare(String(b.dateUTC||'')));
      const slug = `${code}-${season}-md${md}`;
      const url = `${DOMAIN}/matchday/${slug}.html`;
      const played = list.some(mt=> mt.finished || mt.videoId);
      const nVid = list.filter(mt=>mt.videoId).length;
      const title = `${L.jp} 第${md}節 全試合の結果・ハイライト動画｜${seasonLbl}`;
      const desc = `${L.jp} 第${md}節（${seasonLbl}）の全${list.length}試合の結果とハイライト動画をまとめて掲載。スコアはネタバレ防止で表示を切り替えできます。`.slice(0,120);
      const ogVid = (list.find(mt=>mt.videoId)||{}).videoId;
      const ogimg = ogVid ? `https://i.ytimg.com/vi/${ogVid}/hqdefault.jpg` : `${DOMAIN}/og.png`;
      const prev = i>0 ? mds[i-1] : null, next = i<mds.length-1 ? mds[i+1] : null;
      const nav = `<div class="mdnav">`
        + (prev!=null?`<a class="mdnav-b" href="${code}-${season}-md${prev}.html">← 第${prev}節</a>`:`<span class="mdnav-b is-off">←</span>`)
        + `<span class="mdnav-c">第${md}節</span>`
        + (next!=null?`<a class="mdnav-b" href="${code}-${season}-md${next}.html">第${next}節 →</a>`:`<span class="mdnav-b is-off">→</span>`)
        + `</div>`;
      const rows = list.map(mt=>{
        const ls = leagueSlug(mt, L), linkable = slugs.includes(ls);
        const vid = mt.videoId ? `<span class="mdr-hl">▶ ハイライト</span>` : `<span class="mdr-soon">準備中</span>`;
        const scoreSpan = (mt.finished && /^\d+\s*-\s*\d+$/.test(mt.score||'')) ? `<span class="mdr-sc spoiler-cover">${esc(mt.score.replace('-','−'))}</span>` : '';
        const teams = `<span class="mdr-h">${esc(mt.home)}</span>${scoreSpan||''}<span class="mdr-vs">vs</span><span class="mdr-a">${esc(mt.away)}</span>`;
        const inner = `<span class="mdr-d">${mt.dateUTC?fixtureJst(mt.dateUTC):''}</span><span class="mdr-tm">${teams}</span>${vid}`;
        return linkable ? `<a class="mdr" href="../match/${ls}.html">${inner}</a>` : `<div class="mdr is-plain">${inner}</div>`;
      }).join('');
      const mfaq = [
        { q:`${L.jp} 第${md}節のハイライト動画はどこで見られる？`, a:`このページに${L.jp} 第${md}節（${seasonLbl}）の全${list.length}試合をまとめ、公式・権利元が公開するハイライトのある試合は各試合ページへ移動できます。${nVid?`現在${nVid}試合に公式ハイライトを掲載中。`:'公開され次第、順次掲載します。'}` },
        { q:`${L.jp} 第${md}節の結果・スコアは？`, a:`各試合の結果はこのページに掲載しています。スコアは既定でネタバレ防止のため非表示ですが、上部の「ネタバレ防止：ON/OFF」で表示に切り替えられます。` },
      ];
      const itemLd = {"@type":"ItemList","itemListElement":list.slice(0,30).map((mt,idx)=>({"@type":"ListItem","position":idx+1,"name":`${mt.home} 対 ${mt.away}`,"item":`${DOMAIN}/match/${leagueSlug(mt,L)}.html`}))};
      const head = HEAD({
        title, ogtitle:`${L.jp} 第${md}節 結果・ハイライト｜${seasonLbl}`, desc, url, ogimg, modified:`${TODAY}T12:00:00+09:00`,
        robots: played ? undefined : 'noindex,follow',   // 結果も動画も無い未来の節（日程のみ）は薄いのでnoindex
        jsonld:[
          {"@type":"CollectionPage","name":`${L.jp} 第${md}節`,"url":url,"inLanguage":"ja","isPartOf":{"@type":"WebSite","name":"Football Highlights Compass","url":DOMAIN+'/'}},
          crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:L.jp,url:`${DOMAIN}/${L.hub||''}`},{name:`第${md}節`,url}]),
          faqLd(mfaq), itemLd
        ]
      });
      const out = head + TOPBAR
        + `<div class="spoilerbar"><div class="spoilerbar-in"><button id="spoilerToggle" class="spoiler-toggle" type="button" aria-pressed="true">🟢 ネタバレ防止：ON</button><span class="sb-note">タップでスコアの表示を切り替えます。</span></div></div>`
        + `<article class="post entity">
  ${crumb([{label:'トップ',href:'../'},{label:L.jp,href:L.hub?`../${L.hub}`:'../'},{label:`第${md}節`}])}
  <p class="kicker">⚽ ${esc(L.jp)} ${esc(seasonLbl)}</p>
  <h1 class="headline">${esc(L.jp)} 第${md}節｜全試合の結果・ハイライト</h1>
  <p class="dek">${esc(L.jp)}（${esc(seasonLbl)}）第${md}節の全${list.length}試合をまとめました。結果はネタバレ防止で隠しています（上部で切替）。各試合の公式ハイライトは試合ページからご覧いただけます。</p>
  ${mdCss}
  ${nav}
  <div class="mdlist">${rows}</div>
  <p class="mdnote">※ 日付は日本時間。スコアはネタバレ防止で既定は非表示です。公式ハイライトは公開・権利元の映像のみを掲載しています。</p>
  ${nav}
  ${L.hub?`<p style="margin:10px 2px 0"><a href="../${L.hub}">▶ ${esc(L.jp)}の順位表・得点ランキング・全節</a></p>`:''}
  ${streamCta(L.code)}
  ${played?AD:''}
  ${faqBlock(mfaq)}
  ` + FOOTER() + NAVJS + `</body></html>`;
      writeFileSync(`site/matchday/${slug}.html`, out);
      matchdayUrls.push({ url, played, date:(list.find(mt=>mt.dateUTC)||{}).dateUTC||'' });
    }
  }
  console.log(`節ページ: ${matchdayUrls.length}`);
} catch(e){ console.warn('節ページ生成でエラー:', e.message); }

// ========================= 歴代データ（過去シーズンのアーカイブ） =========================
// data/history-<code>-<season>.json（scripts/fetch-history.mjs が API-Football から取得）を
// /league/<slug>-<seasonLabel>.html に出力する。最終順位表・得点王・全試合結果（スコアは歴代の確定記録）。
const HISTORY_BY_CODE = {};
try {
  for (const f of readdirSync('data')) {
    const m = f.match(/^history-([a-z0-9]+)-(\d{4})\.json$/);
    if (!m) continue;
    try { const d = JSON.parse(readFileSync('data/' + f, 'utf8')); if (d && d.standings) (HISTORY_BY_CODE[m[1]] = HISTORY_BY_CODE[m[1]] || []).push(d); }
    catch (e) { console.warn('history読込失敗:', f, e.message); }
  }
  for (const c in HISTORY_BY_CODE) HISTORY_BY_CODE[c].sort((a, b) => Number(b.season) - Number(a.season));
} catch (e) {}
// チーム名 英/独/略称 → 日本語（league-team-aliases.json を逆引き＋league-teams.json）。既に日本語ならそのまま。
const TEAM_EN2JA = (() => {
  // 発音記号を除去（München→munchen）し、記号・空白を落として照合キーにする。
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[\s.\-・･'’`()0-9]/g, '');
  const map = {}; const subs = [];   // subs: 英語別名の正規化キー（部分一致フォールバック用）
  const add = (alias, ja) => { const k = norm(alias); if (!k) return; map[k] = ja; if (k.length >= 5 && /^[a-z]+$/.test(k)) subs.push({ k, ja }); };
  try { const al = JSON.parse(readFileSync('data/league-team-aliases.json', 'utf8'));
    for (const [ja, arr] of Object.entries(al)) { if (ja.startsWith('_') || !Array.isArray(arr)) continue; map[norm(ja)] = ja; for (const a of arr) add(a, ja); } } catch (e) {}
  try { const lt = JSON.parse(readFileSync('data/league-teams.json', 'utf8'));
    for (const [src, ja] of Object.entries(lt)) { if (src.startsWith('_') || typeof ja !== 'string') continue; add(src, ja); } } catch (e) {}
  // 歴代欧州カップ決勝に登場する主要クラブ（現行リーグ辞書に無い名称）を補完。
  const HIST = {
    'Ajax': 'アヤックス', 'Benfica': 'ベンフィカ', 'Porto': 'ポルト', 'FC Porto': 'ポルト',
    'Celtic': 'セルティック', 'Feyenoord': 'フェイエノールト', 'PSV Eindhoven': 'PSV', 'PSV': 'PSV',
    'Red Star Belgrade': 'レッドスター・ベオグラード', 'Steaua București': 'ステアウア・ブカレスト',
    'Sampdoria': 'サンプドリア', 'Panathinaikos': 'パナシナイコス', 'Partizan': 'パルチザン',
    'Reims': 'ランス', 'Stade de Reims': 'ランス', 'Malmö FF': 'マルメ', 'Saint-Étienne': 'サンテティエンヌ',
    'Leeds United': 'リーズ', 'Club Brugge': 'クラブ・ブルッヘ', 'Monaco': 'モナコ',
    'Nottingham Forest': 'ノッティンガム・フォレスト', 'Red Star': 'レッドスター・ベオグラード',
    'Sevilla': 'セビージャ', 'Valencia': 'バレンシア', 'Villarreal': 'ビジャレアル',
    'Espanyol': 'エスパニョール', 'Alavés': 'アラベス', 'Athletic Bilbao': 'アスレティック・ビルバオ',
    'Fiorentina': 'フィオレンティーナ', 'Lazio': 'ラツィオ', 'Roma': 'ローマ', 'Parma': 'パルマ',
    'Napoli': 'ナポリ', 'Torino': 'トリノ', 'Atalanta': 'アタランタ',
    'Anderlecht': 'アンデルレヒト', 'Galatasaray': 'ガラタサライ', 'Rangers': 'レンジャーズ',
    'Arsenal': 'アーセナル', 'Fulham': 'フラム', 'Middlesbrough': 'ミドルズブラ',
    'Shakhtar Donetsk': 'シャフタール・ドネツク', 'Zenit Saint Petersburg': 'ゼニト',
    'CSKA Moscow': 'CSKAモスクワ', 'Sporting CP': 'スポルティング', 'Braga': 'ブラガ',
    'Werder Bremen': 'ヴェルダー・ブレーメン', 'Bordeaux': 'ボルドー', 'Marseille': 'マルセイユ',
    'Bastia': 'バスティア', 'Twente': 'トゥエンテ', 'AZ': 'AZ', 'Dundee United': 'ダンディー・ユナイテッド',
    'Videoton': 'ヴィデオトン', 'Austria Salzburg': 'アウストリア・ザルツブルク',
    'Dnipro Dnipropetrovsk': 'ドニプロ', 'SC Freiburg': 'フライブルク', 'Freiburg': 'フライブルク',
    'IFK Göteborg': 'IFKヨーテボリ', 'Hamburger SV': 'ハンブルガーSV', 'Eintracht Frankfurt': 'フランクフルト',
    'Borussia Mönchengladbach': 'ボルシアMG', 'Wolverhampton Wanderers': 'ウルヴァーハンプトン',
    'Tottenham Hotspur': 'トッテナム', '1. FC Köln': 'ケルン', 'VfB Stuttgart': 'シュトゥットガルト',
  };
  for (const [en, ja] of Object.entries(HIST)) add(en, ja);
  subs.sort((a, b) => b.k.length - a.k.length);   // 長い別名を優先（誤一致を減らす）
  return { map, norm, subs };
})();
const jaTeamH = name => {
  if (!name) return '';
  if (/[぀-ヿ一-龯]/.test(name)) return name;   // 既に日本語
  const k = TEAM_EN2JA.norm(name);
  if (TEAM_EN2JA.map[k]) return TEAM_EN2JA.map[k];               // 完全一致
  for (const s of TEAM_EN2JA.subs) if (k.includes(s.k)) return s.ja;  // 部分一致（長い別名優先）
  return name;
};
const teamCell = ja => { const cs = CLUBS[ja] ? CLUBS[ja].slug : ''; return cs ? `<a href="../club/${cs}.html">${esc(ja)}</a>` : esc(ja); };

const historyUrls = [];
// 最終順位表を全試合結果から算出（APIのstandingsが空のとき用）。並びは 勝点→得失差→総得点→名前。
// 国内リーグの確定記録（結果の集計）なので正確。Serie A等の同勝点時の直接対決規定は反映しないため稀に公式と差異が出うる。
function computeStandingsFromResults(results) {
  if (!Array.isArray(results) || !results.length) return [];
  const T = {};
  const row = t => (T[t] = T[t] || { team: t, played: 0, win: 0, draw: 0, lose: 0, gf: 0, ga: 0 });
  for (const r of results) {
    if (r.hg == null || r.ag == null || !r.home || !r.away) continue;
    const h = row(r.home), a = row(r.away), hg = Number(r.hg), ag = Number(r.ag);
    h.played++; a.played++; h.gf += hg; h.ga += ag; a.gf += ag; a.ga += hg;
    if (hg > ag) { h.win++; a.lose++; } else if (hg < ag) { a.win++; h.lose++; } else { h.draw++; a.draw++; }
  }
  const rows = Object.values(T).map(r => ({ ...r, gd: r.gf - r.ga, points: r.win * 3 + r.draw }));
  rows.sort((x, y) => y.points - x.points || y.gd - x.gd || y.gf - x.gf || String(x.team).localeCompare(String(y.team)));
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}
function buildHistory(code, d) {
  const hub = LEAGUE_LIST.find(h => h.code === code);
  const leagueName = hub ? hub.name : code;
  const slug = hub ? hub.slug : code;
  const sl = d.seasonLabel;
  const path = `league/${slug}-${sl}.html`, url = `${DOMAIN}/${path}`;
  // 順位表は新旧両形式に対応：グループ配列 [{group,rows}]（CL/EL）／フラット配列（国内リーグ旧データ）。
  let standGroups = (Array.isArray(d.standings) && d.standings[0] && d.standings[0].rows) ? d.standings : [{ group: '', rows: d.standings || [] }];
  // APIのstandingsが空（取得欠落）でも、全試合結果があれば順位表を算出して補完する。
  const standEmpty = standGroups.reduce((s, g) => s + ((g.rows && g.rows.length) || 0), 0) === 0;
  let standComputed = false;
  if (standEmpty && d.results && d.results.length) {
    const computed = computeStandingsFromResults(d.results);
    if (computed.length) { standGroups = [{ group: '', rows: computed }]; standComputed = true; }
  }
  // 優勝クラブ：データに無ければ（国内リーグは）順位表トップを採用。
  const topTeam = standGroups[0] && standGroups[0].rows && standGroups[0].rows[0] && standGroups[0].rows[0].team;
  const champ = jaTeamH(d.champion || topTeam || '');
  const ts = d.topScorer;
  const title = `${leagueName} ${sl} 順位表・結果・得点王｜過去シーズン`;
  const desc = `${leagueName} ${sl}シーズンの最終順位表・全試合結果・得点ランキングをまとめた歴代データ。優勝は${champ}${ts ? `、得点王は${ts.name}（${ts.goals}ゴール）` : ''}。公式記録ベース。`.slice(0, 120);
  const faq = [
    { q: `${leagueName} ${sl}の優勝クラブは？`, a: `${leagueName} ${sl}シーズンの優勝は${champ}です。最終順位表をこのページに掲載しています。` },
  ];
  if (ts) faq.push({ q: `${leagueName} ${sl}の得点王は？`, a: `${leagueName} ${sl}シーズンの得点王は${ts.name}（${jaTeamH(ts.team)}）で${ts.goals}ゴールです。` });
  const graph = [
    { "@type": "CollectionPage", "name": `${leagueName} ${sl}`, "url": url, "inLanguage": "ja", "isPartOf": { "@type": "WebSite", "name": "Football Highlights Compass", "url": DOMAIN + '/' } },
    crumbLd([{ name: 'トップ', url: DOMAIN + '/' }, { name: leagueName, url: `${DOMAIN}/league/${slug}.html` }, { name: `${sl} 過去シーズン`, url }]),
    faqLd(faq),
  ];
  const head = HEAD({ title, ogtitle: `${leagueName} ${sl} 順位表・結果・得点王`, desc, url, ogimg: `${DOMAIN}/og.png`, modified: `${TODAY}T12:00:00+09:00`, jsonld: graph });
  const css = `<style>.hist-sum{display:flex;flex-wrap:wrap;gap:10px;margin:10px 0 4px}.hist-sum .hs{background:var(--card2);border:1px solid var(--line);border-radius:10px;padding:10px 14px;font-size:14px}.hist-sum .hs b{font-size:16px}.htab{overflow-x:auto;margin:8px 0}.htab table{border-collapse:collapse;width:100%;font-size:13px;min-width:340px}.htab th,.htab td{padding:6px 8px;text-align:center;border-bottom:1px solid var(--line)}.htab th{color:var(--muted);font-weight:700;font-size:11.5px;white-space:nowrap}.htab td.tm{text-align:left;font-weight:700;white-space:nowrap}.htab td.tm a{color:var(--accent);text-decoration:none}.htab td.pts{font-weight:800}.htab td.rk{color:var(--muted);width:2em}.hsc{list-style:none;margin:8px 0;padding:0;counter-reset:s}.hsc li{display:flex;gap:8px;align-items:baseline;padding:6px 2px;border-bottom:1px solid var(--line);font-size:13px;counter-increment:s}.hsc li::before{content:counter(s);color:var(--muted);font-weight:800;min-width:1.4em}.hsc .n{font-weight:700}.hsc .t{color:var(--muted);flex:1;font-size:12px}.hsc .g{font-weight:800}.hres{margin:6px 0}.hrd{font-weight:800;font-size:12.5px;color:var(--accent);margin:12px 0 4px}.hrl{list-style:none;margin:0;padding:0}.hrl li{display:flex;gap:8px;align-items:center;padding:5px 2px;border-bottom:1px solid var(--line);font-size:13px}.hrl .d{color:var(--muted);font-size:11.5px;min-width:5.6em}.hrl .m{flex:1}.hrl .sc{font-weight:800;font-variant-numeric:tabular-nums}</style>`;
  const oneTable = rows => `<div class="htab"><table><thead><tr><th>#</th><th>クラブ</th><th>試</th><th>勝</th><th>分</th><th>敗</th><th>得失</th><th>点</th></tr></thead><tbody>${rows.map(r => `<tr><td class="rk">${r.rank}</td><td class="tm">${teamCell(jaTeamH(r.team))}</td><td>${r.played ?? ''}</td><td>${r.win ?? ''}</td><td>${r.draw ?? ''}</td><td>${r.lose ?? ''}</td><td>${r.gd > 0 ? '+' : ''}${r.gd ?? ''}</td><td class="pts">${r.points ?? ''}</td></tr>`).join('')}</tbody></table></div>`;
  const multi = standGroups.length > 1;
  const standTable = standGroups.length ? `<h2 class="lined">${esc(leagueName)} ${esc(sl)} ${multi ? 'グループ別順位表' : '最終順位表'}</h2>${standGroups.map(g => `${multi && g.group ? `<div class="hrd">${esc(g.group)}</div>` : ''}${oneTable(g.rows || [])}`).join('')}${standComputed ? `<p style="font-size:11.5px;color:var(--muted);margin:4px 2px">※ 最終順位表は全試合結果の集計から算出（勝点→得失点差→総得点順）。同勝点時の直接対決規定は反映していないため、公式記録とごく一部で順位が異なる場合があります。</p>` : ''}` : '';
  const scorerBlock = d.scorers && d.scorers.length ? `<h2 class="lined">得点ランキング</h2><ol class="hsc">${d.scorers.slice(0, 15).map(s => `<li><span class="n">${esc(s.name)}</span><span class="t">${teamCell(jaTeamH(s.team))}</span><span class="g">${s.goals ?? ''}<small>G</small></span></li>`).join('')}</ol>` : '';
  let resultsBlock = '';
  if (d.results && d.results.length) {
    const byRound = {};
    for (const r of d.results) { (byRound[r.round] = byRound[r.round] || []).push(r); }
    const rounds = Object.keys(byRound);
    const inner = rounds.map(rd => `<div class="hrd">${esc(rd.replace('Regular Season - ', '第') + (/Regular Season/.test(rd) ? '節' : ''))}</div><ul class="hrl">${byRound[rd].map(r => `<li><span class="d">${esc(r.date)}</span><span class="m">${teamCell(jaTeamH(r.home))} <span class="sc">${r.hg ?? ''}-${r.ag ?? ''}</span> ${teamCell(jaTeamH(r.away))}</span></li>`).join('')}</ul>`).join('');
    resultsBlock = `<div class="hres">${collapsible(`全試合結果（${d.results.length}試合・スコア表示）`, inner)}</div>`;
  }
  const otherSeasons = (HISTORY_BY_CODE[code] || []).filter(x => x.season !== d.season);
  const otherLinks = otherSeasons.length ? `<h2 class="lined">${esc(leagueName)} の他のシーズン</h2><div class="chips">${otherSeasons.map(x => `<a href="./${slug}-${x.seasonLabel}.html">${esc(x.seasonLabel)}</a>`).join('')}</div>` : '';
  const out = head + TOPBAR + `<article class="post entity">
  ${crumb([{ label: 'トップ', href: '../' }, { label: leagueName, href: `./${slug}.html` }, { label: `${sl} 過去シーズン` }])}
  ${css}
  <h1 class="headline">${esc(leagueName)} ${esc(sl)} シーズン</h1>
  <p class="dek">${esc(leagueName)}の${esc(sl)}シーズンの最終順位表・全試合結果・得点ランキングをまとめた歴代データです（スコアは確定記録として表示）。</p>
  <div class="hist-sum"><div class="hs">🏆 優勝<br><b>${esc(champ)}</b></div>${ts ? `<div class="hs">👟 得点王<br><b>${esc(ts.name)}</b> ${esc(String(ts.goals))}G</div>` : ''}</div>
  ${standTable}
  ${AD}
  ${scorerBlock}
  ${resultsBlock}
  <p style="margin:14px 2px 0"><a href="./${slug}.html"><b>🇪🇺 ${esc(leagueName)} の最新（今季の順位・ハイライト）→</b></a></p>
  ${otherLinks}
  </article>` + FOOTER() + COLLAPSE_JS;
  writeFileSync('site/' + path, out);
  historyUrls.push(url);
}

for(const h of LEAGUE_LIST) buildLeague(h);
for (const code in HISTORY_BY_CODE) for (const d of HISTORY_BY_CODE[code]) buildHistory(code, d);
console.log(`歴代シーズンページ: ${historyUrls.length}`);

// ========================= サイト内検索（全エンティティ横断） =========================
// クラブ・選手・リーグ・大会・代表の全ページを1つの search-index.json にまとめ、
// 専用ページ /search.html と（別途）トップのオートコンプリートから横断検索できるようにする。
// 従来のトップ検索は「トップに表示中の試合カードに出てくる名前」しか引けなかった＝
// ページはあるのに検索で辿り着けないクラブ/選手/リーグが多数あった。それを全件インデックス化して回遊性を底上げする。
function searchPageHtml(count){
  const pageUrl = `${DOMAIN}/search.html`;
  const title = 'サイト内検索｜クラブ・選手・リーグ・代表を横断検索 - Football Highlights Compass';
  const desc = 'クラブ・選手・リーグ・大会・代表チームのページを横断検索。チーム名・選手名・ローマ字（barcelona, kubo など）でも探せます。公式ハイライトまとめサイトの検索ページ。';
  return `<!DOCTYPE html>
<html lang="ja"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
${CANON_REDIRECT}<title>${esc(title)}</title>
<meta name="description" content="${escA(desc)}">
<!-- サイト内検索はツールページ（本文が薄い）。Google推奨に従いnoindex（follow維持でリンク評価は流す）。AdSenseの薄いページ露出も避ける。 -->
<meta name="robots" content="noindex,follow"><meta name="theme-color" content="#0c1657">
<link rel="canonical" href="${pageUrl}">
${GA?GA+'\n':''}<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${AD_CLIENT}" crossorigin="anonymous"></script>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="preconnect" href="https://flagcdn.com"><link rel="dns-prefetch" href="https://r2.thesportsdb.com">
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;700;900&display=swap" rel="stylesheet">
<link rel="icon" type="image/svg+xml" href="favicon.svg"><link rel="apple-touch-icon" href="apple-touch-icon.png">
<meta property="og:type" content="website"><meta property="og:site_name" content="Football Highlights Compass"><meta property="og:locale" content="ja_JP">
<meta property="og:title" content="${escA('サイト内検索｜クラブ・選手・リーグ・代表')}"><meta property="og:description" content="${escA(desc)}">
<meta property="og:url" content="${pageUrl}"><meta property="og:image" content="${DOMAIN}/og.png">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escA('サイト内検索｜Football Highlights Compass')}"><meta name="twitter:image" content="${DOMAIN}/og.png">
<script type="application/ld+json">${JSON.stringify(ld([{"@type":"WebSite","name":"Football Highlights Compass","url":DOMAIN+"/","potentialAction":{"@type":"SearchAction","target":{"@type":"EntryPoint","urlTemplate":DOMAIN+"/search.html?q={search_term_string}"},"query-input":"required name=search_term_string"}},{"@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"トップ","item":DOMAIN+"/"},{"@type":"ListItem","position":2,"name":"サイト内検索","item":pageUrl}]}]))}</script>
<link rel="stylesheet" href="article.css?v=${CSS_VER}">
<style>
  .srch-wrap{max-width:780px;margin:0 auto;padding:16px 16px 70px}
  .srch-top{display:flex;align-items:center;gap:10px;margin:4px 0 14px}
  .srch-top a.home{font-weight:700;color:var(--accent);text-decoration:none;font-size:13px;white-space:nowrap}
  .srch-h{font-size:21px;font-weight:900;margin:2px 0 14px;color:var(--ink)}
  .srch-box{position:relative}
  .srch-box input{width:100%;box-sizing:border-box;font-size:17px;font-weight:600;padding:14px 16px 14px 46px;border:2px solid var(--line2);border-radius:12px;background:var(--paper);color:var(--ink)}
  .srch-box input:focus{outline:none;border-color:var(--accent2);box-shadow:0 0 0 3px rgba(39,70,201,.2)}
  .srch-box .ic{position:absolute;left:15px;top:50%;transform:translateY(-50%);font-size:18px;opacity:.55}
  .srch-count{color:var(--muted);font-size:12px;margin:10px 2px 2px}
  .srch-sec{margin:18px 0 2px;font-size:13px;font-weight:800;color:var(--accent);border-bottom:1px solid var(--line);padding-bottom:5px}
  .srch-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;margin:8px 0}
  a.srch-item{display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;text-decoration:none;color:inherit;background:var(--paper)}
  a.srch-item:hover{background:var(--card2);border-color:var(--accent2)}
  a.srch-item .si-ic{flex:0 0 auto;width:28px;height:28px;display:flex;align-items:center;justify-content:center;font-size:17px}
  a.srch-item .si-ic img{max-width:28px;max-height:28px;object-fit:contain;border-radius:2px}
  a.srch-item .si-tx{min-width:0;display:flex;flex-direction:column;gap:1px}
  a.srch-item .si-nm{display:block;font-weight:700;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--ink)}
  a.srch-item .si-sub{display:block;color:var(--muted);font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .srch-empty{color:var(--muted);padding:34px 0;text-align:center;line-height:1.8}
  .srch-hint{color:var(--muted);font-size:12.5px;margin:16px 2px;line-height:1.75}
</style>
</head><body>
<div class="srch-wrap">
  <div class="srch-top"><a class="home" href="./">← トップへ戻る</a></div>
  <h1 class="srch-h">🔍 サイト内検索</h1>
  <div class="srch-box"><span class="ic">🔎</span><input id="sq" type="search" placeholder="チーム・選手・リーグ・代表を検索（例：バルセロナ / 久保 / プレミア）" autocomplete="off" autofocus></div>
  <div class="srch-count" id="scount"></div>
  <div id="sresults"></div>
  <p class="srch-hint">クラブ・選手・リーグ・大会・代表チームの全ページ（${count}件）から横断検索します。ローマ字（例：barcelona, kubo, premier）でも探せます。各ページから公式ハイライト・順位表・日程へ辿れます。</p>
</div>
<script>
(function(){
  var KIND={league:'リーグ・大会',club:'クラブ',player:'選手',country:'代表チーム',match:'試合'};
  var KORDER=['league','club','player','country','match'];
  var IDX=[], input=document.getElementById('sq'), out=document.getElementById('sresults'), cnt=document.getElementById('scount');
  function nrm(s){return String(s||'').replace(/\\s+/g,'').toLowerCase();}
  function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
  function icon(x){ if(x.img) return '<img src="'+esc(x.img)+'" alt="" loading="lazy">'; if(x.k==='country'&&x.iso) return '<img src="https://flagcdn.com/w40/'+esc(x.iso)+'.png" alt="" loading="lazy">'; return x.k==='player'?'⚽':x.k==='league'?'🏆':x.k==='country'?'🌍':x.k==='match'?'▶':'🛡️'; }
  function render(raw){
    var q=nrm(raw);
    var list = !q ? IDX.slice() : IDX.filter(function(x){return x.kw.indexOf(q)>=0;});
    if(q) list.sort(function(a,b){ var ap=a.kw.indexOf(q)===0?0:1, bp=b.kw.indexOf(q)===0?0:1; if(ap!==bp) return ap-bp; return (a.t||'').length-(b.t||'').length; });
    cnt.textContent = q ? (list.length+' 件が一致') : (IDX.length+' 件のページ');
    if(!list.length){ out.innerHTML='<p class="srch-empty">「'+esc(raw||'')+'」に一致するページがありません。<br>別のキーワードでお試しください。</p>'; return; }
    var by={}; list.forEach(function(x){ (by[x.k]=by[x.k]||[]).push(x); });
    var html='';
    KORDER.forEach(function(k){ if(!by[k]) return; var items=by[k].slice(0,80);
      html+='<div class="srch-sec">'+KIND[k]+'（'+by[k].length+'）</div><div class="srch-list">'+items.map(function(x){
        return '<a class="srch-item" href="'+esc(x.u)+'"><span class="si-ic">'+icon(x)+'</span><span class="si-tx"><span class="si-nm">'+esc(x.t)+'</span>'+(x.s?'<span class="si-sub">'+esc(x.s)+'</span>':'')+'</span></a>';
      }).join('')+'</div>';
    });
    out.innerHTML=html;
  }
  fetch('search-index.json').then(function(r){return r.json();}).then(function(d){ IDX=d||[]; var q=''; try{q=new URLSearchParams(location.search).get('q')||'';}catch(e){} if(q){input.value=q;} render(q); }).catch(function(){ out.innerHTML='<p class="srch-empty">検索データの読み込みに失敗しました。時間をおいて再度お試しください。</p>'; });
  input.addEventListener('input', function(){ render(input.value); });
})();
</script>
</body></html>`;
}
try {
  const SIDX = [];
  const nrmKw = s => String(s||'').replace(/\s+/g,'').toLowerCase();
  const kwOf = arr => arr.filter(Boolean).map(nrmKw).join(' ');
  // リーグ・大会（ハブが実際に生成されたものだけ）
  for(const h of LEAGUE_LIST){
    if(!leagueUrls.some(u=>u.endsWith(`/league/${h.slug}.html`))) continue;
    SIDX.push({ t:h.name, u:`league/${h.slug}.html`, k:'league', s:h.country||'', kw: kwOf([h.name, h.slug, (h.slug||'').replace(/-/g,' '), h.country, h.clubLabel]) });
  }
  // クラブ（全クラブにページあり）
  for(const [name,info] of Object.entries(CLUBS)){
    if(!info || !info.slug) continue;
    SIDX.push({ t:name, u:`club/${info.slug}.html`, k:'club', s:[info.league,info.country].filter(Boolean).join('・'), kw: kwOf([name, info.slug, (info.slug||'').replace(/-/g,' '), info.league, info.country]), img: CREST[info.slug]||'' });
  }
  // 選手
  for(const p of PLAYERS){
    if(!p || !p.slug) continue;
    SIDX.push({ t:p.name, u:`player/${p.slug}.html`, k:'player', s:[p.club,p.pos].filter(Boolean).join('・'), kw: kwOf([p.name, p.slug, (p.slug||'').replace(/-/g,' '), p.club, p.pos]) });
  }
  // 代表（matchがある＝ページ生成済みの国のみ）
  for(const [name,info] of Object.entries(COUNTRIES)){
    if(!info || !info.slug || !entityMatches(name).length) continue;
    SIDX.push({ t:name+'代表', u:`country/${info.slug}.html`, k:'country', s:info.confed||'', kw: kwOf([name, name+'代表', info.slug, (info.slug||'').replace(/-/g,' '), info.confed]), iso: info.iso||'' });
  }
  // 試合（動画あり・実在ページのみ・新着順の上位）：特定の対戦（例「バルセロナ バイエルン」）を検索で直接見つけられるように。
  {
    const mItems = [];
    for(const code in LEAGUE_RECENT){
      const jp = (LEAGUE_META[code]||{}).jp || (LG[code]||code);
      for(const r of (LEAGUE_RECENT[code]||[])){
        if(!r.videoId || !r.ms || !r.home || !r.away) continue;
        if(!existsSync(`site/match/${r.ms}.html`)) continue;
        mItems.push({ home:r.home, away:r.away, md:r.matchday, ms:r.ms, date:r.dateUTC||'', jp });
      }
    }
    mItems.sort((a,b)=>String(b.date).localeCompare(String(a.date)));
    for(const m of mItems.slice(0,300)){
      SIDX.push({ t:`${m.home} vs ${m.away}`, u:`match/${m.ms}.html`, k:'match', s:`${m.jp}${m.md!=null?` 第${m.md}節`:''}`, kw: kwOf([m.home, m.away, m.jp]) });
    }
  }
  writeFileSync('site/search-index.json', JSON.stringify(SIDX));
  writeFileSync('site/search.html', searchPageHtml(SIDX.length));
  console.log(`サイト内検索: ${SIDX.length}件をインデックス化 → site/search.html, site/search-index.json`);
} catch(e){ console.warn('検索インデックス生成でエラー:', e.message); }

// ========================= 英語版（/en/ トップ＋リーグハブ16枚） =========================
// 海外からの検索流入向けの英語セクション。「公式ハイライトのネタバレ防止まとめ」という価値を英語で提示し、
// 直近ハイライト（英語チーム名）と順位表を見せて試合ページ・検索へ送る。hreflangとsitemapで日本語版と相互リンク。
const enLeagueUrls = [];
const enClubUrls = [];
const enCountryUrls = [];
const enPlayerUrls = [];
const enGuideUrls = [];
try {
  mkdirSync('site/en', { recursive: true });
  mkdirSync('site/en/league', { recursive: true });
  // JAチーム名 → 英語表記：クラブ/国の英語スラッグを整形して利用（例 real-sociedad → Real Sociedad）。未登録は原名のまま。
  const EN_TOKEN = { fc:'FC', cf:'CF', sc:'SC', ac:'AC', rc:'RC', rb:'RB', afc:'AFC', psv:'PSV', psg:'PSG', vfb:'VfB', vfl:'VfL', bsc:'BSC', ssc:'SSC', us:'US', ud:'UD', cd:'CD', rcd:'RCD', fsv:'FSV', tsg:'TSG', az:'AZ' };
  const prettySlug = slug => String(slug||'').split('-').map(w => EN_TOKEN[w] || (w ? w.charAt(0).toUpperCase()+w.slice(1) : w)).join(' ');
  const SLUG_BY_JA = {};
  for (const [n,i] of Object.entries(CLUBS)) if(i && i.slug) SLUG_BY_JA[n] = i.slug;
  for (const [n,i] of Object.entries(COUNTRIES)) if(i && i.slug && !SLUG_BY_JA[n]) SLUG_BY_JA[n] = i.slug;
  // 解決順：データ側の日本語名→slug（最も確実）→ CLUBS/COUNTRIESキー→slug。どれも無ければ原名のまま。
  const enTeam = ja => { const s = DATA_SLUG_BY_JA[ja] || SLUG_BY_JA[ja]; return s ? prettySlug(s) : ja; };
  const LEAGUE_EN = { pl:'Premier League', laliga:'La Liga', sa:'Serie A', bl:'Bundesliga', ligue1:'Ligue 1', cl:'Champions League', el:'Europa League', conference:'Conference League', eredivisie:'Eredivisie', primeira:'Primeira Liga', belgium:'Belgian Pro League', j1:'J1 League', j2:'J2 League', j3:'J3 League', nations:'Nations League', acl:'AFC Champions League', jpn:'Japan NT', carabao:'Carabao Cup' };
  const LEAGUE_BLURB_EN = {
    pl:"England's top flight — the most-watched league in the world, packed with pace, power and drama.",
    laliga:"Spain's top division, home to technical football and historic giants Real Madrid and Barcelona.",
    sa:"Italy's Serie A, famed for tactical discipline and a rich defensive tradition.",
    bl:"Germany's Bundesliga, known for attacking football, young talent and electric atmospheres.",
    ligue1:"France's Ligue 1, a league of rising stars and champions Paris Saint-Germain.",
    cl:"Europe's elite club competition — the UEFA Champions League.",
    el:"The UEFA Europa League, Europe's second-tier club competition.",
    conference:"The UEFA Europa Conference League, Europe's third-tier club competition.",
    eredivisie:"The Netherlands' Eredivisie, famed for youth development and attacking play.",
    primeira:"Portugal's Primeira Liga.",
    belgium:"Belgium's Pro League (Jupiler Pro League).",
    nations:"The UEFA Nations League — competitive fixtures between European national teams.",
    j1:"Japan's top division, the Meiji Yasuda J1 League.",
    j2:"Japan's second division, the Meiji Yasuda J2 League.",
    acl:"The AFC Champions League Elite — Asia's premier club competition.",
    jpn:"Japan national team fixtures and friendlies.",
    carabao:"England's EFL Cup (Carabao Cup)."
  };
  // 英語ハブ上部の編集リード（1文のheroに加え、競技を2〜3文で解説する本文を置く＝ページの実質を増やし
  // 「<league> highlights」系クエリで page2〜3 の順位を押し上げる。JA側 HUB_INTRO の英語版）。code→HTML。
  const EN_HUB_ABOUT = {
    pl:"The Premier League is the top tier of English football, where 20 clubs play a 38-game season from August to May. Backed by huge global broadcast revenue, it is the most-watched league in the world, known for its pace, physicality and remarkable strength in depth.",
    laliga:"La Liga is the top division of Spanish football, contested by 20 clubs over a 38-match campaign. It is defined by Real Madrid, Barcelona and their El Clásico rivalry, and by a technical, tactical style that has shaped many of the world's finest players.",
    sa:"Serie A is the top division of Italian football, played by 20 clubs across 38 rounds. Home to historic names such as Juventus, Milan, Inter, Napoli and Roma, it is renowned for its tactical sophistication and a proud defensive tradition.",
    bl:"The Bundesliga is Germany's top football division, contested by 18 clubs across 34 matchdays. It is famous for high-scoring, attacking football, some of the biggest crowds in Europe and the fan-friendly 50+1 ownership rule.",
    ligue1:"Ligue 1 is the top flight of French football. Trimmed to 18 clubs (34 matchdays) from 2023-24, it is a renowned talent factory led by Paris Saint-Germain that regularly exports future stars to Europe's biggest clubs.",
    eredivisie:"The Eredivisie is the top division of Dutch football, celebrated worldwide for youth development and bold, attacking play. Clubs such as Ajax, PSV and Feyenoord have long served as a springboard for emerging talent.",
    nations:"The UEFA Nations League is an official competition in which European national teams face similarly ranked opponents in meaningful matches rather than friendlies. Teams are split into Leagues A–D with promotion and relegation, and League A decides the overall champion.",
    cl:"The UEFA Champions League is Europe's elite club competition, bringing together the strongest teams from each domestic league. Since 2024-25 it uses a 36-team league phase that feeds a knockout bracket, culminating in a single-venue final.",
    el:"The UEFA Europa League is Europe's second-tier club competition, ranked below the Champions League. Its winner earns a place in the following season's Champions League, making it a high-value route to the top table.",
    conference:"The UEFA Conference League is Europe's third-tier club competition, launched in 2021-22 to open continental football to more clubs and associations. Its winner qualifies for the following season's Europa League.",
    carabao:"The Carabao Cup (officially the EFL Cup) is England's secondary domestic knockout competition, open to all 92 clubs from the Premier League and the English Football League. It is a straight single-elimination tournament, and the winners earn a place in the following season's UEFA Conference League play-off round.",
    j1:"The J1 League (Meiji Yasuda J1 League) is the top tier of Japanese professional football, contested by 20 clubs over 38 matchdays. From the 2026-27 season it shifted to an autumn-to-spring calendar in line with Europe's major leagues, with a winter break built into the schedule.",
    j2:"The J2 League is the second tier of Japanese professional football, sitting below J1 and above J3 in the J.League pyramid. Clubs compete through the season for promotion to J1 via automatic places and a promotion play-off.",
    j3:"The J3 League is the third tier of Japanese professional football and the base of the J.League's three-division pyramid. It showcases emerging clubs and young talent pushing for promotion toward J2 and J1.",
    acl:"The AFC Champions League Elite is Asia's premier club competition, run by the Asian Football Confederation. Rebranded and reformatted for 2024-25, it brings together the continent's strongest clubs, including entrants from Japan's J.League.",
    jpn:"The Japan national team (Samurai Blue) represents Japan in international football at the FIFA World Cup and its Asian qualifiers, the AFC Asian Cup, the Kirin Cup and international friendlies. One of Asia's strongest sides, Japan is a regular presence at the World Cup.",
    belgium:"The Belgian Pro League (Jupiler Pro League) is the top division of Belgian football. Known as a strong development and stepping-stone league with a number of Japanese players, it uses an end-of-season play-off format to decide its champion.",
    primeira:"The Primeira Liga is the top division of Portuguese football, led historically by Benfica, Porto and Sporting CP. It is renowned as a selling league that develops and exports talent to Europe's biggest clubs.",
  };
  // 英語ハブの大会固有FAQ（汎用FAQに追記）。「which teams / how does it work / when」など検索意図の濃いQ&Aで
  // トピックの網羅性を上げ、laliga/premier など page2〜3のハブを押し上げる。可視FAQ＋FAQPageの両方に効く。code→[{q,a}]。
  const EN_HUB_FAQ_EXTRA = {
    pl:[
      { q:"Which teams play in the Premier League?", a:'The Premier League features 20 clubs, including the traditional "Big Six" of Arsenal, Chelsea, Liverpool, Manchester City, Manchester United and Tottenham Hotspur. Three clubs are relegated to the Championship each season and replaced by three promoted sides.' },
      { q:"When does the Premier League season run?", a:"The season runs from August to May, with each club playing 38 matches — home and away against all 19 rivals. Games are concentrated on weekends, with midweek rounds and a famously busy schedule over the festive period." },
    ],
    laliga:[
      { q:"Which teams play in La Liga?", a:"La Liga is contested by 20 clubs. Real Madrid and Barcelona are its dominant forces, and their meeting — El Clásico — is one of the most-watched club fixtures in world football, with Atlético Madrid completing the traditional top three." },
      { q:"When does the La Liga season run?", a:"La Liga runs from August to May, with each of the 20 clubs playing 38 games. The bottom three are relegated to the Segunda División and replaced by three promoted clubs." },
    ],
    sa:[
      { q:"Which teams play in Serie A?", a:"Serie A features 20 clubs, including historic names such as Juventus, Inter, AC Milan, Napoli and Roma. Each club plays 38 matches, and the bottom three are relegated to Serie B." },
    ],
    bl:[
      { q:"How does the Bundesliga work?", a:"The Bundesliga is played by 18 clubs over 34 matchdays. The bottom two are relegated automatically, while the 16th-placed club enters a two-legged play-off against the third-placed team in the second division." },
    ],
    ligue1:[
      { q:"How does Ligue 1 work?", a:"Ligue 1 was trimmed to 18 clubs (34 matchdays) from 2023-24. Paris Saint-Germain are the dominant force, and the league is renowned for developing young talent for Europe's biggest clubs." },
    ],
    eredivisie:[
      { q:"Which teams play in the Eredivisie?", a:"The Eredivisie features 18 clubs, led historically by Ajax, PSV Eindhoven and Feyenoord. It is renowned worldwide as a development league that launches young talent toward Europe's top sides." },
    ],
    cl:[
      { q:"How does the Champions League format work?", a:"Since 2024-25 the Champions League uses a 36-team league phase: each club plays eight different opponents in one combined table. The top eight advance straight to the last 16, clubs ranked 9th–24th enter a knockout play-off round, and the rest are eliminated." },
    ],
    el:[
      { q:"What is the Europa League?", a:"The UEFA Europa League is Europe's second-tier club competition, also using a 36-team league phase since 2024-25. Its winner earns a place in the following season's Champions League." },
    ],
    conference:[
      { q:"What is the Conference League?", a:"The UEFA Conference League is Europe's third-tier club competition, launched in 2021-22. Its winner qualifies for the following season's Europa League." },
    ],
    nations:[
      { q:"How does the Nations League format work?", a:"National teams are divided into Leagues A to D by strength and play mini-league groups within their tier. Group results drive promotion and relegation between leagues, while the top teams in League A contest the finals to crown the overall champion." },
    ],
    carabao:[
      { q:"What is the Carabao Cup?", a:"The Carabao Cup is the sponsored name of the EFL Cup, England's secondary domestic knockout competition. All 92 clubs from the Premier League and the English Football League take part in a single-elimination format, with the final played at Wembley." },
      { q:"What do Carabao Cup winners get?", a:"The winners earn a place in the following season's UEFA Conference League play-off round. If they have already qualified for Europe another way, the place passes to the next highest-placed Premier League club that has not." },
    ],
    j1:[
      { q:"How does the J1 League work?", a:"The J1 League is contested by 20 clubs who play each other home and away across 38 matchdays. From 2026-27 it moved to an autumn-to-spring season (August to June) with a winter break, aligning with Europe's major leagues." },
      { q:"Where can I watch J.League highlights?", a:"This page collects official J.League highlight videos published by the rights holders, with scores hidden by default. In Japan, live and on-demand coverage is carried mainly by DAZN." },
    ],
    j2:[
      { q:"What is the J2 League?", a:"The J2 League is the second tier of Japan's professional football pyramid, below J1 and above J3. Clubs compete across the season for promotion to J1 via automatic places and a promotion play-off." },
    ],
    j3:[
      { q:"What is the J3 League?", a:"The J3 League is the third tier of Japanese professional football and the base of the J.League's three-division structure, featuring emerging clubs building toward promotion to J2 and J1." },
    ],
    acl:[
      { q:"What is the AFC Champions League Elite?", a:"The AFC Champions League Elite (ACLE) is Asia's top club competition, reformatted for 2024-25. It gathers the strongest clubs across Asia — including J.League sides — in a league stage followed by knockout rounds." },
    ],
    jpn:[
      { q:"Which competitions does the Japan national team play in?", a:"Japan competes at the FIFA World Cup and its Asian qualifiers, the AFC Asian Cup, the Kirin Cup and international friendlies. The UEFA Nations League is a European competition and does not include Japan." },
    ],
    belgium:[
      { q:"How does the Belgian Pro League work?", a:"The Belgian Pro League (Jupiler Pro League) is Belgium's top flight and uses a play-off system: after the regular season the leading clubs enter championship play-offs to decide the title and European places." },
    ],
    primeira:[
      { q:"Which teams play in the Primeira Liga?", a:"Portugal's Primeira Liga is led by the historic 'Três Grandes' — Benfica, Porto and Sporting CP. It is widely regarded as a selling league that develops talent for Europe's biggest clubs." },
    ],
  };
  const EN_STYLE = `
  .en-wrap{max-width:1040px;margin:0 auto;padding:16px 16px 70px}
  .en-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:6px 0 18px;flex-wrap:wrap}
  .en-brand{display:flex;align-items:center;gap:9px;text-decoration:none;color:var(--accent);font-weight:800;font-size:15px}
  .en-brand img{width:26px;height:26px}
  .en-lang{font-size:12.5px;font-weight:700;color:var(--accent2);text-decoration:none;border:1px solid var(--line2);border-radius:999px;padding:5px 12px}
  .en-lang:hover{background:var(--card2)}
  .en-crumb{font-size:12px;color:var(--muted);margin:0 0 10px}
  .en-crumb a{color:var(--accent2);text-decoration:none}
  .en-hero{margin:4px 0 18px}
  .en-hero h1{font-size:25px;line-height:1.3;font-weight:900;margin:0 0 10px;color:var(--ink)}
  .en-hero p{font-size:14.5px;line-height:1.8;color:var(--ink2);margin:0 0 12px;max-width:72ch}
  .en-cta{display:flex;gap:10px;flex-wrap:wrap;margin:14px 0 2px}
  .en-cta a{font-size:13.5px;font-weight:700;text-decoration:none;border-radius:10px;padding:10px 16px}
  .en-cta .primary{background:var(--accent2);color:#fff}
  .en-cta .ghost{border:1px solid var(--line2);color:var(--accent2)}
  .en-leagues{color:var(--muted);font-size:12.5px;margin:12px 2px 0;line-height:1.7}
  .en-leagues a{color:var(--accent2);text-decoration:none}
  .en-sec{font-size:15px;font-weight:800;color:var(--ink);border-bottom:2px solid var(--ink);padding-bottom:6px;margin:26px 0 12px}
  .en-about{font-size:14px;line-height:1.85;color:var(--ink);margin:4px 2px 6px}
  .en-src{font-size:12px;color:var(--muted);margin:2px 2px 0}
  .en-src a{color:var(--accent2);text-decoration:none}
  .en-faq h3{font-size:14px;font-weight:800;color:var(--ink);margin:14px 0 4px}.en-faq p{font-size:14px;line-height:1.7;margin:0 0 6px;color:var(--ink)}
  .en-facts{border-collapse:collapse;width:100%;font-size:14px;margin:4px 0 6px}
  .en-facts th,.en-facts td{text-align:left;padding:7px 10px;border-bottom:1px solid var(--line)}
  .en-facts th{color:var(--muted);font-weight:700;width:38%;white-space:nowrap}
  .en-facts td a{color:var(--accent2);text-decoration:none}
  .engrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px}
  a.encard{display:block;text-decoration:none;color:inherit;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--paper)}
  a.encard:hover{border-color:var(--accent2);box-shadow:0 2px 10px rgba(20,30,90,.08)}
  .enthumb{position:relative;display:block;aspect-ratio:16/9;background:#0b1020}
  .enthumb img{width:100%;height:100%;object-fit:cover;display:block}
  .enplay{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:38px;height:38px;border-radius:50%;background:rgba(12,22,87,.82);color:#fff;display:flex;align-items:center;justify-content:center;font-size:15px}
  .entx{display:block;padding:10px 12px}
  .enttl{display:block;font-weight:700;font-size:13.5px;line-height:1.4;color:var(--ink)}
  .enmeta{display:block;color:var(--muted);font-size:11.5px;margin-top:4px}
  .en-standwrap{overflow-x:auto;margin:6px 0 2px}
  .en-stand{border-collapse:collapse;width:100%;font-size:13px;min-width:340px}
  .en-stand th,.en-stand td{padding:6px 8px;text-align:center;border-bottom:1px solid var(--line)}
  .en-stand th{color:var(--muted);font-weight:700;font-size:11.5px;white-space:nowrap}
  .en-stand td.tm{text-align:left;font-weight:700;white-space:nowrap;color:var(--ink)}
  .en-stand td.rk{color:var(--muted);width:2em}
  .en-stand td.pts{font-weight:800}
  .en-chips{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 2px}
  .en-chips a{font-size:12.5px;font-weight:700;color:var(--accent2);text-decoration:none;border:1px solid var(--line);border-radius:999px;padding:6px 12px}
  .en-chips a:hover{background:var(--card2)}
  .en-foot{margin:34px 0 0;padding-top:16px;border-top:1px solid var(--line);color:var(--muted);font-size:12px;line-height:1.8}
  .en-foot a{color:var(--accent2);text-decoration:none}`;
  // 英語ページ共通シェル。base = サイトルートへの相対プレフィックス（トップ='../'、ハブ='../../'）。
  function enShell({ title, desc, canonical, jaAlt, enAlt, base, jsonld, body }){
    return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
${CANON_REDIRECT}<title>${esc(title)}</title>
<meta name="description" content="${escA(desc)}">
<meta name="robots" content="index,follow,max-image-preview:large"><meta name="theme-color" content="#0c1657">
<link rel="canonical" href="${canonical}">
<link rel="alternate" hreflang="ja" href="${jaAlt}"><link rel="alternate" hreflang="en" href="${enAlt}"><link rel="alternate" hreflang="x-default" href="${jaAlt}">
${GA?GA+'\n':''}<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${AD_CLIENT}" crossorigin="anonymous"></script>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="preconnect" href="https://i.ytimg.com"><link rel="dns-prefetch" href="https://i.ytimg.com">
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;700;900&display=swap" rel="stylesheet">
<link rel="icon" type="image/svg+xml" href="${base}favicon.svg"><link rel="apple-touch-icon" href="${base}apple-touch-icon.png">
<meta property="og:type" content="website"><meta property="og:site_name" content="Football Highlights Compass"><meta property="og:locale" content="en_US"><meta property="og:locale:alternate" content="ja_JP">
<meta property="og:title" content="${escA(title)}"><meta property="og:description" content="${escA(desc)}"><meta property="og:url" content="${canonical}"><meta property="og:image" content="${DOMAIN}/og.png">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escA(title)}"><meta name="twitter:image" content="${DOMAIN}/og.png"><meta name="twitter:description" content="${escA(desc)}">
${jsonld?`<script type="application/ld+json">${JSON.stringify(ld(jsonld))}</script>`:''}
<link rel="stylesheet" href="${base}article.css?v=${CSS_VER}">
<style>${EN_STYLE}</style>
</head><body>${body}</body></html>`;
  }
  // 英語版フッター（共通）
  const enFoot = base => `<div class="en-foot">
    <p><strong>Guides:</strong> <a href="${base}en/guide/uefa-champions-league-guide.html">Champions League</a> · <a href="${base}en/guide/uefa-europa-league-guide.html">Europa League</a> · <a href="${base}en/guide/uefa-nations-league-guide.html">Nations League</a> · <a href="${base}en/guide/world-cup-winners-history.html">World Cup winners</a></p>
    <p>Match pages are currently in Japanese, but the video players are universal and scores are hidden by default (spoiler-free) — toggle them on any match page.</p>
    <p>For standings, fixtures, club &amp; player pages and news, visit the <a href="${base}">Japanese site</a>.</p>
    <p>Highlights are embedded from the official YouTube channels of the respective rights holders. This site does not host any video.</p>
  </div>`;
  // 1試合カード（英語）。リンク先は試合ページのスラッグ(ms)で、サムネイルは動画ID(vid)。
  const enCard = (it, base) => {
    const meta = `${LEAGUE_EN[it.code]||it.code}${it.md!=null?` · MD ${it.md}`:''}`;
    return `<a class="encard" href="${base}match/${it.ms}.html"><span class="enthumb"><img src="https://i.ytimg.com/vi/${it.vid}/hqdefault.jpg" alt="" loading="lazy"><span class="enplay">▶</span></span><span class="entx"><span class="enttl">${esc(enTeam(it.home))} vs ${esc(enTeam(it.away))}</span><span class="enmeta">${esc(meta)}</span></span></a>`;
  };
  // 試合ページのファイル名は leagueSlug(ms)。実在するページにだけリンクして死リンクを防ぐ。
  const recentOf = code => (LEAGUE_RECENT[code]||[]).filter(r=>r.videoId && r.home && r.away && r.ms && existsSync(`site/match/${r.ms}.html`)).map(r=>({ code, home:r.home, away:r.away, md:r.matchday, vid:r.videoId, ms:r.ms, date:(r.dateUTC||'').slice(0,10) }));

  // ---- 英語リーグハブ（LEAGUE_LIST のうち、実在する試合ページ or 順位表があるリーグだけ）----
  // 先に「英語ハブを建てるリーグ集合」を確定させ、ハブ間の相互リンクが死リンクにならないようにする。
  const enBuilt = LEAGUE_LIST.filter(h => recentOf(h.code).length || (RAIL_TABLE[h.code]||[]).length);

  // ---- 英語クラブページ（ハイライト or 順位表があるクラブのみ）----
  // 海外からの「<club> highlights」系クエリの受け皿。ハブ(リーグ)→クラブ→試合 の英語回遊を完成させる。
  mkdirSync('site/en/club', { recursive: true });
  const enClubSet = new Set();   // en club ページを持つ info.slug（ハブのクラブchip用）
  const ordinal = n => { const s=['th','st','nd','rd'], v=n%100; return n + (s[(v-20)%10] || s[v] || s[0]); };
  for (const [cname, info] of Object.entries(CLUBS)) {
    if(!info || !info.slug) continue;
    const ds = railSlug(info.slug);
    const hl = (CLUB_HL[ds]||[]).filter(r => r.ms && r.videoId && existsSync(`site/match/${r.ms}.html`));
    const code = SLUG2LEAGUE[ds];
    const row = (code && !RAIL_SKIP_CODES.has(code)) ? (RAIL_TABLE[code]||[]).find(r => r.slug===ds) : null;
    if(!hl.length && !row) continue;   // 中身が無ければ建てない（薄いページ回避）
    const enName = prettySlug(info.slug);
    const leagueEn = LEAGUE_EN[code] || info.league || '';
    const hubSlug = (enBuilt.find(x => x.code===code) || {}).slug;
    const crest = CREST[info.slug] ? `<img src="${CREST[info.slug]}" alt="" style="width:30px;height:30px;object-fit:contain;vertical-align:middle;margin-right:8px">` : '';
    const clubCard = r => { const me=enTeam(cname), opp=enTeam(r.opp); const hh=r.ha==='H'?me:opp, aa=r.ha==='H'?opp:me; return `<a class="encard" href="../../match/${r.ms}.html"><span class="enthumb"><img src="https://i.ytimg.com/vi/${r.videoId}/hqdefault.jpg" alt="" loading="lazy"><span class="enplay">▶</span></span><span class="entx"><span class="enttl">${esc(hh)} vs ${esc(aa)}</span><span class="enmeta">${esc(leagueEn)}</span></span></a>`; };
    const cards = hl.slice(0,24).map(clubCard).join('');
    const standLine = row ? `<p class="en-leagues">${esc(enName)} are currently <strong>${ordinal(row.pos)}</strong> in ${esc(leagueEn)} with ${row.pts} points (${row.played} played).</p>` : '';
    const path = `en/club/${info.slug}.html`;
    const canonical = `${DOMAIN}/en/club/${info.slug}.html`;
    const jaAlt = `${DOMAIN}/club/${info.slug}.html`;
    // GSC: /en/club/real-madrid が平均9.8位・383表示でCTR約0.5%。シーズン・出場大会・本数を出してSERPでの具体性を上げる。
    const compsEn = [...new Set(hl.map(r => LEAGUE_EN[String(r.ms).split('-')[0]]).filter(Boolean))];
    if(leagueEn){ const i=compsEn.indexOf(leagueEn); if(i>=0) compsEn.splice(i,1); compsEn.unshift(leagueEn); }   // 国内リーグを先頭に
    const compsTxt = compsEn.slice(0,2).join(' & ');
    const seasonEn = /^j[123]$/.test(code||'') ? '2026' : '2025-26';
    const title = `${enName} Highlights ${seasonEn}${compsTxt?` – ${compsTxt}`:''} | Spoiler-Free`;
    const desc = `Watch ${hl.length>=3?`${hl.length} `:''}official ${enName} match highlights from ${compsEn.length?compsEn.slice(0,3).join(', '):'this season'} (${seasonEn}). Rights-holder videos only, scores hidden until you choose to reveal them.`;
    const crumbItems = [{"@type":"ListItem","position":1,"name":"Home (EN)","item":DOMAIN+"/en/"}];
    if(hubSlug) crumbItems.push({"@type":"ListItem","position":2,"name":leagueEn,"item":`${DOMAIN}/en/league/${hubSlug}.html`});
    crumbItems.push({"@type":"ListItem","position":hubSlug?3:2,"name":enName,"item":canonical});
    const jsonld = [
      {"@type":"CollectionPage","name":`${enName} Highlights`,"url":canonical,"inLanguage":"en","isPartOf":{"@type":"WebSite","name":"Football Highlights Compass","url":DOMAIN+"/"}},
      {"@type":"SportsTeam","name":enName,"sport":"Association football","sameAs":CLUB_INFO_EN[info.slug]?CLUB_INFO_EN[info.slug].wikiUrl:undefined},
      {"@type":"BreadcrumbList","itemListElement":crumbItems}
    ];
    const navChips = `<div class="en-chips">${hubSlug?`<a href="../league/${hubSlug}.html">${esc(leagueEn)} hub</a>`:''}<a href="../">All highlights</a><a href="../../search.html">🔍 Search</a></div>`;
    const body = `<div class="en-wrap">
  <div class="en-top"><a class="en-brand" href="../"><img src="../../favicon.svg" alt="">Football Highlights Compass</a><a class="en-lang" href="../../club/${info.slug}.html">日本語版 →</a></div>
  <div class="en-crumb"><a href="../">Home</a>${hubSlug?` › <a href="../league/${hubSlug}.html">${esc(leagueEn)}</a>`:''} › ${esc(enName)}</div>
  <div class="en-hero">
    <h1>${crest}${esc(enName)} — official highlights</h1>
    <p>Official, spoiler-free ${esc(enName)} highlights${leagueEn?` from ${esc(leagueEn)}`:''}. We gather only <strong>official and rights-holder</strong> videos, with scores hidden by default.</p>
    ${standLine}
    <div class="en-cta"><a class="primary" href="../../search.html">🔍 Search clubs &amp; players</a><a class="ghost" href="#latest">Latest highlights ↓</a></div>
  </div>
  <h2 class="en-sec" id="latest">Latest ${esc(enName)} highlights</h2>
  ${cards?`<div class="engrid">${cards}</div>`:'<p class="en-leagues">New highlights are added as matches are played.</p>'}
  ${(()=>{ const rows=[]; if(leagueEn) rows.push(['League', esc(leagueEn)]); if(info.founded) rows.push(['Founded', String(info.founded)]); return rows.length?`<h2 class="en-sec">Quick facts</h2><table class="en-facts"><tbody>${rows.map(r=>`<tr><th>${r[0]}</th><td>${r[1]}</td></tr>`).join('')}</tbody></table>`:''; })()}
  ${(()=>{ const ci=CLUB_INFO_EN[info.slug]; if(!ci||!ci.extract||ci.extract.length<30) return ''; return `<h2 class="en-sec">About ${esc(enName)}</h2>
  <p class="en-about">${esc(ci.extract)}</p>
  <p class="en-src">Source: <a href="${escA(ci.wikiUrl)}" target="_blank" rel="noopener">Wikipedia "${esc(ci.title)}"</a> (CC BY-SA).</p>`; })()}
  ${(()=>{ const ps=(PLAYERS_BY_CLUB[cname]||[]).filter(p=>PLAYER_INFO_EN[p.slug]); return ps.length?`<h2 class="en-sec">Japanese players</h2><div class="en-chips">${ps.map(p=>`<a href="../player/${p.slug}.html">${esc(p.en||prettySlug(p.slug))}</a>`).join('')}</div>`:''; })()}
  <h2 class="en-sec">More</h2>${navChips}
  ${enFoot('../../')}
</div>`;
    writeFileSync(`site/${path}`, enShell({ title, desc, canonical, jaAlt, enAlt:canonical, base:'../../', jsonld, body }));
    enClubUrls.push(canonical); enClubSet.add(info.slug);
  }

  // ---- 英語 代表（ナショナルチーム）ページ（代表ハイライトがある国のみ）----
  // 最大流入源のネーションズリーグに直結。「<country> highlights / national team」系クエリの受け皿。
  mkdirSync('site/en/country', { recursive: true });
  const enCountrySet = new Set();
  // 日本語の連盟表記 → 英語（先頭トークンで判定。括弧内の地域名は英語へ）
  const confedEn = jp => { const s=String(jp||''); if(s.startsWith('UEFA'))return'UEFA (Europe)'; if(s.startsWith('CONMEBOL'))return'CONMEBOL (South America)'; if(s.startsWith('CONCACAF'))return'CONCACAF (North &amp; Central America)'; if(s.startsWith('CAF'))return'CAF (Africa)'; if(s.startsWith('AFC'))return'AFC (Asia)'; if(s.startsWith('OFC'))return'OFC (Oceania)'; return ''; };
  for (const [cname, info] of Object.entries(COUNTRIES)) {
    if(!info || !info.slug) continue;
    const hl = (CLUB_HL[info.slug]||[]).filter(r => r.ms && r.videoId && existsSync(`site/match/${r.ms}.html`));
    if(!hl.length) continue;   // 代表ハイライトが無ければ建てない（実在する試合ページがある国のみ）
    const enName = prettySlug(info.slug);
    const flag = info.iso ? `<img src="https://flagcdn.com/w40/${info.iso}.png" alt="" style="width:30px;height:auto;vertical-align:middle;margin-right:8px;border-radius:2px">` : '';
    const natCard = r => { const me=enName, opp=enTeam(r.opp); const hh=r.ha==='H'?me:opp, aa=r.ha==='H'?opp:me; const comp=LEAGUE_EN[String(r.ms).split('-')[0]]||'International'; return `<a class="encard" href="../../match/${r.ms}.html"><span class="enthumb"><img src="https://i.ytimg.com/vi/${r.videoId}/hqdefault.jpg" alt="" loading="lazy"><span class="enplay">▶</span></span><span class="entx"><span class="enttl">${esc(hh)} vs ${esc(aa)}</span><span class="enmeta">${esc(comp)}</span></span></a>`; };
    const cards = hl.slice(0,24).map(natCard).join('');
    const nlHub = (enBuilt.find(x => x.code==='nations') || {}).slug;
    const path = `en/country/${info.slug}.html`;
    const canonical = `${DOMAIN}/en/country/${info.slug}.html`;
    const jaAlt = `${DOMAIN}/country/${info.slug}.html`;
    const jaExists = existsSync(`site/country/${info.slug}.html`);
    const title = `${enName} National Team Highlights｜Official, Spoiler-Free Videos`;
    const desc = `Official, spoiler-free ${enName} national team highlights (UEFA Nations League and internationals). Only official/rights-holder videos, scores hidden by default.`;
    const jsonld = [
      {"@type":"CollectionPage","name":`${enName} National Team Highlights`,"url":canonical,"inLanguage":"en","isPartOf":{"@type":"WebSite","name":"Football Highlights Compass","url":DOMAIN+"/"}},
      {"@type":"SportsTeam","name":`${enName} national football team`,"sport":"Association football","sameAs":COUNTRY_INFO_EN[info.slug]?COUNTRY_INFO_EN[info.slug].wikiUrl:undefined},
      {"@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Home (EN)","item":DOMAIN+"/en/"},{"@type":"ListItem","position":2,"name":`${enName} NT`,"item":canonical}]}
    ];
    const navChips = `<div class="en-chips">${nlHub?`<a href="../league/${nlHub}.html">Nations League</a>`:''}<a href="../">All highlights</a><a href="../../search.html">🔍 Search</a></div>`;
    const body = `<div class="en-wrap">
  <div class="en-top"><a class="en-brand" href="../"><img src="../../favicon.svg" alt="">Football Highlights Compass</a>${jaExists?`<a class="en-lang" href="../../country/${info.slug}.html">日本語版 →</a>`:''}</div>
  <div class="en-crumb"><a href="../">Home</a> › ${esc(enName)} NT</div>
  <div class="en-hero">
    <h1>${flag}${esc(enName)} — national team highlights</h1>
    <p>Official, spoiler-free ${esc(enName)} national team highlights (UEFA Nations League &amp; internationals). We gather only <strong>official and rights-holder</strong> videos, with scores hidden by default.</p>
    <div class="en-cta"><a class="primary" href="../../search.html">🔍 Search clubs &amp; players</a><a class="ghost" href="#latest">Latest highlights ↓</a></div>
  </div>
  <h2 class="en-sec" id="latest">Latest ${esc(enName)} highlights</h2>
  ${cards?`<div class="engrid">${cards}</div>`:'<p class="en-leagues">New highlights are added as matches are played.</p>'}
  ${(()=>{ const ce=confedEn(info.confed); return ce?`<h2 class="en-sec">Quick facts</h2><table class="en-facts"><tbody><tr><th>Confederation</th><td>${ce}</td></tr></tbody></table>`:''; })()}
  ${(()=>{ const ci=COUNTRY_INFO_EN[info.slug]; if(!ci||!ci.extract||ci.extract.length<30) return ''; return `<h2 class="en-sec">About the ${esc(enName)} national team</h2>
  <p class="en-about">${esc(ci.extract)}</p>
  <p class="en-src">Source: <a href="${escA(ci.wikiUrl)}" target="_blank" rel="noopener">Wikipedia "${esc(ci.title)}"</a> (CC BY-SA).</p>`; })()}
  <h2 class="en-sec">Guides</h2>
  <div class="en-chips">${String(info.confed||'').startsWith('UEFA')?`<a href="../guide/uefa-nations-league-guide.html">Nations League explained</a>`:''}<a href="../guide/world-cup-winners-history.html">World Cup winners</a></div>
  <h2 class="en-sec">More</h2>${navChips}
  ${enFoot('../../')}
</div>`;
    writeFileSync(`site/${path}`, enShell({ title, desc, canonical, jaAlt:jaExists?jaAlt:canonical, enAlt:canonical, base:'../../', jsonld, body }));
    enCountryUrls.push({ u:canonical, ja:jaExists }); enCountrySet.add(info.slug);
  }

  // ===== 英語版 選手ページ /en/player/<slug>.html（日本人選手のプロフィール＋英語概要＋クラブのハイライト導線） =====
  mkdirSync('site/en/player', { recursive: true });
  const POS_EN = { GK:'Goalkeeper', DF:'Defender', MF:'Midfielder', FW:'Forward' };
  for (const p of PLAYERS) {
    const ci = PLAYER_INFO_EN[p.slug];
    if (!ci || !ci.extract || ci.extract.length < 30) continue;   // 英語概要がある選手のみ（薄ページ防止）
    const enName = p.en || prettySlug(p.slug);
    const flag = p.iso ? `<img src="https://flagcdn.com/w40/${p.iso}.png" alt="" style="width:30px;height:auto;vertical-align:middle;margin-right:8px;border-radius:2px">` : '';
    const clubName = p.club && CLUBS[p.club] ? p.club : '';
    const clubSlug = clubName ? CLUBS[clubName].slug : '';
    const clubEn = clubSlug ? prettySlug(clubSlug) : '';
    const clubEnExists = clubSlug && existsSync(`site/en/club/${clubSlug}.html`);
    const posEn = POS_EN[p.posKey] || POS_EN[p.pos] || p.pos || '';
    const path = `en/player/${p.slug}.html`;
    const canonical = `${DOMAIN}/en/player/${p.slug}.html`;
    const jaAlt = `${DOMAIN}/player/${p.slug}.html`;
    const jaExists = existsSync(`site/player/${p.slug}.html`);
    const title = `${enName} — Profile & Highlights｜Football Highlights Compass`;
    const desc = `${enName}${posEn?`, ${posEn}`:''}${clubEn?` at ${clubEn}`:''}. Profile and official, spoiler-free highlights. Only official/rights-holder videos.`.slice(0,160);
    const jsonld = [
      {"@type":"Person","name":enName,"nationality":"Japan","jobTitle":"Association footballer","affiliation":clubEn||undefined,"sameAs":ci.wikiUrl},
      {"@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Home (EN)","item":DOMAIN+"/en/"},{"@type":"ListItem","position":2,"name":enName,"item":canonical}]}
    ];
    const facts = [];
    if (posEn) facts.push(['Position', posEn]);
    if (clubEn) facts.push(['Club', clubEnExists ? `<a href="../club/${clubSlug}.html">${esc(clubEn)}</a>` : esc(clubEn)]);
    if (p.number) facts.push(['Shirt number', String(p.number)]);
    facts.push(['Nationality', 'Japan']);
    const factHtml = `<table class="en-facts"><tbody>${facts.map(f=>`<tr><th>${f[0]}</th><td>${f[1]}</td></tr>`).join('')}</tbody></table>`;
    const watch = clubEnExists
      ? `<div class="en-chips"><a href="../club/${clubSlug}.html">▶ ${esc(clubEn)} highlights</a><a href="../">All highlights</a><a href="../../search.html">🔍 Search</a></div>`
      : `<div class="en-chips"><a href="../">All highlights</a><a href="../../search.html">🔍 Search</a></div>`;
    const body = `<div class="en-wrap">
  <div class="en-top"><a class="en-brand" href="../"><img src="../../favicon.svg" alt="">Football Highlights Compass</a>${jaExists?`<a class="en-lang" href="../../player/${p.slug}.html">日本語版 →</a>`:''}</div>
  <div class="en-crumb"><a href="../">Home</a> › ${esc(enName)}</div>
  <div class="en-hero">
    <h1>${flag}${esc(enName)}</h1>
    <p>${esc(enName)}${posEn?` is a Japanese ${posEn.toLowerCase()}`:' is a Japanese footballer'}${clubEn?` playing for ${esc(clubEn)}`:''}. Below are official, spoiler-free highlights and a short profile — only <strong>official and rights-holder</strong> videos, with scores hidden by default.</p>
  </div>
  <h2 class="en-sec">Profile</h2>
  ${factHtml}
  <h2 class="en-sec">About ${esc(enName)}</h2>
  <p class="en-about">${esc(ci.extract)}</p>
  <p class="en-src">Source: <a href="${escA(ci.wikiUrl)}" target="_blank" rel="noopener">Wikipedia "${esc(ci.title)}"</a> (CC BY-SA).</p>
  <h2 class="en-sec">Watch highlights</h2>
  ${watch}
  ${enFoot('../../')}
</div>`;
    writeFileSync(`site/${path}`, enShell({ title, desc, canonical, jaAlt:jaExists?jaAlt:canonical, enAlt:canonical, base:'../../', jsonld, body }));
    enPlayerUrls.push({ u:canonical, ja:jaExists });
  }

  // ===== 英語版 ガイド /en/guide/<slug>.html（大会解説。日本語版と同一slugで hreflang 相互リンク） =====
  mkdirSync('site/en/guide', { recursive: true });
  const enGuideByCode = {};   // code -> en guide slug（英語ハブからの導線用）
  const EN_GUIDES = [
    { slug:'uefa-nations-league-guide', code:'nations', hub:'nations-league',
      title:'UEFA Nations League Explained｜Format, Leagues A–D, Finals, How to Watch',
      h1:'UEFA Nations League — Complete Guide',
      dek:'How the UEFA Nations League works: Leagues A–D, promotion and relegation, the finals, the calendar, and how to find official spoiler-free highlights.',
      desc:'A complete guide to the UEFA Nations League: Leagues A–D, promotion/relegation, the Final Four, past winners, and its link to World Cup qualifying. Official videos only, spoiler-free.',
      body(){ return `
  <h2 class="en-sec">What is the UEFA Nations League?</h2>
  <p class="en-about">The UEFA Nations League is an official competition created by UEFA so that European national teams play competitive matches against opponents of a similar level, replacing many low-stakes friendlies. It began in the 2018–19 season and runs on a two-year cycle (group stage in autumn of even years, finals the following year).</p>
  <h2 class="en-sec">Leagues A, B, C and D</h2>
  <p class="en-about">All participating nations are split by strength into four tiers — League A (top) down to League D. Each league is divided into groups (usually four teams) that play home-and-away round robins, so every tier produces competitive, closely matched games.</p>
  <h2 class="en-sec">Promotion and relegation</h2>
  <p class="en-about">Top teams in each group are promoted to the league above, while bottom teams are relegated. Some editions also include promotion/relegation play-offs between adjacent leagues.</p>
  <h2 class="en-sec">The finals (quarter-finals to final)</h2>
  <p class="en-about">The champion comes from League A. Since 2024–25, the League A group winners and runners-up meet in two-legged quarter-finals in March, and the four winners advance to the "Final Four" (semi-finals and final) held in June.</p>
  <h2 class="en-sec">Past winners</h2>
  <p class="en-about">2018–19: Portugal · 2020–21: France · 2022–23: Spain · 2024–25: Portugal.</p>
  <h2 class="en-sec">Link to World Cup &amp; EURO qualifying</h2>
  <p class="en-about">Nations League results feed into play-off places for World Cup and EURO qualifying, giving teams a second route to major tournaments. It is competitive football, not just friendlies.</p>
  <h2 class="en-sec">Watch official highlights (spoiler-free)</h2>
  <p class="en-about">We gather only official, rights-holder highlights and hide scores by default. Open the Nations League hub below to browse match highlights.</p>
  <div class="en-chips"><a href="../league/nations-league.html">Nations League hub</a><a href="../">All highlights</a><a href="../../search.html">🔍 Search</a></div>`; } },
    { slug:'uefa-champions-league-guide', code:'cl', hub:'champions-league',
      title:'UEFA Champions League Explained｜New League Phase, Knockouts, How to Watch',
      h1:'UEFA Champions League — Complete Guide',
      dek:'How the Champions League works since 2024–25: the 36-team league phase, the knockout rounds, the calendar, past winners, and how to find official spoiler-free highlights.',
      desc:'A complete guide to the UEFA Champions League: the new 36-team league phase, how teams reach the knockouts (1–8 direct, 9–24 play-off, 25–36 out), past winners, and how to watch. Official videos only, spoiler-free.',
      body(){ return `
  <h2 class="en-sec">What is the Champions League?</h2>
  <p class="en-about">The UEFA Champions League is Europe's premier club competition, bringing together the top clubs from each national league. It is one of the most watched tournaments in world football.</p>
  <h2 class="en-sec">The new "league phase" (2024–25 onwards)</h2>
  <p class="en-about">From 2024–25, the old group stage was replaced by a 36-team league phase. Each club plays eight different opponents (four home, four away), and all 36 clubs are ranked in a single table — there are no groups.</p>
  <h2 class="en-sec">How clubs reach the knockouts</h2>
  <p class="en-about">After the eight league-phase rounds: clubs ranked 1–8 advance directly to the round of 16; clubs 9–24 enter a two-legged play-off; clubs 25–36 are eliminated. From the round of 16 the competition is a two-legged knockout, with a single-venue final.</p>
  <h2 class="en-sec">Calendar</h2>
  <p class="en-about">League phase runs September–January, play-offs in February, knockouts March–May, and the final in late May or early June.</p>
  <h2 class="en-sec">Recent winners</h2>
  <p class="en-about">Real Madrid are the record champions. Recent winners: 2021–22 Real Madrid · 2022–23 Manchester City · 2023–24 Real Madrid · 2024–25 Paris Saint-Germain (their first) · 2025–26 Paris Saint-Germain.</p>
  <h2 class="en-sec">Watch official highlights (spoiler-free)</h2>
  <p class="en-about">We gather only official, rights-holder highlights and hide scores by default.</p>
  <div class="en-chips"><a href="../league/champions-league.html">Champions League hub</a><a href="../guide/uefa-europa-league-guide.html">Europa League guide</a><a href="../../search.html">🔍 Search</a></div>`; } },
    { slug:'uefa-europa-league-guide', code:'el', hub:'europa-league',
      title:'UEFA Europa League Explained｜League Phase, Knockouts, vs Champions League',
      h1:'UEFA Europa League — Complete Guide',
      dek:'How the Europa League works: the 36-team league phase, the knockout rounds, how it differs from the Champions League, past winners, and official spoiler-free highlights.',
      desc:'A complete guide to the UEFA Europa League: the new 36-team league phase, how to reach the knockouts, the Champions League spot for the winner, past winners, and how to watch. Official videos only, spoiler-free.',
      body(){ return `
  <h2 class="en-sec">What is the Europa League?</h2>
  <p class="en-about">The UEFA Europa League is Europe's second-tier club competition, below the <a href="../guide/uefa-champions-league-guide.html">Champions League</a>. It features strong clubs from across the continent competing for a European trophy.</p>
  <h2 class="en-sec">The new "league phase" (2024–25 onwards)</h2>
  <p class="en-about">Like the Champions League, the Europa League switched to a 36-team league phase in 2024–25: each club plays eight different opponents in a single combined table, with no groups.</p>
  <h2 class="en-sec">How clubs reach the knockouts</h2>
  <p class="en-about">Clubs ranked 1–8 advance directly to the round of 16; clubs 9–24 enter a two-legged play-off; clubs 25–36 are eliminated. From the round of 16 it is a two-legged knockout, with a single-venue final.</p>
  <h2 class="en-sec">Why it matters — a route to the Champions League</h2>
  <p class="en-about">The Europa League winner earns a place in the following season's Champions League, making it a real shortcut to Europe's top table for clubs that miss out through their domestic league.</p>
  <h2 class="en-sec">Recent winners</h2>
  <p class="en-about">Sevilla are the record champions. Recent winners: 2021–22 Eintracht Frankfurt · 2022–23 Sevilla · 2023–24 Atalanta · 2024–25 Tottenham Hotspur · 2025–26 Aston Villa.</p>
  <h2 class="en-sec">Watch official highlights (spoiler-free)</h2>
  <p class="en-about">We gather only official, rights-holder highlights and hide scores by default.</p>
  <div class="en-chips"><a href="../league/europa-league.html">Europa League hub</a><a href="../league/champions-league.html">Champions League hub</a><a href="../../search.html">🔍 Search</a></div>`; } },
    { slug:'world-cup-winners-history',
      title:'FIFA World Cup Winners｜Complete List by Year & Titles (1930–2026)',
      h1:'FIFA World Cup Winners — Complete Guide',
      dek:'Every FIFA World Cup winner, ranked by titles and listed year by year from 1930 to 2026.',
      desc:'Complete list of FIFA World Cup winners: titles ranking (Brazil 5, Germany & Italy 4, and more) and the champion of every tournament from 1930 to 2026.',
      body(){
        const RANK = [['Brazil',5,'1958, 1962, 1970, 1994, 2002'],['Germany',4,'1954, 1974, 1990, 2014'],['Italy',4,'1934, 1938, 1982, 2006'],['Argentina',3,'1978, 1986, 2022'],['Uruguay',2,'1930, 1950'],['France',2,'1998, 2018'],['Spain',2,'2010, 2026'],['England',1,'1966']];
        const YEARS = [['1930','Uruguay'],['1934','Italy'],['1938','Italy'],['1950','Uruguay'],['1954','West Germany'],['1958','Brazil'],['1962','Brazil'],['1966','England'],['1970','Brazil'],['1974','West Germany'],['1978','Argentina'],['1982','Italy'],['1986','Argentina'],['1990','West Germany'],['1994','Brazil'],['1998','France'],['2002','Brazil'],['2006','Italy'],['2010','Spain'],['2014','Germany'],['2018','France'],['2022','Argentina'],['2026','Spain']];
        return `
  <p class="en-about">The FIFA World Cup has been won by only eight nations since the first tournament in 1930. Below is the titles ranking and the champion of every edition up to 2026.</p>
  <h2 class="en-sec">Titles ranking</h2>
  <table class="en-facts"><tbody>${RANK.map(r=>`<tr><th>${esc(r[0])}</th><td><strong>${r[1]}</strong> — ${esc(r[2])}</td></tr>`).join('')}</tbody></table>
  <p class="en-src">Germany's total includes West Germany's titles in 1954, 1974 and 1990.</p>
  <h2 class="en-sec">Champions by year (1930–2026)</h2>
  <table class="en-facts"><tbody>${YEARS.map(y=>`<tr><th>${y[0]}</th><td>${esc(y[1])}</td></tr>`).join('')}</tbody></table>
  <div class="en-chips">${[['uruguay','Uruguay'],['spain','Spain'],['england','England'],['germany','Germany']].filter(([s])=>existsSync(`site/en/country/${s}.html`)).map(([s,n])=>`<a href="../country/${s}.html">${n} NT</a>`).join('')}<a href="../">All highlights</a></div>`;
      } },
  ];
  for (const g of EN_GUIDES) {
    const canonical = `${DOMAIN}/en/guide/${g.slug}.html`;
    const jaAlt = `${DOMAIN}/guide/${g.slug}.html`;
    const jaExists = existsSync(`site/guide/${g.slug}.html`);
    const jsonld = [
      {"@type":"Article","headline":g.h1,"description":g.desc,"inLanguage":"en","author":ORG,"publisher":ORG,"dateModified":TODAY,"mainEntityOfPage":canonical},
      {"@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Home (EN)","item":DOMAIN+"/en/"},{"@type":"ListItem","position":2,"name":g.h1,"item":canonical}]}
    ];
    const body = `<div class="en-wrap">
  <div class="en-top"><a class="en-brand" href="../"><img src="../../favicon.svg" alt="">Football Highlights Compass</a>${jaExists?`<a class="en-lang" href="../../guide/${g.slug}.html">日本語版 →</a>`:''}</div>
  <div class="en-crumb"><a href="../">Home</a> › Guide › ${esc(g.h1)}</div>
  <div class="en-hero"><h1>${esc(g.h1)}</h1><p>${esc(g.dek)}</p></div>
  ${g.body()}
  ${enFoot('../../')}
</div>`;
    writeFileSync(`site/en/guide/${g.slug}.html`, enShell({ title:g.title, desc:g.desc, canonical, jaAlt:jaExists?jaAlt:canonical, enAlt:canonical, base:'../../', jsonld, body }));
    enGuideUrls.push({ u:canonical, ja:jaExists, h1:g.h1 });
    if (g.code) enGuideByCode[g.code] = g.slug;
  }

  const enHubs = [];   // {code, slug, name} 生成済みハブ（トップのリンク用）
  for (const h of enBuilt) {
    const items = recentOf(h.code).sort((a,b)=>(b.date||'').localeCompare(a.date||''));
    const stand = RAIL_TABLE[h.code] || [];
    const name = LEAGUE_EN[h.code] || h.name;
    const slug = h.slug;
    const path = `en/league/${slug}.html`;
    const canonical = `${DOMAIN}/en/league/${slug}.html`;
    const jaAlt = `${DOMAIN}/league/${slug}.html`;
    const cards = items.slice(0,24).map(it=>enCard(it,'../../')).join('');
    const standHtml = stand.length ? `<h2 class="en-sec">${esc(name)} table</h2><div class="en-standwrap"><table class="en-stand"><thead><tr><th>#</th><th>Club</th><th>P</th><th>GD</th><th>Pts</th></tr></thead><tbody>${stand.map(r=>`<tr><td class="rk">${r.pos}</td><td class="tm">${esc(prettySlug(r.slug))}</td><td>${r.played}</td><td>${r.gd>0?'+':''}${r.gd}</td><td class="pts">${r.pts}</td></tr>`).join('')}</tbody></table></div>${RAIL_UPDATED[h.code]?`<p class="en-leagues">Updated ${esc(String(RAIL_UPDATED[h.code]).slice(0,10))} · from results published on this site.</p>`:''}` : '';
    const others = enBuilt.filter(x=>x.slug!==slug);
    const otherChips = `<h2 class="en-sec">Other competitions</h2><div class="en-chips">${others.map(x=>`<a href="${x.slug}.html">${esc(LEAGUE_EN[x.code]||x.name)}</a>`).join('')}<a href="../">All highlights</a><a href="../../search.html">🔍 Search</a></div>`;
    // このリーグに属し、英語クラブページを持つクラブへのチップ（ハブ→クラブの英語回遊）
    const leagueClubs = Object.entries(CLUBS).filter(([,i]) => i && i.league===h.clubLabel && enClubSet.has(i.slug));
    const clubChips = leagueClubs.length ? `<h2 class="en-sec">Clubs</h2><div class="en-chips">${leagueClubs.map(([,i])=>`<a href="../club/${i.slug}.html">${esc(prettySlug(i.slug))}</a>`).join('')}</div>` : '';
    // 代表大会（ネーションズリーグ等）のハブには、英語代表ページへの導線を付ける
    const natTeams = (h.code==='nations' || h.code==='jpn') ? Object.entries(COUNTRIES).filter(([,i]) => i && i.slug && enCountrySet.has(i.slug)) : [];
    const teamChips = natTeams.length ? `<h2 class="en-sec">National teams</h2><div class="en-chips">${natTeams.map(([,i])=>`<a href="../country/${i.slug}.html">${esc(prettySlug(i.slug))}</a>`).join('')}</div>` : '';
    const guideChip = enGuideByCode[h.code] ? `<p class="en-leagues" style="margin-top:10px"><a href="../guide/${enGuideByCode[h.code]}.html">📘 ${esc(name)} explained — format, knockouts &amp; winners</a></p>` : '';
    const blurb = LEAGUE_BLURB_EN[h.code] || `Official highlights from ${name}.`;
    // GSC: 英語ハブは「<league> highlights」系クエリで11〜25位の"あと一歩"圏。title/descを検索意図（最新の試合動画）寄りにし、
    // 件数・更新日で鮮度を示してCTRを底上げ。FAQ（可視＋FAQPage）でAI検索からの引用性も上げる。
    const nShown = Math.min(items.length, 24);
    const lastDate = items[0] && items[0].date ? items[0].date : '';
    const title = `${name} Highlights – Latest Official Match Videos${stand.length?' & Table':''} (Spoiler-Free)`;
    const desc = nShown
      ? `Watch the latest ${nShown} official ${name} highlight videos${lastDate?` (updated ${lastDate})`:''}${stand.length?', plus the current table':''}. Rights-holder videos only, with scores hidden by default — no spoilers.`
      : `Official, spoiler-free ${name} highlights and the latest table. Only official/rights-holder videos, with scores hidden by default.`;
    const hubFaq = [
      { q:`Where can I watch official ${name} highlights?`, a:`This page collects ${name} highlight videos published on the official YouTube channels of the competition, clubs and rights holders. Open any match card to play the embedded official video — this site does not host or re-upload any footage.` },
      { q:`Can I watch ${name} highlights without seeing the score?`, a:`Yes. Scores and results are hidden by default on every page so you can watch spoiler-free. You can reveal the score with a toggle on the match page whenever you want.` },
      { q:`How often are ${name} highlights updated?`, a:`The list is updated automatically every day as official videos are published, with the most recent matches shown first${lastDate?` (latest match: ${lastDate})`:''}.` },
      ...(EN_HUB_FAQ_EXTRA[h.code]||[]),
    ];
    const faqHtml = `<h2 class="en-sec">${esc(name)} highlights FAQ</h2><div class="en-faq">${hubFaq.map(f=>`<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join('')}</div>`;
    const jsonld = [
      {"@type":"CollectionPage","name":`${name} Highlights`,"url":canonical,"inLanguage":"en","isPartOf":{"@type":"WebSite","name":"Football Highlights Compass","url":DOMAIN+"/"}},
      {"@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Home (EN)","item":DOMAIN+"/en/"},{"@type":"ListItem","position":2,"name":name,"item":canonical}]},
      faqLd(hubFaq)
    ];
    const body = `<div class="en-wrap">
  <div class="en-top"><a class="en-brand" href="../"><img src="../../favicon.svg" alt="">Football Highlights Compass</a><a class="en-lang" href="${jaAlt.replace(DOMAIN,'../..')}">日本語版 →</a></div>
  <div class="en-crumb"><a href="../">Home</a> › ${esc(name)}</div>
  <div class="en-hero">
    <h1>${esc(name)} — official highlights</h1>
    <p>${esc(blurb)} We gather only <strong>official and rights-holder</strong> highlight videos, with scores hidden by default so you can catch up spoiler-free.</p>
    <div class="en-cta"><a class="primary" href="../../search.html">🔍 Search clubs &amp; players</a><a class="ghost" href="#latest">Latest highlights ↓</a></div>
  </div>
  ${EN_HUB_ABOUT[h.code]?`<p class="en-about">${EN_HUB_ABOUT[h.code]}</p>`:''}
  <h2 class="en-sec" id="latest">Latest ${esc(name)} highlights</h2>
  ${cards?`<div class="engrid">${cards}</div>`:'<p class="en-leagues">New highlights are added as matches are played.</p>'}
  ${standHtml}
  ${guideChip}
  ${faqHtml}
  ${clubChips}
  ${teamChips}
  ${otherChips}
  ${enFoot('../../')}
</div>`;
    writeFileSync(`site/${path}`, enShell({ title, desc, canonical, jaAlt, enAlt:canonical, base:'../../', jsonld, body }));
    enLeagueUrls.push(canonical);
    enHubs.push({ code:h.code, slug, name });
  }

  // ---- 英語トップ ----
  const EN_ORDER = ['cl','pl','laliga','sa','bl','ligue1','el','eredivisie','conference','nations'];
  const enItems = [];
  for (const code of EN_ORDER) for (const it of recentOf(code)) enItems.push(it);
  enItems.sort((a,b)=>(b.date||'').localeCompare(a.date||''));
  const enCards = enItems.slice(0,60).map(it=>enCard(it,'../')).join('');
  // Covering: 生成済み英語ハブへリンク（EN_ORDER順＋残り）
  const hubByCode = {}; for (const x of enHubs) hubByCode[x.code] = x;
  const coverOrder = [...EN_ORDER.filter(c=>hubByCode[c]), ...enHubs.map(x=>x.code).filter(c=>!EN_ORDER.includes(c))];
  const coveringHtml = coverOrder.length ? `Browse competitions: ${coverOrder.map(c=>`<a href="league/${hubByCode[c].slug}.html">${esc(LEAGUE_EN[c]||hubByCode[c].name)}</a>`).join(' · ')}.` : '';
  const enUrl = `${DOMAIN}/en/`;
  const enTitle = 'Football Highlights Compass｜Official, Spoiler-Free Match Highlights';
  const enDesc = 'A spoiler-free hub of official football highlights — Champions League, Premier League, La Liga, Serie A, Bundesliga, Ligue 1 and more. Only official/rights-holder videos, scores hidden by default.';
  const enHomeBody = `<div class="en-wrap">
  <div class="en-top">
    <a class="en-brand" href="../"><img src="../favicon.svg" alt="">Football Highlights Compass</a>
    <a class="en-lang" href="../">日本語版 →</a>
  </div>
  <div class="en-hero">
    <h1>Official, spoiler-free football highlights — all in one place</h1>
    <p>Football Highlights Compass gathers only <strong>official and rights-holder</strong> highlight videos across Europe's top competitions, with scores hidden by default so you can catch up without spoilers. No pirated clips, no reuploads — just the official video for each match.</p>
    <div class="en-cta">
      <a class="primary" href="../search.html">🔍 Search clubs, players &amp; competitions</a>
      <a class="ghost" href="#latest">Latest highlights ↓</a>
    </div>
    ${coveringHtml?`<p class="en-leagues">${coveringHtml}</p>`:''}
  </div>
  <h2 class="en-sec" id="latest">Latest highlights</h2>
  ${enCards?`<div class="engrid">${enCards}</div>`:'<p class="en-leagues">New highlights are added daily.</p>'}
  ${EN_GUIDES.length?`<h2 class="en-sec">Guides</h2><div class="en-chips">${EN_GUIDES.map(g=>`<a href="guide/${g.slug}.html">${esc(g.h1.replace(/ — .*/,''))}</a>`).join('')}</div>`:''}
  ${(()=>{ const ps=PLAYERS.filter(p=>PLAYER_INFO_EN[p.slug]); return ps.length?`<h2 class="en-sec">Japanese players</h2><div class="en-chips">${ps.map(p=>`<a href="player/${p.slug}.html">${esc(p.en||prettySlug(p.slug))}</a>`).join('')}</div>`:''; })()}
  ${enFoot('../')}
</div>`;
  writeFileSync('site/en/index.html', enShell({
    title:enTitle, desc:enDesc, canonical:enUrl, jaAlt:`${DOMAIN}/`, enAlt:enUrl, base:'../',
    jsonld:[{"@type":"WebSite","name":"Football Highlights Compass","url":DOMAIN+"/","inLanguage":"en","potentialAction":{"@type":"SearchAction","target":{"@type":"EntryPoint","urlTemplate":DOMAIN+"/search.html?q={search_term_string}"},"query-input":"required name=search_term_string"}}],
    body:enHomeBody
  }));
  console.log(`英語版: site/en/index.html ＋ 英語リーグハブ ${enHubs.length}枚（直近ハイライト トップ${Math.min(enItems.length,60)}件）`);

  // ---- 英語「最新ハイライト一覧」 /en/latest/（JAの /latest/ に対応・hreflangで相互リンク）----
  if(enItems.length){
    mkdirSync('site/en/latest', { recursive:true });
    const elUrl = `${DOMAIN}/en/latest/`;
    const elCards = enItems.slice(0,90).map(it=>enCard(it,'../../')).join('');
    const elTitle = 'Latest Football Highlights (All Competitions)｜Football Highlights Compass';
    const elDesc = 'The newest official football highlights across the Champions League, Premier League, La Liga, Serie A, Bundesliga, Ligue 1, Nations League and more — scores hidden by default (spoiler-free).';
    const elBody = `<div class="en-wrap">
  <div class="en-top">
    <a class="en-brand" href="../../"><img src="../../favicon.svg" alt="">Football Highlights Compass</a>
    <a class="en-lang" href="../../latest/">日本語版 →</a>
  </div>
  <div class="en-hero">
    <h1>Latest football highlights — all competitions</h1>
    <p>The newest <strong>official and rights-holder</strong> highlights from Europe's top competitions, newest first. Scores are hidden by default so you can catch up without spoilers.</p>
    <div class="en-cta"><a class="primary" href="../">← English home</a><a class="ghost" href="../../feed.xml">RSS feed</a></div>
  </div>
  <h2 class="en-sec">Newest highlights (${Math.min(enItems.length,90)})</h2>
  <div class="engrid">${elCards}</div>
  ${enFoot('../../')}
</div>`;
    writeFileSync('site/en/latest/index.html', enShell({
      title:elTitle, desc:elDesc, canonical:elUrl, jaAlt:`${DOMAIN}/latest/`, enAlt:elUrl, base:'../../',
      jsonld:[{"@type":"CollectionPage","name":"Latest Football Highlights","url":elUrl,"inLanguage":"en","isPartOf":{"@type":"WebSite","name":"Football Highlights Compass","url":DOMAIN+'/'}}, {"@type":"ItemList","itemListElement":enItems.slice(0,30).map((it,i)=>({"@type":"ListItem","position":i+1,"name":`${enTeam(it.home)} vs ${enTeam(it.away)}`,"item":`${DOMAIN}/match/${it.ms}.html`}))}],
      body:elBody
    }));
    console.log(`英語版: site/en/latest/index.html（最新 ${Math.min(enItems.length,90)}件）`);
  }
} catch(e){ console.warn('英語版生成でエラー:', e.message); }

// ========================= 全リーグ横断「今週の試合日程」ページ =========================
// 欧州5大リーグの未消化試合を日本時間の日付でまとめる。「今日/今週の試合」系の広い検索需要＋日次の再訪動線。
let scheduleUrl = '';
{
  const cut = new Date(`${TODAY}T00:00:00+09:00`).getTime();
  const horizon = cut + 12*24*3600*1000;   // 今日から12日先まで
  const all = [];
  for(const code in LEAGUE_UPCOMING){
    if(!LEAGUE_META[code]) continue;   // 5大リーグのみ
    for(const m of LEAGUE_UPCOMING[code]){
      const t = new Date(m.dateUTC).getTime();
      if(isNaN(t) || t<cut || t>horizon) continue;
      all.push({ ...m, code, t });
    }
  }
  all.sort((a,b)=> a.t-b.t);
  // 端境期（インターナショナルブレイク等）で12日以内に試合が無い場合は、直近の予定試合の日から5日分を拾って
  // 「次回の開催」を表示（日程ページが空・古いままになるのを防ぐ）。
  let breakMode = false;
  if(!all.length){
    let minT = Infinity;
    for(const code in LEAGUE_UPCOMING){ if(!LEAGUE_META[code]) continue; for(const m of LEAGUE_UPCOMING[code]){ const t=new Date(m.dateUTC).getTime(); if(!isNaN(t)&&t>=cut&&t<minT) minT=t; } }
    if(isFinite(minT)){
      const h2 = minT + 8*24*3600*1000;   // 次ラウンド（週末＋ミッドウィーク）を拾えるよう広めに
      for(const code in LEAGUE_UPCOMING){ if(!LEAGUE_META[code]) continue; for(const m of LEAGUE_UPCOMING[code]){ const t=new Date(m.dateUTC).getTime(); if(isNaN(t)||t<cut||t>h2) continue; all.push({ ...m, code, t }); } }
      all.sort((a,b)=> a.t-b.t);
      breakMode = all.length>0;
    }
  }
  if(all.length){
    // 日本時間の日付キーでグループ化
    const dayKey = iso => { const d=new Date(new Date(iso).getTime()+9*3600*1000); return `${d.getUTCFullYear()}/${String(d.getUTCMonth()+1).padStart(2,'0')}/${String(d.getUTCDate()).padStart(2,'0')}`; };
    const dayLabel = iso => { const d=new Date(new Date(iso).getTime()+9*3600*1000); const w='日月火水木金土'[d.getUTCDay()]; return `${d.getUTCMonth()+1}月${d.getUTCDate()}日（${w}）`; };
    const jstTime = iso => { const d=new Date(new Date(iso).getTime()+9*3600*1000); const hh=d.getUTCHours(),mm=d.getUTCMinutes(); return (hh===0&&mm===0)?'時刻未定':`${String(hh).padStart(2,'0')}:${String(mm).padStart(2,'0')}`; };
    const groups = [];
    for(const m of all){ const k=dayKey(m.dateUTC); let g=groups.find(x=>x.k===k); if(!g){ g={k, label:dayLabel(m.dateUTC), rows:[]}; groups.push(g); } g.rows.push(m); }
    const leagueHub = code => (LEAGUE_META[code]||{}).hub;
    const css = `<style>.sc-day{margin:18px 0 6px;font-size:15px;font-weight:800;padding-bottom:4px;border-bottom:2px solid var(--accent)}.sc-list{list-style:none;margin:0 0 6px;padding:0}.sc-row{display:flex;gap:10px;align-items:baseline;padding:8px 4px;border-bottom:1px solid var(--line);font-size:14px;flex-wrap:wrap}.sc-t{color:var(--muted);font-size:12.5px;min-width:4.2em;font-variant-numeric:tabular-nums}.sc-lg{font-size:11px;color:var(--muted);border:1px solid var(--line);border-radius:10px;padding:1px 7px;white-space:nowrap}.sc-lg a{color:var(--muted);text-decoration:none}.sc-m{font-weight:700}.sc-m a{color:var(--accent);text-decoration:none}.sc-m a:hover{text-decoration:underline}.sc-m em{color:var(--muted);font-style:normal;font-weight:400;margin:0 5px}.sc-md{font-size:11px;color:var(--muted)}.sc-note{font-size:12px;color:var(--muted);margin:2px 2px 6px}.faq{margin:8px 0}.faq-q{border-bottom:1px solid var(--line);padding:9px 2px}.faq-q summary{cursor:pointer;font-weight:700;font-size:14px}.faq-a{color:var(--muted);font-size:13.5px;margin-top:6px;line-height:1.75}.rank2{display:flex;gap:16px;flex-wrap:wrap;margin:8px 0 2px}.rank-col{flex:1;min-width:200px}.rank-h{font-weight:800;font-size:13px;margin:4px 0 4px}.rank-h a{color:var(--accent);text-decoration:none}.scorer-list{margin:0;padding:0;list-style:none;counter-reset:sc}.scorer-list li{display:flex;align-items:baseline;gap:8px;padding:6px 2px;border-bottom:1px solid var(--line);font-size:13px;counter-increment:sc;flex-wrap:wrap}.scorer-list li::before{content:counter(sc);color:var(--muted);font-weight:800;min-width:1.3em}.scorer-list .sc-nm{font-weight:700}.scorer-list .sc-tm{color:var(--muted);font-size:12px;flex:1}.scorer-list .sc-tm a{color:var(--accent);text-decoration:none}.scorer-list .sc-g{font-weight:800;font-variant-numeric:tabular-nums}.scorer-list .sc-g small{font-weight:700;color:var(--muted)}</style>`;
    const body = groups.map(g=>`<div class="sc-day">${esc(g.label)}</div><ul class="sc-list">${g.rows.map(m=>{
      const hs=CLUBS[m.home]&&CLUBS[m.home].slug, as=CLUBS[m.away]&&CLUBS[m.away].slug;
      const hn=hs?`<a href="../club/${hs}.html">${esc(m.home)}</a>`:esc(m.home); const an=as?`<a href="../club/${as}.html">${esc(m.away)}</a>`:esc(m.away);
      const hub=leagueHub(m.code); const lg=(LEAGUE_META[m.code]||{}).jp||'';
      const lgHtml=hub?`<a href="../${hub}">${esc(lg)}</a>`:esc(lg);
      return `<li class="sc-row"><span class="sc-t">${esc(jstTime(m.dateUTC))}</span><span class="sc-lg">${lgHtml}</span><span class="sc-m">${hn} <em>vs</em> ${an}</span>${m.matchday!=null?`<span class="sc-md">第${m.matchday}節</span>`:''}</li>`;
    }).join('')}</ul>`).join('');
    // 直近のハイライト（全リーグ横断・新しい順・ネタバレ防止＝スコアは出さず試合ページへ誘導）
    const mmdd = iso => { const d=new Date(new Date(iso).getTime()+9*3600*1000); const w='日月火水木金土'[d.getUTCDay()]; return `${d.getUTCMonth()+1}/${d.getUTCDate()}(${w})`; };
    const recentAll = [];
    for(const c in LEAGUE_RECENT){ if(!LEAGUE_META[c]) continue; for(const r of LEAGUE_RECENT[c]) if(r.videoId && r.ms) recentAll.push({ ...r, code:c }); }
    recentAll.sort((a,b)=> String(b.dateUTC).localeCompare(String(a.dateUTC)));
    const recent24 = recentAll.slice(0, 24);
    const recentBlock = recent24.length ? `<h2 class="lined">直近のハイライト（全リーグ・ネタバレ防止）</h2><p class="sc-note">最近終わった試合の公式ハイライト。スコアは各ページで隠しています。</p><ul class="sc-list">${recent24.map(r=>{
      const lg=(LEAGUE_META[r.code]||{}).jp||'';
      return `<li class="sc-row"><span class="sc-t">${esc(mmdd(r.dateUTC))}</span><span class="sc-lg">${esc(lg)}</span><span class="sc-m"><a href="../match/${r.ms}.html">${esc(r.home)} vs ${esc(r.away)}</a></span><span class="sc-md">▶ ハイライト</span></li>`;
    }).join('')}</ul><p style="margin:6px 2px 0"><a href="../latest/">▶ すべての最新ハイライトを新着順で見る</a></p>` : '';
    // 各リーグの「最新節まとめ」ページへの導線（新設の節ページを高権威ページから発見可能に）
    const mdLinks = LEAGUE_LIST.map(x=>{ const n=(typeof MDNAV!=='undefined')?MDNAV[x.code]:null; if(!n||n.lastPlayed==null) return ''; return `<a href="../matchday/${x.code}-${n.season}-md${n.lastPlayed}.html">${esc(x.name)} 第${n.lastPlayed}節</a>`; }).filter(Boolean).join('');
    const mdBlock = mdLinks ? `<h2 class="lined">最新節のまとめ（全試合・結果・ハイライト）</h2><p class="sc-note">各リーグの直近の節の全試合を1ページで。結果はネタバレ防止です。</p><div class="chips">${mdLinks}</div>` : '';
    const path='schedule/index.html', url=`${DOMAIN}/schedule/`; scheduleUrl=url;
    mkdirSync('site/schedule', { recursive:true });
    const firstD=all[0], lastD=all[all.length-1];
    // 今季の得点王（全リーグ横断・各リーグTOP3）。出典 football-data。
    const leagueScorers = [];
    for(const h of LEAGUE_LIST){ const sc=TOPSCORERS[h.code]; if(sc&&sc.length) leagueScorers.push({ name:h.name, slug:h.slug, top:sc.slice(0,3) }); }
    const topScorerBlock = leagueScorers.length ? `<h2 class="lined">今季の得点王（欧州5大リーグ）</h2><div class="rank2">${leagueScorers.map(L=>`<div class="rank-col"><div class="rank-h"><a href="../league/${L.slug}.html">${esc(L.name)}</a></div><ol class="scorer-list">${L.top.map(s=>{ const cs=CLUBS[s.team]&&CLUBS[s.team].slug; const tm=cs?`<a href="../club/${cs}.html">${esc(s.team)}</a>`:esc(s.team); return `<li><span class="sc-nm">${esc(s.name)}</span><span class="sc-tm">${tm}</span><span class="sc-g">${s.goals}<small>G</small></span></li>`; }).join('')}</ol></div>`).join('')}</div><p class="sc-note">※ 出典: football-data.org。各リーグの得点ランキング上位10名は各ハブに掲載。</p>` : '';
    // スケジュールFAQ（GEO：今週の日程・直近ハイライト・得点王の所在をQ&Aで）
    const sfaq = [
      { q:`今週の欧州5大リーグの試合日程は？`, a:`${dayLabel(firstD.dateUTC)}〜${dayLabel(lastD.dateUTC)}の日程を日本時間でまとめています。プレミアリーグ・ラ・リーガ・セリエA・ブンデスリーガ・リーグアンの対戦カードとキックオフ時刻を掲載しています。` },
      { q:`終わった試合のハイライトはどこで見られる？`, a:`当ページの「直近のハイライト」または各リーグページから、公式・権利元が公開する映像へ移動できます。スコアはネタバレ防止で既定は非表示です。` },
    ];
    if(leagueScorers.length) sfaq.push({ q:`今季の欧州5大リーグの得点王は？`, a: leagueScorers.map(L=>`${L.name}は${L.top[0].name}（${L.top[0].goals}ゴール）`).join('、') + '。各リーグの上位10名は各リーグページに掲載しています。出典: football-data.org。' });
    const desc=`欧州5大リーグ（プレミア・ラ・リーガ・セリエA・ブンデス・リーグアン）の今週の試合日程と今季の得点王を日本時間で一覧。対戦カード・キックオフ時刻・得点ランキングをまとめ、試合後は公式ハイライトへ。`.slice(0,120);
    const hubs = LEAGUE_LIST.map(x=>`<a href="../league/${x.slug}.html">${esc(x.name)}</a>`).join('');
    const graph=[{"@type":"CollectionPage","name":"今週の試合日程｜欧州5大リーグ","url":url,"inLanguage":"ja","isPartOf":{"@type":"WebSite","name":"Football Highlights Compass","url":DOMAIN+'/'}}, crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:'試合日程',url}]), faqLd(sfaq)];
    const head=HEAD({ title:`今週の試合日程｜欧州5大リーグ（日本時間）- Football Highlights Compass`, ogtitle:`今週の試合日程｜欧州5大リーグ（日本時間）`, desc, url, ogimg:`${DOMAIN}/og.png`, modified:`${TODAY}T12:00:00+09:00`, jsonld:graph });
    const out = head + TOPBAR + css + `<article class="post">
  ${crumb([{label:'トップ',href:'../'},{label:'試合日程'}])}
  <p class="kicker">📅 試合日程</p>
  <h1 class="headline">今週の試合日程｜欧州5大リーグ</h1>
  <p class="dek">${breakMode?'現在は代表ウィーク（インターナショナルブレイク）で国内リーグは中断中。<strong>次回の開催</strong>予定を':'プレミアリーグ・ラ・リーガ・セリエA・ブンデスリーガ・リーグアンの直近の試合日程を'}<strong>日本時間</strong>でまとめています（${esc(dayLabel(firstD.dateUTC))}〜${esc(dayLabel(lastD.dateUTC))}）。キックオフ時刻・対戦カードを確認して、試合後は各カードの公式ハイライトへ。</p>
  ${body}
  ${mdBlock}
  ${topScorerBlock}
  ${recentBlock}
  <h2 class="lined">リーグ別のハブ</h2><div class="chips">${hubs}</div>
  ${daznCta('欧州5大リーグのフル・見逃し配信はDAZNで。')}
  ${AD}
  ${faqBlock(sfaq)}
  ` + FOOTER();
    writeFileSync(`site/${path}`, out);
  }
}

// ========================= 集客記事（ガイド）の生成 =========================
mkdirSync('site/guide', { recursive:true });
const guideUrls = [];
for(const g of GUIDES){
  const url = `${DOMAIN}/guide/${g.slug}.html`;
  const gfaq = (g.faq||[]).filter(x=>x&&x.q&&x.a);   // 記事に faq があれば可視FAQ＋FAQPage構造化データを付与（SERP占有UP＝CTR底上げ）
  const cg = [ {"@type":"Article","headline":g.h1,"description":g.desc,"inLanguage":"ja","author":ORG,"publisher":ORG,"dateModified":`${TODAY}`,"mainEntityOfPage":url},
    crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:'ガイド',url:DOMAIN+'/'},{name:g.h1,url}]) ];
  if(gfaq.length) cg.push(faqLd(gfaq));
  const head = HEAD({ title:`${g.title} - Football Highlights Compass`, ogtitle:g.title, desc:g.desc, url, ogimg:`${DOMAIN}/og.png`, ogtype:'article', modified:`${TODAY}T12:00:00+09:00`, jsonld:cg });
  const out = head + TOPBAR + `<article class="post">
  ${crumb([{label:'トップ',href:'../'},{label:'ガイド'},{label:g.h1}])}
  <p class="kicker">📘 ガイド</p>
  <h1 class="headline">${esc(g.h1)}</h1>
  <p class="dek">${esc(g.dek)}</p>
  ${g.body()}
  ${gfaq.length?FAQ_STYLE+faqBlock(gfaq):''}
  ${AD}
  ` + FOOTER();
  writeFileSync(`site/guide/${g.slug}.html`, out);
  guideUrls.push(url);
}
// ガイド一覧ハブ /guide/（独自editorialを束ねる“読み物”の入口。内部リンク・回遊・サイトの体裁強化）
{
  const idxUrl = `${DOMAIN}/guide/`;
  const cards = GUIDES.map(g=>`<a class="gd-card" href="${g.slug}.html"><span class="gd-t">📘 ${esc(g.h1)}</span>${g.dek?`<span class="gd-d">${esc(String(g.dek).slice(0,110))}</span>`:''}</a>`).join('');
  const gcss = `<style>.gd-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;margin:10px 0}.gd-card{display:flex;flex-direction:column;gap:6px;border:1px solid var(--line);border-radius:12px;padding:14px 16px;text-decoration:none;background:var(--card2,rgba(127,127,127,.04))}.gd-card:hover{border-color:var(--accent)}.gd-t{font-weight:800;font-size:14.5px;color:var(--accent);line-height:1.4}.gd-d{font-size:12.5px;color:var(--muted);line-height:1.7}</style>`;
  const ild = [ {"@type":"CollectionPage","name":"ガイド・解説記事一覧","url":idxUrl,"inLanguage":"ja","isPartOf":{"@type":"WebSite","name":"Football Highlights Compass","url":DOMAIN+'/'}},
    {"@type":"ItemList","itemListElement":GUIDES.map((g,i)=>({"@type":"ListItem","position":i+1,"url":`${DOMAIN}/guide/${g.slug}.html`,"name":g.h1}))},
    crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:'ガイド一覧',url:idxUrl}]) ];
  const ihead = HEAD({ title:`サッカーのガイド・解説記事一覧（${GUIDES.length}本）｜Football Highlights Compass`, ogtitle:'サッカーのガイド・解説記事一覧', desc:`リーグの仕組み、ルール（オフサイド・VAR）、フォーメーション、各大会の解説、観戦ガイドなど、サッカーがもっと面白くなる独自記事を${GUIDES.length}本掲載。`, url:idxUrl, ogimg:`${DOMAIN}/og.png`, modified:`${TODAY}T12:00:00+09:00`, jsonld:ild });
  const iout = ihead + TOPBAR + `<article class="post">
  ${crumb([{label:'トップ',href:'../'},{label:'ガイド一覧'}])}
  <p class="kicker">📚 ガイド・解説</p>
  <h1 class="headline">サッカーのガイド・解説記事一覧</h1>
  <p class="dek">リーグの仕組み、ルール、フォーメーション、各大会の解説、観戦ガイドなど、サッカーがもっと面白くなる独自記事をまとめています（全${GUIDES.length}本）。</p>
  ${gcss}<div class="gd-grid">${cards}</div>
  ${AD}
  ` + FOOTER();
  writeFileSync('site/guide/index.html', iout);
  guideUrls.push(idxUrl);
}

// ========================= W杯 グループ個別ページ（展望・暫定順位・日程・ハイライト・国リンク） =========================
mkdirSync('site/group', { recursive:true });
const groupUrls = [];
let WCHUB_HTML = '';   // トップ左ナビ「W杯26ハブ」（決勝T＋全組リンク）。index.html の WCHUB マーカーへ注入
{
  const gAll = SCHEDULE.filter(s=>s.stage==='group' && s.group);
  const letters = [...new Set(gAll.map(s=>s.group))].sort();
  WCHUB_HTML = `<a class="wc-ko" href="group/knockout.html">🏆 決勝トーナメント（進出国・日程）</a>`
    + `<div class="wc-groups">` + letters.map(L=>`<a href="group/${L.toLowerCase()}.html" title="グループ${L}のハイライト・順位">${L}</a>`).join('') + `</div>`;
  const wcByTeams = new Map();
  for(const m of data){ if(m.league==='wc' && m.id && m.teams.length===2) wcByTeams.set([...m.teams].sort().join('|'), m); }
  const rOrd = {'第1節':1,'第2節':2,'第3節':3};
  // グループ順位の集計（公式結果優先・掲載ハイライトで補完）。グループページと決勝Tページで共用
  function tableFor(L){
    const fx = gAll.filter(s=>s.group===L).sort((a,b)=>(rOrd[a.round]||9)-(rOrd[b.round]||9) || (a.koUTC||'').localeCompare(b.koUTC||''));
    const teams = [...new Set(fx.flatMap(f=>[f.home&&f.home.ja, f.away&&f.away.ja].filter(Boolean)))];
    const tbl={}; teams.forEach(t=>tbl[t]={p:0,w:0,d:0,l:0,gf:0,ga:0,pts:0});
    for(const f of fx){ const h=f.home&&f.home.ja, a=f.away&&f.away.ja; if(!h||!a||!tbl[h]||!tbl[a]) continue;
      let hg=null, ag=null; const off = WCRESULTS[f.matchId];
      if(off){ const sc=String(off).match(/^(\d+)-(\d+)$/); if(sc){ hg=+sc[1]; ag=+sc[2]; } }
      if(hg===null){ const m=wcByTeams.get([h,a].sort().join('|')); if(m&&m.score){ const sc=m.score.match(/^(\d+)-(\d+)$/); if(sc){ hg=m.teams[0]===h?+sc[1]:+sc[2]; ag=m.teams[0]===h?+sc[2]:+sc[1]; } } }
      if(hg===null) continue;
      tbl[h].p++; tbl[a].p++; tbl[h].gf+=hg; tbl[h].ga+=ag; tbl[a].gf+=ag; tbl[a].ga+=hg;
      if(hg>ag){tbl[h].w++;tbl[h].pts+=3;tbl[a].l++;} else if(hg<ag){tbl[a].w++;tbl[a].pts+=3;tbl[h].l++;} else {tbl[h].d++;tbl[a].d++;tbl[h].pts++;tbl[a].pts++;}
    }
    const played = Object.values(tbl).reduce((s,x)=>s+x.p,0)/2;
    const ranked = teams.slice().sort((x,y)=> tbl[y].pts-tbl[x].pts || (tbl[y].gf-tbl[y].ga)-(tbl[x].gf-tbl[x].ga) || tbl[y].gf-tbl[x].gf || x.localeCompare(y));
    return { fx, teams, tbl, played, ranked };
  }
  for(const L of letters){
    const { fx, teams, tbl, played, ranked } = tableFor(L);
    const allDone = played>=fx.length;
    const noteTxt = allDone ? `全${fx.length}試合の結果に基づく最終順位です。` : `${played}/${fx.length}試合消化時点の順位です（残りは試合後に反映）。`;
    const standings = played>0 ? `<h2 class="lined">グループ${L} 順位</h2><div class="factcard"><table class="standings"><tr><th>#</th><th>国</th><th>試</th><th>勝</th><th>分</th><th>敗</th><th>得</th><th>失</th><th>差</th><th>点</th></tr>${ranked.map((t,i)=>{const r=tbl[t];const gd=r.gf-r.ga;const lk=PAGE_OF[t]?`<a href="../${PAGE_OF[t]}">${flagImg(t)}${esc(t)}</a>`:`${flagImg(t)}${esc(t)}`;return `<tr><td>${i+1}</td><td class="st-team">${lk}</td><td>${r.p}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td>${r.gf}</td><td>${r.ga}</td><td>${gd>=0?'+':''}${gd}</td><td><b>${r.pts}</b></td></tr>`;}).join('')}</table></div><p class="note-sm">${noteTxt}</p>` : '';
    const fixHtml = fx.map(f=>{ const h=f.home&&f.home.ja, a=f.away&&f.away.ja; const m=h&&a&&wcByTeams.get([h,a].sort().join('|'));
      const d=(f.koJST||'').slice(5,16).replace('T',' ').replace('-','/');
      const right = m ? `<a class="gx-link" href="../match/${m.id}.html">▶ ハイライト</a>` : `<span class="gx-soon">準備中</span>`;
      // スコア（公式結果・ホーム-アウェイ順）。既定は隠し、「スコアを表示」ボタンで開示（.spoiler-cover）
      const off = WCRESULTS[f.matchId];
      const sc = (off && /^\d+-\d+$/.test(String(off))) ? String(off) : '';
      const vs = sc ? `<em class="gx-vs">vs</em><span class="gx-score spoiler-cover">${esc(sc)}</span>` : `<em>vs</em>`;
      return `<div class="gx-row"><span class="gx-rd">${esc(f.round||'')}</span><span class="gx-tm">${flagImg(h)}${esc(h||'')} ${vs} ${flagImg(a)}${esc(a||'')}</span><span class="gx-meta">${d}${f.venue?'・'+esc(f.venue):''}</span>${right}</div>`;
    }).join('');
    const teamLines = teams.map(t=>{const i=COUNTRIES[t];return i?`${esc(t)}（${esc(i.peak||i.confed||'')}）`:esc(t);}).join('、');
    const outlook = `グループ${L}は ${teams.map(esc).join('・')} の${teams.length}か国による争い。${teamLines?teamLines+'。':''}各国の展望・歴史・ゆかりの日本人選手は国ページで深掘りできます。`;
    const countryChips = teams.map(t=>PAGE_OF[t]?`<a href="../${PAGE_OF[t]}">${flagImg(t)}${esc(t)}</a>`:`<span class="chip">${flagImg(t)}${esc(t)}</span>`).join('');
    const url = `${DOMAIN}/group/${L.toLowerCase()}.html`;
    const title = `FIFAワールドカップ2026 グループ${L}｜順位・全試合ハイライト・日程`;
    const desc = `W杯2026 グループ${L}（${teams.join('・')}）の暫定順位・全試合の公式ハイライト・日程会場・各国ページ。公式映像のみ・ネタバレ防止。`.slice(0,120);
    const cg = [ {"@type":"WebPage","name":title,"url":url,"inLanguage":"ja","isPartOf":{"@type":"WebSite","name":"Football Highlights Compass","url":DOMAIN+'/'}}, crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:'W杯26',url:`${DOMAIN}/?league=wc`},{name:`グループ${L}`,url}]) ];
    const head = HEAD({ title:`${title} - Football Highlights Compass`, ogtitle:title, desc, url, ogimg:`${DOMAIN}/og.png`, modified:`${TODAY}T12:00:00+09:00`, jsonld:cg });
    const out = head + TOPBAR + `<article class="post">
  ${crumb([{label:'トップ',href:'../'},{label:'W杯26',href:'../?league=wc'},{label:`グループ${L}`}])}
  <p class="kicker">⚽ FIFAワールドカップ2026</p>
  <h1 class="headline">グループ${L}｜順位・全試合ハイライト</h1>
  <p class="dek">${esc(outlook)}</p>
  <h2 class="lined">対戦国</h2><div class="chips">${countryChips}</div>
  ${standings ? `<button class="reveal-spoiler" type="button" onclick="document.documentElement.classList.add('spoiler-off')">🟢 ネタバレ防止中：タップで順位表・スコアを表示</button><div class="spoiler-cover">${standings}</div>` : ''}
  <h2 class="lined">日程・試合ハイライト</h2><div class="gx-list">${fixHtml}</div>
  ${daznCta('W杯26の全試合フル・見逃し配信はDAZNで。')}
  ${AD}
  <p style="margin-top:8px"><a href="../?league=wc&group=${L}">▶ グループ${L}の試合をトップの一覧で見る</a></p>
  ` + FOOTER();
    writeFileSync(`site/group/${L.toLowerCase()}.html`, out);
    groupUrls.push(url);
  }
  // ===== 決勝トーナメント（日程＋各組の進出国。対戦カード/ハイライトはグループ最終確定後に順次反映） =====
  {
    const teamCell = t=> t ? (PAGE_OF[t]?`<a href="../${PAGE_OF[t]}">${flagImg(t)}${esc(t)}</a>`:`${flagImg(t)}${esc(t)}`) : '-';
    const qrows = letters.map(L=>{ const t=tableFor(L); const done=t.played>=t.fx.length;
      const cells = done ? `<td class="st-team">${teamCell(t.ranked[0])}</td><td class="st-team">${teamCell(t.ranked[1])}</td><td class="st-team">${teamCell(t.ranked[2])}</td>` : `<td colspan="3" class="tbd">グループ終了後に確定</td>`;
      return `<tr><td><b>${L}</b></td>${cells}</tr>`;
    }).join('');
    const doneN = letters.filter(L=>{const t=tableFor(L);return t.played>=t.fx.length;}).length;
    const qualTable = `<div class="factcard"><table class="standings ko-qual"><tr><th>組</th><th>1位</th><th>2位</th><th>3位</th></tr>${qrows}</table></div><p class="note-sm">各組1位・2位が決勝トーナメント進出。さらに各組3位のうち上位8チームも進出します。結果が確定したグループから順に反映（${doneN}/${letters.length}組 確定）。</p>`;
    // シード（組・順位）マップ：各組の順位表から 国名→「A1位」等。ブラケットの各国に付す
    const seedMap = {};
    for(const L of letters){ const t=tableFor(L); t.ranked.slice(0,3).forEach((nm,i)=>{ if(nm && !seedMap[nm]) seedMap[nm] = `${L}${i+1}位`; }); }
    const schedule = `<div class="factcard"><table><tr><th>ラウンド32</th><td>6/28〜7/4（16試合・北中米各地）</td></tr><tr><th>ベスト16</th><td>7/4〜7/7（8試合）</td></tr><tr><th>準々決勝</th><td>7/9〜7/11（4試合）</td></tr><tr><th>準決勝</th><td>7/14・7/15（2試合）</td></tr><tr><th>3位決定戦</th><td>7/18</td></tr><tr><th>決勝</th><td>7/19・メットライフ・スタジアム（ニュージャージー）</td></tr></table></div>`;
    // 決勝トーナメント 各ラウンド 対戦カード（data/wc-knockout.json）。結果はネタバレ防止で既定隠し（spoiler-cover）
    const KO_ROUNDS = [
      {key:'r32', label:'ラウンド32', tag:'R32'},
      {key:'r16', label:'ベスト16', tag:'R16'},
      {key:'qf',  label:'準々決勝',  tag:'QF'},
      {key:'sf',  label:'準決勝',    tag:'SF'},
      {key:'third', label:'3位決定戦', tag:'3位'},
      {key:'final', label:'決勝',     tag:'決勝'},
    ];
    const koRow = (m, tag) => { const h=m.home,a=m.away;
      const sc=(m.result&&/^\d+-\d+$/.test(String(m.result)))?String(m.result):'';
      const pk=(m.pk&&/^\d+-\d+$/.test(String(m.pk)))?` <small class="gx-pk">(PK ${esc(m.pk)})</small>`:'';
      const vs = sc ? `<em class="gx-vs">vs</em><span class="gx-score spoiler-cover">${esc(sc)}${pk}</span>` : `<em>vs</em>`;
      const right = m.videoId ? `<a class="gx-link" href="../match/${m.videoId}.html">▶ ハイライト</a>` : `<span class="gx-soon">準備中</span>`;
      const hl = PAGE_OF[h]?`<a href="../${PAGE_OF[h]}">${flagImg(h)}${esc(h)}</a>`:`${flagImg(h)}${esc(h)}`;
      const al = PAGE_OF[a]?`<a href="../${PAGE_OF[a]}">${flagImg(a)}${esc(a)}</a>`:`${flagImg(a)}${esc(a)}`;
      return `<div class="gx-row"${m.videoId?` id="ko-${esc(m.videoId)}"`:''}><span class="gx-rd">${tag}</span><span class="gx-tm">${hl} ${vs} ${al}</span><span class="gx-meta"></span>${right}</div>`;
    };
    const r32Section = KO_ROUNDS.map(r=>{ const arr=WCKO[r.key]||[]; if(!arr.length) return '';
      const note = r.key==='r32' ? '<p class="note-sm">対戦カードはSI.com・Sky Sportsで相互確認。スコアは試合消化後に反映し、既定は非表示（下のボタンで表示）。</p>' : '';
      return `<h2 class="lined">${r.label} 対戦カード</h2>${note}<div class="gx-list">${arr.map(m=>koRow(m,r.tag)).join('')}</div>`;
    }).join('');
    const url=`${DOMAIN}/group/knockout.html`;
    const title='FIFAワールドカップ2026 決勝トーナメント｜日程・進出国・ハイライト';
    const desc='W杯2026 決勝トーナメント（ラウンド32〜決勝）の日程・会場と各組の進出国。各試合の公式ハイライトへ。公式映像のみ・ネタバレ防止。'.slice(0,120);
    const cg=[{"@type":"WebPage","name":title,"url":url,"inLanguage":"ja","isPartOf":{"@type":"WebSite","name":"Football Highlights Compass","url":DOMAIN+'/'}}, crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:'W杯26',url:`${DOMAIN}/?league=wc`},{name:'決勝トーナメント',url}])];
    const head=HEAD({ title:`${title} - Football Highlights Compass`, ogtitle:title, desc, url, ogimg:`${DOMAIN}/og.png`, modified:`${TODAY}T12:00:00+09:00`, jsonld:cg });
    const out = head + TOPBAR + `<article class="post">
  ${crumb([{label:'トップ',href:'../'},{label:'W杯26',href:'../?league=wc'},{label:'決勝トーナメント'}])}
  <p class="kicker">⚽ FIFAワールドカップ2026</p>
  <h1 class="headline">決勝トーナメント｜日程・進出国・ハイライト</h1>
  <p class="dek">48チーム・12組の上位32チームによる決勝トーナメント（ラウンド32〜決勝）。日程・会場と、確定した進出国をまとめています。対戦カードと各試合の公式ハイライトは、グループ最終結果の確定後・試合消化に合わせて順次反映します。</p>
  <h2 class="lined">トーナメント表</h2>
  <p class="note-sm">ラウンド32から決勝までの勝ち上がり表。組み合わせは結果が確定した試合から順に結線します（未消化は「未定」）。</p>
  <button class="reveal-spoiler" type="button" onclick="document.documentElement.classList.add('spoiler-off')">🟢 ネタバレ防止中：タップで勝ち上がり・スコアを表示</button>
  <p class="br-hint">← 横スクロールで決勝まで表示 →</p>
  ${koBracket(seedMap)}
  <p class="br-legend">名前の下は組・順位（例：A1位）／「？」「未定」＝結果確定前 ／ <b>表の試合カードをクリックすると下の「対戦カード」一覧の該当試合へ移動します</b>。R16以降の勝ち上がりは既定で伏せています（ネタバレ防止）。</p>
  <script>(function(){var w=document.querySelector('.bracket2');if(!w)return;w.addEventListener('click',function(e){if(e.target.closest('a'))return;var m=e.target.closest('.br-match[data-hl]');if(!m)return;var t=document.getElementById('ko-'+m.getAttribute('data-hl'));if(!t)return;t.scrollIntoView({behavior:'smooth',block:'center'});t.classList.remove('gx-flash');void t.offsetWidth;t.classList.add('gx-flash');});}());</script>
  <h2 class="lined">日程</h2>${schedule}
  ${r32Section}
  <button class="reveal-spoiler" type="button" onclick="document.documentElement.classList.add('spoiler-off')">🟢 ネタバレ防止中：タップで進出国・スコアを表示</button>
  <div class="spoiler-cover"><h2 class="lined">グループ別 進出国</h2>${qualTable}</div>
  ${daznCta('W杯26 決勝トーナメントのフル・見逃し配信はDAZNで。')}
  ${AD}
  <p style="margin-top:8px"><a href="../guide/world-cup-2026-how-to-watch.html">▶ W杯26を日本から観る方法・全試合ハイライト</a> ／ <a href="../?league=wc">▶ W杯26の全試合を一覧で見る</a></p>
  ` + FOOTER();
    writeFileSync('site/group/knockout.html', out);
    groupUrls.push(url);
  }
}

// ========================= おすすめ動画（注目の試合カルーセル）自動生成 =========================
// 「今」を反映：日本代表戦 → W杯の注目カード → 直近の主役級クラブ戦 の優先で最大8枚。
// 掲載データ（data）から毎ビルド再生成するので、新しい試合が入れば自動で入れ替わる。
function pickupDate(m){ return effDate(m); }
const PICKUP_HTML = (()=>{
  const LG_JP = code => (LEAGUE_META[code]||{}).jp || (LG[code]||code);
  const seen=new Set(), items=[];
  const push=(it)=>{ if(it && it.vid && !seen.has(it.vid)){ seen.add(it.vid); items.push(it); } };
  // ① 現行クラブシーズンのハイライト（動画あり）を「需要スコア × 新しさ」で選抜＝トップの主役。
  //   需要＝日本人所属クラブを最優先、著名クラブ（図鑑掲載）を加点、CL・人気リーグを加点。
  //   直近45日を優先プールにし、その中で需要の高い順→新しい順で上位8枚（＝「新規かつ需要がありそう」なカードだけ）。
  const demandScore = (home,away,code)=>{ let s=0; if(clubHasJP(home)||clubHasJP(away)) s+=4; if(CLUBS[home]) s+=1; if(CLUBS[away]) s+=1; if(code==='cl') s+=2; else if(code==='pl'||code==='laliga') s+=1; return s; };
  // サムネ右上の理由ラベル用。世界的な強豪クラブ（完全一致＝ハル・シティ等の誤検出回避）。
  const BIG_CLUBS = new Set(['レアル・マドリード','バルセロナ','マンチェスター・シティ','マンチェスター・ユナイテッド','リバプール','アーセナル','チェルシー','トッテナム','バイエルン','ドルトムント','パリ・サンジェルマン','PSG','ユベントス','インテル','ミラン','ナポリ','アトレティコ・マドリード']);
  // 「なぜ注目か」を短く：日本人選手の出場を最優先（当サイトの主役）、次に強豪対決・CL。
  const reasonOf = (home,away,code)=>{
    const jps=[]; for(const t of [home,away]) for(const p of jpPlayersFor(t)) if(p && p.slug && !jps.some(x=>x.slug===p.slug)) jps.push(p);
    if(jps.length===1) return `${jps[0].name} 出場`;
    if(jps.length===2) return `${jps[0].name}・${jps[1].name} 出場`;
    if(jps.length>=3) return `日本人${jps.length}名 出場`;
    const bH=BIG_CLUBS.has(home), bA=BIG_CLUBS.has(away);
    if(bH && bA) return '強豪同士の対戦';
    if(code==='cl') return 'CL 注目の一戦';
    if(bH || bA) return '強豪クラブが登場';
    return '';
  };
  const pkCutoffMs = new Date(`${TODAY}T00:00:00+09:00`).getTime() - 45*24*3600*1000;
  const leagueItems=[];
  for(const code in LEAGUE_RECENT){
    for(const r of (LEAGUE_RECENT[code]||[])){
      if(!r.videoId || !r.ms) continue;
      const jp = clubHasJP(r.home)||clubHasJP(r.away);
      leagueItems.push({ code, url:`match/${r.ms}.html`, vid:r.videoId, date:(r.dateUTC||'').slice(0,10),
        t:(new Date(r.dateUTC||0).getTime()||0), score:demandScore(r.home,r.away,code),
        comp:`${LG_JP(code)}${r.matchday!=null?` 第${r.matchday}節`:''}`,
        line:`${esc(r.home)} vs ${esc(r.away)}`, alt:`${r.home} vs ${r.away}`, badge: jp?'🇯🇵 注目':(code==='cl'?'🏆 CL':'⚡ 注目の試合'), reason: reasonOf(r.home, r.away, code) });
    }
  }
  // 直近45日を優先プール（8枚に満たなければ全体から）。需要スコア→新しさ の順に。
  let pkPool = leagueItems.filter(it=>it.t>=pkCutoffMs);
  if(pkPool.length<8) pkPool = leagueItems;
  pkPool.sort((a,b)=> (b.score-a.score) || (b.t-a.t));
  // 需要フィルタ：スコア3以上＝「日本人所属クラブ(+4)」または「著名クラブ同士＋人気リーグ等(≧3)」のみ採用。
  //   （無名同士・低人気カードは新しくてもピックアップに出さない、というご要望の運用）。
  const hot = pkPool.filter(it=>it.score>=3);
  // その中でリーグ多様性（1リーグ最大4枚）を保ちつつ需要順に最大8枚。
  const pkCap={}; for(const it of hot){ if(items.length>=8) break; if((pkCap[it.code]||0)>=4) continue; pkCap[it.code]=(pkCap[it.code]||0)+1; push(it); }
  if(items.length<8) for(const it of hot){ if(items.length>=8) break; push(it); }   // 高需要が余っていればキャップ無視で補完
  // それでも極端に少ない端境期のみ、最新の試合で最低限埋める（空カルーセル回避）。
  if(items.length<4) for(const it of pkPool){ if(items.length>=6) break; push(it); }
  // ② 端境期フォールバック：現行リーグの動画が薄い時だけ、日本代表→W杯の名勝負で埋める（歴史枠として明示）
  if(items.length<6){
    const withId=data.filter(m=>m.id);
    const isKO=m=>(m.id&&KO_ROUND_BY_VID.has(m.id))||/決勝トーナメント/.test(m.meta||'');
    const byD=(a,b)=>effDate(b).localeCompare(effDate(a));
    const toItem=(m,badge)=>({ url:`match/${m.id}.html`, vid:m.id, date:effDate(m), comp:m.meta||LG[m.league]||'',
      line:(m.league==='wc'&&m.teams.length===2)?`${flagImg(m.teams[0])} ${esc(m.teams[0])} vs ${flagImg(m.teams[1])} ${esc(m.teams[1])}`:esc(m.mt||m.teams.join(' vs ')),
      alt:m.teams.length===2?m.teams.join(' vs '):(m.mt||m.ttl), badge });
    withId.filter(m=>m.teams.includes('日本')).sort(byD).slice(0,2).forEach(m=>push(toItem(m,'🇯🇵 日本代表')));
    withId.filter(isKO).sort(byD).slice(0,4).forEach(m=>push(toItem(m,'🏆 W杯 名勝負')));
  }
  const PICK=items.slice(0,8);
  return PICK.map(it=>`<a class="pcard cf-card" href="${it.url}"><div class="thumb"><span class="pbadge">${it.badge}</span>${it.reason?`<span class="preason">${esc(it.reason)}</span>`:''}<img src="https://i.ytimg.com/vi/${it.vid}/hqdefault.jpg" alt="${escA(it.alt)}" loading="lazy"><span class="play">▶</span></div><div class="pt"><span class="pcomp">${esc(it.comp)}</span><span class="pmatch">${it.line}</span></div></a>`).join('\n      ');
})();

// 「動画一覧」グリッドに現行クラブシーズンの最新ハイライトを注入（details.match スタブ）。
// トップの details.match は隠され、グリッドJSのデータ源として使われる＝スタブで十分。
// グリッドJSが .meta のリーグ名から自動分類し、MATCH_DATES で新着順ソートするため、
// リーグ名を含む .meta と .ttl（Home vs Away）と iframe(videoId) を持たせる。
const LEAGUE_MATCHES_HTML = (()=>{
  const LG_JP = code => (LEAGUE_META[code]||{}).jp || (LG[code]||code);
  const items=[];
  for(const code in LEAGUE_RECENT){
    for(const r of (LEAGUE_RECENT[code]||[])){
      if(!r.videoId || !r.home || !r.away) continue;
      items.push({ code, home:r.home, away:r.away, md:r.matchday, vid:r.videoId, date:(r.dateUTC||'').slice(0,10) });
    }
  }
  items.sort((a,b)=>(b.date||'').localeCompare(a.date||''));
  return items.slice(0,80).map(it=>{
    const meta = `${esc(LG_JP(it.code))}${it.md!=null?` 第${it.md}節`:''}`;
    return `<details class="match"><summary><div><div class="ttl">${esc(it.home)} vs ${esc(it.away)}</div><div class="meta">${meta}</div></div><span class="chev">▶</span></summary><div class="body"><div class="sources"><div class="source"><div class="embedwrap"><iframe src="https://www.youtube-nocookie.com/embed/${it.vid}" loading="lazy" title="${escA(it.home+' vs '+it.away)}"></iframe></div></div></div></div></details>`;
  }).join('\n  ');
})();

// ENTITY_PAGES と CLUB_CRESTS（メニュー用 クラブ名→紋章URL）を index.html に注入
{
  const map = JSON.stringify(ENTITY_PAGES);
  const crestMap = {};
  for(const [name,info] of Object.entries(CLUBS)) if(CREST[info.slug]) crestMap[name]=CREST[info.slug];
  const scoreMap = {};
  for(const m of data){ if(m.id && m.score) scoreMap[m.id]=m.score; }
  // 新着順ソート用の日付（videoId→"YYYY-MM-DD"）。W杯はスケジュール日付、それ以外は日付不明（空）
  const dateMap = {};
  for(const m of data){ if(!m.id) continue; const d=effDate(m); if(d) dateMap[m.id]=d; }
  // 現行リーグの試合日付も追加＝グリッド新着順で現行クラブ戦が先頭に来る（W杯7月より新しい）
  for(const code in LEAGUE_RECENT){ for(const r of (LEAGUE_RECENT[code]||[])){ if(r.videoId && r.dateUTC) dateMap[r.videoId]=r.dateUTC.slice(0,10); } }
  let next = html.replace(/\/\*ENTITY_PAGES_START\*\/[\s\S]*?\/\*ENTITY_PAGES_END\*\//, `/*ENTITY_PAGES_START*/\nvar ENTITY_PAGES = ${map};\n/*ENTITY_PAGES_END*/`);
  next = next.replace(/\/\*CLUB_CRESTS_START\*\/[\s\S]*?\/\*CLUB_CRESTS_END\*\//, `/*CLUB_CRESTS_START*/\nvar CLUB_CRESTS = ${JSON.stringify(crestMap)};\n/*CLUB_CRESTS_END*/`);
  next = next.replace(/\/\*MATCH_SCORES_START\*\/[\s\S]*?\/\*MATCH_SCORES_END\*\//, `/*MATCH_SCORES_START*/\nvar MATCH_SCORES = ${JSON.stringify(scoreMap)};\n/*MATCH_SCORES_END*/`);
  next = next.replace(/\/\*MATCH_DATES_START\*\/[\s\S]*?\/\*MATCH_DATES_END\*\//, `/*MATCH_DATES_START*/\nvar MATCH_DATES = ${JSON.stringify(dateMap)};\n/*MATCH_DATES_END*/`);
  next = next.replace(/<!--PICKUP_START-->[\s\S]*?<!--PICKUP_END-->/, `<!--PICKUP_START-->\n      ${PICKUP_HTML}\n      <!--PICKUP_END-->`);
  next = next.replace(/<!--LEAGUE_MATCHES_START-->[\s\S]*?<!--LEAGUE_MATCHES_END-->/, `<!--LEAGUE_MATCHES_START-->\n  ${LEAGUE_MATCHES_HTML}\n  <!--LEAGUE_MATCHES_END-->`);
  // 広告ユニット（トップ）も AD 定義から注入し、スロットIDを一元管理（data/ads.json）
  next = next.replace(/<!--AD_UNIT_START-->[\s\S]*?<!--AD_UNIT_END-->/, `<!--AD_UNIT_START-->\n  ${AD}\n  <!--AD_UNIT_END-->`);
  // W杯ハブ（左ナビ）：決勝T＋全組リンク。group/knockout への内部リンク導線（クローラビリティ）
  next = next.replace(/<!--WCHUB_START-->[\s\S]*?<!--WCHUB_END-->/, `<!--WCHUB_START-->\n        ${WCHUB_HTML}\n        <!--WCHUB_END-->`);
  // 欧州リーグ ハブの左ナビ（トップ）。group同様マーカー注入
  next = next.replace(/<!--EUROHUB_START-->[\s\S]*?<!--EUROHUB_END-->/, `<!--EUROHUB_START-->${leagueNavHtml('')}<!--EUROHUB_END-->`);
  // GA4（トップ）：data/analytics.json の測定IDから注入。空なら出力なし
  next = next.replace(/<!--GA_START-->[\s\S]*?<!--GA_END-->/, `<!--GA_START-->${GA}<!--GA_END-->`);
  writeFileSync('site/index.html', maskLblScores(next));
  // 静的ページ（about/contact/privacy）にも GA を注入（GAマーカーがある場合のみ・一元管理）
  for(const sp of ['about.html','contact.html','privacy.html']){
    const fp = `site/${sp}`;
    if(!existsSync(fp)) continue;
    let h = readFileSync(fp,'utf8');
    if(/<!--GA_START-->/.test(h)){ writeFileSync(fp, h.replace(/<!--GA_START-->[\s\S]*?<!--GA_END-->/, `<!--GA_START-->${GA}<!--GA_END-->`)); }
  }
}

// ========================= sitemap =========================
let sm = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n  <url><loc>${DOMAIN}/</loc><lastmod>${TODAY}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>\n`;
// search.html は noindex（サイト内検索ツール）のため sitemap からは除外する（インデックス方針と整合）。
// /latest/ はこの後（RSSの後）に生成されるため existsSync では判定できない。生成条件（動画ありの最新試合が1件以上）で判定する。
if(Object.values(LEAGUE_RECENT).some(a=>a&&a.some(r=>r&&r.videoId&&r.ms))) sm += `  <url><loc>${DOMAIN}/latest/</loc><lastmod>${TODAY}</lastmod><changefreq>daily</changefreq><priority>0.8</priority></url>\n`;
// /player/latest.html（海外組の最新ハイライト）も後続生成のため生成条件（日本人選手が出場の最新試合が1件以上）で判定。
if(Object.values(LEAGUE_RECENT).some(a=>a&&a.some(r=>r&&r.videoId&&r.ms&&(jpPlayersFor(r.home).length||jpPlayersFor(r.away).length)))) sm += `  <url><loc>${DOMAIN}/player/latest.html</loc><lastmod>${TODAY}</lastmod><changefreq>daily</changefreq><priority>0.7</priority></url>\n`;
// /country/latest.html（代表・NLの最新ハイライト）。代表大会(nations/jpn)に動画ありの最新試合があれば収録。
if(['nations','jpn'].some(c=>(LEAGUE_RECENT[c]||[]).some(r=>r&&r.videoId&&r.ms))) sm += `  <url><loc>${DOMAIN}/country/latest.html</loc><lastmod>${TODAY}</lastmod><changefreq>daily</changefreq><priority>0.8</priority></url>\n`;
// /club/latest.html（クラブ別の最新）。直近80日に動画ありの試合を持つクラブが1件以上あれば収録。
if(Object.values(CLUB_HL).some(a=>a&&a[0]&&(new Date(a[0].dateUTC||0).getTime()||0) >= (Date.now()-80*24*3600*1000))) sm += `  <url><loc>${DOMAIN}/club/latest.html</loc><lastmod>${TODAY}</lastmod><changefreq>daily</changefreq><priority>0.7</priority></url>\n`;
// /en/latest/（英語の最新ハイライト）。英語ハブが建っていれば収録（hreflangで /latest/ と相互）。
if(existsSync('site/en/latest/index.html')) sm += `  <url><loc>${DOMAIN}/en/latest/</loc><lastmod>${TODAY}</lastmod><changefreq>daily</changefreq><priority>0.6</priority><xhtml:link xmlns:xhtml="http://www.w3.org/1999/xhtml" rel="alternate" hreflang="ja" href="${DOMAIN}/latest/"/><xhtml:link xmlns:xhtml="http://www.w3.org/1999/xhtml" rel="alternate" hreflang="en" href="${DOMAIN}/en/latest/"/></url>\n`;
if(existsSync('site/en/index.html')) sm += `  <url><loc>${DOMAIN}/en/</loc><lastmod>${TODAY}</lastmod><changefreq>daily</changefreq><priority>0.7</priority><xhtml:link xmlns:xhtml="http://www.w3.org/1999/xhtml" rel="alternate" hreflang="ja" href="${DOMAIN}/"/><xhtml:link xmlns:xhtml="http://www.w3.org/1999/xhtml" rel="alternate" hreflang="en" href="${DOMAIN}/en/"/></url>\n`;
for(const u of enLeagueUrls){ const ja=u.replace('/en/league/','/league/'); sm += `  <url><loc>${u}</loc><lastmod>${TODAY}</lastmod><changefreq>weekly</changefreq><priority>0.6</priority><xhtml:link xmlns:xhtml="http://www.w3.org/1999/xhtml" rel="alternate" hreflang="ja" href="${ja}"/><xhtml:link xmlns:xhtml="http://www.w3.org/1999/xhtml" rel="alternate" hreflang="en" href="${u}"/></url>\n`; }
for(const u of enClubUrls){ const ja=u.replace('/en/club/','/club/'); sm += `  <url><loc>${u}</loc><lastmod>${TODAY}</lastmod><changefreq>weekly</changefreq><priority>0.5</priority><xhtml:link xmlns:xhtml="http://www.w3.org/1999/xhtml" rel="alternate" hreflang="ja" href="${ja}"/><xhtml:link xmlns:xhtml="http://www.w3.org/1999/xhtml" rel="alternate" hreflang="en" href="${u}"/></url>\n`; }
for(const c of enCountryUrls){ const alt = c.ja ? `<xhtml:link xmlns:xhtml="http://www.w3.org/1999/xhtml" rel="alternate" hreflang="ja" href="${c.u.replace('/en/country/','/country/')}"/><xhtml:link xmlns:xhtml="http://www.w3.org/1999/xhtml" rel="alternate" hreflang="en" href="${c.u}"/>` : ''; sm += `  <url><loc>${c.u}</loc><lastmod>${TODAY}</lastmod><changefreq>weekly</changefreq><priority>0.5</priority>${alt}</url>\n`; }
for(const c of enPlayerUrls){ const alt = c.ja ? `<xhtml:link xmlns:xhtml="http://www.w3.org/1999/xhtml" rel="alternate" hreflang="ja" href="${c.u.replace('/en/player/','/player/')}"/><xhtml:link xmlns:xhtml="http://www.w3.org/1999/xhtml" rel="alternate" hreflang="en" href="${c.u}"/>` : ''; sm += `  <url><loc>${c.u}</loc><lastmod>${TODAY}</lastmod><changefreq>weekly</changefreq><priority>0.5</priority>${alt}</url>\n`; }
for(const c of enGuideUrls){ const alt = c.ja ? `<xhtml:link xmlns:xhtml="http://www.w3.org/1999/xhtml" rel="alternate" hreflang="ja" href="${c.u.replace('/en/guide/','/guide/')}"/><xhtml:link xmlns:xhtml="http://www.w3.org/1999/xhtml" rel="alternate" hreflang="en" href="${c.u}"/>` : ''; sm += `  <url><loc>${c.u}</loc><lastmod>${TODAY}</lastmod><changefreq>monthly</changefreq><priority>0.6</priority>${alt}</url>\n`; }
if(scheduleUrl) sm += `  <url><loc>${scheduleUrl}</loc><lastmod>${TODAY}</lastmod><changefreq>daily</changefreq><priority>0.9</priority></url>\n`;
for(const p of ['about.html','privacy.html','contact.html']) sm += `  <url><loc>${DOMAIN}/${p}</loc><lastmod>${TODAY}</lastmod><changefreq>monthly</changefreq><priority>0.5</priority></url>\n`;
for(const u of guideUrls) sm += `  <url><loc>${u}</loc><lastmod>${TODAY}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>\n`;
for(const u of historyUrls) sm += `  <url><loc>${u}</loc><lastmod>${TODAY}</lastmod><changefreq>yearly</changefreq><priority>0.6</priority></url>\n`;
for(const u of groupUrls) sm += `  <url><loc>${u}</loc><lastmod>${TODAY}</lastmod><changefreq>daily</changefreq><priority>0.7</priority></url>\n`;
for(const u of leagueUrls) sm += `  <url><loc>${u}</loc><lastmod>${TODAY}</lastmod><changefreq>weekly</changefreq><priority>0.7</priority></url>\n`;
for(const m of (typeof matchdayUrls!=='undefined'?matchdayUrls:[])){ if(!m.played) continue; sm += `  <url><loc>${m.url}</loc><lastmod>${(m.date||'').slice(0,10)||TODAY}</lastmod><changefreq>weekly</changefreq><priority>0.6</priority></url>\n`; }
for(const p of new Set(Object.values(ENTITY_PAGES))) sm += `  <url><loc>${DOMAIN}/${p}</loc><lastmod>${TODAY}</lastmod><changefreq>weekly</changefreq><priority>0.6</priority></url>\n`;
if(PLAYERS.length){ sm += `  <url><loc>${DOMAIN}/player/</loc><lastmod>${TODAY}</lastmod><changefreq>weekly</changefreq><priority>0.6</priority></url>\n`; if(Object.keys(PLAYER_NEWS).length) sm += `  <url><loc>${DOMAIN}/player/news.html</loc><lastmod>${TODAY}</lastmod><changefreq>daily</changefreq><priority>0.5</priority></url>\n`; for(const p of PLAYERS) sm += `  <url><loc>${DOMAIN}/player/${p.slug}.html</loc><lastmod>${TODAY}</lastmod><changefreq>weekly</changefreq><priority>0.6</priority></url>\n`; }
const matchById = new Map(data.map(m=>[m.id,m]));
const lastmodOf = id => { const mm=matchById.get(id); const s=mm&&schedFor(mm); return ((s?.koUTC||s?.dateLocal||'').slice(0,10)) || TODAY; };
for(const s of slugs){
  if(noindexSlugs.has(s)) continue;
  const mm=matchById.get(s);
  if(mm){ // W杯・クラブ（slug＝videoId）
    const cap=escA((mm.ttl||'')+'｜公式ハイライト');
    sm += `  <url><loc>${DOMAIN}/match/${s}.html</loc><lastmod>${lastmodOf(s)}</lastmod><changefreq>weekly</changefreq><priority>0.7</priority><image:image><image:loc>https://i.ytimg.com/vi/${s}/hqdefault.jpg</image:loc><image:title>${cap}</image:title></image:image></url>\n`;
  } else { // 五大リーグ（合成slug）：動画があればそのサムネ、無ければ画像なし
    const lm=LEAGUE_SITEMAP.get(s)||{};
    const img = lm.videoId ? `<image:image><image:loc>https://i.ytimg.com/vi/${lm.videoId}/hqdefault.jpg</image:loc><image:title>${escA(lm.title||'')}</image:title></image:image>` : '';
    sm += `  <url><loc>${DOMAIN}/match/${s}.html</loc><lastmod>${lm.date||TODAY}</lastmod><changefreq>weekly</changefreq><priority>0.6</priority>${img}</url>\n`;
  }
}
sm += `</urlset>\n`; writeFileSync('site/sitemap.xml', sm);

// ===== RSS フィード（最新ハイライト・新着順）＝フィードリーダー購読・AI/アグリゲーターの新着発見・再訪動線 =====
try {
  const esX = s => String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const items = [];
  for(const code in LEAGUE_RECENT){
    const jp = (LEAGUE_META[code]||{}).jp || (LG[code]||code);
    for(const r of (LEAGUE_RECENT[code]||[])){
      if(!r.videoId || !r.ms || !r.home || !r.away) continue;
      if(!existsSync(`site/match/${r.ms}.html`)) continue;   // 実在する試合ページのみ（死リンク防止）
      items.push({ title:`${r.home} vs ${r.away}｜${jp}${r.matchday!=null?` 第${r.matchday}節`:''}`, url:`${DOMAIN}/match/${r.ms}.html`, date:r.dateUTC||'', jp });
    }
  }
  items.sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  const top = items.slice(0,50);
  const now = new Date().toUTCString();
  const toRfc822 = d => { const t=new Date(d); return isNaN(t.getTime())?now:t.toUTCString(); };
  const rss = `<?xml version="1.0" encoding="UTF-8"?>\n`
    + `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n<channel>\n`
    + `<title>Football Highlights Compass｜最新の公式サッカーハイライト</title>\n`
    + `<link>${DOMAIN}/</link>\n`
    + `<atom:link href="${DOMAIN}/feed.xml" rel="self" type="application/rss+xml"/>\n`
    + `<description>欧州5大リーグ・チャンピオンズリーグ・ネーションズリーグ等の公式・権利元ハイライト動画の新着。公式映像のみ・ネタバレ防止。</description>\n`
    + `<language>ja</language>\n<lastBuildDate>${now}</lastBuildDate>\n`
    + top.map(it=>`<item><title>${esX(it.title)}</title><link>${it.url}</link><guid isPermaLink="true">${it.url}</guid>${it.date?`<pubDate>${toRfc822(it.date)}</pubDate>`:''}<category>${esX(it.jp)}</category><description>${esX(it.title+' の公式ハイライト。ネタバレ防止表示に対応。')}</description></item>`).join('\n')
    + `\n</channel>\n</rss>\n`;
  writeFileSync('site/feed.xml', rss);
  console.log(`RSSフィード: site/feed.xml（最新${top.length}件）`);
} catch(e){ console.warn('RSS生成でエラー:', e.message); }

// ===== 最新ハイライト一覧ページ /latest/（全大会・新着順）=====
// RSS(feed.xml)のHTML版。「サッカー ハイライト 最新/今日/新着」系クエリの受け皿＋再訪動線＋強力な回遊ハブ。
// 既存データ（LEAGUE_RECENT）から毎ビルド自動生成＝常に鮮度があり、多数の試合ページへ内部リンクする。
try {
  const jstMD = iso => { const t=new Date(iso); if(isNaN(t.getTime()))return ''; const d=new Date(t.getTime()+9*3600*1000); const w='日月火水木金土'[d.getUTCDay()]; return `${d.getUTCFullYear()}/${d.getUTCMonth()+1}/${d.getUTCDate()}(${w})`; };
  const litems = [];
  for(const code in LEAGUE_RECENT){
    const jp = (LEAGUE_META[code]||{}).jp || (LG[code]||code);
    for(const r of (LEAGUE_RECENT[code]||[])){
      if(!r.videoId || !r.ms || !r.home || !r.away) continue;
      if(!existsSync(`site/match/${r.ms}.html`)) continue;   // 実在ページのみ（死リンク防止）
      litems.push({ home:r.home, away:r.away, ms:r.ms, date:r.dateUTC||'', jp, code, md:r.matchday });
    }
  }
  litems.sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  const ltop = litems.slice(0, 90);
  if(ltop.length){
    mkdirSync('site/latest', { recursive:true });
    const lurl = `${DOMAIN}/latest/`;
    const logimg = `${DOMAIN}/og.png`;
    const ldesc = `欧州5大リーグ・チャンピオンズリーグ・ネーションズリーグ・Jリーグなどの最新の公式サッカーハイライトを新着順で一覧。公式映像のみ・ネタバレ防止（スコアは各ページで非表示）。`.slice(0,120);
    // 大会別の内訳チップ（回遊：各ハブへ送客）
    const lbyLg = {};
    for(const it of ltop){ (lbyLg[it.code]=lbyLg[it.code]||{jp:it.jp,hub:(LEAGUE_META[it.code]||{}).hub,n:0}).n++; }
    const lChips = Object.entries(lbyLg).sort((a,b)=>b[1].n-a[1].n).map(([c,v])=> v.hub?`<a href="../${v.hub}">${esc(v.jp)}<small style="opacity:.6"> ${v.n}</small></a>`:'').filter(Boolean).join('');
    // 日付（日本時間）ごとにグルーピング
    const lgroups = []; const lseen = {};
    for(const it of ltop){ const d=jstMD(it.date)||'日付不明'; if(!lseen[d]){ lseen[d]={label:d,rows:[]}; lgroups.push(lseen[d]); } lseen[d].rows.push(it); }
    const lbody = lgroups.map(g=>`<div class="sc-day">${esc(g.label)}</div><ul class="sc-list">${g.rows.map(it=>`<li class="sc-row"><span class="sc-lg">${esc(it.jp)}${it.md!=null?` 第${it.md}節`:''}</span><span class="sc-m"><a href="../match/${it.ms}.html">${esc(it.home)} vs ${esc(it.away)}</a></span><span class="sc-md">▶ ハイライト</span></li>`).join('')}</ul>`).join('');
    const lfaq = [
      { q:`最新のサッカーハイライトはどこで見られる？`, a:`このページに、欧州5大リーグ・チャンピオンズリーグ・ネーションズリーグ・Jリーグなどの最新の公式ハイライトを新着順でまとめています。公式・権利元が公開する映像のみを掲載し、スコアは既定で隠すネタバレ防止表示です。` },
      { q:`ネタバレせずに最新ハイライトを楽しめますか？`, a:`はい。各試合ページではスコア・結果を既定で非表示にしており、見たいときだけ「ネタバレ防止：OFF」で表示できます。動画のサムネイルやタイトルに結果が映る場合に備え、動画も既定で隠しています。` },
      { q:`ハイライトはどのくらいの頻度で更新されますか？`, a:`公式・権利元が新しいハイライトを公開するたびに自動で取り込み、このページの新着順に反映します。RSS（/feed.xml）でも最新ハイライトを購読できます。` },
    ];
    const lgraph = [
      {"@type":"CollectionPage","name":"最新のサッカーハイライト（新着順）","url":lurl,"inLanguage":"ja","isPartOf":{"@type":"WebSite","name":"Football Highlights Compass","url":DOMAIN+'/'}},
      crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:'最新ハイライト',url:lurl}]),
      {"@type":"ItemList","itemListElement":ltop.slice(0,30).map((it,i)=>({"@type":"ListItem","position":i+1,"name":`${it.home} vs ${it.away}｜${it.jp}`,"item":`${DOMAIN}/match/${it.ms}.html`}))},
      faqLd(lfaq)
    ];
    const lhead = HEAD({ title:`最新のサッカーハイライト（全大会・新着順）｜ネタバレ防止 - Football Highlights Compass`, ogtitle:`最新のサッカーハイライト（全大会・新着順）`, desc:ldesc, url:lurl, ogimg:logimg, modified:`${TODAY}T12:00:00+09:00`, jsonld:lgraph });
    const lcss = `<style>.sc-day{margin:16px 0 6px;font-size:14px;font-weight:800;padding-bottom:4px;border-bottom:2px solid var(--accent)}.sc-list{list-style:none;margin:0 0 6px;padding:0}.sc-row{display:flex;gap:10px;align-items:baseline;padding:8px 4px;border-bottom:1px solid var(--line);font-size:14px;flex-wrap:wrap}.sc-lg{font-size:11px;color:var(--muted);border:1px solid var(--line);border-radius:10px;padding:1px 7px;white-space:nowrap}.sc-m{font-weight:700;flex:1}.sc-m a{color:var(--accent);text-decoration:none}.sc-m a:hover{text-decoration:underline}.sc-md{font-size:11px;color:var(--muted)}.sc-note{font-size:12px;color:var(--muted);margin:2px 2px 8px}</style>`;
    const lout = lhead + TOPBAR + lcss + `<article class="post">
    ${crumb([{label:'トップ',href:'../'},{label:'最新ハイライト'}])}
    <p class="kicker">⚽ 新着</p>
    <h1 class="headline">最新のサッカーハイライト</h1>
    <p class="dek">欧州5大リーグ・チャンピオンズリーグ・ネーションズリーグ・Jリーグなどの最新の公式ハイライトを新着順で一覧。公式映像のみ・ネタバレ防止（スコアは各ページで非表示）です。</p>
    <p style="margin:2px 2px 10px;font-size:13px"><a href="../player/latest.html">🇯🇵 日本人選手</a> ／ <a href="../country/latest.html">🏴 代表・NL</a> ／ <a href="../club/latest.html">🛡️ クラブ別</a> ／ <a href="../feed.xml">📶 RSS</a> ／ <a href="../search.html">🔍 検索</a></p>
    ${lChips?`<h2 class="lined">大会で絞る</h2><div class="chips">${lChips}</div>`:''}
    ${AD}
    <h2 class="lined">新着ハイライト（${ltop.length}件）</h2>
    <p class="sc-note">最近公開された公式ハイライト。スコアは各ページで隠しています（ネタバレ防止）。日時は日本時間。</p>
    ${lbody}
    ${FAQ_STYLE}${faqBlock(lfaq)}
    ` + FOOTER();
    writeFileSync('site/latest/index.html', lout);
    console.log(`最新ハイライト一覧: site/latest/index.html（${ltop.length}件・${lgroups.length}日分）`);
  }
} catch(e){ console.warn('最新ハイライトページ生成でエラー:', e.message); }

// ===== 海外組 日本人選手の最新ハイライト /player/latest.html =====
// 日本人選手が出場した最新試合のハイライトを新着順で集約。中核の集客源（海外組）向けの再訪・回遊ハブ。
// 既存の jpPlayersFor（クラブ→日本人選手）と LEAGUE_RECENT から毎ビルド自動生成。
try {
  const jpMD = iso => { const t=new Date(iso); if(isNaN(t.getTime()))return ''; const d=new Date(t.getTime()+9*3600*1000); const w='日月火水木金土'[d.getUTCDay()]; return `${d.getUTCFullYear()}/${d.getUTCMonth()+1}/${d.getUTCDate()}(${w})`; };
  const jitems = []; const jseen = new Set();
  for(const code in LEAGUE_RECENT){
    const jp = (LEAGUE_META[code]||{}).jp || (LG[code]||code);
    for(const r of (LEAGUE_RECENT[code]||[])){
      if(!r.videoId || !r.ms || !r.home || !r.away) continue;
      if(!existsSync(`site/match/${r.ms}.html`)) continue;
      const pls = [];
      for(const t of [r.home, r.away]) for(const p of jpPlayersFor(t)) if(p && p.slug && !pls.some(x=>x.slug===p.slug)) pls.push(p);
      if(!pls.length) continue;                 // 日本人選手が関与する試合のみ
      if(jseen.has(r.ms)) continue; jseen.add(r.ms);
      jitems.push({ home:r.home, away:r.away, ms:r.ms, date:r.dateUTC||'', jp, md:r.matchday, players:pls });
    }
  }
  jitems.sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  const jtop = jitems.slice(0, 60);
  if(jtop.length){
    const jurl = `${DOMAIN}/player/latest.html`;
    const jdesc = `久保建英・三笘薫・堂安律ら海外組の日本人選手が出場した最新試合の公式ハイライトを新着順でまとめて掲載。公式映像のみ・ネタバレ防止（スコアは各ページで非表示）。`.slice(0,120);
    // 登場した選手チップ（プロフィールへ送客）
    const jpl = {};
    for(const it of jtop) for(const p of it.players){ jpl[p.slug]=jpl[p.slug]||{name:p.name,n:0}; jpl[p.slug].n++; }
    const jChips = Object.entries(jpl).sort((a,b)=>b[1].n-a[1].n).map(([slug,v])=>`<a href="${slug}.html">${esc(v.name)}<small style="opacity:.6"> ${v.n}</small></a>`).join('');
    const jgroups = []; const jgseen = {};
    for(const it of jtop){ const d=jpMD(it.date)||'日付不明'; if(!jgseen[d]){ jgseen[d]={label:d,rows:[]}; jgroups.push(jgseen[d]); } jgseen[d].rows.push(it); }
    const jbody = jgroups.map(g=>`<div class="sc-day">${esc(g.label)}</div><ul class="sc-list">${g.rows.map(it=>`<li class="sc-row"><span class="sc-lg">${esc(it.jp)}${it.md!=null?` 第${it.md}節`:''}</span><span class="sc-m"><a href="../match/${it.ms}.html">${esc(it.home)} vs ${esc(it.away)}</a></span><span class="sc-pl">${it.players.map(p=>`<a href="${p.slug}.html">${esc(p.name)}</a>`).join('、')}</span></li>`).join('')}</ul>`).join('');
    const jfaq = [
      { q:`海外組（日本人選手）の最新ハイライトはどこで見られる？`, a:`このページに、久保建英・三笘薫・堂安律ら海外でプレーする日本人選手が出場した最新試合の公式ハイライトを新着順でまとめています。公式・権利元が公開する映像のみ・ネタバレ防止表示です。` },
      { q:`どの選手のハイライトが載っていますか？`, a:`欧州5大リーグや各国リーグでプレーする日本代表クラスの選手を中心に、出場した試合のハイライトを掲載しています。各選手名から選手プロフィール（経歴・持ち味・関連ハイライト）にも移動できます。` },
    ];
    const jgraph = [
      {"@type":"CollectionPage","name":"海外組 日本人選手の最新ハイライト","url":jurl,"inLanguage":"ja","isPartOf":{"@type":"WebSite","name":"Football Highlights Compass","url":DOMAIN+'/'}},
      crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:'日本人選手',url:`${DOMAIN}/player/`},{name:'最新ハイライト',url:jurl}]),
      {"@type":"ItemList","itemListElement":jtop.slice(0,30).map((it,i)=>({"@type":"ListItem","position":i+1,"name":`${it.home} vs ${it.away}（${it.players.map(p=>p.name).join('・')}）`,"item":`${DOMAIN}/match/${it.ms}.html`}))},
      faqLd(jfaq)
    ];
    const jhead = HEAD({ title:`海外組 日本人選手の最新ハイライト｜久保・三笘・堂安ら - Football Highlights Compass`, ogtitle:`海外組 日本人選手の最新ハイライト（新着順）`, desc:jdesc, url:jurl, ogimg:`${DOMAIN}/og.png`, modified:`${TODAY}T12:00:00+09:00`, jsonld:jgraph });
    const jcss = `<style>.sc-day{margin:16px 0 6px;font-size:14px;font-weight:800;padding-bottom:4px;border-bottom:2px solid var(--accent)}.sc-list{list-style:none;margin:0 0 6px;padding:0}.sc-row{display:flex;gap:8px 12px;align-items:baseline;padding:9px 4px;border-bottom:1px solid var(--line);font-size:14px;flex-wrap:wrap}.sc-lg{font-size:11px;color:var(--muted);border:1px solid var(--line);border-radius:10px;padding:1px 7px;white-space:nowrap}.sc-m{font-weight:700}.sc-m a{color:var(--accent);text-decoration:none}.sc-m a:hover{text-decoration:underline}.sc-pl{font-size:12px;color:var(--muted);flex:1;min-width:140px}.sc-pl a{color:var(--ink);font-weight:700;text-decoration:none}.sc-pl a:hover{text-decoration:underline}.sc-note{font-size:12px;color:var(--muted);margin:2px 2px 8px}</style>`;
    const jout = jhead + TOPBAR + jcss + `<article class="post">
    ${crumb([{label:'トップ',href:'../'},{label:'日本人選手',href:'./'},{label:'最新ハイライト'}])}
    <p class="kicker">🇯🇵 海外組</p>
    <h1 class="headline">日本人選手の最新ハイライト</h1>
    <p class="dek">久保建英・三笘薫・堂安律ら、海外でプレーする日本人選手が出場した最新試合の公式ハイライトを新着順でまとめて掲載。公式映像のみ・ネタバレ防止（スコアは各ページで非表示）です。</p>
    <p style="margin:2px 2px 10px;font-size:13px"><a href="./">👤 選手プロフィール一覧</a> ／ <a href="../latest/">▶ 全大会の最新ハイライト</a></p>
    ${jChips?`<h2 class="lined">選手で絞る</h2><div class="chips">${jChips}</div>`:''}
    ${AD}
    <h2 class="lined">新着（${jtop.length}試合）</h2>
    <p class="sc-note">日本人選手が出場した最近の試合の公式ハイライト。スコアは各ページで隠しています（ネタバレ防止）。日時は日本時間。</p>
    ${jbody}
    ${FAQ_STYLE}${faqBlock(jfaq)}
    ` + FOOTER();
    writeFileSync('site/player/latest.html', jout);
    console.log(`日本人選手の最新ハイライト: site/player/latest.html（${jtop.length}試合）`);
  }
} catch(e){ console.warn('日本人選手ハイライトページ生成でエラー:', e.message); }

// ===== 代表・ネーションズリーグの最新ハイライト /country/latest.html =====
// 最大流入の勝ち筋（欧州代表・ネーションズリーグ＋日本代表）に特化した最新ハイライトのハブ。
// 「ネーションズリーグ 最新/ハイライト」「代表 ハイライト まとめ」系クエリの受け皿＋回遊。
try {
  const ntMD = iso => { const t=new Date(iso); if(isNaN(t.getTime()))return ''; const d=new Date(t.getTime()+9*3600*1000); const w='日月火水木金土'[d.getUTCDay()]; return `${d.getUTCFullYear()}/${d.getUTCMonth()+1}/${d.getUTCDate()}(${w})`; };
  const NT_CODES = ['nations','jpn'];   // 代表大会（欧州ネーションズリーグ・日本代表）
  const nitems = []; const nseen = new Set();
  for(const code of NT_CODES){
    const jp = (LEAGUE_META[code]||{}).jp || (LG[code]||code);
    for(const r of (LEAGUE_RECENT[code]||[])){
      if(!r.videoId || !r.ms || !r.home || !r.away) continue;
      if(!existsSync(`site/match/${r.ms}.html`)) continue;
      if(nseen.has(r.ms)) continue; nseen.add(r.ms);
      nitems.push({ home:r.home, away:r.away, ms:r.ms, date:r.dateUTC||'', jp, md:r.matchday, code });
    }
  }
  nitems.sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  const ntop = nitems.slice(0, 80);
  if(ntop.length){
    const nurl = `${DOMAIN}/country/latest.html`;
    const ndesc = `UEFAネーションズリーグや日本代表など、各国代表の最新試合の公式ハイライトを新着順でまとめて掲載。公式映像のみ・ネタバレ防止（スコアは各ページで非表示）。`.slice(0,120);
    // 代表チーム名→国ページ（在庫がある場合）チップ
    const ncountry = {};
    for(const it of ntop) for(const nm of [it.home, it.away]) if(PAGE_OF[nm]) ncountry[nm]=PAGE_OF[nm];
    const nChips = Object.entries(ncountry).slice(0,24).map(([nm,href])=>`<a href="../${href}">${flagImg(nm)}${esc(nm)}</a>`).join('');
    const ngroups = []; const ngseen = {};
    for(const it of ntop){ const d=ntMD(it.date)||'日付不明'; if(!ngseen[d]){ ngseen[d]={label:d,rows:[]}; ngroups.push(ngseen[d]); } ngseen[d].rows.push(it); }
    const nbody = ngroups.map(g=>`<div class="sc-day">${esc(g.label)}</div><ul class="sc-list">${g.rows.map(it=>`<li class="sc-row"><span class="sc-lg">${esc(it.jp)}${it.md!=null?` 第${it.md}節`:''}</span><span class="sc-m"><a href="../match/${it.ms}.html">${esc(it.home)} vs ${esc(it.away)}</a></span><span class="sc-md">▶ ハイライト</span></li>`).join('')}</ul>`).join('');
    const nfaq = [
      { q:`ネーションズリーグ・代表の最新ハイライトはどこで見られる？`, a:`このページに、UEFAネーションズリーグや日本代表など各国代表の最新試合の公式ハイライトを新着順でまとめています。公式・権利元が公開する映像のみ・ネタバレ防止表示です。` },
      { q:`ネタバレせずに代表戦のハイライトを見られますか？`, a:`はい。各試合ページではスコア・結果を既定で非表示にしており、見たいときだけ「ネタバレ防止：OFF」で表示できます。` },
    ];
    const ngraph = [
      {"@type":"CollectionPage","name":"代表・ネーションズリーグの最新ハイライト","url":nurl,"inLanguage":"ja","isPartOf":{"@type":"WebSite","name":"Football Highlights Compass","url":DOMAIN+'/'}},
      crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:'代表・最新ハイライト',url:nurl}]),
      {"@type":"ItemList","itemListElement":ntop.slice(0,30).map((it,i)=>({"@type":"ListItem","position":i+1,"name":`${it.home} vs ${it.away}｜${it.jp}`,"item":`${DOMAIN}/match/${it.ms}.html`}))},
      faqLd(nfaq)
    ];
    const nhead = HEAD({ title:`代表・ネーションズリーグの最新ハイライト（新着順）｜ネタバレ防止 - Football Highlights Compass`, ogtitle:`代表・ネーションズリーグの最新ハイライト`, desc:ndesc, url:nurl, ogimg:`${DOMAIN}/og.png`, modified:`${TODAY}T12:00:00+09:00`, jsonld:ngraph });
    const ncss = `<style>.sc-day{margin:16px 0 6px;font-size:14px;font-weight:800;padding-bottom:4px;border-bottom:2px solid var(--accent)}.sc-list{list-style:none;margin:0 0 6px;padding:0}.sc-row{display:flex;gap:10px;align-items:baseline;padding:8px 4px;border-bottom:1px solid var(--line);font-size:14px;flex-wrap:wrap}.sc-lg{font-size:11px;color:var(--muted);border:1px solid var(--line);border-radius:10px;padding:1px 7px;white-space:nowrap}.sc-m{font-weight:700;flex:1}.sc-m a{color:var(--accent);text-decoration:none}.sc-m a:hover{text-decoration:underline}.sc-md{font-size:11px;color:var(--muted)}.sc-note{font-size:12px;color:var(--muted);margin:2px 2px 8px}</style>`;
    const nout = nhead + TOPBAR + ncss + `<article class="post">
    ${crumb([{label:'トップ',href:'../'},{label:'代表・最新ハイライト'}])}
    <p class="kicker">🏴 代表・ネーションズリーグ</p>
    <h1 class="headline">代表・ネーションズリーグの最新ハイライト</h1>
    <p class="dek">UEFAネーションズリーグや日本代表など、各国代表の最新試合の公式ハイライトを新着順でまとめて掲載。公式映像のみ・ネタバレ防止（スコアは各ページで非表示）です。</p>
    <p style="margin:2px 2px 10px;font-size:13px"><a href="../league/nations-league.html">UEFAネーションズリーグ</a> ／ <a href="../league/japan-national-team.html">日本代表</a> ／ <a href="../latest/">▶ 全大会の最新</a></p>
    ${nChips?`<h2 class="lined">代表で絞る</h2><div class="chips">${nChips}</div>`:''}
    ${AD}
    <h2 class="lined">新着（${ntop.length}試合）</h2>
    <p class="sc-note">各国代表の最近の試合の公式ハイライト。スコアは各ページで隠しています（ネタバレ防止）。日時は日本時間。</p>
    ${nbody}
    ${FAQ_STYLE}${faqBlock(nfaq)}
    ` + FOOTER();
    writeFileSync('site/country/latest.html', nout);
    console.log(`代表の最新ハイライト: site/country/latest.html（${ntop.length}試合）`);
  }
} catch(e){ console.warn('代表ハイライトページ生成でエラー:', e.message); }

// ===== クラブ別の最新ハイライト /club/latest.html =====
// 「どのクラブが直近に試合したか」をクラブ単位で一覧（＝/latest/の試合単位とは別の切り口）。
// クラブ図鑑ページと試合ページの双方へ内部リンクし、回遊・SEO内部リンクを強化する。
try {
  const cbMD = iso => { const t=new Date(iso); if(isNaN(t.getTime()))return ''; const d=new Date(t.getTime()+9*3600*1000); return `${d.getUTCMonth()+1}/${d.getUTCDate()}`; };
  const LEAGUE_ORDER = ['プレミアリーグ','ラ・リーガ','セリエA','ブンデスリーガ','リーグアン','プリメイラ・リーガ','エールディヴィジ','ベルギー・プロリーグ','J1リーグ','J2リーグ','J3リーグ'];
  const cbCut = Date.now() - 80*24*3600*1000;   // 直近80日のみ＝「最新」の鮮度を保つ
  const cbByLg = {};
  for(const [name, info] of Object.entries(CLUBS)){
    if(!info || !info.slug || !info.league) continue;
    const ds = railSlug(info.slug);
    const hl = (CLUB_HL[ds]||[]).find(r=> r && r.ms && existsSync(`site/match/${r.ms}.html`));
    if(!hl) continue;
    const t = new Date(hl.dateUTC||0).getTime()||0;
    if(t && t < cbCut) continue;
    (cbByLg[info.league]=cbByLg[info.league]||[]).push({ name, slug:info.slug, ms:hl.ms, opp:hl.opp, ha:hl.ha, date:hl.dateUTC||'', t });
  }
  const cbLeagues = [...LEAGUE_ORDER.filter(l=>cbByLg[l]), ...Object.keys(cbByLg).filter(l=>!LEAGUE_ORDER.includes(l))];
  const cbTotal = Object.values(cbByLg).reduce((n,a)=>n+a.length,0);
  if(cbTotal){
    for(const l of cbLeagues) cbByLg[l].sort((a,b)=> b.t-a.t || a.name.localeCompare(b.name,'ja'));
    const cburl = `${DOMAIN}/club/latest.html`;
    const cbdesc = `プレミアリーグ・ラ・リーガ等の各クラブの最新試合の公式ハイライトを、クラブ別に一覧。久保・三笘ら日本人所属クラブも。公式映像のみ・ネタバレ防止。`.slice(0,120);
    const cbBody = cbLeagues.map(l=>`<div class="sc-day">${esc(l)}</div><ul class="cb-list">${cbByLg[l].map(c=>`<li class="cb-row"><a class="cb-club" href="../club/${c.slug}.html">${esc(c.name)}</a><a class="cb-m" href="../match/${c.ms}.html">最新: ${c.ha==='H'?'vs':'@'} ${esc(c.opp)}<small>（${esc(cbMD(c.date))}）▶</small></a></li>`).join('')}</ul>`).join('');
    const cbItems = [];
    for(const l of cbLeagues) for(const c of cbByLg[l]) cbItems.push(c);
    const cbfaq = [
      { q:`クラブ別の最新ハイライトはどこで見られる？`, a:`このページに、各クラブの直近の試合の公式ハイライトをクラブ別にまとめています。クラブ名から図鑑ページ、試合名からハイライト動画（ネタバレ防止）へ移動できます。` },
    ];
    const cbgraph = [
      {"@type":"CollectionPage","name":"クラブ別の最新ハイライト","url":cburl,"inLanguage":"ja","isPartOf":{"@type":"WebSite","name":"Football Highlights Compass","url":DOMAIN+'/'}},
      crumbLd([{name:'トップ',url:DOMAIN+'/'},{name:'クラブ別の最新ハイライト',url:cburl}]),
      {"@type":"ItemList","itemListElement":cbItems.slice(0,30).map((c,i)=>({"@type":"ListItem","position":i+1,"name":`${c.name} 最新ハイライト`,"item":`${DOMAIN}/match/${c.ms}.html`}))},
      faqLd(cbfaq)
    ];
    const cbhead = HEAD({ title:`クラブ別の最新ハイライト（プレミア・ラ・リーガ他）｜ネタバレ防止 - Football Highlights Compass`, ogtitle:`クラブ別の最新ハイライト`, desc:cbdesc, url:cburl, ogimg:`${DOMAIN}/og.png`, modified:`${TODAY}T12:00:00+09:00`, jsonld:cbgraph });
    const cbcss = `<style>.sc-day{margin:16px 0 6px;font-size:14px;font-weight:800;padding-bottom:4px;border-bottom:2px solid var(--accent)}.cb-list{list-style:none;margin:0 0 6px;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:6px}.cb-row{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;padding:8px 6px;border-bottom:1px solid var(--line)}.cb-club{font-weight:800;font-size:14px;color:var(--ink);text-decoration:none}.cb-club:hover{text-decoration:underline}.cb-m{font-size:12.5px;color:var(--accent);text-decoration:none}.cb-m:hover{text-decoration:underline}.cb-m small{color:var(--muted)}.sc-note{font-size:12px;color:var(--muted);margin:2px 2px 8px}</style>`;
    const cbout = cbhead + TOPBAR + cbcss + `<article class="post">
    ${crumb([{label:'トップ',href:'../'},{label:'クラブ別の最新ハイライト'}])}
    <p class="kicker">🛡️ クラブ別</p>
    <h1 class="headline">クラブ別の最新ハイライト</h1>
    <p class="dek">各クラブの直近の試合の公式ハイライトを、クラブ別にまとめました（直近のみ）。クラブ名から図鑑、試合名からハイライト動画へ。公式映像のみ・ネタバレ防止（スコアは各ページで非表示）です。</p>
    <p style="margin:2px 2px 10px;font-size:13px"><a href="../latest/">▶ 全大会の最新（試合別）</a> ／ <a href="../player/latest.html">🇯🇵 日本人選手の最新</a> ／ <a href="../search.html">🔍 検索</a></p>
    ${AD}
    <p class="sc-note">掲載クラブ ${cbTotal}。クラブ名＝図鑑ページ、試合名＝ハイライト。日付は日本時間。</p>
    ${cbBody}
    ${FAQ_STYLE}${faqBlock(cbfaq)}
    ` + FOOTER();
    writeFileSync('site/club/latest.html', cbout);
    console.log(`クラブ別の最新ハイライト: site/club/latest.html（${cbTotal}クラブ・${cbLeagues.length}リーグ）`);
  }
} catch(e){ console.warn('クラブ別ハイライトページ生成でエラー:', e.message); }

// ===== llms.txt（AI検索/クローラー向けの案内。GEO：ChatGPT/Perplexity等が要点を把握しやすく）=====
{
  const L = [];
  L.push('# Football Highlights Compass');
  L.push('');
  L.push('> 欧州5大リーグ（プレミアリーグ・ラ・リーガ・セリエA・ブンデスリーガ・リーグアン）やFIFAワールドカップ2026の、公式・権利元が公開するサッカーのハイライト動画だけを、スコアを隠した「ネタバレ防止」表示で探せる日本語サイト。各試合の公式ハイライトに加え、最新の順位表・試合日程（日本時間）・次の試合・クラブ図鑑・日本人選手プロフィールを提供します。');
  L.push('');
  L.push('- 掲載するのは公式・権利元がYouTube等で公開している映像のみ（無断アップロードは扱いません）。');
  L.push('- スコアや結果は既定で隠し、利用者の操作で表示（ネタバレ防止）。');
  L.push(`- サイトマップ: ${DOMAIN}/sitemap.xml`);
  if(existsSync('site/feed.xml')) L.push(`- 最新ハイライトのRSS: ${DOMAIN}/feed.xml`);
  L.push('');
  L.push('## 主要ページ');
  if(scheduleUrl) L.push(`- [今週の試合日程（欧州5大リーグ・日本時間）](${scheduleUrl}): 全リーグ横断の直近の試合日程。`);
  if(existsSync('site/latest/index.html')) L.push(`- [最新のサッカーハイライト（新着順）](${DOMAIN}/latest/): 全大会の最新公式ハイライトを新着順で一覧（ネタバレ防止）。`);
  if(existsSync('site/player/latest.html')) L.push(`- [海外組 日本人選手の最新ハイライト](${DOMAIN}/player/latest.html): 久保・三笘・堂安ら日本人選手が出場した最新試合の公式ハイライト（新着順・ネタバレ防止）。`);
  if(existsSync('site/country/latest.html')) L.push(`- [代表・ネーションズリーグの最新ハイライト](${DOMAIN}/country/latest.html): UEFAネーションズリーグや日本代表など各国代表の最新試合の公式ハイライト（新着順・ネタバレ防止）。`);
  if(existsSync('site/club/latest.html')) L.push(`- [クラブ別の最新ハイライト](${DOMAIN}/club/latest.html): 各クラブの直近試合の公式ハイライトをクラブ別に一覧（ネタバレ防止）。`);
  if(existsSync('site/search.html')) L.push(`- [サイト内検索](${DOMAIN}/search.html): クラブ・選手・リーグ・代表を横断検索（ローマ字可）。`);
  if(existsSync('site/en/index.html')) L.push(`- [English version](${DOMAIN}/en/): Official spoiler-free football highlights in English (Champions League, Premier League, La Liga and more).`);
  for(const h of LEAGUE_LIST) L.push(`- [${h.name}](${DOMAIN}/league/${h.slug}.html): ${h.name}の順位表・試合日程・次の試合・公式ハイライト。`);
  L.push('');
  // 今季の最新事実（首位・得点王）をAI検索が引用しやすい形で明示。出典と時点を併記。
  {
    const facts = [];
    for(const h of LEAGUE_LIST){
      const st = RAIL_TABLE[h.code] || []; const sc = TOPSCORERS[h.code] || [];
      if(!st.length && !sc.length) continue;
      const bits = [];
      if(st.length) bits.push(`首位: ${st[0].name}（勝点${st[0].pts}・${st[0].played}試合）`);
      if(sc.length) bits.push(`得点王: ${sc[0].name}（${sc[0].team}・${sc[0].goals}ゴール）`);
      facts.push(`- ${h.name}: ${bits.join(' ／ ')}。`);
    }
    if(facts.length){
      L.push(`## 今シーズンの最新データ（${TODAY}時点）`);
      L.push(...facts);
      L.push('※ 順位は当サイト掲載結果からの集計、得点王の出典は football-data.org。最新の全順位・得点ランキングは各リーグページを参照。');
      L.push('');
    }
  }
  if(guideUrls.length){ L.push('## ガイド'); for(let i=0;i<GUIDES.length && i<guideUrls.length;i++) L.push(`- [${GUIDES[i].h1}](${guideUrls[i]})`); L.push(''); }
  if(typeof enGuideUrls!=='undefined' && enGuideUrls.length){ L.push('## English guides'); for(const g of enGuideUrls) L.push(`- [${g.h1}](${g.u})`); L.push(''); }
  L.push('## サイトについて');
  L.push('- 運営: Football Highlights Compass');
  L.push('- 目的: サッカーのあらゆる情報（ハイライト・結果・順位・日程）を、ネタバレ防止で一か所から探せるようにすること。');
  writeFileSync('site/llms.txt', L.join('\n') + '\n');
}

// ===== 更新日の安定化（FTP差分デプロイの肥大化を防ぐ）=====
// article:published_time / article:modified_time に毎ビルドの TODAY を全ページ埋め込むと、
// 内容が不変でも「日付だけ」でバイトが変化し、差分デプロイが毎回ほぼ全ファイル（2000超）再送になり
// 18分のFTPタイムアウトに当たりやすい。ここでは更新日トークンを除いたページ内容のハッシュを取り、
// 前回（data/page-modified.json）と一致すれば前回の日付を据え置く。実際に内容が変わったページだけ
// TODAY に更新する。これで差分デプロイが「本当に変わったファイルだけ」に収束する。
// 対象は値が TODAY の更新日トークンのみ（試合日程など実データ由来の日付＝TODAY以外は不変なので触れない）。
function stabilizeDates(){
  let prevMap = {};
  try { prevMap = JSON.parse(readFileSync('data/page-modified.json','utf8')); } catch { prevMap = {}; }
  const next = {};
  const reMeta = /(<meta property="article:(?:published|modified)_time" content=")([^"]+)(">)/g;
  const reLd = /("dateModified":")(\d{4}-\d{2}-\d{2})(")/g;
  let bumped = 0, held = 0;
  const walk = (dir) => { for (const f of readdirSync(dir, { withFileTypes:true })) {
    const p = `${dir}/${f.name}`;
    if (f.isDirectory()) { walk(p); continue; }
    if (!f.name.endsWith('.html')) continue;
    const rel = p.replace(/^site\//,'');
    const html = readFileSync(p, 'utf8');
    let hitCount = 0;
    let canon = html.replace(reMeta, (m, a, val, b) => {
      if (val.startsWith(TODAY)) { hitCount++; return `${a}@@D@@${b}`; }
      return m;
    });
    // ガイド記事のJSON-LD（Article.dateModified）も同じ扱いにする。対象外のままだと、ここの日付だけで
    // 毎日ハッシュが変わり、全ガイドが「毎日更新」と誤って表示・再送される。
    canon = canon.replace(reLd, (m, a, val, b) => {
      if (val === TODAY) { hitCount++; return `${a}@@DL@@${b}`; }
      return m;
    });
    if (!hitCount) continue;   // TODAY依存の更新日を持たない（既に安定）ページは対象外
    const h = createHash('md5').update(canon).digest('hex');
    const prev = prevMap[rel];
    const stable = (prev && prev.h === h) ? prev.d : TODAY;
    next[rel] = { h, d: stable };
    if (stable === TODAY) { bumped++; }         // 新規 or 内容変更 → 現状の TODAY のまま
    else { held++; writeFileSync(p, canon.split('@@D@@').join(`${stable}T12:00:00+09:00`).split('@@DL@@').join(stable)); }  // 据え置き
  }};
  walk('site');
  const sorted = {}; for (const k of Object.keys(next).sort()) sorted[k] = next[k];
  writeFileSync('data/page-modified.json', JSON.stringify(sorted));
  console.log(`更新日安定化: 据え置き ${held} / 更新(新規・変更) ${bumped} ページ`);
  return next;
}
// sitemap の lastmod を「そのページの内容が実際に変わった日」に揃える。試合日をそのまま入れると
// 未来の試合で未来日になり、毎ビルドの TODAY を入れると実態とずれて、Google に lastmod を信用されなくなる。
// 実績日が無いページは元の値を使い、未来日だけは誤りなので lastmod ごと省く。
function fixSitemapLastmod(modified){
  const file = 'site/sitemap.xml';
  let fromMap = 0, dropped = 0;
  const out = readFileSync(file, 'utf8').replace(/<loc>([^<]+)<\/loc><lastmod>([^<]+)<\/lastmod>/g, (m, loc, date) => {
    let rel = loc.slice(DOMAIN.length + 1);
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    const d = modified[rel]?.d;
    if (d) { fromMap++; return `<loc>${loc}</loc><lastmod>${d}</lastmod>`; }
    if (date > TODAY) { dropped++; return `<loc>${loc}</loc>`; }
    return m;
  });
  writeFileSync(file, out);
  console.log(`sitemap lastmod: 実更新日 ${fromMap} / 未来日のため省略 ${dropped}`);
}
fixSitemapLastmod(stabilizeDates());

console.log(`試合ページ: ${slugs.length} / 国: ${nc} / クラブ: ${ncl} / sitemap URL: ${slugs.length + new Set(Object.values(ENTITY_PAGES)).size + 1}`);
