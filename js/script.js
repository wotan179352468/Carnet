'use strict';
const KEY='carnet-anime',$=id=>document.getElementById(id);
const normed=new Map(),norm=s=>{s=s||'';let r=normed.get(s);if(r===undefined)normed.set(s,r=s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/’/g,"'").toLowerCase());return r};
const clean=c=>c.flat().filter(x=>x!=null&&x!==false&&x!=='');
const h=(t,p,...c)=>{const e=document.createElement(t);Object.assign(e,p);e.append(...clean(c));return e};
const btn=(t,f,c)=>h('button',{type:'button',textContent:t,onclick:f,className:c||''});
const OPT={year:[['','Toutes les années'],['new','Récents (2023+)'],['mid','2010 à 2022'],['old','Classiques (avant 2010)']],len:[['','Toutes les durées'],['short','Courts (13 ép. max)'],['mid','Moyens (14 à 26)'],['long','Longs (plus de 26)']]};
const MIN={h:[['','Toutes mes notes'],['8','4 ★ et plus'],['6','3 ★ et plus']],d:[['','Toutes les notes'],['70','7/10 et plus'],['80','8/10 et plus']]};
const bar=(p,box,on)=>box.replaceChildren(...[['year',OPT.year],['len',OPT.len],['min',MIN[p]]].map(([k,o])=>{const s=h('select',{id:p+k,onchange:on});s.setAttribute('aria-label','Filtrer par '+{year:'année',len:'durée',min:'note'}[k]);s.append(...o.map(([v,t])=>h('option',{value:v,textContent:t})));return s}));
const okYear=(y,f)=>!f||(!!y&&(f==='new'?y>=2023:f==='mid'?y>=2010&&y<=2022:y<2010));
const okLen=(n,f)=>!f||(n>0&&(f==='short'?n<=13:f==='mid'?n>13&&n<=26:n>26));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const say=t=>{$('msg').textContent=t};
const FR={Action:'Action',Adventure:'Aventure',Comedy:'Comédie',Drama:'Drame',Ecchi:'Ecchi',Fantasy:'Fantasy',Horror:'Horreur','Mahou Shoujo':'Magical girl',Mecha:'Mecha',Music:'Musique',Mystery:'Mystère',Psychological:'Psychologique',Romance:'Romance','Sci-Fi':'Science-fiction','Slice of Life':'Tranche de vie',Sports:'Sport',Supernatural:'Surnaturel',Thriller:'Thriller'};
const fr=g=>FR[g]||g, STATUS=['Terminé','À voir','En pause','Abandonné'];

/* ---------- stockage : écriture différée, un seul rendu par image ---------- */
let items={},broken=false,dirty=0,raf=0;
try{items=JSON.parse(localStorage.getItem(KEY))||{}}catch(e){broken=true;say('Carnet illisible : rien ne sera écrasé.')}
function persist(){clearTimeout(dirty);dirty=0;if(!broken)try{localStorage.setItem(KEY,JSON.stringify(items))}catch(e){say('Impossible d’enregistrer sur cet appareil.')}}
const schedule=()=>{raf||(raf=requestAnimationFrame(()=>{raf=0;render()}))};
function save(){dirty||(dirty=setTimeout(persist,300));schedule();setTimeout(sync,500)}
addEventListener('pagehide',()=>dirty&&persist());
document.addEventListener('visibilitychange',()=>document.hidden&&dirty&&persist());

