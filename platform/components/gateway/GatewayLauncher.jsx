"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Copy, Search, SquareArrowOutUpRight, Star } from "lucide-react";
import {
  GATEWAY_CATEGORIES,
  GATEWAY_DESTINATIONS,
  GATEWAY_QUICK_PROMPTS,
  isExternal,
  searchDestinations,
} from "../../lib/gateway/destinations";
import { iconFor } from "./icons";

// The launcher. Everything here is presentation over lib/gateway/destinations —
// no destination URL is written in this file, so adding an app never means
// editing JSX.
//
// Two persisted lists, both localStorage-only. There is no server state behind
// favourites or recents on purpose: this is a bookmark bar, not a feature, and
// it must not become another table to migrate.

const FAVOURITES_KEY = "dgtl-gateway-favourites";
const RECENTS_KEY = "dgtl-gateway-recents";
const RECENTS_LIMIT = 6;
const COMPACT_QUERY = "(max-width: 820px)";

const STATUS_LABEL = {
  live: "Live",
  internal: "Internal",
  staging: "Staging",
  planned: "Planned",
  offline: "Offline",
  unknown: "Unverified",
};

// Status -> the functional palette tone. Gold is NOT a status colour anywhere
// in this app (see lib/core/statusTone.js and the core.css note), so "live"
// reads green and an unverified destination reads as neutral, not as a warning.
const STATUS_TONE = {
  live: "success",
  internal: "info",
  staging: "warning",
  planned: "neutral",
  offline: "error",
  unknown: "neutral",
};

function readList(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(raw) ? raw.filter((value) => typeof value === "string") : [];
  } catch {
    return [];
  }
}

function writeList(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode, quota, disabled storage — favourites are not worth an error */
  }
}

/**
 * Runtime health may only make an unverified destination MORE specific. It can
 * never turn a reviewed `live` into `offline` — we cannot distinguish a dead
 * host from blocked egress, and a launcher that cries downtime gets ignored.
 */
function effectiveStatus(destination, health) {
  const probed = destination.healthCheck ? health[destination.healthCheck] : null;
  if (!probed || probed === "unknown") return destination.status;
  return probed;
}

// Reuses .core-status from core.css rather than growing a parallel pill — the
// OS already has one status vocabulary and it should stay one.
function StatusChip({ status }) {
  return (
    <span className={`core-status is-${STATUS_TONE[status] || "neutral"}`}>{STATUS_LABEL[status] || status}</span>
  );
}

function DestinationCard({ destination, health, compact, favourite, onToggleFavourite, onOpen }) {
  const [copied, setCopied] = useState(false);
  const Icon = iconFor(destination.icon);
  const external = isExternal(destination);
  const status = effectiveStatus(destination, health);

  // Phones always navigate in place: an installed PWA that spawns browser tabs
  // stops feeling like an app. Desktop keeps the registry's intent and gets a
  // separate "open in new tab" affordance below.
  const newTab = !compact && external && destination.openMode === "new-tab";

  const copy = useCallback(async () => {
    const absolute = external ? destination.href : `${window.location.origin}${destination.href}`;
    try {
      await navigator.clipboard.writeText(absolute);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard blocked (insecure context, permissions) — silently no-op */
    }
  }, [destination.href, external]);

  return (
    <div className={`gw-card${favourite ? " is-favourite" : ""}`}>
      <span className="gw-card__icon" aria-hidden>
        <Icon size={19} strokeWidth={1.9} />
      </span>

      <span className="gw-card__body">
        <span className="gw-card__title">
          {/* The stretched link is the card's hit area. Buttons below sit above
              it via z-index, so a card can hold secondary actions and still be
              one big tap target. */}
          <Link
            className="gw-card__hit"
            href={destination.href}
            onClick={() => onOpen(destination.id)}
            {...(newTab ? { target: "_blank", rel: "noreferrer" } : {})}
          >
            {destination.name}
          </Link>
          {external ? <SquareArrowOutUpRight className="gw-card__external" size={13} aria-label="External" /> : null}
        </span>
        <span className="gw-card__description">{destination.description}</span>
        <span className="gw-card__meta">
          <StatusChip status={status} />
          <span className="gw-card__env">{destination.environment}</span>
        </span>
      </span>

      <span className="gw-card__actions">
        <button
          type="button"
          className={`gw-icon-button${favourite ? " is-on" : ""}`}
          onClick={() => onToggleFavourite(destination.id)}
          aria-pressed={favourite}
          aria-label={favourite ? `Remove ${destination.name} from favourites` : `Add ${destination.name} to favourites`}
          title={favourite ? "Remove from favourites" : "Add to favourites"}
        >
          <Star size={15} strokeWidth={2} fill={favourite ? "currentColor" : "none"} aria-hidden />
        </button>
        {/* Copy is a desktop convenience only — it is never the only route to
            a destination, so hiding it on phones costs nothing. */}
        {compact ? null : (
          <button
            type="button"
            className="gw-icon-button gw-desktop-only"
            onClick={copy}
            aria-label={`Copy the URL for ${destination.name}`}
            title="Copy URL"
          >
            {copied ? <Check size={15} strokeWidth={2} aria-hidden /> : <Copy size={15} strokeWidth={2} aria-hidden />}
          </button>
        )}
      </span>
    </div>
  );
}

