// Connected accounts — the creative summary.
//
// Pure arithmetic over what a sync stored: one account's newest numbers, its
// recent posts and its daily snapshots. Every figure is either the network's
// own number or worked out here from those numbers, and each derived figure
// says how many posts it is based on. Nothing is estimated: a number the
// network did not share is null, never a guess.

const DAY_MS = 86_400_000;
const sum = (values) => values.reduce((total, value) => total + value, 0);
const known = (value) => typeof value === "number" && Number.isFinite(value);

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

const interactionsOf = (metrics) => (known(metrics?.interactions) ? metrics.interactions : null);

/**
 * summarize({ connection, media, trend, now })
 *   connection  a store connection with `metrics` (newest account numbers)
 *   media       store.listMedia() rows
 *   trend       store.accountTrend() rows, oldest first
 */
export function summarize({ connection, media = [], trend = [], now = new Date() }) {
  const account = connection?.metrics || {};
  const withViews = media.filter((item) => known(item.metrics?.views));
  const views = withViews.map((item) => item.metrics.views);
  const engaged = withViews.filter((item) => interactionsOf(item.metrics) !== null && item.metrics.views > 0);
  const dated = media.filter((item) => item.postedAt).map((item) => new Date(item.postedAt).getTime()).sort((a, b) => a - b);

  // Posts a week, over the span the stored posts cover (at least one week).
  let postsPerWeek = null;
  if (dated.length >= 2) {
    const weeks = Math.max(1, (now.getTime() - dated[0]) / (7 * DAY_MS));
    postsPerWeek = Math.round((dated.length / weeks) * 10) / 10;
  }

  const kinds = {};
  for (const item of media) kinds[item.kind] = (kinds[item.kind] || 0) + 1;
  const topKind = Object.entries(kinds).sort((a, b) => b[1] - a[1])[0]?.[0] || null;

  const watch = media.map((item) => item.metrics?.avgWatchMs).filter(known);
  const lengths = media.map((item) => item.metrics?.durationMs).filter(known);

  const first = trend.find((row) => known(row.metrics?.followers));
  const last = [...trend].reverse().find((row) => known(row.metrics?.followers));
  const followerChange = first && last && first.day !== last.day
    ? { from: first.day, to: last.day, change: last.metrics.followers - first.metrics.followers }
    : null;

  return {
    followers: known(account.followers) ? account.followers : null,
    following: known(account.following) ? account.following : null,
    totalLikes: known(account.likes) ? account.likes : null,
    totalPosts: known(account.posts) ? account.posts : null,
    audience: account.audience || null,
    sample: { posts: media.length, withViews: withViews.length },
    averageViews: views.length ? Math.round(sum(views) / views.length) : null,
    medianViews: median(views),
    // Interactions per hundred views, across the posts that have both numbers.
    engagementRate: engaged.length ? Math.round((sum(engaged.map((item) => interactionsOf(item.metrics))) / sum(engaged.map((item) => item.metrics.views))) * 1000) / 10 : null,
    postsPerWeek,
    lastPostedAt: dated.length ? new Date(dated[dated.length - 1]).toISOString() : null,
    topKind,
    averageWatchMs: watch.length ? Math.round(sum(watch) / watch.length) : null,
    averageLengthMs: lengths.length ? Math.round(sum(lengths) / lengths.length) : null,
    followerChange,
    topPosts: [...withViews].sort((a, b) => b.metrics.views - a.metrics.views).slice(0, 5)
  };
}

/** 12400 -> "12.4K". For a page; the stored number is never rounded. */
export function compact(value) {
  if (!known(value)) return "—";
  return new Intl.NumberFormat("en-CA", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}