/* ---------- AniList : requêtes légères pour les listes, complètes pour une fiche ---------- */
const L='id title{romaji english native} synonyms format episodes seasonYear averageScore genres coverImage{large} relations{edges{relationType node{type format}}}';
const FULL=L+' description seasonYear duration averageScore studios(isMain:true){nodes{name}} staff(sort:RELEVANCE,perPage:8){edges{role node{name{full}}}} rankings{rank type allTime} nextAiringEpisode{episode airingAt} relations{edges{relationType node{id type format}}}';
/* Services externes : délai maximal, nouvel essai, copie de secours */
const why=e=>!navigator.onLine?'Tu es hors ligne.':e===429?'AniList est très sollicité, réessaie dans une minute.':'AniList ne répond pas.';
async function net(url,opt={},tries=2){
  for(let i=1;;i++){
    try{const r=await fetch(url,{...opt,signal:AbortSignal.timeout?.(10000)});if(!r.ok)throw r.status;return await r.json()}
    catch(e){if(i>=tries||!navigator.onLine||(typeof e==='number'&&e<500))throw e;await wait(1200)}
  }
}
const hash=t=>{let x=5381;for(const c of t)x=(x*33^c.charCodeAt(0))>>>0;return x};
let cacheP;
const store=()=>cacheP||=(async()=>{try{const c=await caches.open('carnet-anilist');c.keys().then(k=>k.slice(0,-150).forEach(x=>c.delete(x)));return c}catch(e){return null}})();
async function gql(q,v){
  const body=JSON.stringify({query:q,variables:v}),key='https://cache.local/'+hash(body),c=await store();
  try{
    const j=await net('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json'},body});
    if(!j.data)throw 0;
    c?.put(key,new Response(JSON.stringify(j.data))).catch(()=>{});
    if($('msg').textContent.endsWith('enregistrées.'))say('');
    return j.data;
  }catch(e){
    const old=await c?.match(key);if(!old)throw e;
    say(why(e)+' Affichage des dernières données enregistrées.');return old.json();
  }
}
/* Accessibilité : garder le focus après un redessin, activer avec Entrée ou Espace */
const keep=(box,nodes)=>{const q='button,input',i=[...box.querySelectorAll(q)].indexOf(document.activeElement);box.replaceChildren(...nodes);if(i>=0)box.querySelectorAll(q)[i]?.focus({preventScroll:true})};
const onKey=f=>e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('article')){e.preventDefault();if(!e.repeat)f(e)}};
const asButton=(el,label)=>{el.setAttribute('role','button');el.setAttribute('aria-label',label)};
const memo=(map,key,make)=>{if(!map.has(key))map.set(key,make().catch(e=>{map.delete(key);throw e}));return map.get(key)};
const fulls=new Map(),finds=new Map(),chains=new Map();
const byId=i=>memo(fulls,i,async()=>(await gql('query($i:Int){Media(id:$i){'+FULL+'}}',{i})).Media);
const find=(s,p=1)=>memo(finds,s+'|'+p,async()=>(await gql('query($s:String,$p:Int){Page(page:$p,perPage:15){media(search:$s,type:ANIME,isAdult:false){'+L+'}}}',{s,p})).Page.media);
const SEASON=['TV','ONA','TV_SHORT'],isTV=m=>SEASON.includes(m.format);
const isSequel=m=>m.relations.edges.some(e=>e.relationType==='PREQUEL'&&e.node.type==='ANIME'&&SEASON.includes(e.node.format));
const nameOf=m=>m.title.english||m.title.romaji;
const names=m=>[m.title.english,m.title.romaji,m.title.native,...m.synonyms].filter(Boolean).map(norm);
const series=m=>memo(chains,m.id,async()=>{
  const seen=new Map(),q=[await byId(m.id)];seen.set(q[0].id,q[0]);
  while(q.length&&seen.size<15){
    const next=q.shift().relations.edges.filter(e=>['PREQUEL','SEQUEL'].includes(e.relationType)&&e.node.type==='ANIME'&&SEASON.includes(e.node.format)&&!seen.has(e.node.id));
    for(const n of await Promise.all(next.map(e=>byId(e.node.id))))if(!seen.has(n.id)){seen.set(n.id,n);q.push(n)}
  }
  return [...seen.values()].filter(isTV).sort((a,b)=>(a.seasonYear||9999)-(b.seasonYear||9999)||a.id-b.id);
});
async function build(m){
  let base=await byId(m.id),bounds=[base.episodes||1],ids=[base.id];
  if(isTV(base)){const tv=await series(base);ids=tv.length?tv.map(x=>x.id):ids;base=tv[0]||base;bounds=tv.map(x=>x.episodes||0).filter(Boolean);if(!bounds.length)bounds=[0]}
  const total=bounds.reduce((a,b)=>a+b,0);
  const author=[...new Set(base.staff.edges.filter(e=>/^Original (Creator|Story)/.test(e.role)).map(e=>e.node.name.full))].join(', ');
  return {title:nameOf(base),img:base.coverImage.large,total:String(total||''),info:{ready:true,mid:base.id,ids,bounds,native:base.title.native||'',author,
    studio:base.studios.nodes.map(s=>s.name).join(', '),genres:base.genres,synopsis:(base.description||'').replace(/<[^>]+>/g,''),
    year:base.seasonYear,duration:base.duration,score:base.averageScore,rank:(base.rankings.find(r=>r.type==='POPULAR'&&r.allTime)||{}).rank,format:base.format}};
}
const make=(b,status,note)=>({title:b.title,img:b.img,total:b.total,info:b.info,status:status||'À voir',score:'',seen:'',note:note||'',at:Date.now(),eps:{},fav:false,cols:[]});
const has=t=>Object.values(items).some(a=>norm(a.title)===norm(t));
const newId=()=>'a'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);

