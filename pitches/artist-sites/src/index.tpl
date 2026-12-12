<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Artist Sites — DGTL Group</title>
<meta name="description" content="A brand-accurate 2–3 page website for artists: your catalogue, accolades, platforms and partnership pitch on your own domain. {{P_SITE}} flat, domain included for the first year.">
<meta property="og:title" content="Artist Sites — your whole career, on one domain">
<meta property="og:description" content="A brand-accurate artist website with your catalogue, accolades and partnership pitch. {{P_SITE}} flat, first-year domain included.">
<meta property="og:type" content="website">
<meta property="og:image" content="media/og-card.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<!--
  SOURCE: pitches/artist-sites/src/index.tpl — this file is BUILT. Edit the source or
  offer.config.json, then run `python3 build.py`. Composed via dgtl-pitch-composer; see block-plan.md.
-->
<style>
{{BASE_CSS}}

/* hero.split */
.hero{position:relative;padding:168px 0 96px;overflow:hidden}
.hero::before{content:"";position:absolute;inset:0;background:radial-gradient(60% 50% at 78% 30%,rgba(240,207,80,0.10),transparent 70%),radial-gradient(50% 40% at 10% 90%,rgba(240,207,80,0.05),transparent 70%);pointer-events:none}
.hero-spark{position:absolute;right:-120px;top:-40px;width:720px;opacity:.05;transform:rotate(12deg);pointer-events:none}
.hero-grid{position:relative;display:grid;grid-template-columns:1.05fr .95fr;gap:56px;align-items:center}
.kicker{display:inline-flex;align-items:center;gap:10px;border:1px solid var(--border);border-radius:var(--r-pill);padding:7px 14px;font-size:11px;text-transform:uppercase;letter-spacing:.15em;color:var(--muted);font-weight:600;margin-bottom:26px}
.kicker i{width:6px;height:6px;border-radius:50%;background:var(--gold);display:block}
.hero-h1{font-size:clamp(40px,5.4vw,68px);line-height:1.08;font-weight:700;letter-spacing:-1.4px;color:#fff}
.hero-rot{display:grid}
.hero-rot__line{grid-area:1/1;opacity:0;transform:translateY(10px);transition:opacity .6s ease,transform .6s ease;pointer-events:none}
.hero-rot__line.is-active{opacity:1;transform:none;pointer-events:auto}
.hero-sub{margin-top:24px;color:var(--muted);max-width:520px}
.hero-cta{display:flex;gap:14px;flex-wrap:wrap;margin-top:34px}
.hero-meta{margin-top:22px;font-size:13px;color:var(--dim);display:flex;gap:18px;flex-wrap:wrap}
.hero-meta span::before{content:"";display:inline-block;width:5px;height:5px;border-radius:50%;background:var(--gold-tan);margin-right:8px;vertical-align:middle}
.hero-visual{position:relative}
.price-chip{position:absolute;right:-16px;top:-30px;z-index:2;background:#000;border:1px solid var(--border);border-radius:var(--r-card);padding:14px 18px;box-shadow:0 12px 30px rgba(0,0,0,.6)}
.price-chip b{display:block;font-size:30px;font-weight:800;color:var(--gold);line-height:1.1;letter-spacing:-.5px}
.price-chip small{font-size:11px;text-transform:uppercase;letter-spacing:.12em;color:var(--dim)}
@media(max-width:940px){.hero{padding:128px 0 84px}.hero-grid{grid-template-columns:1fr;gap:64px}.price-chip{right:10px;top:auto;bottom:-34px}}
@media(max-width:480px){.mock-nav{font-size:9.5px;letter-spacing:.08em;padding:12px 14px}.mock-nav strong{letter-spacing:.12em}.mock-nav span{gap:9px}.mock-body{padding:18px 14px}}
@media(prefers-reduced-motion:reduce){.hero-rot__line{transition:none;transform:none}}

/* artist-site mock (deliberately NOT DGTL-branded: it shows the client's brand) */
.mock{--m-bg:#0d0d10;--m-ink:#f4f1ea;--m-soft:rgba(244,241,234,.55);--m-acc:#e8e3d6;--m-line:rgba(244,241,234,.14);--m-tile:#1a1a20;
  border:1px solid var(--border);border-radius:14px;overflow:hidden;background:var(--m-bg);color:var(--m-ink);box-shadow:0 30px 60px rgba(0,0,0,.6);transition:background .4s,color .4s}
.mock[data-theme="chrome"]{--m-bg:#eceef0;--m-ink:#0c0d10;--m-soft:rgba(12,13,16,.55);--m-acc:#1b3bff;--m-line:rgba(12,13,16,.14);--m-tile:#d9dce0}
.mock[data-theme="heat"]{--m-bg:#1c0b12;--m-ink:#ffe9d6;--m-soft:rgba(255,233,214,.6);--m-acc:#ff5a36;--m-line:rgba(255,233,214,.16);--m-tile:#2c121c}
.mock-bar{display:flex;align-items:center;gap:8px;padding:10px 12px;background:#111;border-bottom:1px solid var(--border)}
.mock-bar i{width:9px;height:9px;border-radius:50%;background:#333;display:block}
.mock-url{flex:1;margin-left:8px;background:#000;border:1px solid var(--border);border-radius:6px;font-size:11px;color:var(--dim);padding:4px 10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mock-url b{color:var(--muted);font-weight:600}
.mock-nav{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-bottom:1px solid var(--m-line);font-size:11px;letter-spacing:.14em;text-transform:uppercase}
.mock-nav strong{font-weight:800;letter-spacing:.2em}
.mock-nav span{display:flex;gap:14px;color:var(--m-soft)}
.mock-nav span em{font-style:normal}
.mock-nav span em.on{color:var(--m-ink)}
.mock-body{padding:22px 18px 20px;min-height:300px}
.mock-pane{display:none}
.mock-pane.on{display:block}
.m-name{font-size:clamp(34px,5vw,54px);font-weight:800;line-height:.95;letter-spacing:-1.5px;text-transform:uppercase}
.m-tag{margin-top:10px;font-size:12px;color:var(--m-soft)}
.m-player{margin-top:20px;display:flex;align-items:center;gap:12px;border:1px solid var(--m-line);border-radius:10px;padding:10px 12px}
.m-play{width:34px;height:34px;border-radius:50%;background:var(--m-acc);flex:none;position:relative}
.m-play::after{content:"";position:absolute;left:13px;top:10px;border-left:10px solid var(--m-bg);border-top:7px solid transparent;border-bottom:7px solid transparent}
.m-player div{flex:1;min-width:0}
.m-player b{display:block;font-size:12px}
.m-player small{font-size:10px;color:var(--m-soft)}
.m-wave{height:3px;background:var(--m-line);border-radius:2px;margin-top:6px;position:relative}
.m-wave::after{content:"";position:absolute;left:0;top:0;bottom:0;width:38%;background:var(--m-acc);border-radius:2px}
.m-links{margin-top:16px;display:flex;gap:6px;flex-wrap:wrap}
.m-links span{font-size:10px;border:1px solid var(--m-line);border-radius:999px;padding:4px 10px;color:var(--m-soft)}
.m-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.m-tile{aspect-ratio:1;border-radius:8px;background:var(--m-tile);position:relative;overflow:hidden}
.m-tile::before{content:"";position:absolute;inset:0;background:radial-gradient(circle at 30% 25%,var(--m-acc),transparent 60%);opacity:.35}
.m-tile:nth-child(2n)::before{background:radial-gradient(circle at 75% 70%,var(--m-acc),transparent 55%)}
.m-tile span{position:absolute;left:8px;bottom:6px;font-size:9px;letter-spacing:.1em;text-transform:uppercase;color:var(--m-soft)}
.m-h{font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:var(--m-soft);margin-bottom:12px}
.m-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.m-stat{border:1px solid var(--m-line);border-radius:10px;padding:12px}
.m-stat b{display:block;font-size:22px;font-weight:800;letter-spacing:-.5px}
.m-stat small{font-size:10px;color:var(--m-soft)}
.m-list{margin-top:14px;border-top:1px solid var(--m-line)}
.m-list div{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--m-line);font-size:11px}
.m-list div span{color:var(--m-soft)}
.m-cta{margin-top:14px;display:inline-block;background:var(--m-acc);color:var(--m-bg);font-size:11px;font-weight:800;border-radius:6px;padding:8px 14px}
.mock-note{margin-top:12px;font-size:11px;color:var(--dim);text-align:center}

/* marquee.scroll */
.marquee{padding:36px 0 20px;border-top:1px solid var(--border-soft)}
.marquee-label{text-align:center;font-size:11px;letter-spacing:.15em;text-transform:uppercase;color:var(--dim);margin-bottom:26px;padding:0 24px}
.marquee-view{overflow:hidden;-webkit-mask-image:linear-gradient(90deg,transparent,#000 12%,#000 88%,transparent);mask-image:linear-gradient(90deg,transparent,#000 12%,#000 88%,transparent)}
.marquee-track{display:flex;align-items:center;gap:72px;width:max-content;animation:mq 40s linear infinite}
.marquee-view:hover .marquee-track{animation-play-state:paused}
.marquee-track img{height:30px;width:auto;max-width:none;opacity:.85}
@keyframes mq{to{transform:translateX(-50%)}}
@media(prefers-reduced-motion:reduce){.marquee-track{animation:none;flex-wrap:wrap;justify-content:center;width:auto;gap:32px 48px;padding:0 24px}.marquee-track img:nth-child(n+19){display:none}}

/* problem.cards */
.grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:24px}
@media(max-width:900px){.grid3{grid-template-columns:1fr}}
.pain h3{font-size:18px;color:#fff;margin-bottom:8px;font-weight:700}
.pain p{font-size:14px;color:var(--muted)}
.pain .n{font-size:11px;letter-spacing:.15em;color:var(--gold-tan);font-weight:700;margin-bottom:14px;display:block}
.callout{margin-top:24px;border:1px solid rgba(240,207,80,.45);border-radius:var(--r-card);padding:26px 28px;background:linear-gradient(120deg,rgba(240,207,80,.07),transparent 60%);display:flex;gap:24px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.callout b{color:#fff;font-size:18px}
.callout p{color:var(--muted);font-size:14px;max-width:720px;margin-top:6px}

/* offer.list-detailed */
.olist{display:grid;gap:0;border-top:1px solid var(--border)}
.orow{display:grid;grid-template-columns:56px 1fr 1.2fr;gap:24px;align-items:start;padding:28px 0;border-bottom:1px solid var(--border)}
.chip{width:44px;height:44px;border-radius:12px;background:rgba(240,207,80,.08);border:1px solid rgba(240,207,80,.25);display:grid;place-items:center}
.chip svg{width:20px;height:20px;stroke:var(--gold);fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.orow h3{font-size:19px;color:#fff;font-weight:700;line-height:1.3}
.orow p{font-size:14px;color:var(--muted);margin-bottom:12px}
@media(max-width:820px){.orow{grid-template-columns:48px 1fr;gap:16px}.orow>div:last-child{grid-column:2}}

/* centerpiece: the three pages */
.tour{display:grid;grid-template-columns:.8fr 1.2fr;gap:48px;align-items:start}
.tour-tabs{display:grid;gap:12px}
.tour-tab{text-align:left;background:var(--card);border:1px solid var(--border);border-radius:var(--r-card);padding:20px 22px;color:var(--text);cursor:pointer;transition:border-color .25s,background .25s}
.tour-tab .k{font-size:11px;letter-spacing:.15em;text-transform:uppercase;color:var(--dim);font-weight:700}
.tour-tab h3{font-size:18px;color:#fff;margin:6px 0 6px;font-weight:700}
.tour-tab p{font-size:14px;color:var(--muted);line-height:1.5}
.tour-tab[aria-selected="true"]{border-color:rgba(240,207,80,.6);background:rgba(240,207,80,.05)}
.tour-tab[aria-selected="true"] .k{color:var(--gold)}
.themes{display:flex;align-items:center;gap:10px;margin-bottom:14px;font-size:12px;color:var(--dim);flex-wrap:wrap}
.theme-btn{display:inline-flex;align-items:center;gap:8px;background:transparent;border:1px solid var(--border);border-radius:var(--r-pill);padding:6px 12px 6px 8px;color:var(--muted);font-size:12px;font-weight:600;cursor:pointer}
.theme-btn i{width:14px;height:14px;border-radius:50%;display:block;border:1px solid rgba(255,255,255,.25)}
.theme-btn[aria-pressed="true"]{border-color:#fff;color:#fff}
@media(max-width:940px){.tour{grid-template-columns:1fr;gap:28px}}

/* process.numbered-stack */
.steps{max-width:820px;margin:0 auto;display:grid;gap:0}
.step{display:grid;grid-template-columns:110px 1fr;gap:24px;padding:28px 0;border-bottom:1px solid var(--border)}
.step:first-child{border-top:1px solid var(--border)}
.step .num{font-size:56px;font-weight:800;line-height:1;color:var(--gold);letter-spacing:-2px}
.step h3{font-size:20px;color:#fff;font-weight:700;margin-bottom:6px}
.step p{font-size:15px;color:var(--muted)}
.step .when{display:inline-block;margin-top:10px;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--gold-tan);font-weight:700}
@media(max-width:600px){.step{grid-template-columns:64px 1fr;gap:16px}.step .num{font-size:38px}}

/* pricing (centerpiece.dual-track recipe) */
.plans{display:grid;grid-template-columns:1fr 1fr;gap:24px;position:relative;max-width:980px;margin:0 auto}
.plan{padding:32px;display:flex;flex-direction:column}
.plan.rec{border-color:rgba(240,207,80,.55)}
.plan .tagline{font-size:11px;letter-spacing:.15em;text-transform:uppercase;color:var(--gold-tan);font-weight:700}
.plan h3{font-size:24px;color:#fff;font-weight:700;margin:10px 0 4px}
.plan .desc{font-size:14px;color:var(--muted);min-height:44px}
.plan .amt{margin:22px 0 4px;font-size:52px;font-weight:800;line-height:1;color:#fff;letter-spacing:-2px}
.plan .amt small{font-size:15px;font-weight:600;color:var(--dim);letter-spacing:0;margin-left:6px}
.plan .plus{font-size:14px;color:var(--muted);min-height:24px}
.plan .plus b{color:var(--gold)}
.plan ul{list-style:none;margin:22px 0 28px;display:grid;gap:11px;flex:1}
.plan li{font-size:14px;color:var(--muted);padding-left:26px;position:relative;line-height:1.5}
.plan li::before{content:"";position:absolute;left:2px;top:6px;width:11px;height:6px;border-left:2px solid var(--gold);border-bottom:2px solid var(--gold);transform:rotate(-45deg)}
.plan li.head{padding-left:0;color:#fff;font-weight:700}
.plan li.head::before{display:none}
.plus-badge{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:44px;height:44px;border-radius:50%;background:#000;border:1px solid rgba(240,207,80,.6);color:var(--gold);display:grid;place-items:center;font-weight:800;font-size:20px;z-index:2}
.fine{max-width:980px;margin:22px auto 0;font-size:13px;color:var(--dim);text-align:center;line-height:1.7}
.fine b{color:var(--muted);font-weight:600}
@media(max-width:820px){.plans{grid-template-columns:1fr}.plus-badge{display:none}.plan .desc,.plan .plus{min-height:0}}

/* proof.cards-row */
.work{padding:0;overflow:hidden;display:flex;flex-direction:column}
.work-media{height:200px;position:relative;background:radial-gradient(120% 90% at 20% 10%,rgba(240,207,80,.28),transparent 55%),radial-gradient(90% 80% at 90% 100%,rgba(240,207,80,.12),transparent 60%),#0a0a0a;border-bottom:1px solid var(--border);display:flex;align-items:flex-end;padding:18px}
.work-media .ghost{font-size:54px;font-weight:800;line-height:1;color:rgba(255,255,255,.14);letter-spacing:-2px}
.work-media .media-logo{position:absolute;top:18px;left:18px;height:22px;width:auto;opacity:.9}
.work-body{padding:20px}
.work-body .k{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--gold-tan);font-weight:700}
.work-body h3{font-size:16px;color:#fff;margin:8px 0 6px;font-weight:700}
.work-body p{font-size:13px;color:var(--muted);margin-bottom:14px;line-height:1.55}

/* stats.band */
.stats{border-top:1px solid var(--border-soft);border-bottom:1px solid var(--border-soft);padding:72px 0}
.stats-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:24px;text-align:center}
.stats b{display:block;font-size:clamp(40px,5.4vw,64px);font-weight:800;color:var(--gold);line-height:1.05;letter-spacing:-1.5px}
.stats span{font-size:13px;color:var(--muted)}
.stats-cap{text-align:center;font-size:13px;color:var(--dim);margin-top:30px}
@media(max-width:700px){.stats-grid{grid-template-columns:1fr 1fr;gap:36px 16px}}

/* statement.typewriter */
.statement{padding:128px 0;text-align:center}
.statement p{font-size:clamp(34px,5.4vw,62px);font-weight:700;line-height:1.12;color:#5a5a56;letter-spacing:-1.2px;max-width:900px;margin:0 auto}
.statement .tw{color:var(--gold)}
.statement .cur{color:var(--gold);animation:blink 1s steps(1) infinite;font-weight:400}
@keyframes blink{50%{opacity:0}}
@media(prefers-reduced-motion:reduce){.statement .cur{animation:none}}

/* testi.single-large */
.testi{max-width:860px;margin:0 auto;padding:44px;text-align:center}
.testi img{height:34px;margin:0 auto 26px}
.testi blockquote{font-size:clamp(18px,2.4vw,24px);line-height:1.5;color:var(--text);font-weight:500}
.testi hr{border:0;border-top:1px solid var(--border);margin:30px auto 22px;max-width:320px}
.testi .who{display:inline-flex;align-items:center;gap:12px;text-align:left}
.testi .av{width:40px;height:40px;border-radius:50%;background:rgba(240,207,80,.1);border:1px solid rgba(240,207,80,.3);display:grid;place-items:center;font-size:13px;font-weight:800;color:var(--gold)}
.testi .who b{display:block;font-size:14px;color:#fff}
.testi .who small{font-size:12px;color:var(--dim)}
@media(max-width:600px){.testi{padding:28px 22px}}

/* faq.accordion */
.faq{max-width:820px;margin:0 auto;border-top:1px solid var(--border)}
.faq-item{border-bottom:1px solid var(--border)}
.faq-q{width:100%;display:flex;justify-content:space-between;align-items:center;gap:20px;background:none;border:0;color:#fff;font-size:17px;font-weight:700;text-align:left;padding:22px 0;cursor:pointer}
.faq-q i{flex:none;width:18px;height:18px;position:relative;transition:transform .3s}
.faq-q i::before,.faq-q i::after{content:"";position:absolute;background:var(--gold);left:50%;top:50%;transform:translate(-50%,-50%)}
.faq-q i::before{width:14px;height:2px}.faq-q i::after{width:2px;height:14px}
.faq-item.open .faq-q i{transform:rotate(45deg)}
.faq-a{display:grid;grid-template-rows:0fr;transition:grid-template-rows .35s ease}
.faq-item.open .faq-a{grid-template-rows:1fr}
.faq-a>div{overflow:hidden}
.faq-a p{font-size:15px;color:var(--muted);padding:0 40px 22px 0}

/* cta.banner */
.final{position:relative;text-align:center;padding:128px 0;overflow:hidden;border-top:1px solid var(--border-soft)}
.final::before{content:"";position:absolute;inset:0;background:radial-gradient(50% 60% at 50% 100%,rgba(240,207,80,.12),transparent 70%)}
.final-spark{position:absolute;left:50%;top:50%;width:560px;transform:translate(-50%,-50%) rotate(8deg);opacity:.045;pointer-events:none}
.final .wrap{position:relative}
.final h2{font-size:clamp(34px,5vw,58px);line-height:1.08;font-weight:700;letter-spacing:-1.2px;color:#fff;max-width:820px;margin:14px auto 0}
.final p{color:var(--muted);max-width:560px;margin:20px auto 0}
.final .hero-cta{justify-content:center}
.final .small{font-size:13px;color:var(--dim);margin-top:18px}
</style>
</head>
<body>
{{NAV}}

<main>
<!-- 2. hero.split -->
<section class="hero">
  <img class="hero-spark" src="{{SPARK}}" alt="" aria-hidden="true">
  <div class="wrap hero-grid">
    <div>
      <div class="kicker"><i></i>DGTL Artist Sites · with Oction</div>
      <h1 class="hero-h1">
        <span class="hero-rot" data-hero-rotator>
          <span class="hero-rot__line is-active">Your whole career, on one <span class="gold">domain</span>.</span>
          <span class="hero-rot__line" aria-hidden="true">A site brands can say <span class="gold">yes</span> to.</span>
          <span class="hero-rot__line" aria-hidden="true">You're more than a <span class="gold">link in bio</span>.</span>
          <span class="hero-rot__line" aria-hidden="true">Built in your brand. Live for <span class="gold">{{P_SITE}}</span>.</span>
        </span>
      </h1>
      <p class="hero-sub">A 2–3 page website designed in your identity, not ours. Your catalogue embedded, your accolades indexed, every platform linked, and a partnership page that pitches your numbers to brands. One flat price, first-year domain included.</p>
      <div class="hero-cta">
        <a class="btn btn-gold" data-checkout="site" href="start.html?plan=site">Start My Site →</a>
        <a class="btn btn-ghost" href="#tour">See what you get</a>
      </div>
      <div class="hero-meta"><span>{{P_SITE}} flat</span><span>Live in {{BUILD_DAYS}} business days</span><span>You own the domain</span></div>
    </div>
    <div class="hero-visual">
      <div class="mock" aria-hidden="true">
        <div class="mock-bar"><i></i><i></i><i></i><div class="mock-url">https://<b>yourname.com</b></div></div>
        <div class="mock-nav"><strong>Your Name</strong><span><em class="on">Home</em><em>Catalogue</em><em>Partners</em></span></div>
        <div class="mock-body">
          <div class="m-name">Your<br>Name</div>
          <div class="m-tag">Artist · Producer · Your city</div>
          <div class="m-player"><span class="m-play"></span><div><b>Latest release</b><small>Embedded from your streaming platform</small><div class="m-wave"></div></div></div>
          <div class="m-links"><span>Spotify</span><span>Apple Music</span><span>YouTube</span><span>Instagram</span><span>TikTok</span></div>
        </div>
      </div>
      <div class="price-chip"><small>Flat price</small><b>{{P_SITE}}</b></div>
    </div>
  </div>
</section>

<!-- 3. marquee.scroll -->
<section class="marquee" aria-label="Clients">
  <div class="marquee-label">Trusted by industry leaders and innovators worldwide</div>
  <div class="marquee-view"><div class="marquee-track">{{MARQUEE}}{{MARQUEE}}</div></div>
</section>

<!-- 4. problem.cards -->
<section class="sec">
  <div class="wrap">
    <div class="sec-head rv">
      <span class="eyebrow">The problem</span>
      <h2 class="h2">Your work is everywhere. Your story is nowhere.</h2>
      <p class="sub">Streams on one app, videos on another, press in a folder, stats in screenshots. Nobody sees the full picture unless you build it for them.</p>
    </div>
    <div class="grid3">
      <article class="card pain rv"><span class="n">01</span><h3>A link list isn't a brand</h3><p>A stack of buttons looks the same for every artist on earth. It tells people where to click. It doesn't tell them who you are.</p></article>
      <article class="card pain rv"><span class="n">02</span><h3>Brands ask for one link</h3><p>When a partnership manager wants your numbers and credits, a pile of screenshots in a DM is a slow way to lose the deal.</p></article>
      <article class="card pain rv"><span class="n">03</span><h3>You rent every audience</h3><p>Platforms change, accounts get limited, algorithms move on. A domain in your name is the one address that stays yours.</p></article>
    </div>
    <div class="callout rv">
      <div><b>The fix is small on purpose.</b><p>Two or three pages, built properly: who you are, what you've made, and why a brand should work with you. That's the whole product.</p></div>
      <a class="link-cta" href="#pricing">See pricing →</a>
    </div>
  </div>
</section>

<!-- 5. offer.list-detailed -->
<section class="sec" id="included" style="padding-top:0">
  <div class="wrap">
    <div class="sec-head rv">
      <span class="eyebrow">What you get</span>
      <h2 class="h2">Everything in the {{P_SITE}}</h2>
      <p class="sub">No tiers to decode. This is the full list.</p>
    </div>
    <div class="olist">
      <div class="orow rv"><span class="chip"><svg viewBox="0 0 24 24"><path d="M12 3l2.600 5.600 6.100.700-4.500 4.200 1.200 6-5.400-3-5.400 3 1.200-6L3.300 9.300l6.100-.700z"/></svg></span>
        <h3>A front end built in your identity</h3>
        <div><p>Your colours, type, artwork and tone. We design from your covers, visuals and references so the site looks like your world. No template with your name dropped in.</p><div class="pills"><span class="pill">Custom design</span><span class="pill">Mobile first</span><span class="pill">2–3 pages</span></div></div></div>
      <div class="orow rv"><span class="chip"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M10 8.500l5.500 3.500-5.500 3.500z"/></svg></span>
        <h3>Your catalogue, playing on the page</h3>
        <div><p>Releases, videos or artwork embedded straight from the platforms you already use, so visitors can listen and watch without leaving your site.</p><div class="pills"><span class="pill">Music embeds</span><span class="pill">Video embeds</span><span class="pill">Art galleries</span></div></div></div>
      <div class="orow rv"><span class="chip"><svg viewBox="0 0 24 24"><path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.500 20h7M10 17h4"/></svg></span>
        <h3>Every accolade, indexed</h3>
        <div><p>Awards, placements, press, features, shows and collaborations laid out in one clean record. The page a journalist or booker actually wants.</p><div class="pills"><span class="pill">Awards</span><span class="pill">Press</span><span class="pill">Credits</span><span class="pill">Live</span></div></div></div>
      <div class="orow rv"><span class="chip"><svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/></svg></span>
        <h3>All your platforms, connected</h3>
        <div><p>Streaming, social and content channels linked and integrated in one place, with a share card so your link looks right wherever it's posted.</p><div class="pills"><span class="pill">Streaming</span><span class="pill">Socials</span><span class="pill">Link preview card</span></div></div></div>
      <div class="orow rv"><span class="chip"><svg viewBox="0 0 24 24"><path d="M4 19V9M10 19V5M16 19v-7M21 19H3"/></svg></span>
        <h3>A partnership page that pitches for you</h3>
        <div><p>Your audience numbers, reach and credits presented the way brand teams read them, with a clear way to get in touch. Send one link and let it do the talking.</p><div class="pills"><span class="pill">Audience stats</span><span class="pill">Past partners</span><span class="pill">Contact</span></div></div></div>
      <div class="orow rv"><span class="chip"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg></span>
        <h3>Your domain, registered and connected</h3>
        <div><p>We register your domain for the first year, connect it, secure it and launch. It's registered to you, and it stays yours.</p><div class="pills"><span class="pill">1-year domain</span><span class="pill">SSL</span><span class="pill">Launch</span></div></div></div>
    </div>
  </div>
</section>

<!-- 6. centerpiece: the pages -->
<section class="sec" id="tour" style="border-top:1px solid var(--border-soft)">
  <div class="wrap">
    <div class="sec-head rv">
      <span class="eyebrow">The walkthrough</span>
      <h2 class="h2">Three pages. One complete picture.</h2>
      <p class="sub">Click through the layout, then switch the look. The structure stays; the brand is always yours.</p>
    </div>
    <div class="tour">
      <div class="tour-tabs rv" role="tablist" aria-label="Site pages">
        <button class="tour-tab" role="tab" aria-selected="true" aria-controls="pane-home" data-pane="home"><span class="k">Page 01 · Home</span><h3>Who you are, in five seconds</h3><p>Name, visual identity, latest release playing, and every platform one tap away.</p></button>
        <button class="tour-tab" role="tab" aria-selected="false" aria-controls="pane-cat" data-pane="cat"><span class="k">Page 02 · Catalogue</span><h3>The body of work</h3><p>Releases, videos or pieces embedded and organised, with the accolades index alongside.</p></button>
        <button class="tour-tab" role="tab" aria-selected="false" aria-controls="pane-par" data-pane="par"><span class="k">Page 03 · Partners</span><h3>The pitch to brands</h3><p>Stats, credits and recognition, plus a direct line to book or collaborate.</p></button>
      </div>
      <div class="rv">
        <div class="themes" aria-label="Preview a brand look"><span>Preview a look:</span>
          <button class="theme-btn" data-theme="noir" aria-pressed="true"><i style="background:#0d0d10"></i>Noir</button>
          <button class="theme-btn" data-theme="chrome" aria-pressed="false"><i style="background:#eceef0"></i>Chrome</button>
          <button class="theme-btn" data-theme="heat" aria-pressed="false"><i style="background:#ff5a36"></i>Heat</button>
        </div>
        <div class="mock" id="tourMock" data-theme="noir">
          <div class="mock-bar"><i></i><i></i><i></i><div class="mock-url">https://<b>yourname.com</b><span id="mockPath"></span></div></div>
          <div class="mock-nav"><strong>Your Name</strong><span><em data-tab="home" class="on">Home</em><em data-tab="cat">Catalogue</em><em data-tab="par">Partners</em></span></div>
          <div class="mock-body">
            <div class="mock-pane on" id="pane-home" role="tabpanel">
              <div class="m-name">Your<br>Name</div>
              <div class="m-tag">Artist · Producer · Your city</div>
              <div class="m-player"><span class="m-play"></span><div><b>Latest release</b><small>Embedded from your streaming platform</small><div class="m-wave"></div></div></div>
              <div class="m-links"><span>Spotify</span><span>Apple Music</span><span>YouTube</span><span>Instagram</span><span>TikTok</span></div>
            </div>
            <div class="mock-pane" id="pane-cat" role="tabpanel">
              <div class="m-h">Catalogue</div>
              <div class="m-grid"><div class="m-tile"><span>Album</span></div><div class="m-tile"><span>Single</span></div><div class="m-tile"><span>Video</span></div><div class="m-tile"><span>EP</span></div><div class="m-tile"><span>Single</span></div><div class="m-tile"><span>Live</span></div></div>
              <div class="m-list"><div><b>Award or nomination</b><span>Year</span></div><div><b>Press feature</b><span>Outlet</span></div></div>
            </div>
            <div class="mock-pane" id="pane-par" role="tabpanel">
              <div class="m-h">Audience &amp; reach</div>
              <div class="m-stats"><div class="m-stat"><b>000K</b><small>Monthly listeners</small></div><div class="m-stat"><b>000K</b><small>Followers</small></div><div class="m-stat"><b>00M</b><small>Total streams</small></div></div>
              <div class="m-list"><div><b>Brand partnership</b><span>Campaign</span></div><div><b>Sync placement</b><span>Title</span></div><div><b>Festival / headline show</b><span>City</span></div></div>
              <span class="m-cta">Work with me →</span>
            </div>
          </div>
        </div>
        <p class="mock-note">Sample layout. Your real catalogue, stats and artwork replace every placeholder.</p>
      </div>
    </div>
  </div>
</section>

<!-- 7. process.numbered-stack -->
<section class="sec" id="how">
  <div class="wrap">
    <div class="sec-head rv">
      <span class="eyebrow">How it works</span>
      <h2 class="h2">Checkout to live, in five steps</h2>
      <p class="sub">No discovery calls, no back-and-forth. You can start right now.</p>
    </div>
    <div class="steps">
      <div class="step rv"><div class="num">01</div><div><h3>Check out</h3><p>Pay once, securely, through Stripe. You're taken straight to your onboarding brief.</p><span class="when">2 minutes</span></div></div>
      <div class="step rv"><div class="num">02</div><div><h3>Fill in your brief</h3><p>Name, links, accolades, the domain you want, and the references that define your look. One guided form, about ten minutes.</p><span class="when">10 minutes</span></div></div>
      <div class="step rv"><div class="num">03</div><div><h3>We design and build</h3><p>Our team designs your site around your identity, wires in your embeds and platforms, and writes up your accolades and partnership pitch.</p><span class="when">Within {{BUILD_DAYS}} business days</span></div></div>
      <div class="step rv"><div class="num">04</div><div><h3>You review</h3><p>You get a private preview link. Tell us what to change. {{REV_WORD}} rounds of revisions are included.</p><span class="when">On your schedule</span></div></div>
      <div class="step rv"><div class="num">05</div><div><h3>We launch on your domain</h3><p>We register and connect your domain, go live, and hand you the link, ready for your bio, your EPK and your next brand email.</p><span class="when">Launch day</span></div></div>
    </div>
  </div>
</section>

<!-- 8. pricing -->
<section class="sec" id="pricing" style="border-top:1px solid var(--border-soft)">
  <div class="wrap">
    <div class="sec-head rv">
      <span class="eyebrow">Pricing</span>
      <h2 class="h2">One price. One optional add-on.</h2>
      <p class="sub">Start with the site. Add the email funnel now or later.</p>
    </div>
    <div class="plans rv">
      <div class="plus-badge" aria-hidden="true">+</div>
      <div class="card plan rec">
        <span class="tagline">The site</span>
        <h3>Artist Site</h3>
        <p class="desc">Your brand-accurate website, built, launched and on your own domain.</p>
        <div class="amt">{{P_SITE}}<small>one time</small></div>
        <p class="plus">&nbsp;</p>
        <ul>
          <li>2–3 page custom site in your identity</li>
          <li>Catalogue, video or art embeds</li>
          <li>Accolades and press index</li>
          <li>All platforms linked and integrated</li>
          <li>Partnership page with your stats</li>
          <li>Domain registered for 1 year, with SSL</li>
          <li>{{REV_WORD}} revision rounds, live in {{BUILD_DAYS}} business days</li>
        </ul>
        <a class="btn btn-gold btn-block" data-checkout="site" href="start.html?plan=site">Start My Site →</a>
      </div>
      <div class="card plan">
        <span class="tagline">Site + email funnel</span>
        <h3>Artist Site + Funnel</h3>
        <p class="desc">Everything in the site, plus an automated system for fans and brands who reach out.</p>
        <div class="amt">{{P_SITE}}<small>one time</small></div>
        <p class="plus">+ <b>{{P_FSETUP}}</b> setup and <b>{{P_FMONTH}}/mo</b> for the funnel</p>
        <ul>
          <li class="head">Everything in Artist Site, plus:</li>
          <li>Contact, booking and brand inquiry forms</li>
          <li>Instant automated replies to every submission</li>
          <li>Email sign-up with a welcome sequence</li>
          <li>Campaign emails for releases, drops and shows</li>
          <li>Brand inquiries routed straight to your inbox</li>
          <li>Managed and monitored monthly; cancel anytime</li>
        </ul>
        <a class="btn btn-ghost btn-block" data-checkout="siteFunnel" href="start.html?plan=site-funnel">Start Site + Funnel →</a>
      </div>
    </div>
    <p class="fine"><b>Hosting is billed separately at {{P_HOST}}/mo</b> from launch and covers hosting, security and uptime. The domain is included for the first year and renews at the registrar's standard rate after that. Standard domains only; premium-priced names are quoted separately. All prices in USD.</p>
  </div>
</section>

<!-- 9. proof.cards-row -->
<section class="sec">
  <div class="wrap">
    <div class="sec-head rv">
      <span class="eyebrow">Receipts, not promises</span>
      <h2 class="h2">We already work in your world</h2>
      <p class="sub">The team building your site documents artists on stage and ships websites that perform.</p>
    </div>
    <div class="grid3">
      <article class="card work rv"><div class="work-media"><img class="media-logo" src="{{SWAE}}" alt="Swae Lee"><span class="ghost">1 Day</span></div><div class="work-body"><span class="k">Artist documentary · 2024</span><h3>Swae Lee — "A Day With"</h3><p>A single-day embed from hotel pickup through encore at Cabana &amp; Rebel Toronto, delivered as a recap film and press-grade gallery.</p><div class="pills"><span class="pill">Film</span><span class="pill">Photography</span><span class="pill">Press assets</span></div></div></article>
      <article class="card work rv"><div class="work-media"><span class="ghost">Live</span></div><div class="work-body"><span class="k">Live recap · 2024</span><h3>Lil Tjay — Calgary Live Recap</h3><p>Live concert documentation with a dynamic edit and custom motion graphics.</p><div class="pills"><span class="pill">Concert film</span><span class="pill">Motion graphics</span></div></div></article>
      <article class="card work rv"><div class="work-media"><span class="ghost">90/91</span></div><div class="work-body"><span class="k">Website rebuild · 2026</span><h3>The 400 Market</h3><p>A 40-year-old market rebuilt as a modern platform. 90/91 Lighthouse on mobile and desktop, with a desktop load under one second.</p><div class="pills"><span class="pill">Web design</span><span class="pill">Development</span><span class="pill">Performance</span></div></div></article>
    </div>
  </div>
</section>

<!-- 10. stats.band -->
<section class="stats" id="stats">
  <div class="wrap">
    <div class="stats-grid">
      <div><b data-count="80" data-suffix="+">80+</b><span>Creators in the network</span></div>
      <div><b data-count="350" data-suffix="M+">350M+</b><span>Combined followers</span></div>
      <div><b data-count="5" data-suffix="B+">5B+</b><span>Impressions delivered</span></div>
      <div><b data-count="60" data-suffix="+">60+</b><span>Brand campaigns run</span></div>
    </div>
    <p class="stats-cap">DGTL Influence, our creator network. We build partnership pages knowing what brand teams look for, because we run the campaigns they buy.</p>
  </div>
</section>

<!-- 11. statement.typewriter -->
<section class="statement">
  <div class="wrap"><p>Platforms come and go. Your name should have a <span class="tw" id="tw" data-text="home.">home.</span><span class="cur" aria-hidden="true">|</span></p></div>
</section>

<!-- 12. testi.single-large -->
<section class="sec" style="padding-top:0">
  <div class="wrap">
    <figure class="card testi rv">
      <img src="{{ARTVILLAS}}" alt="Art Villas Costa Rica">
      <blockquote>"It's rare to find such young and passionate professionals. I am privileged to work with them... Their creativity, work ethic, skills and drive are exceptional. Just look at what they did for Art Villas in only 5 shooting days!"</blockquote>
      <hr>
      <figcaption class="who"><span class="av">FŽ</span><span><b>Filip Žák</b><small>Founder, Art Villas Costa Rica</small></span></figcaption>
    </figure>
  </div>
</section>

<!-- 13. faq.accordion -->
<section class="sec" id="faq" style="padding-top:0">
  <div class="wrap">
    <div class="sec-head rv"><span class="eyebrow">Questions</span><h2 class="h2">Before you check out</h2></div>
    <div class="faq">
      <div class="faq-item open"><button class="faq-q" aria-expanded="true">Who is this for?<i></i></button><div class="faq-a"><div><p>Musicians, producers, DJs, visual artists, photographers, filmmakers and creators who have real work to show and want one professional address for it. If you have a catalogue or portfolio and at least a few platforms, you're ready.</p></div></div></div>
      <div class="faq-item"><button class="faq-q" aria-expanded="false">What exactly does the {{P_SITE}} cover?<i></i></button><div class="faq-a"><div><p>The design and build of your 2–3 page site, your embeds, accolades index, platform links, partnership page, {{REV_WORD_L}} rounds of revisions, launch, and your domain registered for the first year. Hosting is separate at {{P_HOST}}/mo from launch.</p></div></div></div>
      <div class="faq-item"><button class="faq-q" aria-expanded="false">Do I own the domain and the site?<i></i></button><div class="faq-a"><div><p>Yes. The domain is registered in your name and is yours to keep or move. After the first year it renews at the registrar's standard rate. The content and design of your site are yours.</p></div></div></div>
      <div class="faq-item"><button class="faq-q" aria-expanded="false">How fast is it live?<i></i></button><div class="faq-a"><div><p>Within {{BUILD_DAYS}} business days of receiving your completed brief, you'll have a preview link. Launch follows as soon as you approve it.</p></div></div></div>
      <div class="faq-item"><button class="faq-q" aria-expanded="false">What do you need from me?<i></i></button><div class="faq-a"><div><p>About ten minutes on the onboarding form: your links, your accolades, the domain you want, and a few visual references. If you have press photos, artwork or a logo, you share a folder link. We take it from there.</p></div></div></div>
      <div class="faq-item"><button class="faq-q" aria-expanded="false">What does the email funnel add-on do?<i></i></button><div class="faq-a"><div><p>It turns the site from a showcase into a system. Forms for fans, bookers and brands; instant automated replies; an email list with a welcome sequence; and campaign emails when you release or announce. It's {{P_FSETUP}} to set up and {{P_FMONTH}}/mo to run, and you can add it at checkout or any time after.</p></div></div></div>
      <div class="faq-item"><button class="faq-q" aria-expanded="false">Can I update the site later?<i></i></button><div class="faq-a"><div><p>Your embeds update on their own when you release on the platforms they come from. For new sections, pages or a redesign, book a call and we'll scope it.</p></div></div></div>
    </div>
  </div>
</section>
</main>

<!-- 14. cta.banner (checkout) -->
<section class="final">
  <img class="final-spark" src="{{SPARK}}" alt="" aria-hidden="true">
  <div class="wrap">
    <span class="eyebrow">Ready when you are</span>
    <h2>Put your name on a <span class="gold">domain</span>.</h2>
    <p>Check out now, fill in your brief, and your site is in build today.</p>
    <div class="hero-cta">
      <a class="btn btn-gold" data-checkout="site" href="start.html?plan=site">Start My Site — {{P_SITE}} →</a>
      <a class="btn btn-ghost" href="{{BOOK}}">Book a Call</a>
    </div>
    <p class="small">Secure checkout by Stripe. Prefer to talk first? Book a call.</p>
  </div>
</section>

{{FOOTER}}

<script id="offer-config" type="application/json">{{CONFIG_JSON}}</script>
<script>
(function(){
  var cfg={};try{cfg=JSON.parse(document.getElementById('offer-config').textContent)}catch(e){}
  var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* checkout wiring: Stripe Payment Link when configured, otherwise brief-first fallback */
  var qs=window.location.search.replace(/^\?/,'');
  var utm=qs.split('&').filter(function(p){return /^utm_[a-z]+=/.test(p)}).join('&');
  document.querySelectorAll('[data-checkout]').forEach(function(a){
    var link=(cfg.stripe||{})[a.getAttribute('data-checkout')];
    if(link&&/^https:\/\//.test(link)){a.href=link+(utm?(link.indexOf('?')>-1?'&':'?')+utm:'')}
    else if(utm){a.href=a.getAttribute('href')+'&'+utm}
  });

  /* nav */
  var nav=document.getElementById('nav'),burger=document.getElementById('navBurger');
  burger.addEventListener('click',function(){var o=nav.classList.toggle('open');burger.setAttribute('aria-expanded',o)});

  /* reveals */
  var rv=document.querySelectorAll('.rv');
  if(reduce||!('IntersectionObserver' in window)){rv.forEach(function(e){e.classList.add('in')})}
  else{var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}})},{threshold:.12});rv.forEach(function(e){io.observe(e)})}

  /* hero rotator */
  function dwellFor(t){var w=t.trim().split(/\s+/).filter(Boolean).length;return Math.min(7000,Math.max(5000,2400+w*520))}
  document.querySelectorAll('[data-hero-rotator]').forEach(function(g){
    var lines=[].slice.call(g.querySelectorAll('.hero-rot__line'));if(lines.length<2)return;
    var i=0,timer=null,paused=false;
    function render(n){lines.forEach(function(l,idx){var on=idx===n;l.classList.toggle('is-active',on);if(on)l.removeAttribute('aria-hidden');else l.setAttribute('aria-hidden','true')})}
    function schedule(){clearTimeout(timer);timer=setTimeout(advance,dwellFor(lines[i].textContent))}
    function advance(){if(paused)return;i=(i+1)%lines.length;render(i);schedule()}
    render(0);if(reduce)return;schedule();
    g.addEventListener('mouseenter',function(){paused=true;clearTimeout(timer)});
    g.addEventListener('mouseleave',function(){paused=false;schedule()});
    document.addEventListener('visibilitychange',function(){if(document.hidden)clearTimeout(timer);else if(!paused)schedule()});
  });

  /* tour tabs + themes */
  var mock=document.getElementById('tourMock'),paths={home:'',cat:'/catalogue',par:'/partners'};
  function show(p){
    document.querySelectorAll('.tour-tab').forEach(function(t){t.setAttribute('aria-selected',t.getAttribute('data-pane')===p)});
    mock.querySelectorAll('.mock-pane').forEach(function(x){x.classList.toggle('on',x.id==='pane-'+p)});
    mock.querySelectorAll('[data-tab]').forEach(function(x){x.classList.toggle('on',x.getAttribute('data-tab')===p)});
    document.getElementById('mockPath').textContent=paths[p];
  }
  document.querySelectorAll('.tour-tab').forEach(function(t){t.addEventListener('click',function(){show(t.getAttribute('data-pane'))})});
  document.querySelectorAll('.theme-btn').forEach(function(b){b.addEventListener('click',function(){
    mock.setAttribute('data-theme',b.getAttribute('data-theme'));
    document.querySelectorAll('.theme-btn').forEach(function(x){x.setAttribute('aria-pressed',x===b)});
  })});

  /* faq: one open */
  document.querySelectorAll('.faq-q').forEach(function(q){q.addEventListener('click',function(){
    var it=q.parentNode,was=it.classList.contains('open');
    document.querySelectorAll('.faq-item').forEach(function(x){x.classList.remove('open');x.querySelector('.faq-q').setAttribute('aria-expanded','false')});
    if(!was){it.classList.add('open');q.setAttribute('aria-expanded','true')}
  })});

  /* the page's single count-up */
  var stats=document.getElementById('stats');
  if(!reduce&&'IntersectionObserver' in window){
    var so=new IntersectionObserver(function(es){if(!es[0].isIntersecting)return;so.disconnect();
      stats.querySelectorAll('[data-count]').forEach(function(el){
        var end=+el.getAttribute('data-count'),suf=el.getAttribute('data-suffix')||'',t0=null;
        function step(ts){if(!t0)t0=ts;var p=Math.min(1,(ts-t0)/1400),e=1-Math.pow(1-p,3);el.textContent=Math.round(end*e)+suf;if(p<1)requestAnimationFrame(step)}
        requestAnimationFrame(step);
      });
    },{threshold:.4});so.observe(stats);
  }

  /* typewriter */
  var tw=document.getElementById('tw');
  if(tw&&!reduce&&'IntersectionObserver' in window){
    var txt=tw.getAttribute('data-text');tw.textContent='';
    var to=new IntersectionObserver(function(es){if(!es[0].isIntersecting)return;to.disconnect();
      var n=0;(function type(){tw.textContent=txt.slice(0,++n);if(n<txt.length)setTimeout(type,110)})();
    },{threshold:.6});to.observe(tw);
  }
})();
</script>
</body>
</html>
