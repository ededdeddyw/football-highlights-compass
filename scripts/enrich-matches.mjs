// 試合ページの独自記事（ネタバレなしの前フリ）をClaudeで生成し data/match-previews.json に保存する。
// 目的: 「動画の埋め込み＋1文」だけの薄いページを、独自の読み物を備えた充実ページに引き上げ、
//       AdSenseの「有用性の低いコンテンツ」を解消する。
// 入力: data/matches-index.json（build-site.mjs が毎回書き出す試合一覧）。
// 使い方: ANTHROPIC_API_KEY=... node scripts/enrich-matches.mjs [--limit N] [--ids a,b,c] [--dry-run]
//   - 記事未生成の試合だけを対象に、1回あたり最大 N 件（既定6）を生成する（毎時バッチ運用でコスト平準化）。
//   - スコア・勝敗・得点者など結果は一切書かせない（ネタバレ防止）。生成物にスコア表記があれば不採用。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const limArg = (args.find(a => a.startsWith('--limit=')) || '').split('=')[1];
const idsArg = (args.find(a => a.startsWith('--ids=')) || '').split('=')[1];
const LIMIT = Number.isFinite(+limArg) && +limArg > 0 ? +limArg : 6;
const ONLY_IDS = idsArg ? new Set(idsArg.split(',').map(s => s.trim()).filter(Boolean)) : null;

const IDX_FILE = 'data/matches-index.json';
const OUT_FILE = 'data/match-previews.json';
const RULES_FILE = 'docs/japanese-style-rules.md';
const API_KEY = process.env.ANTHROPIC_API_KEY;
const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5';

if (!API_KEY) { console.log('enrich-matches: ANTHROPIC_API_KEY 未設定のためスキップ。'); process.exit(0); }
if (!existsSync(IDX_FILE)) { console.log('enrich-matches: matches-index.json なし（先に build-site を実行）。終了。'); process.exit(0); }

// web検索は使わないが、応答が長引く場合に備えて undici のタイムアウトを延長（未導入なら既定のまま・無害）。
try {
  const u = await import('undici');
  u.setGlobalDispatcher(new u.Agent({ headersTimeout: 300000, bodyTimeout: 300000, connectTimeout: 30000 }));
} catch (e) { console.warn('enrich-matches: undici未導入のため既定タイムアウトのまま:', e.message); }

const readJson = (p, d) => { try { return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : d; } catch { return d; } };
const INDEX = readJson(IDX_FILE, []);
const PREVIEWS = readJson(OUT_FILE, {});
// 選手の所属の取り違え対策: 登録選手(data/players.json)の所属クラブが対戦カードに無いのに名前が出る項目は捨てる。
const ROSTER = (readJson('data/players.json', {}).players || []).filter(p => p.iso === 'jp' && p.club);
const nrmTeam = s => String(s || '').replace(/ヴァ/g, 'バ').replace(/ヴィ/g, 'ビ').replace(/ヴ/g, 'ブ').replace(/[・＝=\s]/g, '');
const NATIONAL = new Set(['wc', 'nations', 'jpn']);
function misplacedPlayer(text, m) {
  if (NATIONAL.has(m.league) || m.teams.includes('日本')) return '';
  const teams = m.teams.map(nrmTeam);
  const hit = ROSTER.find(p => text.includes(p.name) && !(m.players || []).some(n => n.includes(p.name))
    && !teams.some(t => t.includes(nrmTeam(p.club)) || nrmTeam(p.club).includes(t)));
  return hit ? hit.name : '';
}

// 文字化け・外国語の混入（キリル文字、「プレー style の対比」のような日本語文中の英単語など）がある記事は保存しない。
const looksGarbled = text => /[\ufffd\u0400-\u04ff\u0600-\u06ff\u0e00-\u0e7f\uac00-\ud7af们这为时对战队员进还让说场]|(?<![A-Za-z])[a-z]{4,}(?![A-Za-z])/.test(text);

// 対象: まだ記事が無く、両チームが分かる試合（文脈が書けるもの）。--ids 指定時はそれを優先。
let pending = INDEX.filter(m => m && m.id && Array.isArray(m.teams) && m.teams.length >= 1 && !PREVIEWS[m.id]);
if (ONLY_IDS) pending = INDEX.filter(m => m && ONLY_IDS.has(m.id));
// 生成優先度: 流入・価値の高い大会（ネーションズリーグ・CL・EL）から先に記事化する。
// 記事が付くとその試合ページが再indexされるため、主要大会のnoindex解消を最短化する（AdSense/SEO対策）。
if (!ONLY_IDS) {
  const PRIORITY = ['nations', 'cl', 'el'];
  const prio = m => { const i = PRIORITY.indexOf(m.league); return i < 0 ? PRIORITY.length : i; };
  pending.sort((a, b) => prio(a) - prio(b));   // stable sort: 同優先度は元の順序を保つ
}
pending = pending.slice(0, LIMIT);