/* ---------- notes et étoiles (un seul écouteur de clic, pas de fonction par bouton) ---------- */
const means=new WeakMap();
const note=a=>{const e=a.eps||{};let m=means.get(e);if(m===undefined){const v=Object.values(e);m=v.length?v.reduce((x,y)=>x+ +y,0)/v.length:null;means.set(e,m)}return m??(a.score===''||a.score==null?null:+a.score)};
const fill=(v,t)=>{const s=h('span',{className:'st',textContent:t});s.dataset.s=t;s.style.setProperty('--f',Math.max(0,Math.min(v,1))*100+'%');return s};
const star=v=>fill(v,'★★★★★');
const sb=(v,n)=>{const g=h('span',{className:'stars'},[1,2,3,4,5].map(i=>{const t=fill((v-(i-1)*2)/2,'★');t.setAttribute('aria-hidden','true');const b=h('button',{type:'button'},t);b.dataset.i=i;b.setAttribute('aria-label','Épisode '+n+' : '+i+' sur 5');b.setAttribute('aria-pressed',v>(i-1)*2);return b}));g.setAttribute('role','group');g.setAttribute('aria-label','Note actuelle : '+v/2+' sur 5');return g};
const next=(cur,i)=>cur===2*i?2*i-1:cur===2*i-1?0:2*i;
const avg=a=>{const n=note(a);return n===null?'':(Math.round(n/2*10)/10+'').replace('.',',')};
const translating=new WeakSet();
/* Traduction : Google, puis MyMemory en secours */
async function french(t){
  const s=t.replace(/\(Source:[^)]*\)|\[Written by[^\]]*\]/g,'').trim();
  try{return (await net('https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=fr&dt=t&q='+encodeURIComponent(s),{},1))[0].map(x=>x[0]).join('')}
  catch(e){
    const out=[];
    for(const q of s.match(/[\s\S]{1,450}(?:\s|$)/g)||[]){
      const j=await net('https://api.mymemory.translated.net/get?langpair=en|fr&q='+encodeURIComponent(q),{},1);
      if(+j.responseStatus!==200)throw 0;out.push(j.responseData.translatedText);
    }
    if(!out.length)throw 0;return out.join(' ');
  }
}

