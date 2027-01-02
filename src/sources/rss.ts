import type { Article } from "./hackernews.js";

interface Feed {
  name: string;
  url: string;
  limit: number;
  /** 지정하면 이 카테고리가 붙은 글만 가져온다 */
  category?: string;
}

export const RSS_FEEDS: Feed[] = [
  { name: "AI타임스", url: "https://www.aitimes.com/rss/allArticle.xml", limit: 8 },
  { name: "OpenAI", url: "https://openai.com/news/rss.xml", limit: 5 },
  {
    name: "Simon Willison",
    url: "https://simonwillison.net/atom/everything/",
    limit: 5,
    category: "ai",
  },
];

const HOUR = 60 * 60 * 1000;

function decode(text: string): string {
  return text
    .replace(/<!\[CDATA\[(.*?)\]\]>/gs, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

function parseDate(raw: string): number {
  // AI타임스는 시간대 없이 한국 시간으로 적는다 (예: 2027-01-02 15:22:53)
  if (/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(raw)) {
    return Date.parse(`${raw.replace(" ", "T")}+09:00`);
  }
  const time = Date.parse(raw);
  // OpenAI는 날짜만 있는 글을 0시(UTC)로 적는다. 실제 게시는 그날 중이므로
  // 하루가 끝난 시점으로 봐야 다음 실행에서 빠지지 않는다.
  return time % (24 * HOUR) === 0 ? time + 24 * HOUR : time;
}

/** 지난 실행 이후 시각. 평일에만 실행하므로 월요일(KST)은 주말까지 포함한다. */
function lastRun(now: number): number {
  const isMonday = new Date(now + 9 * HOUR).getUTCDay() === 1;
  return now - (isMonday ? 72 : 24) * HOUR;
}

export function parseFeed(xml: string, feed: Feed, now: number): Article[] {
  const entries = xml.match(/<(item|entry)[\s>].*?<\/\1>/gs) ?? [];
  // 새 글이 없는 것과 피드가 막힌 것을 구분한다
  if (entries.length === 0) throw new Error("피드에 글이 없음");

  const since = lastRun(now);
  return entries
    .flatMap((entry) => {
      const title = decode(entry.match(/<title[^>]*>(.*?)<\/title>/s)?.[1] ?? "");
      const url = decode(
        entry.match(/<link>(.*?)<\/link>/s)?.[1] ??
          entry.match(/<link[^>]*href="([^"]*)"/)?.[1] ??
          "",
      );
      const time = parseDate(
        decode(entry.match(/<(?:pubDate|published)>(.*?)</s)?.[1] ?? ""),
      );
      if (!title || !url || !(time > since && time <= now)) return [];
      if (feed.category && !entry.includes(`<category term="${feed.category}"`)) return [];
      return [{ time, article: { title, url, score: 0, source: feed.name } }];
    })
    .sort((a, b) => b.time - a.time)
    .slice(0, feed.limit)
    .map((e) => e.article);
}

export async function fetchRss(feed: Feed): Promise<Article[]> {
  const res = await fetch(feed.url, {
    headers: { "User-Agent": "ai-digest-bot/1.0" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseFeed(await res.text(), feed, Date.now());
}