if (!pending.length) { console.log('enrich-matches: 生成対象なし。終了。'); process.exit(0); }

// 日本語表現ルールを読み込み、プロンプトに要点を反映（AI感を薄め、自然で読みやすい日本語にする）。
const RULES = existsSync(RULES_FILE) ? readFileSync(RULES_FILE, 'utf8') : '';

const styleDirective = `【日本語表現の厳守ルール】（このサイトの全記事に適用）
- 文末は「です・ます調」で最初から最後まで統一する（体言止め・である調を混在させない）。
- 主語と目的語を省略しない。「誰が」「何を」が分かる文を書く。抽象語で逃げない。
- 人が普段使わない造語的・不自然な表現を避け、読んで頭にすっと入る言い回しにする。
- 「必ず」「100%」「確実に」など、根拠を超えて言い切る表現を使わない。試合の勝敗を予想・断定しない。
- 事実（所属・大会・実績）と、評価・解釈の言葉を混同しない。確証のないことは書かない。
- 遠回しな述語（〜できる状態にする 等）を避け、端的な動詞で言い切る。同じ述語の連発を避ける。
- 前提や文脈を補い、初めて読む人でも一読で内容が分かるように書く。`;

function buildPrompt(m) {
  const teams = m.teams.join(' 対 ');
  const comp = m.leagueName || (m.league === 'wc' ? 'FIFAワールドカップ2026' : '');
  const jp = (m.players && m.players.length) ? `この試合に関係する日本人選手: ${m.players.join('・')}。` : '';
  const metaLine = m.meta ? `節・ラウンド情報: ${m.meta}。` : '';
  return `あなたは日本語のサッカーメディアの編集者です。次の試合について、読者がざっと読んで見どころをつかめる「注目ポイント集」を作ってください。長い文章の羅列ではなく、見出し付きで手短にまとめます。ありふれた定型文ではなく、この試合ならではの具体（大会・節/ラウンドの文脈、登場する日本人選手、両者のスタイル）に根ざした、読んで得るものがある内容にしてください。

対戦: ${teams}
大会: ${comp}
${metaLine}${jp}

出力は次のJSONだけを \`\`\`json コードブロックで返してください（前置き・説明・マークダウンの見出しは付けない）:
\`\`\`json
{
  "lead": "2〜3文の導入。必ず大会名と（分かる場合は）節・ラウンドを具体的に書き、この一戦が大会の中でどんな位置づけかを示す。ありふれた枕詞で埋めない。",
  "points": [
    {"icon": "アイコンキー（下の一覧から1つ）", "title": "見どころの短い見出し（12〜18字程度）", "body": "説明（1〜2文・55〜95字程度。具体的な観点を一つ、きちんと言い切る。ただし下の禁止事項は厳守）"}
  ]
}
\`\`\`

icon は次のキーから、そのポイントの内容に最も合うものを1つ選んでください（内容と合わない場合は使わない）:
- speed=スピード/快足, pace=運動量/球際の速さ, goal=得点力/決定力, playmaker=司令塔/組み立て,
  keeper=GK/守護神, shield=守備/堅守, duel=因縁/対立/激突, star=注目のスター選手,
  tactics=戦術/かみ合わせ, history=歴史/伝統/実績, nation=国や地域の対比, bond=選手同士の関係/師弟,
  transfer=移籍/所属クラブの話題, stakes=大一番/懸かっているもの, ticket=勝ち上がり/進出争い,
  venue=会場/開催地, rising=成長株/上り調子, set_piece=セットプレー, header=空中戦/高さ, key=試合の鍵

要件:
- points は **2〜5個**。見どころの多い注目カードなら5個まで。無理に数を増やさず、確かに書ける見どころだけを挙げる。
- **具体性の担保（重要）**: 少なくとも1つのポイントは、入力で与えた確実な情報（この大会・節/ラウンドでのこの試合の位置づけ、懸かっているもの）に根ざして書く。**日本人選手が入力にある場合は、必ずそのうち1人以上を取り上げ**、広く知られた役割・持ち味を具体的に紹介する（所属や国籍の捏造はしない）。会場が分かる場合は会場に触れてよい。
- 拾ってよい観点の例（当てはまり、かつ確かな情報がある場合のみ・全部入れる必要はない）:
  - この大会・ラウンドでのこの試合の位置づけや懸かっているもの（グループ第2/3節なら決勝トーナメント進出争い、決勝トーナメントなら敗れれば終わりの一発勝負。勝敗の両シナリオを一般論として示す）
  - 注目選手とその役割・持ち味
  - 両国／両クラブの対戦の歴史や因縁、スタイルの対比
  - 選手の所属クラブや移籍の背景、選手同士の関係・因縁
  - 戦術やプレースタイルの見どころ
- **この試合そのものの結果には触れない**（スコア・勝敗・得点者・PKの行方を書かない）。過去の対戦や移籍などの話題は書いてよい。
- **文章は必ず「これから行われる試合を紹介する」未来・中立の筆致で書く。**「〜となりました」「〜でした」のような、その試合が終わったかのような過去形の実況は書かない。**この試合が延長戦・PK戦にもつれたか（もつれるか）には一切触れない**（延長やPK戦という語自体を、この試合の結末として書かない）。
- **スコアの数字表記（例: 2-1、2対1、3−0）は、過去の試合であっても一切書かない。**「◯対◯」のような数字の勝敗も書かない。対戦成績は「好勝負が続いてきた」「点の取り合いになりやすい」のように質的に述べる。
- **「下した」「制した」「勝利した」「敗れた」「破った」など勝敗を断定する動詞も、過去の試合を含めて使わない。**「互いに譲らない」「見応えのある一戦が多い」のように、勝敗を断定しない書き方にする。
- **事実の捏造を絶対にしない**。過去の対戦成績・対戦回数・どちらが勝ったか・優勝回数・移籍先・在籍年・具体的な数字や日付は、確実に知っている場合だけ書く。少しでも不確かなら断定せず「過去にも対戦がある両国です」のように一般化し、勝者や回数を作らない。憶測で数字や勝敗を書かない。
- **具体的な年号・在籍年・優勝回数・対戦成績・「通算◯」「◯回目」などの数字は書かない**（確実でも不要。曖昧なら尚更）。「直近の試合で決勝点をアシストした」のような特定試合の個別プレーの断定も、確認できないため書かない。選手は「広く知られた持ち味・役割」の範囲で紹介する。
- **入力に「この試合に関係する日本人選手」が無い場合は、日本人選手の名前を一切出さない。**選手の所属クラブは移籍で変わるため、記憶を頼りに「◯◯所属の△△」と書かない。
- 迷ったら、確実に言える一般的な特徴（プレースタイル、大会での大まかな立ち位置、広く知られた選手）に寄せる。
- 落ち着いた紹介の筆致にし、誇張しない。
- **同じ言い回しの使い回しを避ける。**「スタイルの対比」「見応えのある一戦」「中位争い」等のありふれた決まり文句だけで埋めない。その試合ならではの具体（注目選手、会場、順位の文脈、所属クラブの話題など確かに言えること）を優先し、書ける見どころが少なければ無理に増やさず2〜3個でよい。
- **次の定型句はできるだけ使わない（使うとしても1回まで）**: 「見応えのある一戦」「好勝負」「目が離せない」「堅守速攻」「組織的な守備」「伝統的な守備」「接戦が続いてきた」。これらは複数のポイントで重ねて使わず、より具体的な表現に置き換える。
- タイトルと本文で内容が重複しないようにし、4つのポイントが互いに似た話にならないよう観点を分ける（例: 大会の位置づけ／注目選手／スタイル／因縁 のように角度を変える）。

${styleDirective}`;
}

