// 動画の実際の公開日（YouTube の publishedAt）を取得し data/video-dates.json に保存する。
// 試合日を持たない動画ファースト大会やトップページ由来の試合ページで、VideoObject.uploadDate に使う。
// これが無いとビルド日を入れるしかなく、毎日「今日公開」という誤った日付を検索エンジンに伝えてしまう。
// 使い方: YOUTUBE_API_KEY=... node scripts/fetch-video-dates.mjs（取得済みのIDは再取得しない。50件で1ユニット）
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const OUT = 'data/video-dates.json';

export function targetIds() {
  const ids = new Set();
  for (const f of readdirSync('data')) {
    if (!/^league-[a-z0-9]+-\d{4}\.json$/.test(f)) continue;
    const { matches = [] } = JSON.parse(readFileSync(`data/${f}`, 'utf8'));
    for (const m of matches) if (m.videoId && !m.dateUTC) ids.add(m.videoId);
  }
  // W杯・クラブの試合ページは「match/<動画ID>.html」なので、デプロイ済み一覧からIDを得る
  if (existsSync('data/deploy-manifest.json')) {
    for (const [, id] of readFileSync('data/deploy-manifest.json', 'utf8').matchAll(/"match\/([\w-]{11})\.html"/g)) ids.add(id);
  }
  return [...ids];
}

export async function fetchDates(ids, key, get = fetch) {
  const found = {};
  for (let i = 0; i < ids.length; i += 50) {
    const r = await get(`https://www.googleapis.com/youtube/v3/videos?part=snippet&maxResults=50&id=${ids.slice(i, i + 50).join(',')}&key=${key}`);
    if (!r.ok) { console.error(`  ⚠ videos.list HTTP ${r.status}（取得できた分だけ保存）`); break; }
    for (const it of (await r.json()).items || []) if (it.snippet?.publishedAt) found[it.id] = it.snippet.publishedAt;
  }
  return found;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) { console.warn('YOUTUBE_API_KEY が未設定のため公開日の取得をスキップ'); process.exit(0); }
  const dates = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
  const need = targetIds().filter(id => !dates[id]);
  const got = await fetchDates(need, key);
  Object.assign(dates, got);
  const sorted = Object.fromEntries(Object.keys(dates).sort().map(k => [k, dates[k]]));
  writeFileSync(OUT, JSON.stringify(sorted, null, 1) + '\n');
  console.log(`動画公開日: 対象 ${need.length} / 取得 ${Object.keys(got).length} / 累計 ${Object.keys(sorted).length}`);
}
