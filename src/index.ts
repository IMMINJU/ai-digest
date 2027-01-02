import { fetchHackerNews } from "./sources/hackernews.js";
import { fetchProductHunt } from "./sources/producthunt.js";
import { fetchGeekNews } from "./sources/geeknews.js";
import { RSS_FEEDS, fetchRss } from "./sources/rss.js";
import { summarize } from "./summarizer.js";
import { sendToGoogleChat } from "./notifier.js";

const isDryRun = process.argv.includes("--dry-run");

async function main() {
  console.log("📡 Collecting articles...");

  const results = await Promise.allSettled([
    fetchHackerNews(),
    fetchProductHunt(),
    fetchGeekNews(),
    ...RSS_FEEDS.map(fetchRss),
  ]);

  const extract = <T>(r: PromiseSettledResult<T[]>, name: string, warnIfEmpty = true): T[] => {
    if (r.status === "fulfilled") {
      // 소스가 막혀도 에러 없이 0건으로 끝날 수 있어 로그에 남긴다
      if (warnIfEmpty && r.value.length === 0) console.warn(`⚠️ ${name}: 수집 0건`);
      return r.value;
    }
    console.warn(`⚠️ ${name} failed:`, (r.reason as Error).message);
    return [];
  };

  const [hn, ph, gn] = [
    extract(results[0], "HackerNews"),
    extract(results[1], "ProductHunt"),
    extract(results[2], "GeekNews"),
  ];

  // RSS는 새 글이 없는 날이 흔하므로 0건 경고를 하지 않는다 (막히면 에러가 난다)
  const rss = RSS_FEEDS.map((feed, i) => extract(results[3 + i], feed.name, false));
  const rssCounts = RSS_FEEDS.map((feed, i) => `${feed.name}: ${rss[i].length}`).join(", ");

  const all = [...hn, ...ph, ...gn, ...rss.flat()];
  console.log(`  HN: ${hn.length}, PH: ${ph.length}, GeekNews: ${gn.length}, ${rssCounts} → Total: ${all.length}`);

  if (all.length === 0) {
    console.log("No articles found. Skipping.");
    return;
  }

  console.log("🤖 Summarizing with Claude...");
  const digest = await summarize(all);

  const today = new Date().toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  });

  const message = `🤖 *AI Digest — ${today}*\n\n${digest}`;

  if (isDryRun) {
    console.log("\n--- DRY RUN ---\n");
    console.log(message);
    return;
  }

  const webhookUrl = process.env.GOOGLE_CHAT_WEBHOOK_URL;
  if (!webhookUrl) {
    throw new Error("GOOGLE_CHAT_WEBHOOK_URL is not set");
  }

  console.log("📤 Sending to Google Chat...");
  await sendToGoogleChat(webhookUrl, message);
  console.log("✅ Done!");
}

main().catch((err) => {
  console.error("❌ Error:", err);
  process.exit(1);
});