export default function GatewayLauncher() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [favourites, setFavourites] = useState([]);
  const [recents, setRecents] = useState([]);
  const [health, setHealth] = useState({});
  const [compact, setCompact] = useState(false);
  const searchRef = useRef(null);

  useEffect(() => {
    setFavourites(readList(FAVOURITES_KEY));
    setRecents(readList(RECENTS_KEY));
  }, []);

  useEffect(() => {
    const media = window.matchMedia(COMPACT_QUERY);
    const apply = () => setCompact(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  // Health arrives AFTER the page is interactive and is allowed to fail
  // silently. Nothing above depends on it resolving.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/core/gateway/health", { headers: { accept: "application/json" } })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        if (!cancelled && body?.statuses) setHealth(body.statuses);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event) => {
      const typingElsewhere = /^(input|textarea|select)$/i.test(event.target?.tagName || "");
      if (event.key === "/" && !typingElsewhere) {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (event.key === "Escape" && document.activeElement === searchRef.current) {
        setQuery("");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const toggleFavourite = useCallback((id) => {
    setFavourites((current) => {
      const next = current.includes(id) ? current.filter((value) => value !== id) : [...current, id];
      writeList(FAVOURITES_KEY, next);
      return next;
    });
  }, []);

  const recordRecent = useCallback((id) => {
    setRecents((current) => {
      const next = [id, ...current.filter((value) => value !== id)].slice(0, RECENTS_LIMIT);
      writeList(RECENTS_KEY, next);
      return next;
    });
  }, []);

  const filtered = useMemo(() => {
    const matched = searchDestinations(query);
    return category === "all" ? matched : matched.filter((item) => item.category === category);
  }, [query, category]);

  const byId = useMemo(() => new Map(GATEWAY_DESTINATIONS.map((item) => [item.id, item])), []);
  const searching = query.trim().length > 0 || category !== "all";

  const favouriteCards = favourites.map((id) => byId.get(id)).filter(Boolean);
  const recentCards = recents.map((id) => byId.get(id)).filter(Boolean);

  const cardProps = {
    health,
    compact,
    onToggleFavourite: toggleFavourite,
    onOpen: recordRecent,
  };
  const renderCard = (destination) => (
    <DestinationCard
      key={destination.id}
      destination={destination}
      favourite={favourites.includes(destination.id)}
      {...cardProps}
    />
  );

  const groups = searching
    ? [{ id: "results", label: `${filtered.length} result${filtered.length === 1 ? "" : "s"}`, items: filtered }]
    : GATEWAY_CATEGORIES.map((group) => ({
        id: group.id,
        label: group.label,
        description: group.description,
        items: filtered.filter((item) => item.category === group.id).sort((a, b) => a.priority - b.priority),
      })).filter((group) => group.items.length);

  return (
    <div className="gw">
      <div className="gw-toolbar">
        <div className="gw-searchbox">
          <Search size={16} aria-hidden />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search apps, tools and domains…"
            aria-label="Search the DGTL Gateway"
            autoComplete="off"
          />
          <kbd aria-hidden>/</kbd>
        </div>
        <div className="gw-filters" role="group" aria-label="Filter by group">
          <button
            type="button"
            className={`gw-filter${category === "all" ? " is-active" : ""}`}
            onClick={() => setCategory("all")}
            aria-pressed={category === "all"}
          >
            All
          </button>
          {GATEWAY_CATEGORIES.map((group) => (
            <button
              key={group.id}
              type="button"
              className={`gw-filter${category === group.id ? " is-active" : ""}`}
              onClick={() => setCategory(group.id)}
              aria-pressed={category === group.id}
            >
              {group.label}
            </button>
          ))}
        </div>
      </div>

      {searching ? null : (
        <section className="gw-quick" aria-label="Ask DGTL.chat">
          <p className="core-eyebrow">Ask DGTL.chat</p>
          <div className="gw-quick__row">
            {GATEWAY_QUICK_PROMPTS.map((prompt) => (
              // These PREFILL the composer and stop. Nothing is sent, so a
              // launcher shortcut can never reach the confirm boundary.
              <Link key={prompt.id} className="gw-quick__chip" href={prompt.href}>
                {prompt.label}
              </Link>
            ))}
          </div>
        </section>
      )}

      {!searching && favouriteCards.length ? (
        <section className="gw-group" data-group="favourites" aria-labelledby="gw-group-favourites">
          <header className="gw-group__head">
            <h2 id="gw-group-favourites">Favourites</h2>
          </header>
          <div className="gw-grid">{favouriteCards.map(renderCard)}</div>
        </section>
      ) : null}

      {!searching && recentCards.length ? (
        <section className="gw-group" data-group="recent" aria-labelledby="gw-group-recent">
          <header className="gw-group__head">
            <h2 id="gw-group-recent">Recent</h2>
          </header>
          <div className="gw-grid">{recentCards.map(renderCard)}</div>
        </section>
      ) : null}

      {groups.length ? (
        groups.map((group) => (
          // data-group drives the one hard mobile rule: PRIMARY is ordered
          // above favourites and recents on a phone (core.css), so the four
          // daily surfaces clear the fold no matter what the operator pinned.
          <section className="gw-group" data-group={group.id} key={group.id} aria-labelledby={`gw-group-${group.id}`}>
            <header className="gw-group__head">
              <h2 id={`gw-group-${group.id}`}>{group.label}</h2>
              {group.description ? <p>{group.description}</p> : null}
            </header>
            <div className="gw-grid">{group.items.map(renderCard)}</div>
          </section>
        ))
      ) : (
        <div className="core-empty">
          <p>Nothing matches “{query}”.</p>
          <small>Try a system name, a domain, or what you want to do — “pitch”, “audit”, “prospecting”.</small>
        </div>
      )}

      <p className="gw-footnote">
        Status is reviewed truth, refreshed server-side. <strong>Unverified</strong> means the property did not answer on
        the last check — not that it is down. Nothing here is enumerated publicly: client report and audit slugs stay
        private-by-URL. <Link href="/home">Back to HOME</Link> <ArrowUpRight size={12} aria-hidden />
      </p>
    </div>
  );
}
