"use client";

// Culture Engine — posting approved graphics to the desk's social accounts,
// above the graphics in Approved (lib/posting.js).
//
// A graphic can go out once it has a public address: its story's article was
// published to the journal with the graphic approved. Each one posts once per
// network, and only from a click here, after a confirmation that names the
// account. Nothing in this panel runs by itself.

import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Send } from "lucide-react";
import { api, q } from "./api.js";

const thumb = (asset) => `/api/assets/${encodeURIComponent(asset.id)}/render?${q({ slide: 1, width: 160, v: asset.updatedAt })}`;

function PostState({ network, post, hosted, busy, canPost, onPost }) {
  if (post?.status === "posted") {
    return post.permalink ? (
      <a className="core-status is-success culture-posting__link" href={post.permalink} target="_blank" rel="noreferrer">
        {network.name} <ExternalLink size={11} aria-hidden />
      </a>
    ) : (
      <span className="core-status is-success">{network.name}</span>
    );
  }
  if (!network.ready) return null;
  if (!hosted) return null;
  if (post?.status === "posting") {
    return (
      <button type="button" className="core-button is-ghost" disabled={busy || !canPost} onClick={() => onPost(true)} title={`An earlier post did not finish, so it may or may not be public. Look at ${post.account || "the account"} first.`}>
        {network.name}: check, then post again
      </button>
    );
  }
  return (
    <button type="button" className="core-button is-ghost" disabled={busy || !canPost} onClick={() => onPost(false)} title={post?.status === "failed" ? post.error : `Post to ${network.name} as ${network.account}`}>
      <Send size={14} aria-hidden /> {post?.status === "failed" ? `Retry ${network.name}` : network.name}
    </button>
  );
}

export function Posting({ tenantId, caps, setNotice }) {
  const [data, setData] = useState(null);
  const [assets, setAssets] = useState([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [posting, approved, exported] = await Promise.all([
        api(`/api/posts?${q({ tenantId })}`),
        api(`/api/assets?${q({ tenantId, status: "approved" })}`),
        api(`/api/assets?${q({ tenantId, status: "exported" })}`)
      ]);
      setData(posting);
      setAssets([...approved.assets, ...exported.assets]);
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    }
  }, [tenantId, setNotice]);

  useEffect(() => {
    load();
  }, [load]);

  if (!data) return null;
  const ready = data.networks.filter((n) => n.ready);
  const postOf = (assetId, network) => data.posts.find((p) => p.assetId === assetId && p.network === network);
  const listed = assets.filter((a) => data.hosted[a.id] || data.posts.some((p) => p.assetId === a.id));
  const waiting = assets.length - listed.length;
  // What "Post all" would send: hosted, never tried on that network.
  const open = (network) => listed.filter((a) => data.hosted[a.id] && !postOf(a.id, network.key));

  async function send(assetIds, network, retry) {
    const n = assetIds.length;
    const what = n === 1 ? "this graphic" : `${n} graphics`;
    if (!window.confirm(`Post ${what} to ${network.name} as ${network.account} now?\n\n${n === 1 ? "It goes" : "They go"} public at once and cannot be taken back from here.`)) return;
    setBusy(true);
    try {
      const out = await api(`/api/posts?${q({ tenantId })}`, { method: "POST", body: JSON.stringify({ assetIds, networks: [network.key], retry }) });
      const failed = out.results.filter((r) => !r.ok);
      if (!failed.length) setNotice({ tone: "success", text: `Posted ${out.posted} to ${network.name}.` });
      else setNotice({ tone: out.posted ? "warning" : "error", text: `${out.posted ? `Posted ${out.posted} to ${network.name}; ${failed.length} did not go. ` : ""}${failed[0].error}` });
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy(false);
      await load();
    }
  }

  return (
    <section className="core-card culture-articles culture-posting" aria-label="Post to social">
      <div className="core-card__header">
        <div>
          <h2>Post</h2>
          <p>
            {ready.length
              ? "Send an approved graphic to this desk's accounts. Each goes out once per account, from its address on the journal, and only when you click."
              : "No social account is connected for this desk, so nothing can be posted from here. The README's Posting section says how to connect one."}
          </p>
        </div>
        <div className="core-actions">
          {data.networks.map((n) => (
            <span key={n.key} className={`core-status ${n.ready ? "is-success" : ""}`} title={n.ready ? `Posts as ${n.account}` : n.reason}>
              {n.name}: {n.ready ? n.account : "not connected"}
            </span>
          ))}
        </div>
      </div>
      {ready.length && listed.length ? (
        <ul className="culture-articles__list">
          {listed.map((asset) => (
            <li key={asset.id}>
              <div className="culture-articles__row">
                <img className="culture-posting__thumb" src={thumb(asset)} alt="" loading="lazy" />
                <div className="culture-articles__text">
                  <strong>{asset.title || asset.hook}</strong>
                  <p className="culture-dim">
                    {[asset.assetType.replace(/_/g, " "), data.hosted[asset.id] > 1 ? `${data.hosted[asset.id]} slides` : "", asset.itemTitle].filter(Boolean).join(" · ")}
                  </p>
                  {data.networks.map((n) => {
                    const post = postOf(asset.id, n.key);
                    return post?.status === "failed" ? <p key={n.key} className="culture-posting__error">{n.name}: {post.error}</p> : null;
                  })}
                </div>
                <div className="core-actions">
                  {data.networks.map((n) => (
                    <PostState key={n.key} network={n} post={postOf(asset.id, n.key)} hosted={Boolean(data.hosted[asset.id])} busy={busy} canPost={caps.approve} onPost={(retry) => send([asset.id], n, retry)} />
                  ))}
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {ready.length ? (
        <div className="culture-posting__foot">
          <p className="culture-dim">
            {listed.length ? "" : "No approved graphic is on the journal yet. "}
            {waiting > 0 ? `${waiting} approved graphic${waiting === 1 ? " has" : "s have"} no public address: publish the story's article with the graphic approved, and it appears here once exported.` : ""}
            {!caps.approve ? " Posting is an owner or admin decision." : ""}
          </p>
          {caps.approve ? (
            <div className="core-actions">
              {ready.map((n) => {
                const ids = open(n).map((a) => a.id).slice(0, 25);
                return ids.length > 1 ? (
                  <button key={n.key} type="button" className="core-button" disabled={busy} onClick={() => send(ids, n, false)}>
                    <Send size={15} aria-hidden /> {busy ? "Posting…" : `Post all ${ids.length} to ${n.name}`}
                  </button>
                ) : null;
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
