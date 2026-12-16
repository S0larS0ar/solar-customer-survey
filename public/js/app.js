/* Solar System Confidence Check: page behaviour
   Needs questions.js loaded first (it defines window.SURVEY). */
(function(){
"use strict";

var Q = window.SURVEY.QUESTIONS;
var FORM_VERSION = window.SURVEY.FORM_VERSION;

/* ---- The guide PDF (the same file is attached to the customer email) ---- */
var GUIDE_URL = "guide/solar-guide.pdf";

/* ---- GoHighLevel ----
   Responses are sent to GHL by the email function (netlify/functions/submission-created.js),
   after Netlify's spam and reCAPTCHA checks. Nothing about GHL is in this page. */

/* ---- Stats ----
   Live survey totals come from the stats function. Charts only appear once STATS_MIN responses exist.
   Portal stats come from portal-stats.json (made with tools/stats-builder.html). */
var STATS_URL = "/.netlify/functions/stats";
var PORTAL_URL = "portal-stats.json";
var STATS_MIN = 10;

/* ---- Google reCAPTCHA (checkbox) ---- */
var RECAPTCHA_SITE_KEY = "6Lc86yguAAAAAI805LzuQpzQOGHIb6ao3a7tkCiN";   // ON. Set to "" to switch off (and remove data-netlify-recaptcha from the form tag)
var captchaId = null, captchaLoading = false;

var answers = {};   // question id -> option index
var idx = 0;

var $ = function(id){return document.getElementById(id);};
var screens = ["intro","quiz","contact","result","stats"];

/* ---- Browser back/forward ----
   Each screen (and each question) is saved in the browser's history, so the browser's
   back and forward buttons (and swiping back on a phone) move through the survey.
   started: the person has pressed Start on this page load (answers exist in memory)
   resultShown: the result screen has been filled in
   done: their details were sent, so going back into the form returns to the start instead */
var started = false, resultShown = false, done = false;

/* GHL contact ID from an outreach email link (?cid=...). The submit function updates that contact,
   so answers land on the right person even if they type a different email. Only the ID is in the
   link: no email or name in the URL. */
var CONTACT_ID = (function(){
  try { var v = new URLSearchParams(location.search).get("cid") || ""; return /^[A-Za-z0-9]{10,40}$/.test(v) ? v : ""; }
  catch(e){ return ""; }
})();
$("f-cid").value = CONTACT_ID;
var canHistory = !!(window.history && history.pushState);

function show(name, nav){
  screens.forEach(function(s){ $(s).hidden = (s !== name); });
  window.scrollTo(0,0);
  $(name).focus({preventScroll:true});
  if(nav === "none" || !canHistory) return;
  var cur = history.state || {};
  var st = {sv:1, s:name, i:idx, n:cur.n||0};
  if(nav === "replace"){ history.replaceState(st,""); return; }
  if(cur.sv && cur.s === name && cur.i === idx) return;   // already on this entry
  st.n = (cur.n||0) + 1;
  history.pushState(st,"");
}

/* On-screen Back buttons: step back through the browser history when there is a step to go back to,
   so the on-screen and browser buttons always agree. Otherwise do the same thing without history. */
function stepBack(fallback){
  var st = canHistory ? history.state : null;
  if(st && st.sv && st.n > 0) history.back(); else fallback();
}

function restart(){
  answers = {}; idx = 0; started = false; resultShown = false; done = false;
  $("sv-form").reset(); resetCaptcha();
}

function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c];});}
function pct(n,t){return t ? Math.round(n/t*100) : 0;}

function buildProgress(el,total,current){
  el.innerHTML = "";
  for(var i=0;i<total;i++){
    var s = document.createElement("span");
    if(i<current) s.className="done"; else if(i===current) s.className="now";
    el.appendChild(s);
  }
}