// 応答からJSON（{lead, points[]}）を取り出す。```json ブロック優先、無ければ最初の { … } を試す。
function parsePreview(text) {
  if (!text) return null;
  const m = text.match(/```json\s*([\s\S]*?)```/) || text.match(/```\s*([\s\S]*?)```/) || text.match(/(\{[\s\S]*\})/);
  let raw = m ? m[1] : text;
  raw = raw.trim().replace(/,\s*([}\]])/g, '$1');   // 末尾カンマを除去（JSON.parse失敗の定番要因）
  let obj; try { obj = JSON.parse(raw); } catch { return null; }
  if (!obj || !Array.isArray(obj.points)) return null;
  const points = obj.points
    .filter(p => p && typeof p.title === 'string' && typeof p.body === 'string' && p.title.trim() && p.body.trim())
    .map(p => ({ icon: (typeof p.icon === 'string' ? p.icon.trim() : ''), title: p.title.trim(), body: p.body.trim() }))
    .slice(0, 5);
  if (points.length < 2) return null;
  const lead = typeof obj.lead === 'string' ? obj.lead.trim() : '';
  return { lead, points };
}

async function callClaude(prompt) {
  const messages = [{ role: 'user', content: prompt }];
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 2000, messages })
    });
    if (!res.ok) { console.warn('enrich-matches: API', res.status, (await res.text()).slice(0, 200)); return null; }
    const data = await res.json();
    return (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
  } catch (e) { console.warn('enrich-matches: 通信エラー（今回はスキップ）:', e.message); return null; }
}