const sims=new Map(),simsOf=id=>memo(sims,id,async()=>(await gql('query($i:Int){Media(id:$i){recommendations(perPage:12,sort:RATING_DESC){nodes{mediaRecommendation{'+L+'}}}}}',{i:id})).Media.recommendations.nodes.map(n=>n.mediaRecommendation).filter(Boolean));
let simToken=0;
async function showSimilar(mid){
  const t=++simToken,box=$('cardSim');box.replaceChildren();if(!mid)return;
  try{
    const list=(await simsOf(mid)).filter(m=>!has(nameOf(m)));if(t!==simToken||!list.length)return;
    box.replaceChildren(h('h3',{textContent:'Anime similaires'}),h('div',{className:'sims'},list.map(m=>h('button',{type:'button',onclick:()=>preview(m)},h('img',{src:m.coverImage.large,alt:'',loading:'lazy'}),h('span',{textContent:nameOf(m)})))));
  }catch(e){if(t===simToken)box.replaceChildren(h('p',{textContent:'Suggestions indisponibles pour le moment.'}))}
}
/* ---------- fiche : l'en-tête se redessine, les épisodes ne sont construits qu'une fois ---------- */
function openCard(id,pv,onAdd){
  const dlg=$('card'),get=()=>id?items[id]:pv;
  if(!get())return;
  const head=()=>{
    const a=get();if(!a){dlg.close();return}
    const i=a.info||{},bs=i.bounds||[],total=+a.total||0;
    const line=[bs.length>1&&bs.length+' saisons',total&&total+' épisodes',i.duration&&i.duration+' min'].filter(Boolean).join(' · ');
    const meta=[i.score&&'Public : '+(i.score/10).toFixed(1).replace('.',',')+'/10',i.rank&&'#'+i.rank+' populaire'].filter(Boolean).join(' · ');
    const acts=h('div',{className:'row'}),syn=h('p',{className:'syn',textContent:i.fr||(i.synopsis?'Traduction en cours…':'')});
    if(!id){const add=btn(has(a.title)?'Déjà dans la liste':'Ajouter à la liste',()=>{onAdd();add.textContent='Ajouté';add.disabled=true},'main');add.disabled=has(a.title);acts.append(add)}
    else{
      if(a.status!=='Terminé')acts.append(btn('+1 épisode',()=>{const n=Math.min((+a.seen||0)+1,total||1e9);a.seen=String(n);a.status=total&&n>=total?'Terminé':'En cours';save();head()},'main'));
      acts.append(btn(a.fav?'♥ Retirer des favoris':'♡ Ajouter aux favoris',()=>{a.fav=!a.fav;save();head()}),btn('Modifier',()=>{dlg.close();edit(id)}));
      let sure=0;const del=btn('Supprimer',()=>{if(!sure){sure=1;del.textContent='Confirmer';return}dlg.close();delete items[id];save()},'danger');acts.append(del);
    }
    keep($('cardTop'),clean([a.img&&h('img',{src:a.img,alt:''}),h('h2',{textContent:a.title}),i.native&&h('p',{textContent:i.native}),
      i.author&&h('p',{textContent:'Auteur : '+i.author}),i.studio&&h('p',{textContent:'Studio : '+i.studio}),line&&h('p',{textContent:line}),meta&&h('p',{textContent:meta}),
      h('div',{className:'tags'},(i.genres||[]).map(g=>h('span',{textContent:fr(g)}))),
      id&&h('p',{textContent:a.status+', épisode '+(a.seen||0)+(total?' sur '+total:'')}),id&&a.note&&h('p',{textContent:'Mon avis : '+a.note}),
      id&&h('p',{textContent:avg(a)?'Ma note : '+avg(a)+' sur 5':'Note chaque épisode avec les étoiles.'}),acts,
      i.synopsis&&h('p',{textContent:'Synopsis'+(i.year?' ('+i.year+')':'')}),i.synopsis&&syn]));
    if(i.synopsis&&!i.fr&&!translating.has(i)){
      translating.add(i);
      const el=()=>get()?.info===i&&$('cardTop').querySelector('.syn');
      french(i.synopsis).then(t=>{i.fr=t;if(id)save();const x=el();if(x)x.textContent=t})
        .catch(()=>{translating.delete(i);const x=el();if(x){x.textContent=i.synopsis;x.lang='en';x.before(h('p',{textContent:'Traduction indisponible : synopsis en anglais.'}))}});
    }
  };
  head();showSimilar(get().info?.mid);
  const eps=$('cardEps');eps.replaceChildren();eps.onclick=null;
  if(id){
    const a=items[id],bs=(a.info?.bounds||[]).length>1?a.info.bounds:[],total=+a.total||0,count=Math.min(total||Math.max((+a.seen||0)+1,12),2000);
    const loc=n=>{let r=n,k=0;for(const c of bs){if(r<=c)break;r-=c;k++}return k<bs.length?[k,r]:[0,n]};
    const frag=document.createDocumentFragment();
    for(let n=1;n<=count;n++){
      const [k,r]=loc(n);
      if(bs.length&&r===1)frag.append(h('h3',{textContent:'Saison '+(k+1)}));
      const row=h('div',{className:'ep'},'Épisode '+(bs.length?r:n),sb(+(a.eps?.[n]||0),bs.length?r:n));row.dataset.n=n;row.dataset.l=bs.length?r:n;frag.append(row);
    }
    eps.append(frag);
    eps.onclick=e=>{
      const b=e.target.closest('button[data-i]');if(!b)return;
      const row=b.closest('.ep'),n=+row.dataset.n,x=items[id];if(!x)return;
      const v=next(+(x.eps?.[n]||0),+b.dataset.i),ee={...x.eps};
      if(!v)delete ee[n];else{ee[n]=v;if(n>(+x.seen||0)){x.seen=String(n);x.status=total&&n>=total?'Terminé':'En cours'}}
      x.eps=ee;row.lastChild.replaceWith(sb(v,row.dataset.l));row.querySelector('[data-i="'+b.dataset.i+'"]').focus({preventScroll:true});$('cardMsg').textContent='Épisode '+row.dataset.l+' noté '+v/2+' sur 5';head();save();
    };
  }
  if(!dlg.open)dlg.showModal();
}
$('cardClose').onclick=()=>$('card').close();
async function preview(m){
  simToken++;$('cardSim').replaceChildren();$('cardTop').replaceChildren(h('p',{textContent:'Chargement…'}));$('cardEps').replaceChildren();$('card').open||$('card').showModal();$('cardMsg').textContent='Chargement de la fiche…';
  try{const b=await build(m);openCard(null,{title:b.title,img:b.img,total:b.total,info:b.info},()=>{items[newId()]=make(b);save()});$('cardMsg').textContent='Fiche chargée.'}
  catch(e){$('card').close();say(why(e)+' La fiche n’a pas pu être chargée.')}
}