/* ---------- Questions ---------- */
function renderQuestion(){
  var q = Q[idx], total = Q.length + 1;
  buildProgress($("progress"),total,idx);
  $("progress").setAttribute("aria-valuenow", Math.round(idx/total*100));
  $("q-cat").textContent = q.cat;
  $("q-count").textContent = "Question "+(idx+1)+" of "+Q.length;
  $("q-title").textContent = q.text;
  var ul = $("q-opts"); ul.innerHTML = "";
  q.options.forEach(function(o,i){
    var li = document.createElement("li");
    var b = document.createElement("button");
    b.type="button"; b.className="opt"+(answers[q.id]===i?" sel":""); b.textContent=o.t;
    b.setAttribute("aria-pressed", answers[q.id]===i ? "true":"false");
    b.addEventListener("click",function(){ choose(q,i,b); });
    li.appendChild(b); ul.appendChild(li);
  });
}

function choose(q,i,btn){
  answers[q.id] = i;
  Array.prototype.forEach.call($("q-opts").querySelectorAll(".opt"),function(b){b.classList.remove("sel"); b.setAttribute("aria-pressed","false");});
  btn.classList.add("sel"); btn.setAttribute("aria-pressed","true");
  var at = idx;
  setTimeout(function(){ if(idx === at && !$("quiz").hidden) next(); },220);
}
function next(){
  idx++;
  if(idx < Q.length){ renderQuestion(); show("quiz"); }
  else { buildProgress($("progress2"),Q.length+1,Q.length); show("contact"); loadRecaptcha(); $("first_name").focus(); }
}
function back(){
  if(idx>0){ idx--; renderQuestion(); show("quiz","replace"); }
  else { show("intro","replace"); }
}

/* ---------- Fill hidden fields + send ---------- */
function picked(){
  return Q.map(function(q){ var i=answers[q.id]; return {q:q, o:(i===undefined?null:q.options[i])}; }).filter(function(x){return x.o;});
}
function fillHidden(){
  var f = $("sv-form"), lines=[];
  picked().forEach(function(x){
    f.elements[x.q.field].value = x.o.code;
    lines.push("- "+x.q.short+": "+x.o.t);
  });
  $("f-answers").value = lines.join("\n");
  $("f-version").value = FORM_VERSION;
  $("f-cid").value = CONTACT_ID;
}

function post(form){
  var body = new URLSearchParams(new FormData(form)).toString();
  return fetch("/",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:body})
    .then(function(res){ if(!res.ok) throw new Error("HTTP "+res.status); });
}

/* ---------- Result ---------- */
function renderResult(name,sent){
  resultShown = true; done = !!sent;
  $("result-title").textContent = "Thanks, "+name+". Here’s what your answers mean";
  $("guide-link").href = GUIDE_URL;
  var ul = $("answers"); ul.innerHTML = "";
  picked().forEach(function(x){
    var li = document.createElement("li");
    if(x.o.good) li.className = "good";
    li.innerHTML = '<span class="a-cat">'+esc(x.q.cat)+'</span><span class="a-q">'+esc(x.q.text)+'</span>'+
      '<span class="a-you">You said: <b>'+esc(x.o.t)+'</b></span><span class="a-tip">'+esc(x.o.tip)+'</span>';
    ul.appendChild(li);
  });

  var s = $("sent");
  if(sent){
    s.className="sent";
    s.textContent="We’re emailing you a copy of this with your free guide. If it doesn’t arrive within a few minutes, please check your junk folder.";
  } else {
    s.className="sent fail";
    s.innerHTML="Your answers are below, but we couldn’t send your details to Industrias just now, so the email may not arrive. <button type=\"button\" class=\"btn-link\" id=\"retry\">Go back and try again</button>";
    $("retry").addEventListener("click",function(){ resetCaptcha(); show("contact"); });
  }
  show("result");
}

/* ---------- Stats screen ---------- */
function getJSON(url){
  return fetch(url+(url.indexOf("?")>-1?"&":"?")+"t="+Date.now(),{cache:"no-store"})
    .then(function(r){ if(!r.ok) throw new Error("HTTP "+r.status); return r.json(); })
    .catch(function(){ return null; });
}

function openStats(nav){
  $("portal-body").innerHTML = "";
  $("stats-body").innerHTML = "<p>Loading…</p>";
  show("stats",nav);
  Promise.all([getJSON(PORTAL_URL),getJSON(STATS_URL)]).then(function(r){
    renderPortal(r[0]);
    renderSurveyStats(r[1]);
  });
}