// ネタバレ混入ガード: スコア表記（例 2-1）や、勝敗を「断定」する語があれば不採用にする（安全側）。
// 「敗れれば」「勝てば」等の条件節（前フリで許容）は誤検知しないよう、確定形の結果表現だけを対象にする。
function looksSpoilery(text) {
  if (/\d+\s*[-–—]\s*\d+/.test(text)) return true;                 // スコア
  // 確定形の勝敗表現のみ（条件節・仮定は含めない）
  if (/(敗れた|敗れまし|勝利し|勝利を収め|敗北し|完封し|逆転勝ち|下した|下しまし|破った|破りまし|制した|制しまし|白星|黒星|快勝|辛勝|完勝|大勝)/.test(text)) return true;
  // その試合の結末ナレーション（延長・PK戦にもつれた等）＝結果バレ。前フリは未来形で書くべきなので過去完了の実況もNG。
  if (/(PK戦|延長)(に|へ)?(もつれ込|突入し|なりました|の末|で決着)|決着がつか(ず|なかった)|接戦となりました|激闘となり|死闘となり|ドラマ(が待って|の幕切れ)|土壇場で(決|沈|突き放)/.test(text)) return true;
  // 捏造リスクの高い具体数値・断定（生成AIが作りがち）。確実に言えない数字は書かせない。
  if (/[12][0-9]{3}年|通算|[0-9０-９]+回目|[0-9０-９]+度目|[0-9０-９]+連勝|[0-9０-９]+連敗|優勝[0-9０-９]+回|[0-9０-９]+度の優勝|対戦成績|[0-9０-９]+ゴール|[0-9０-９]+得点|得点王/.test(text)) return true;
  return false;
}

const added = [];
for (const m of pending) {
  const prompt = buildPrompt(m);
  // JSON解析に失敗しても最大2回まで試す（応答揺れ・稀な整形崩れの救済）。
  let pv = null;
  for (let attempt = 0; attempt < 2 && !pv; attempt++) {
    const raw = await callClaude(prompt);
    await new Promise(r => setTimeout(r, 600));   // レート制限回避の間隔
    if (raw) pv = parsePreview(raw);
  }
  if (!pv) { console.log(`  ✗ スキップ（JSON不正/ポイント不足） ${m.id} ${m.teams.join(' vs ')}`); continue; }
  pv.points = pv.points.filter(p => {
    const who = misplacedPlayer(p.title + ' ' + p.body, m);
    if (who) console.log(`  - 項目を除外（所属不一致: ${who}） ${m.id}`);
    return !who;
  });
  if (pv.points.length < 2 || misplacedPlayer(pv.lead, m)) { console.log(`  ✗ スキップ（選手の所属不一致） ${m.id} ${m.teams.join(' vs ')}`); continue; }
  const combined = [pv.lead, ...pv.points.map(p => p.title + ' ' + p.body)].join(' ');
  if (looksGarbled(combined)) { console.log(`  ✗ スキップ（文字化け・外国語混入） ${m.id} ${m.teams.join(' vs ')}`); continue; }
  if (looksSpoilery(combined)) { console.log(`  ✗ スキップ（ネタバレ疑い） ${m.id} ${m.teams.join(' vs ')}`); continue; }
  PREVIEWS[m.id] = { lead: pv.lead, points: pv.points, teams: m.teams, ts: process.env.RUN_DATE || '' };
  added.push(`${m.id}  ${m.teams.join(' vs ')}（ポイント${pv.points.length}個）`);
  // 途中経過を随時保存（ジョブがタイムアウトで打ち切られても生成済み分は失わない）。
  if (!DRY && added.length % 5 === 0) writeFileSync(OUT_FILE, JSON.stringify(PREVIEWS, null, 2) + '\n');
}

console.log(`enrich-matches: 対象 ${pending.length}件 / 生成 ${added.length}件`);
added.forEach(a => console.log('  ✓ ' + a));
if (DRY) { console.log('enrich-matches: --dry-run のため書き込みなし。'); process.exit(0); }
if (added.length) writeFileSync(OUT_FILE, JSON.stringify(PREVIEWS, null, 2) + '\n');
