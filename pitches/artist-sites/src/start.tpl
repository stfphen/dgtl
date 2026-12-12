<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Start Your Artist Site — DGTL Group</title>
<meta name="description" content="Your onboarding brief for DGTL Artist Sites. Ten minutes, six short steps, and your site goes into build.">
<meta name="robots" content="noindex">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<!-- SOURCE: pitches/artist-sites/src/start.tpl — BUILT file. Edit the source or offer.config.json, then run `python3 build.py`. -->
<style>
{{BASE_CSS}}

.ob{padding:128px 0 96px;position:relative;min-height:100vh}
.ob::before{content:"";position:absolute;inset:0;background:radial-gradient(50% 36% at 85% 8%,rgba(240,207,80,.09),transparent 70%);pointer-events:none}
.ob-grid{position:relative;display:grid;grid-template-columns:300px 1fr;gap:56px;align-items:start}
.ob-side{position:sticky;top:105px}
.ob-side h1{font-size:30px;line-height:1.15;font-weight:700;color:#fff;letter-spacing:-.6px;margin:12px 0 10px}
.ob-side p{font-size:14px;color:var(--muted)}
.status{margin-top:22px;border:1px solid var(--border);border-radius:12px;padding:14px 16px;font-size:13px;color:var(--muted);display:flex;gap:10px;align-items:flex-start}
.status i{flex:none;width:8px;height:8px;border-radius:50%;margin-top:6px;background:var(--dim)}
.status.paid i{background:var(--success)}
.status b{color:#fff;display:block;font-size:13px}
.stepper{list-style:none;margin-top:26px;display:grid;gap:4px}
.stepper li{display:flex;align-items:center;gap:12px;font-size:14px;color:var(--dim);padding:7px 0}
.stepper li span{width:24px;height:24px;border-radius:50%;border:1px solid var(--border);display:grid;place-items:center;font-size:11px;font-weight:700;flex:none}
.stepper li.on{color:#fff;font-weight:600}
.stepper li.on span{background:var(--gold);border-color:var(--gold);color:#000}
.stepper li.done{color:var(--muted)}
.stepper li.done span{border-color:var(--gold-tan);color:var(--gold-tan)}
.panel{padding:36px}
.bar{height:3px;background:var(--border);border-radius:2px;overflow:hidden;margin-bottom:28px}
.bar i{display:block;height:100%;background:var(--gold);width:0;transition:width .4s ease}
.panel h2{font-size:26px;font-weight:700;color:#fff;letter-spacing:-.4px}
.panel .lead{font-size:15px;color:var(--muted);margin:8px 0 28px}
.fields{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.fields .full{grid-column:1/-1}
.choice{display:flex;gap:10px;flex-wrap:wrap}
.choice label{display:inline-flex;align-items:center;gap:8px;border:1px solid var(--border);border-radius:var(--r-btn);padding:11px 16px;font-size:14px;color:var(--muted);cursor:pointer;font-weight:600}
.choice input{accent-color:#F0CF50}
.choice label:has(input:checked){border-color:var(--gold);color:#fff}
.actions{display:flex;justify-content:space-between;gap:12px;margin-top:32px;flex-wrap:wrap}
.btn[disabled]{opacity:.5;cursor:not-allowed}
.review{display:grid;gap:0;border-top:1px solid var(--border);margin-bottom:22px}
.review div{display:grid;grid-template-columns:180px 1fr;gap:16px;padding:10px 0;border-bottom:1px solid var(--border);font-size:14px}
.review dt{color:var(--dim)}
.review dd{color:var(--text);white-space:pre-wrap;word-break:break-word}
.consent{display:flex;gap:10px;align-items:flex-start;font-size:13px;color:var(--muted)}
.consent input{margin-top:4px;accent-color:#F0CF50}
.note{font-size:13px;color:var(--dim);margin-top:14px}
.alert{border:1px solid var(--error);border-radius:10px;padding:12px 14px;font-size:14px;color:var(--text);margin-bottom:18px;display:none}
.done{text-align:center;padding:24px 8px}
.done .tick{width:60px;height:60px;border-radius:50%;border:1px solid rgba(240,207,80,.5);background:rgba(240,207,80,.08);margin:0 auto 22px;position:relative}
.done .tick::after{content:"";position:absolute;left:21px;top:20px;width:18px;height:10px;border-left:3px solid var(--gold);border-bottom:3px solid var(--gold);transform:rotate(-45deg)}
.done h2{font-size:30px}
.done p{color:var(--muted);max-width:520px;margin:12px auto 0}
.done ol{text-align:left;max-width:460px;margin:26px auto;display:grid;gap:10px;padding-left:20px;color:var(--muted);font-size:15px}
.done .row{display:flex;gap:12px;justify-content:center;flex-wrap:wrap;margin-top:8px}
.briefbox{display:none;margin-top:20px;text-align:left}
@media(max-width:900px){.ob{padding-top:104px}.ob-grid{grid-template-columns:1fr;gap:28px}.ob-side{position:static}.stepper{display:none}.panel{padding:24px 20px}.fields{grid-template-columns:1fr}.review div{grid-template-columns:1fr;gap:2px}}
</style>
</head>
<body>
{{NAV}}

<main class="ob">
  <div class="wrap ob-grid">
    <aside class="ob-side">
      <span class="eyebrow">Onboarding brief</span>
      <h1>Let's build your <span class="gold">site</span>.</h1>
      <p>A short guided brief, about ten minutes. Everything here goes straight to the team designing your site.</p>
      <div class="status" id="status"><i></i><div><b id="statusTitle">Plan: Artist Site</b><span id="statusText"></span></div></div>
      <ol class="stepper" id="stepper"></ol>
    </aside>

    <section class="card panel" aria-live="polite">
      <div class="bar"><i id="bar"></i></div>
      <div class="alert" id="alert" role="alert"></div>
      <form id="form" novalidate></form>
      <noscript><p class="lead">This form needs JavaScript. You can also <a class="gold" href="{{BOOK}}">book a call</a> and we'll take your brief there.</p></noscript>
    </section>
  </div>
</main>

{{FOOTER}}

<script id="offer-config" type="application/json">{{CONFIG_JSON}}</script>
<script>
(function(){
  var cfg={};try{cfg=JSON.parse(document.getElementById('offer-config').textContent)}catch(e){}
  var params={};window.location.search.replace(/^\?/,'').split('&').forEach(function(p){if(!p)return;var kv=p.split('=');params[decodeURIComponent(kv[0])]=decodeURIComponent((kv[1]||'').replace(/\+/g,' '))});
  var plan=params.plan==='site-funnel'?'site-funnel':'site';
  var paid=!!(params.session_id||params.paid==='1');
  var planName=plan==='site-funnel'?'Artist Site + Funnel':'Artist Site';
  var stripeLink=(cfg.stripe||{})[plan==='site-funnel'?'siteFunnel':'site'];
  var hasStripe=!!stripeLink&&/^https:\/\//.test(stripeLink);

  document.getElementById('nav').querySelector('#navBurger').addEventListener('click',function(){var n=document.getElementById('nav');this.setAttribute('aria-expanded',n.classList.toggle('open'))});

  var st=document.getElementById('status');
  document.getElementById('statusTitle').textContent='Plan: '+planName;
  if(paid){st.classList.add('paid');document.getElementById('statusText').textContent='Thanks for checking out. Stripe emails your receipt.'}
  else{document.getElementById('statusText').textContent=hasStripe?'Brief first, secure checkout right after.':'Brief first. We’ll email your secure checkout link.'}

  /* ---- schema ---- */
  var steps=[
    {t:'About you',lead:'Who we’re building for and where to reach you.',f:[
      {n:'artistName',l:'Artist / stage name',req:1,ph:'The name the site is built around'},
      {n:'contactName',l:'Your name',req:1,ph:'Who we’ll be talking to'},
      {n:'email',l:'Email',req:1,type:'email',ph:'you@example.com'},
      {n:'phone',l:'Phone (optional)',type:'tel',ph:'For launch-day questions only'},
      {n:'discipline',l:'What you make',req:1,ph:'e.g. R&B artist, producer, painter, filmmaker'},
      {n:'location',l:'Based in',ph:'City, country'}]},
    {t:'Your brand',lead:'The site should look like your world. Show us what that is.',f:[
      {n:'vibe',l:'Describe your look and tone',req:1,area:1,full:1,ph:'A few sentences: mood, era, textures, words you’d use for your visuals.'},
      {n:'colours',l:'Brand colours or fonts (if you have them)',ph:'Hex codes, font names, or “match my latest cover”'},
      {n:'references',l:'Sites or artists whose visuals you love',ph:'2–3 links or names'},
      {n:'assets',l:'Link to your assets folder',full:1,type:'url',ph:'Drive / Dropbox link with logo, press photos, cover art',hint:'Make sure the link is viewable by anyone who has it.'}]},
    {t:'Your domain',lead:'Your first year is included. Tell us the name you want.',f:[
      {n:'ownsDomain',l:'Do you already own a domain?',radio:['No, register one for me','Yes, connect the one I own'],full:1,req:1},
      {n:'domain1',l:'First choice',req:1,ph:'yourname.com'},
      {n:'domain2',l:'Backup choice',ph:'In case the first is taken'},
      {n:'domain3',l:'Second backup',ph:'Optional'}]},
    {t:'Your platforms',lead:'Paste the links you want on the site. Skip any you don’t use.',f:[
      {n:'spotify',l:'Spotify',type:'url',ph:'https://open.spotify.com/artist/…'},
      {n:'appleMusic',l:'Apple Music',type:'url',ph:'https://music.apple.com/…'},
      {n:'youtube',l:'YouTube',type:'url',ph:'https://youtube.com/@…'},
      {n:'soundcloud',l:'SoundCloud / Bandcamp',type:'url',ph:'https://…'},
      {n:'instagram',l:'Instagram',ph:'@handle or link'},
      {n:'tiktok',l:'TikTok',ph:'@handle or link'},
      {n:'otherLinks',l:'Anything else',area:1,full:1,ph:'Store, tickets, portfolio, Twitch, X, newsletter… one per line'}]},
    {t:'Catalogue & accolades',lead:'The work and the proof. Rough notes are fine; we write it up.',f:[
      {n:'featured',l:'Releases or pieces to feature',req:1,area:1,full:1,ph:'Links to the 3–8 releases, videos or works you want embedded, most important first.'},
      {n:'accolades',l:'Accolades, press and credits',area:1,full:1,ph:'Awards, nominations, placements, features, notable shows, collaborations. Add links where you have them.'},
      {n:'stats',l:'Numbers worth pitching',area:1,ph:'Monthly listeners, followers, total streams, views…'},
      {n:'partners',l:'Brands you’ve worked with',area:1,ph:'Past partnerships, sponsors, sync placements'}]},
    {t:'Finishing touches',lead:'Last details, then it’s in our hands.',f:[
      {n:'inquiryEmail',l:'Where should site inquiries go?',type:'email',ph:'Booking / management email',hint:'Leave blank to use the email above.'},
      {n:'deadline',l:'Any date we should hit?',ph:'Release, tour or announcement date'},
      {n:'notes',l:'Anything else we should know',area:1,full:1,ph:'Must-haves, things to avoid, context that helps.'}]}
  ];
  if(plan==='site-funnel'){steps[5].f.splice(2,0,
    {n:'funnelGoal',l:'What should the email funnel do first?',area:1,full:1,ph:'e.g. grow a fan list before the next release, handle booking requests, capture brand inquiries.'},
    {n:'funnelSender',l:'Name and email your fans should see',ph:'e.g. Your Name <hello@yourname.com>'});}

  var data={},cur=0,form=document.getElementById('form'),alertBox=document.getElementById('alert');
  var total=steps.length+1; /* + review */

  function el(tag,attrs,kids){var e=document.createElement(tag);for(var k in attrs||{}){if(k==='text')e.textContent=attrs[k];else e.setAttribute(k,attrs[k])}(kids||[]).forEach(function(c){e.appendChild(c)});return e}

  function stepper(){
    var s=document.getElementById('stepper');s.textContent='';
    steps.concat([{t:'Review & send'}]).forEach(function(x,i){
      s.appendChild(el('li',{'class':i===cur?'on':(i<cur?'done':'')},[el('span',{text:String(i+1)}),document.createTextNode(x.t)]));
    });
    document.getElementById('bar').style.width=Math.round((cur)/(total)*100)+'%';
  }

  function field(f){
    var w=el('div',{'class':'field'+(f.full?' full':''),'data-n':f.n});
    if(f.radio){
      w.appendChild(el('label',{text:f.l}));
      var c=el('div',{'class':'choice',role:'radiogroup','aria-label':f.l});
      f.radio.forEach(function(o){var i=el('input',{type:'radio',name:f.n,value:o});if(data[f.n]===o)i.checked=true;c.appendChild(el('label',{},[i,document.createTextNode(o)]))});
      w.appendChild(c);
    }else{
      w.appendChild(el('label',{'for':'f-'+f.n,text:f.l}));
      var i=el(f.area?'textarea':'input',{id:'f-'+f.n,name:f.n,'class':f.area?'textarea':'input',placeholder:f.ph||''});
      if(!f.area)i.setAttribute('type',f.type==='email'?'email':(f.type==='tel'?'tel':'text'));
      if(f.type==='url')i.setAttribute('inputmode','url');
      if(f.n==='email')i.setAttribute('autocomplete','email');
      if(f.req)i.setAttribute('aria-required','true');
      i.value=data[f.n]||'';w.appendChild(i);
    }
    if(f.hint)w.appendChild(el('span',{'class':'hint',text:f.hint}));
    w.appendChild(el('span',{'class':'msg'}));
    return w;
  }

  function collect(){
    if(cur>=steps.length)return;
    steps[cur].f.forEach(function(f){
      if(f.radio){var c=form.querySelector('input[name="'+f.n+'"]:checked');data[f.n]=c?c.value:''}
      else{var i=form.querySelector('[name="'+f.n+'"]');if(i)data[f.n]=i.value.trim()}
    });
  }
  function validate(){
    var ok=true,first=null;
    steps[cur].f.forEach(function(f){
      var w=form.querySelector('[data-n="'+f.n+'"]'),v=data[f.n]||'',m='';
      if(f.req&&!v)m='This one is required.';
      else if(v&&f.type==='email'&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))m='That email doesn’t look right.';
      else if(v&&f.type==='url'&&!/^https?:\/\/\S+\.\S+/.test(v))m='Paste the full link, starting with https://';
      else if(v&&/^domain/.test(f.n)&&!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(v.replace(/^https?:\/\//,'').replace(/\/$/,'')))m='Enter a domain like yourname.com';
      w.classList.toggle('err',!!m);w.querySelector('.msg').textContent=m;
      if(m){ok=false;if(!first)first=w}
    });
    if(first){var t=first.querySelector('input,textarea');if(t)t.focus()}
    return ok;
  }

  function render(){
    alertBox.style.display='none';form.textContent='';stepper();
    if(cur<steps.length){
      var s=steps[cur];
      form.appendChild(el('span',{'class':'eyebrow',text:'Step '+(cur+1)+' of '+total}));
      form.appendChild(el('h2',{text:s.t,style:'margin-top:10px'}));
      form.appendChild(el('p',{'class':'lead',text:s.lead}));
      form.appendChild(el('div',{'class':'fields'},s.f.map(field)));
      var back=el('button',{type:'button','class':'btn btn-ghost',text:'Back'});if(cur===0)back.style.visibility='hidden';
      back.addEventListener('click',function(){collect();cur--;render();window.scrollTo(0,0)});
      form.appendChild(el('div',{'class':'actions'},[back,el('button',{type:'submit','class':'btn btn-gold',text:'Continue →'})]));
    }else{
      form.appendChild(el('span',{'class':'eyebrow',text:'Step '+total+' of '+total}));
      form.appendChild(el('h2',{text:'Review & send',style:'margin-top:10px'}));
      form.appendChild(el('p',{'class':'lead',text:'Check it over. You can go back and change anything.'}));
      var dl=el('dl',{'class':'review'});
      steps.forEach(function(s){s.f.forEach(function(f){if(data[f.n])dl.appendChild(el('div',{},[el('dt',{text:f.l}),el('dd',{text:data[f.n]})]))})});
      form.appendChild(dl);
      var cb=el('input',{type:'checkbox',id:'consent'});
      form.appendChild(el('label',{'class':'consent','for':'consent'},[cb,document.createTextNode('I confirm I have the rights to the music, artwork and images I’m sharing, and I’m happy for DGTL to contact me about this project.')]));
      var back2=el('button',{type:'button','class':'btn btn-ghost',text:'Back'});
      back2.addEventListener('click',function(){cur--;render();window.scrollTo(0,0)});
      form.appendChild(el('div',{'class':'actions'},[back2,el('button',{type:'submit','class':'btn btn-gold',id:'send',text:'Send My Brief →'})]));
    }
    var f1=form.querySelector('input:not([type=radio]):not([type=checkbox]),textarea');if(f1&&cur>0&&cur<steps.length)f1.focus();
  }

  function briefText(){
    var out=['DGTL ARTIST SITES — ONBOARDING BRIEF','Plan: '+planName,'Checkout: '+(paid?'complete'+(params.session_id?' ('+params.session_id+')':''):'not yet paid'),''];
    steps.forEach(function(s){out.push('## '+s.t);s.f.forEach(function(f){if(data[f.n])out.push(f.l+': '+data[f.n])});out.push('')});
    return out.join('\n');
  }

  function finish(sent){
    document.getElementById('bar').style.width='100%';
    alertBox.style.display='none';
    document.getElementById('stepper').querySelectorAll('li').forEach(function(l){l.className='done'});
    form.textContent='';
    var d=el('div',{'class':'done'});
    d.appendChild(el('div',{'class':'tick'}));
    var name=data.artistName||'you';
    if(sent){
      d.appendChild(el('h2',{text:paid?'You’re in build.':'Brief received.'}));
      d.appendChild(el('p',{text:paid?'Thanks, '+name+'. Your brief is with our design team.':'Thanks, '+name+'. One step left: checkout.'}));
      var ol=el('ol');
      (paid?['We review your brief and assets and confirm your domain.','You get a private preview link within '+cfg.terms.buildDays+' business days.','You send changes, we refine, then we launch on your domain.']
           :[hasStripe?'Complete your secure checkout below.':'We’ll email your secure checkout link to '+data.email+'.','Your build starts as soon as payment clears.','You get a private preview link within '+cfg.terms.buildDays+' business days of that.']
      ).forEach(function(t){ol.appendChild(el('li',{text:t}))});
      d.appendChild(ol);
    }else{
      d.appendChild(el('h2',{text:'One more step to send it.'}));
      d.appendChild(el('p',{text:'Your brief is ready. Send it to us by email with the button below, or copy it and send it however you like.'}));
    }
    var row=el('div',{'class':'row'});
    if(!sent){
      if(cfg.intakeEmail)row.appendChild(el('a',{'class':'btn btn-gold',href:'mailto:'+cfg.intakeEmail+'?subject='+encodeURIComponent('Artist Site brief — '+(data.artistName||''))+'&body='+encodeURIComponent(briefText()),text:'Email My Brief →'}));
      var cp=el('button',{type:'button','class':'btn btn-ghost',text:'Copy brief'});
      cp.addEventListener('click',function(){var box=document.getElementById('briefbox');box.style.display='block';var ta=box.querySelector('textarea');ta.select();if(navigator.clipboard)navigator.clipboard.writeText(ta.value).then(function(){cp.textContent='Copied'},function(){})});
      row.appendChild(cp);
    }
    if(!paid&&hasStripe)row.appendChild(el('a',{'class':'btn btn-gold',href:stripeLink+(stripeLink.indexOf('?')>-1?'&':'?')+'prefilled_email='+encodeURIComponent(data.email||''),text:'Go to Checkout →'}));
    row.appendChild(el('a',{'class':'btn btn-ghost',href:cfg.bookCall,text:'Book a Call'}));
    d.appendChild(row);
    var bb=el('div',{'class':'briefbox field',id:'briefbox'},[el('label',{'for':'brieftext',text:'Your brief'})]);
    var ta=el('textarea',{'class':'textarea',id:'brieftext',readonly:'readonly',style:'min-height:220px;font-size:13px'});ta.value=briefText();bb.appendChild(ta);d.appendChild(bb);
    form.appendChild(d);window.scrollTo(0,0);
  }

  form.addEventListener('submit',function(ev){
    ev.preventDefault();
    if(cur<steps.length){collect();if(!validate())return;cur++;render();window.scrollTo(0,0);return}
    if(!document.getElementById('consent').checked){alertBox.textContent='Please tick the confirmation box before sending.';alertBox.style.display='block';return}
    var btn=document.getElementById('send');
    if(!cfg.intakeEndpoint){finish(false);return}
    btn.disabled=true;btn.textContent='Sending…';
    var utm={};Object.keys(params).forEach(function(k){if(/^utm_/.test(k))utm[k]=params[k]});
    var payload={source:'artist-sites-intake',plan:plan,paid:paid,stripeSessionId:params.session_id||null,utm:utm,submittedAt:new Date().toISOString(),brief:data,briefText:briefText()};
    fetch(cfg.intakeEndpoint,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(payload)})
      .then(function(r){if(!r.ok)throw new Error(r.status);finish(true)})
      .catch(function(){btn.disabled=false;btn.textContent='Send My Brief →';alertBox.textContent='We couldn’t send that just now. Your answers are still here: try again, or use the email option.';alertBox.style.display='block';
        var alt=el('button',{type:'button','class':'btn btn-ghost',text:'Use email instead',style:'margin-top:12px;display:flex'});alt.addEventListener('click',function(){finish(false)});alertBox.appendChild(alt)});
  });

  render();
})();
</script>
</body>
</html>