function fmtDate(s){
  var d = new Date(s); if(!s || isNaN(d)) return "";
  return d.toLocaleDateString("en-AU",{day:"numeric",month:"short",year:"numeric"});
}

function barsHtml(bars){
  return bars.map(function(b){
    var w = Math.max(0,Math.min(100,Number(b.value)||0));
    return '<div class="bar-row'+(b.mine?' mine':'')+'"><div class="bar-top"><span>'+esc(b.label)+(b.mine?' <span class="you">You</span>':'')+'</span><span class="v">'+esc(b.display!=null?b.display:Math.round(w)+'%')+'</span></div>'+
      '<div class="bar-track" role="img" aria-label="'+esc(b.label)+': '+esc(b.display!=null?b.display:Math.round(w)+' percent')+'"><div class="bar-fill" style="width:'+Math.max(w,1)+'%"></div></div></div>';
  }).join("");
}

/* Stats from the customer portal spreadsheet (portal-stats.json) */
function renderPortal(p){
  var el = $("portal-body");
  if(!p || (!(p.headlines||[]).length && !(p.charts||[]).length)){ el.innerHTML=""; return; }
  var kpis = (p.headlines||[]).map(function(h){
    return '<div class="kpi"><b>'+esc(h.value)+'</b><span>'+esc(h.label)+'</span>'+(h.note?'<small>'+esc(h.note)+'</small>':'')+'</div>';
  }).join("");
  var charts = (p.charts||[]).map(function(c){
    return '<div class="chart-card"><h3>'+esc(c.title)+'</h3>'+(c.sub?'<p class="sub">'+esc(c.sub)+'</p>':'')+barsHtml(c.bars||[])+'</div>';
  }).join("");
  var foot = [p.source ? "Source: "+esc(p.source)+"." : "", fmtDate(p.updated) ? "Updated "+fmtDate(p.updated)+"." : ""].join(" ").trim();
  el.innerHTML = '<h3 class="section-title">'+esc(p.title||"What we see across our customers’ systems")+'</h3>'+
    (p.intro?'<p>'+esc(p.intro)+'</p>':'')+
    (kpis?'<div class="kpis">'+kpis+'</div>':'')+charts+
    (foot?'<p class="stats-foot">'+foot+'</p>':'');
}

/* Live totals from everyone who has taken this survey */
function renderSurveyStats(d){
  var el = $("stats-body");
  var head = '<h3 class="section-title">How other people answered this check</h3>';
  if(!d || !d.total || d.total < STATS_MIN){
    el.innerHTML = head+'<div class="sent">We’re still collecting answers. These charts will appear once enough people have taken the check. Please check back soon.</div>';
    return;
  }
  var cards = Q.map(function(q){
    var qs = (d.questions||{})[q.id]; if(!qs || !qs.of) return "";
    var mine = answers[q.id]!==undefined ? q.options[answers[q.id]].code : "";
    var bars = q.options.map(function(o){
      var n = (qs.counts||{})[o.code]||0;
      return {label:o.t,value:n/qs.of*100,display:pct(n,qs.of)+"%",mine:o.code===mine};
    });
    return '<div class="chart-card"><h3>'+esc(q.text)+'</h3>'+barsHtml(bars)+'</div>';
  }).join("");
  var gaps = d.at_least_one_gap!=null ? '<div class="kpi"><b>'+pct(d.at_least_one_gap,d.total)+'%</b><span>weren’t sure about at least one area</span></div>' : "";
  el.innerHTML = head+'<div class="kpis"><div class="kpi"><b>'+d.total+'</b><span>people have taken the check</span></div>'+gaps+'</div>'+cards+
    '<p class="stats-foot">These numbers are anonymous totals and a general guide only.'+(fmtDate(d.generated)?' Updated '+fmtDate(d.generated)+'.':'')+'</p>';
}

