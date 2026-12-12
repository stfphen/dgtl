:root{
  --bg:#000000;--text:#F0F0F0;--muted:#D0D0D0;--dim:#8a8a8a;--gold:#F0CF50;--gold-tan:#b3a06a;
  --border:#2a2a2a;--border-soft:rgba(255,255,255,0.08);--card:rgba(0,0,0,0.45);--input:#0a0a0a;
  --r-btn:7px;--r-card:16px;--r-pill:9999px;--wrap:1120px;
  --success:#4ade80;--error:#f87171;
  --font:'Manrope',ui-sans-serif,system-ui,-apple-system,sans-serif;
}
*{box-sizing:border-box;margin:0;padding:0}
html{background:var(--bg);scroll-behavior:smooth;-webkit-text-size-adjust:100%}
body{background:var(--bg);color:var(--text);font-family:var(--font);font-size:16px;line-height:24px;overflow-x:hidden;-webkit-font-smoothing:antialiased}
img{max-width:100%;display:block}
a{color:inherit;text-decoration:none}
button{font-family:inherit}
.wrap{max-width:var(--wrap);margin:0 auto;padding:0 24px}
.gold{color:var(--gold)}
:focus-visible{outline:2px solid var(--gold);outline-offset:3px;border-radius:4px}

/* nav */
.nav{position:fixed;top:0;left:0;right:0;height:73px;z-index:50;background:rgba(0,0,0,0.45);backdrop-filter:blur(8px) saturate(1.8);-webkit-backdrop-filter:blur(8px) saturate(1.8);border-bottom:1px solid var(--border-soft)}
.nav .wrap{height:100%;display:flex;align-items:center;justify-content:space-between}
.nav-logo img{height:26px}
.nav-links{display:flex;gap:32px;font-size:14px;font-weight:500}
.nav-links a{color:var(--muted);transition:color .2s}
.nav-links a:hover{color:#fff}
.nav-burger{display:none;background:none;border:0;width:40px;height:40px;cursor:pointer;position:relative}
.nav-burger span{position:absolute;left:9px;right:9px;height:2px;background:#fff;transition:transform .25s,opacity .25s}
.nav-burger span:nth-child(1){top:13px}.nav-burger span:nth-child(2){top:19px}.nav-burger span:nth-child(3){top:25px}
.nav.open .nav-burger span:nth-child(1){transform:translateY(6px) rotate(45deg)}
.nav.open .nav-burger span:nth-child(2){opacity:0}
.nav.open .nav-burger span:nth-child(3){transform:translateY(-6px) rotate(-45deg)}
@media(max-width:820px){
  .nav-burger{display:block}
  .nav-links{position:fixed;top:73px;left:0;right:0;flex-direction:column;gap:0;background:rgba(0,0,0,0.96);border-bottom:1px solid var(--border);padding:8px 24px 20px;display:none}
  .nav.open .nav-links{display:flex}
  .nav-links a{padding:14px 0;border-bottom:1px solid var(--border);font-size:16px}
}

/* buttons */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;border-radius:var(--r-btn);padding:15px 24px;font-weight:700;font-size:16px;line-height:1;cursor:pointer;border:1px solid transparent;transition:transform .2s,filter .2s,background .2s,border-color .2s;white-space:nowrap}
.btn-gold{background:var(--gold);color:#000}
.btn-gold:hover{filter:brightness(1.08);transform:translateY(-1px)}
.btn-ghost{background:transparent;border-color:rgba(255,255,255,0.4);color:#fff}
.btn-ghost:hover{border-color:#fff}
.btn-block{width:100%}
.link-cta{font-size:14px;font-weight:500;color:var(--muted)}
.link-cta:hover{color:#fff}

/* type */
.eyebrow{font-size:12px;text-transform:uppercase;letter-spacing:.15em;color:var(--gold-tan);font-weight:600}
.h2{font-size:clamp(28px,4vw,40px);line-height:1.15;font-weight:700;color:#fff;letter-spacing:-.6px}
.sub{color:var(--muted);font-size:16px;max-width:640px}
.sec{padding:112px 0;position:relative}
.sec-head{text-align:center;margin-bottom:56px}
.sec-head .eyebrow{display:block;margin-bottom:14px}
.sec-head .sub{margin:16px auto 0}
@media(max-width:820px){.sec{padding:76px 0}.sec-head{margin-bottom:40px}}

/* cards + pills */
.card{background:var(--card);border:1px solid var(--border);border-radius:var(--r-card);box-shadow:0 6px 6px rgba(0,0,0,.3),0 0 20px rgba(0,0,0,.15);padding:24px}
.pill{display:inline-flex;background:rgba(240,207,80,0.08);color:var(--gold);border-radius:var(--r-pill);font-size:11px;line-height:18px;padding:2px 8px;font-weight:600}
.pills{display:flex;flex-wrap:wrap;gap:6px}

/* inputs */
.field{display:flex;flex-direction:column;gap:6px}
.field label{font-size:12px;color:var(--muted);font-weight:600}
.field .hint{font-size:12px;color:var(--dim)}
.input,.textarea,.select{background:var(--input);border:1px solid var(--border);border-radius:var(--r-btn);padding:12px 16px;color:var(--text);font-family:inherit;font-size:16px;width:100%;transition:border-color .2s}
.input::placeholder,.textarea::placeholder{color:#6a6a6a}
.input:focus,.textarea:focus,.select:focus{outline:none;border-color:var(--gold)}
.textarea{min-height:110px;resize:vertical;line-height:1.5}
.field.err .input,.field.err .textarea{border-color:var(--error)}
.field .msg{font-size:12px;color:var(--error);display:none}
.field.err .msg{display:block}

/* footer */
.footer{padding:80px 0 40px;border-top:1px solid var(--border-soft)}
.footer-grid{display:grid;grid-template-columns:1.2fr 1fr 1fr 1fr;gap:40px}
.footer h4{font-size:16px;font-weight:700;color:#fff;margin-bottom:12px}
.footer a{display:block;font-size:14px;color:var(--muted);line-height:2}
.footer a:hover{color:#fff}
.footer-logo img{height:28px}
.footer .social{display:flex;align-items:center;gap:10px}
.footer .social svg{width:16px;height:16px;fill:currentColor;flex:none}
.footer-bottom{margin-top:56px;font-size:12px;color:var(--dim);display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
.footer-partner{margin-top:14px;font-size:12px;color:var(--dim);max-width:240px;line-height:1.6}
@media(max-width:820px){.footer-grid{grid-template-columns:1fr 1fr;gap:32px}}
@media(max-width:480px){.footer-grid{grid-template-columns:1fr}}

/* reveal */
.rv{opacity:0;transform:translateY(18px);transition:opacity .7s ease,transform .7s ease}
.rv.in{opacity:1;transform:none}
@media(prefers-reduced-motion:reduce){.rv{opacity:1;transform:none;transition:none}html{scroll-behavior:auto}}