/* ---------- liste : les cartes inchangées sont réutilisées ---------- */
let tab='all',picked=new Set();
const cards=new Map();
const TABS=[['all','Tous',()=>true],['s:En cours','Reprendre',a=>a.status==='En cours'],...STATUS.map(s=>['s:'+s,s,a=>a.status===s]),['fav','♥ Favoris',a=>a.fav]];
function card(id,a){
  const n=note(a),sig=[a.title,a.status,a.seen,a.total,a.fav,n,a.img].join('|'),c=cards.get(id);
  if(c&&c.sig===sig)return c.el;
  const el=h('article',{tabIndex:0},a.img?h('img',{className:'cover',loading:'lazy',decoding:'async',src:a.img,alt:''}):h('div',{className:'cover',textContent:a.title[0]}),
    h('h2',{textContent:(a.fav?'♥ ':'')+a.title}),h('div',{className:'meta'},h('b',{textContent:n!==null?'★ '+avg(a):a.status,title:a.status}),h('span',{textContent:'Ép. '+(a.seen||0)+(a.total?' / '+a.total:'')})),+a.total>0&&h('i',{className:'prog',style:'--p:'+Math.min(100,100*(+a.seen||0)/a.total)+'%'}));
  asButton(el,[a.title,a.status,a.fav&&'favori',n!==null&&'note '+avg(a)+' sur 5','épisode '+(a.seen||0)+(a.total?' sur '+a.total:'')].filter(Boolean).join(', '));el.dataset.id=id;cards.set(id,{sig,el});return el;
}
function render(){
  if(!$('v-stats').hidden)stats();
  if($('v-home').hidden)return;
  const all=Object.entries(items),count={},gcount={};
  for(const [,a] of all){for(const [id,,t] of TABS)if(t(a))count[id]=(count[id]||0)+1;for(const g of a.info?.genres||[])gcount[g]=(gcount[g]||0)+1}
  keep($('tabs'),TABS.map(([id,l])=>{const b=btn(l+' ('+(count[id]||0)+')',()=>{tab=id;schedule()},'pill');b.setAttribute('aria-pressed',id===tab);return b}));
  const genres=Object.keys(gcount).sort((a,b)=>fr(a).localeCompare(fr(b),'fr'));
  picked=new Set([...picked].filter(g=>gcount[g]));
  $('tagsum').textContent='Genres'+(picked.size?' ('+picked.size+')':'');
  keep($('taglist'),genres.map(g=>h('label',{},h('input',{type:'checkbox',checked:picked.has(g),onchange:e=>{e.target.checked?picked.add(g):picked.delete(g);schedule()}}),fr(g)+' ('+gcount[g]+')')));
  const test=TABS.find(d=>d[0]===tab)[2],q=norm($('q').value),by=$('sort').value,gs=[...picked];
  const shown=all.filter(([,a])=>test(a)&&gs.every(g=>a.info?.genres?.includes(g))&&okYear(a.info?.year,$('hyear').value)&&okLen(+a.total,$('hlen').value)&&(!$('hmin').value||note(a)>=+$('hmin').value)&&(!q||norm(a.title+' '+(a.info?.native||'')).includes(q)))
    .sort(([,a],[,b])=>by==='title'?a.title.localeCompare(b.title,'fr'):by==='score'?(note(b)??-1)-(note(a)??-1):b.at-a.at);
  for(const k of cards.keys())items[k]||cards.delete(k);
  $('list').replaceChildren(...shown.map(([id,a])=>card(id,a)));
  if(!shown.length)$('list').append(h('p',{textContent:all.length?'Aucun anime ne correspond.':'Ton carnet est vide. Ajoute ton premier anime.'}));
}
const onList=e=>{const a=e.target.closest('article');if(a&&a.dataset.id)openCard(a.dataset.id)};
$('list').onclick=onList;$('list').onkeydown=onKey(onList);
let qt=0;$('q').oninput=()=>{clearTimeout(qt);qt=setTimeout(schedule,150)};$('sort').onchange=schedule;

/* ---------- ajouter / modifier ---------- */
let editing=null,pick=null,timer=0,seq=0;
function empty(){seq++;clearTimeout(timer);editing=null;pick=null;$('f').reset();$('sug').replaceChildren();$('save').textContent='Ajouter'}
function reset(){empty();go('home')}
function edit(id){const a=items[id];editing=id;$('title').value=a.title;$('status').value=a.status;$('note').value=a.note||'';$('save').textContent='Enregistrer';go('add')}
$('cancel').onclick=reset;
$('title').oninput=()=>{
  seq++;clearTimeout(timer);pick=null;const n=seq,t=$('title').value.trim();
  $('sug').replaceChildren();if(editing||t.length<2)return;
  timer=setTimeout(async()=>{try{
    const list=(await find(t)).filter(m=>!isSequel(m));if(n!==seq)return;
    $('sug').replaceChildren(...list.slice(0,8).map(m=>{const b=h('button',{type:'button'},h('img',{src:m.coverImage.large,alt:'',loading:'lazy'}),nameOf(m));b.onclick=()=>{pick=m;$('title').value=nameOf(m);$('sug').replaceChildren()};return b}));
  }catch(e){if(n===seq)$('sug').replaceChildren(h('p',{textContent:why(e)+' Tu peux quand même ajouter le titre à la main.'}))}},400);
};
$('f').onsubmit=async e=>{
  e.preventDefault();const t=$('title').value.trim(),status=$('status').value,avis=$('note').value.trim();if(!t)return;
  if(editing&&items[editing]){Object.assign(items[editing],{title:t,status,note:avis});save();reset();return}
  const ok=$('save');ok.disabled=true;ok.textContent='Ajout en cours…';
  try{
    let m=pick&&norm(nameOf(pick))===norm(t)?pick:null,b=null;
    if(!m)try{m=(await find(t)).find(x=>names(x).includes(norm(t)))||null}catch(e){}
    if(m)try{b=await build(m)}catch(e){}
    const item=b?make(b,status,avis):{title:t,img:'',total:'',info:null,status,score:'',seen:'',note:avis,at:Date.now(),eps:{},fav:false,cols:[]};
    if(has(item.title))say('« '+item.title+' » est déjà dans ta liste.');
    else{
      items[newId()]=item;save();
      if($('title').value.trim()===t)empty();
      say('✓ « '+item.title+' » est ajouté à ton carnet.'+(item.info?'':' Sa fiche sera complétée plus tard.'));
      if(view==='add')$('title').focus({preventScroll:true});
    }
    if(view==='add')scrollTo(0,0);
  }finally{ok.disabled=false;ok.textContent=editing?'Enregistrer':'Ajouter'}
};