/* ---------- reCAPTCHA ---------- */
function captchaMsg(t){ var e=$("captcha-err"); e.textContent=t; e.hidden=!t; }
window.svRecaptchaReady = function(){ renderCaptcha(); };
function renderCaptcha(){
  if(captchaId!==null || !window.grecaptcha || !window.grecaptcha.render) return;
  captchaId = window.grecaptcha.render($("recaptcha-box"),{
    sitekey:RECAPTCHA_SITE_KEY,
    size:($("sv-form").clientWidth<330 ? "compact" : "normal"),
    callback:function(){ captchaMsg(""); },
    "expired-callback":function(){ captchaMsg("The security check expired. Please tick the box again."); }
  });
}
function loadRecaptcha(){
  if(!RECAPTCHA_SITE_KEY) return;
  $("captcha-wrap").hidden = false;
  Array.prototype.forEach.call(document.querySelectorAll(".rc-note"),function(n){ n.hidden=false; });
  if(window.grecaptcha && window.grecaptcha.render){ renderCaptcha(); return; }
  if(captchaLoading) return;
  captchaLoading = true;
  var s = document.createElement("script");
  s.src = "https://www.google.com/recaptcha/api.js?onload=svRecaptchaReady&render=explicit";
  s.async = true; s.defer = true;
  s.onerror = function(){ captchaLoading=false; captchaMsg("The security check didn’t load. Please check your connection, then refresh the page and try again."); };
  document.head.appendChild(s);
}
function captchaPassed(){
  if(!RECAPTCHA_SITE_KEY) return true;
  if(captchaId===null || !window.grecaptcha){ captchaMsg("The security check hasn’t loaded yet. Please wait a moment, or refresh the page and try again."); loadRecaptcha(); return false; }
  if(!window.grecaptcha.getResponse(captchaId)){ captchaMsg("Please tick “I’m not a robot” before continuing."); return false; }
  captchaMsg(""); return true;
}
function resetCaptcha(){ if(captchaId!==null && window.grecaptcha){ window.grecaptcha.reset(captchaId); } }

/* ---------- Events ---------- */
$("start").addEventListener("click",function(){ restart(); started=true; renderQuestion(); show("quiz"); });
$("back").addEventListener("click",function(){ stepBack(back); });
$("back2").addEventListener("click",function(){ stepBack(function(){ idx=Q.length-1; renderQuestion(); show("quiz","replace"); }); });

$("sv-form").addEventListener("submit",function(e){
  e.preventDefault();
  if(!captchaPassed()) return;
  var form = e.target;
  fillHidden();
  var btn = $("submit-btn"), label = btn.textContent;
  btn.disabled = true; btn.textContent = "Sending…";
  var name = form.elements["first_name"].value.trim();
  post(form).then(function(){ return true; },function(){ return false; }).then(function(ok){
    btn.disabled=false; btn.textContent=label;
    resetCaptcha();
    renderResult(name,ok);
  });
});

$("see-stats").addEventListener("click",function(){ openStats(); });
$("stats-back").addEventListener("click",function(){ stepBack(function(){ show("result","replace"); }); });
$("retake").addEventListener("click",function(){ restart(); show("intro"); });

/* Browser back/forward: show the screen saved in that history entry */
window.addEventListener("popstate",function(e){
  var st = e.state;
  if(!st || !st.sv){ show("intro","none"); return; }
  var s = st.s;
  if(s !== "intro" && !started){ show("intro","replace"); return; }          // e.g. after a page refresh
  if(done && (s === "quiz" || s === "contact")){ restart(); show("intro","replace"); return; }  // already sent
  if((s === "result" || s === "stats") && !resultShown){ show("intro","replace"); return; }
  if(s === "quiz"){ idx = Math.max(0,Math.min(st.i||0,Q.length-1)); renderQuestion(); show("quiz","none"); }
  else if(s === "contact"){ idx = Q.length; buildProgress($("progress2"),Q.length+1,Q.length); show("contact","none"); loadRecaptcha(); }
  else if(s === "stats"){ openStats("none"); }
  else { show(s,"none"); }
});

/* Label the page's first history entry as the intro screen */
if(canHistory){
  var first = history.state || {};
  history.replaceState({sv:1, s:"intro", i:0, n:(first.sv && first.n) || 0},"");
}
})();
