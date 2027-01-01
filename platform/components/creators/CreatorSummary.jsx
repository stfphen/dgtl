import { BadgeCheck, ExternalLink } from "lucide-react";
import { statusTone } from "../../lib/core/statusTone";
import { getProviderName } from "../../lib/connections/providers/names";
import { compact } from "../../lib/connections/summary";

// The creative summary of one connected account: who they are, their numbers,
// how they post and what performs. Shown to staff (Core) and to the creator
// themself (/creator), so both see the same thing. Styles: app/creator-summary.css.
//
// Every figure is the network's number or plain arithmetic on it, and the
// footnote says how many posts the averages come from. A missing number is a
// dash, never an estimate.

// A connection's state in plain words. "expired" is the creator's to fix; "error" is the network's.
const STATUS_WORDS = { active: "Connected", expired: "Sign in again", error: "Could not read", revoked: "Disconnected" };
const TONES = { active: "success", expired: "warning", error: "error", revoked: "neutral" };

const seconds = (ms) => (typeof ms === "number" ? `${Math.round(ms / 1000)}s` : "—");
const date = (value) => (value ? new Intl.DateTimeFormat("en-CA", { dateStyle: "medium" }).format(new Date(value)) : "—");

function Trend({ points }) {
  const values = points.map((point) => point.metrics?.followers).filter((value) => typeof value === "number");
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const span = Math.max(1, Math.max(...values) - min);
  const path = values.map((value, index) => `${index ? "L" : "M"}${((index / (values.length - 1)) * 100).toFixed(2)},${(28 - ((value - min) / span) * 24).toFixed(2)}`).join(" ");
  return (
    <svg className="cs-trend" viewBox="0 0 100 32" preserveAspectRatio="none" role="img" aria-label={`Followers from ${points[0].day} to ${points[points.length - 1].day}`}>
      <path d={path} />
    </svg>
  );
}

export default function CreatorSummary({ connection, summary, trend = [] }) {
  const profile = connection.profile || {};
  const tiles = [
    { label: "Followers", value: compact(summary.followers) },
    { label: "Average views", value: compact(summary.averageViews) },
    { label: "Engagement", value: summary.engagementRate === null ? "—" : `${summary.engagementRate}%` },
    { label: "Posts a week", value: summary.postsPerWeek ?? "—" },
    { label: "Total likes", value: compact(summary.totalLikes) },
    { label: "Posts", value: compact(summary.totalPosts) }
  ];
  const change = summary.followerChange;

  return (
    <div className="cs">
      <header className="cs-head">
        <div>
          <p className="cs-network">{getProviderName(connection.provider)}</p>
          <h2>
            {connection.displayName || connection.username || "Connected account"}
            {profile.verified ? <BadgeCheck className="cs-verified" size={18} aria-label="Verified" /> : null}
          </h2>
          {connection.username ? (
            profile.profileUrl
              ? <a className="cs-handle" href={profile.profileUrl} target="_blank" rel="noreferrer noopener">@{connection.username} <ExternalLink size={12} aria-hidden /></a>
              : <span className="cs-handle">@{connection.username}</span>
          ) : null}
        </div>
        <span className={`cs-status is-${TONES[connection.status] || statusTone(connection.status)}`}>{STATUS_WORDS[connection.status] || connection.status}</span>
      </header>

      {profile.bio ? <p className="cs-bio">{profile.bio}</p> : null}
      {connection.lastError ? <p className="cs-error" role="alert">{connection.lastError}</p> : null}

      <dl className="cs-tiles">
        {tiles.map((tile) => (
          <div key={tile.label}><dd>{tile.value}</dd><dt>{tile.label}</dt></div>
        ))}
      </dl>

      <dl className="cs-facts">
        <div><dt>Median views</dt><dd>{compact(summary.medianViews)}</dd></div>
        <div><dt>Average length</dt><dd>{seconds(summary.averageLengthMs)}</dd></div>
        <div><dt>Last posted</dt><dd>{date(summary.lastPostedAt)}</dd></div>
        <div><dt>Following</dt><dd>{compact(summary.following)}</dd></div>
        {change ? <div><dt>Followers since {change.from}</dt><dd>{change.change >= 0 ? "+" : ""}{compact(change.change)}</dd></div> : null}
      </dl>
      <Trend points={trend} />

      {summary.topPosts.length ? (
        <div className="cs-posts">
          <h3>Top posts by views</h3>
          <ol>
            {summary.topPosts.map((post) => (
              <li key={post.id}>
                <span className="cs-posts__caption">
                  {post.permalink
                    ? <a href={post.permalink} target="_blank" rel="noreferrer noopener">{post.caption || "Untitled post"}</a>
                    : (post.caption || "Untitled post")}
                  <small>{date(post.postedAt)}</small>
                </span>
                <span className="cs-posts__num">{compact(post.metrics.views)}<small>views</small></span>
                <span className="cs-posts__num">{compact(post.metrics.interactions)}<small>interactions</small></span>
              </li>
            ))}
          </ol>
        </div>
      ) : <p className="cs-empty">No posts read yet.</p>}

      <p className="cs-foot">
        Averages come from the {summary.sample.withViews} most recent posts with view counts.
        {connection.lastSyncedAt ? ` Read ${date(connection.lastSyncedAt)}.` : " Not read yet."}
      </p>
    </div>
  );
}