/* ---------- découvrir ---------- */
const disc={sel:new Set(),mode:'you',page:1,more:false,busy:false,ticket:0,seen:new Set(),media:new Map()};
function taste(){
  const w={};Object.values(items).sort((a,b)=>b.at-a.at).forEach((a,i)=>{
    if(a.status==='À voir')return;const v=note(a),love=a.status==='Abandonné'?-1:v===null?.3:(v-5)/5;
    for(const g of a.info?.genres||[])w[g]=(w[g]||0)+love*(i<5?2:1)});
  return w;
}
function dui(){
  keep($('dmodes'),[['you','Pour toi'],['trend','Tendances de la saison'],['all','Tous']].map(([m,l])=>{const b=btn(l,()=>{disc.mode=m;disc.sel.clear();discover(1)},'pill');b.setAttribute('aria-pressed',disc.mode===m&&(m==='trend'||!disc.sel.size));return b}));
  keep($('dgenres'),Object.keys(FR).map(g=>h('label',{},h('input',{type:'checkbox',checked:disc.sel.has(g),onchange:e=>{e.target.checked?disc.sel.add(g):disc.sel.delete(g);disc.mode=disc.mode==='trend'?'trend':'genres';discover(1)}}),fr(g))));
}
async function discover(page){
  const n=++disc.ticket;disc.busy=true;
  if(page===1){dui();$('recs').replaceChildren();disc.seen.clear();disc.media.clear()}
  $('dmsg').textContent='Chargement…';
  try{
    const w=taste(),top=Object.keys(w).filter(k=>w[k]>0).sort((a,b)=>w[b]-w[a]).slice(0,3);
    if(disc.mode==='you'&&!top.length&&!disc.sel.size){$('dmsg').textContent='Note quelques anime pour avoir des propositions, ou choisis un genre.';disc.busy=false;return}
    const g=disc.sel.size?[...disc.sel]:disc.mode==='you'?top:undefined;
    const d=(await gql('query($g:[String],$p:Int){Page(page:$p,perPage:50){pageInfo{hasNextPage} media(genre_in:$g,type:ANIME,isAdult:false,'+(disc.mode==='trend'?'status:RELEASING,sort:TRENDING_DESC':'sort:POPULARITY_DESC')+'){'+L+'}}}',{g,p:page})).Page;
    if(n!==disc.ticket)return;
    const owned=new Set(Object.values(items).map(a=>norm(a.title))),want=[...disc.sel];
    const list=d.media.filter(m=>(disc.mode==='trend'||!isSequel(m))&&want.every(x=>m.genres.includes(x))&&okYear(m.seasonYear,$('dyear').value)&&okLen(m.episodes,$('dlen').value)&&(!$('dmin').value||m.averageScore>=+$('dmin').value)&&!owned.has(norm(nameOf(m)))&&!disc.seen.has(m.id)&&disc.seen.add(m.id));
    $('recs').append(...list.map(m=>{disc.media.set(m.id,m);const a=h('article',{tabIndex:0},h('img',{className:'cover',loading:'lazy',decoding:'async',src:m.coverImage.large,alt:''}),h('h2',{textContent:nameOf(m)}));a.dataset.mid=m.id;asButton(a,nameOf(m));return a}));
    $('dmsg').textContent=want.length?want.map(fr).join(' + '):disc.mode==='trend'?'Tendances : les anime en cours de diffusion':disc.mode==='you'?'Pour toi : '+top.map(fr).join(', '):'Les plus populaires';
    disc.page=page;disc.more=d.pageInfo.hasNextPage;disc.busy=false;loadMore();
  }catch(e){if(n===disc.ticket){disc.busy=false;disc.more=false;$('dmsg').textContent=why(e)+' ';$('dmsg').append(btn('Réessayer',()=>discover(page)))}}
}
const openRec=e=>{const a=e.target.closest('article');if(a&&a.dataset.mid)preview(disc.media.get(+a.dataset.mid))};
$('recs').onclick=openRec;$('recs').onkeydown=onKey(openRec);
const io=new IntersectionObserver(([e])=>{if(e.isIntersecting)setTimeout(()=>{if(disc.more&&!disc.busy&&!$('v-disc').hidden)discover(disc.page+1)},250)},{rootMargin:'800px'});
const loadMore=()=>{io.unobserve($('more'));io.observe($('more'))};
$('random').onclick=()=>{
  const list=[...disc.media.values()];
  if(list.length)preview(list[Math.floor(Math.random()*list.length)]);
  else $('dmsg').textContent='Patiente un instant : les propositions se chargent.';
};

/* ---------- statistiques ---------- */
const dur=min=>{const hr=Math.round(min/60);return hr>=48?Math.floor(hr/24)+' j '+hr%24+' h':hr+' h'};
const dec=x=>(Math.round(x*10)/10+'').replace('.',',');
const COLORS=[['Terminé','#ffd58a'],['En cours','#f2a7c3'],['À voir','#7f8fd6'],['En pause','#8b8e9f'],['Abandonné','#b4545f']];
const panel=(title,...c)=>h('div',{className:'panel'},h('h3',{textContent:title}),...c);
const none=t=>h('p',{textContent:t});
const hbars=rows=>{const max=Math.max(1,...rows.map(r=>r[1]));return rows.map(([l,n,t])=>{const i=h('i');i.style.setProperty('--w',n/max*100+'%');return h('div',{className:'bar'},h('span',{textContent:l}),i,h('em',{textContent:t}))})};
const columns=(rows,label)=>{
  const max=Math.max(1,...rows.map(r=>r[1]));
  const box=h('div',{className:'cols'},rows.map(([l,n])=>{const c=h('div',{className:'col'},h('em',{textContent:n||''}),h('i'),h('span',{textContent:l}));c.style.setProperty('--h',n/max*100+'%');return c}));
  box.setAttribute('role','img');box.setAttribute('aria-label',label+' : '+rows.filter(r=>r[1]).map(([l,n])=>l+', '+n).join(' ; '));return box;
};
let byTime=false;
function stats(){
  const box=$('stats'),all=Object.entries(items),list=all.map(x=>x[1]);
  box.className=list.length?'stats':'';
  if(!list.length){box.replaceChildren(none('Ajoute des anime pour voir tes statistiques.'));return}
  const mins=a=>(+a.seen||0)*(a.info?.duration||24);
  const seen=list.reduce((t,a)=>t+(+a.seen||0),0),time=list.reduce((t,a)=>t+mins(a),0);
  const rated=all.filter(([,a])=>note(a)!==null).sort((x,y)=>note(y[1])-note(x[1]));
  const mean=rated.length?dec(rated.reduce((t,[,a])=>t+note(a),0)/rated.length/2)+' ★':'–';
  const count=COLORS.map(([s,c])=>[s,list.filter(a=>a.status===s).length,c]);
  const tally=(f,w=()=>1)=>{const c={};for(const a of list)if(a.status!=='À voir'&&a.status!=='Abandonné')for(const x of f(a))c[x]=(c[x]||0)+w(a);return Object.entries(c).sort((a,b)=>b[1]-a[1])};
  const genres=tally(a=>a.info?.genres||[],byTime?mins:undefined).slice(0,8);
  const first=f=>tally(a=>a.info?.[f]?a.info[f].split(', '):[])[0]?.[0]||'Pas encore';
  const long=list.filter(a=>+a.total).sort((a,b)=>b.total-a.total)[0];
  const given=list.flatMap(a=>Object.values(a.eps||{}).map(Number));
  const spread=Array.from({length:10},(_,k)=>[dec((k+1)/2),given.filter(v=>v===k+1).length]);
  const eras=tally(a=>a.info?.year?[Math.floor(a.info.year/10)*10]:[]).sort((a,b)=>a[0]-b[0]);

  const hero=h('div',{className:'panel hero'},
    h('b',{className:'big',textContent:dur(time)}),none('passés devant des anime'),
    h('div',{className:'figs'},[[list.length,'anime'],[seen,'épisodes vus'],[mean,'note moyenne']].map(([v,l])=>h('div',{},h('b',{textContent:v}),h('span',{textContent:l})))),
    h('div',{className:'stack'},count.filter(x=>x[1]).map(([,n,c])=>{const i=h('i');i.style.flex=n;i.style.background=c;return i})),
    h('ul',{className:'legend'},count.map(([s,n,c])=>{const li=h('li',{},s+' ',h('b',{textContent:n}));li.style.setProperty('--c',c);return li})));
  const top=rated.length?h('ol',{className:'top3'},rated.slice(0,3).map(([id,a],k)=>h('li',{},h('button',{type:'button',onclick:()=>openCard(id)},
    a.img?h('img',{className:'cover',src:a.img,alt:''}):h('span',{className:'cover',textContent:a.title[0]}),
    h('span',{textContent:(k+1)+'. '+a.title}),h('b',{textContent:avg(a)+' ★'}))))):none('Note quelques épisodes pour voir ton classement.');
  const toggle=h('div',{className:'row'},[[false,'Par anime'],[true,'Par temps']].map(([v,l])=>{const b=btn(l,()=>{byTime=v;stats()},'pill');b.setAttribute('aria-pressed',byTime===v);return b}));
  const facts=[['Studio préféré',first('studio')],['Auteur préféré',first('author')],['Série la plus longue',long?long.title+', '+long.total+' épisodes':'Pas encore'],['Favoris',list.filter(a=>a.fav).length]];
  keep(box,[hero,
    panel('Tes mieux notés',top),
    panel('Tes genres',toggle,genres.length?hbars(genres.map(([g,n])=>[fr(g),n,byTime?dur(n):n])):none('Pas encore de genre à montrer.')),
    panel('Tes notes d’épisodes',given.length?columns(spread,'Nombre d’épisodes par note'):none('Aucun épisode noté pour l’instant.')),
    panel('Époques de sortie',eras.length?columns(eras,'Nombre d’anime par décennie'):none('Pas encore de date à montrer.')),
    panel('Tes repères',h('dl',{className:'facts'},facts.flatMap(([k,v])=>[h('dt',{textContent:k}),h('dd',{textContent:v})])))]);
}
/* ---------- calendrier des sorties ---------- */
let calAt=0;
async function loadCal(){
  const owners=new Map();
  for(const a of Object.values(items))if(!['Terminé','Abandonné'].includes(a.status))for(const i of a.info?.ids||[])owners.set(i,a);
  if(!owners.size){$('cmsg').textContent='Aucun anime « à voir » ou « en cours » avec une fiche complète pour l’instant.';return}
  if(Date.now()-calAt<60000&&$('cal').children.length)return;
  $('cmsg').textContent='Chargement…';
  try{
    const ids=[...owners.keys()],out=[];
    for(let k=0;k<ids.length;k+=50)out.push(...(await gql('query($i:[Int]){Page(perPage:50){media(id_in:$i){id nextAiringEpisode{episode airingAt}}}}',{i:ids.slice(k,k+50)})).Page.media);
    const rows=out.filter(m=>m.nextAiringEpisode?.airingAt*1000>Date.now()).sort((a,b)=>a.nextAiringEpisode.airingAt-b.nextAiringEpisode.airingAt);
    $('cal').replaceChildren(...rows.map(m=>{
      const a=owners.get(m.id),n=a.info.ids.indexOf(m.id)+1,d=new Date(m.nextAiringEpisode.airingAt*1000);
      return h('p',{},h('b',{textContent:d.toLocaleString('fr-FR',{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'})}),' : '+a.title+(a.info.ids.length>1?', saison '+n:'')+', épisode '+m.nextAiringEpisode.episode);
    }));
    $('cmsg').textContent=rows.length?'':'Aucune sortie annoncée pour tes anime.';calAt=Date.now();
  }catch(e){$('cmsg').textContent=why(e)+' Calendrier indisponible.'}
}
/* ---------- navigation ---------- */
const VIEWS=['home','disc','cal','stats','add'];
let view='';
function go(v){
  const dir=view&&v!==view?(VIEWS.indexOf(v)<VIEWS.indexOf(view)?'gauche':'droite'):'';
  view=v;
  const show=()=>{
    for(const x of VIEWS)$('v-'+x).hidden=x!==v;
    document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-current',b.dataset.v===v?'page':'false'));
    if(v==='disc'&&!$('recs').children.length&&!disc.busy)discover(1);
    if(v==='home')render();
    if($('msg').textContent.startsWith('✓'))say('');
    if(v==='cal')loadCal();
    if(v==='stats')stats();
    scrollTo(0,0);
  };
  if(dir&&document.startViewTransition&&!matchMedia('(prefers-reduced-motion:reduce)').matches){
    document.documentElement.dataset.dir=dir;document.startViewTransition(show);
  }else show();
}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{if(b.dataset.v==='add'&&editing)empty();go(b.dataset.v)});

/* ---------- mise à jour en arrière-plan des anciens anime (un par un, sans insister) ---------- */
const tried=new Set();let syncing=false;
async function sync(){
  if(syncing||!navigator.onLine)return;syncing=true;let id;
  while((id=Object.keys(items).find(k=>!tried.has(k)&&!items[k].info?.ids))){
    tried.add(id);
    try{
      const a=items[id],m=(await find(a.title)).find(x=>names(x).includes(norm(a.title)));
      if(m){const b=await build(m),x=items[id];if(x){const t=x.info?.fr;Object.assign(x,{img:b.img,total:b.total,info:{...b.info,fr:t}});if(!has(b.title))x.title=b.title;save()}}
      await wait(3000);
    }catch(e){await wait(20000)}
  }
  syncing=false;
}
bar('h',$('hfilters'),schedule);bar('d',$('dfilters'),()=>discover(1));
go('home');sync();
addEventListener('online',()=>{say('');tried.clear();sync()});
addEventListener('offline',()=>say('Tu es hors ligne : ton carnet reste disponible.'));
/* image de couverture introuvable : initiale à la place */
document.addEventListener('error',e=>{const t=e.target;if(t.matches?.('img.cover'))t.replaceWith(h('div',{className:'cover',textContent:t.closest('article')?.getAttribute('aria-label')?.[0]||'?'}))},true);
