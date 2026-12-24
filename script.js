'use strict';
const KEY='carnet-anime',$=id=>document.getElementById(id);
const norm=s=>(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/’/g,"'").toLowerCase();
const clean=c=>c.flat().filter(x=>x!=null&&x!==false&&x!=='');
const h=(t,p,...c)=>{const e=document.createElement(t);Object.assign(e,p);e.append(...clean(c));return e};
const btn=(t,f,c)=>h('button',{type:'button',textContent:t,onclick:f,className:c||''});
const OPT={year:[['','Toutes les années'],['new','Récents (2023+)'],['mid','2010 à 2022'],['old','Classiques (avant 2010)']],len:[['','Toutes les durées'],['short','Courts (13 ép. max)'],['mid','Moyens (14 à 26)'],['long','Longs (plus de 26)']]};
const MIN={h:[['','Toutes mes notes'],['8','4 ★ et plus'],['6','3 ★ et plus']],d:[['','Toutes les notes'],['70','7/10 et plus'],['80','8/10 et plus']]};
const bar=(p,box,on)=>box.replaceChildren(...[['year',OPT.year],['len',OPT.len],['min',MIN[p]]].map(([k,o])=>{const s=h('select',{id:p+k,onchange:on});s.setAttribute('aria-label','Filtre '+k);s.append(...o.map(([v,t])=>h('option',{value:v,textContent:t})));return s}));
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
async function gql(q,v){
  const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:q,variables:v})});
  if(!r.ok)throw r.status;const j=await r.json();if(!j.data)throw 0;return j.data;
}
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
const note=a=>{const v=Object.values(a.eps||{}),n=v.length;return n?v.reduce((x,y)=>x+ +y,0)/n:a.score===''||a.score==null?null:+a.score};
const fill=(v,t)=>{const s=h('span',{className:'st',textContent:t});s.dataset.s=t;s.style.setProperty('--f',Math.max(0,Math.min(v,1))*100+'%');return s};
const star=v=>fill(v,'★★★★★');
const sb=v=>h('span',{className:'stars'},[1,2,3,4,5].map(i=>{const b=h('button',{type:'button'},fill((v-(i-1)*2)/2,'★'));b.dataset.i=i;b.setAttribute('aria-label',i+' étoile');return b}));
const next=(cur,i)=>cur===2*i?2*i-1:cur===2*i-1?0:2*i;
const avg=a=>{const n=note(a);return n===null?'':(Math.round(n/2*10)/10+'').replace('.',',')};
const translating=new WeakSet();
async function french(t){
  const r=await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=fr&dt=t&q='+encodeURIComponent(t.replace(/\(Source:[^)]*\)|\[Written by[^\]]*\]/g,'').trim()));
  if(!r.ok)throw 0;return (await r.json())[0].map(x=>x[0]).join('');
}

const sims=new Map(),simsOf=id=>memo(sims,id,async()=>(await gql('query($i:Int){Media(id:$i){recommendations(perPage:12,sort:RATING_DESC){nodes{mediaRecommendation{'+L+'}}}}}',{i:id})).Media.recommendations.nodes.map(n=>n.mediaRecommendation).filter(Boolean));
let simToken=0;
async function showSimilar(mid){
  const t=++simToken,box=$('cardSim');box.replaceChildren();if(!mid)return;
  try{
    const list=(await simsOf(mid)).filter(m=>!has(nameOf(m)));if(t!==simToken||!list.length)return;
    box.replaceChildren(h('h3',{textContent:'Anime similaires'}),h('div',{className:'sims'},list.map(m=>h('button',{type:'button',onclick:()=>preview(m)},h('img',{src:m.coverImage.large,alt:'',loading:'lazy'}),h('span',{textContent:nameOf(m)})))));
  }catch(e){}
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
    $('cardTop').replaceChildren(...clean([a.img&&h('img',{src:a.img,alt:''}),h('h2',{textContent:a.title}),i.native&&h('p',{textContent:i.native}),
      i.author&&h('p',{textContent:'Auteur : '+i.author}),i.studio&&h('p',{textContent:'Studio : '+i.studio}),line&&h('p',{textContent:line}),meta&&h('p',{textContent:meta}),
      h('div',{className:'tags'},(i.genres||[]).map(g=>h('span',{textContent:fr(g)}))),
      id&&h('p',{textContent:a.status+', épisode '+(a.seen||0)+(total?' sur '+total:'')}),id&&a.note&&h('p',{textContent:'Mon avis : '+a.note}),
      id&&h('p',{textContent:avg(a)?'Ma note : '+avg(a)+' sur 5':'Note chaque épisode avec les étoiles.'}),acts,
      i.synopsis&&h('p',{textContent:'Synopsis'+(i.year?' ('+i.year+')':'')}),i.synopsis&&syn]));
    if(i.synopsis&&!i.fr&&!translating.has(i)){
      translating.add(i);
      french(i.synopsis).then(t=>{i.fr=t;if(id)save();const s=$('cardTop').querySelector('.syn');if(s)s.textContent=t}).catch(()=>{translating.delete(i);const s=$('cardTop').querySelector('.syn');if(s)s.textContent=i.synopsis});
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
      const row=h('div',{className:'ep'},'Épisode '+(bs.length?r:n),sb(+(a.eps?.[n]||0)));row.dataset.n=n;frag.append(row);
    }
    eps.append(frag);
    eps.onclick=e=>{
      const b=e.target.closest('button[data-i]');if(!b)return;
      const row=b.closest('.ep'),n=+row.dataset.n,x=items[id];if(!x)return;
      const v=next(+(x.eps?.[n]||0),+b.dataset.i),ee={...x.eps};
      if(!v)delete ee[n];else{ee[n]=v;if(n>(+x.seen||0)){x.seen=String(n);x.status=total&&n>=total?'Terminé':'En cours'}}
      x.eps=ee;row.lastChild.replaceWith(sb(v));head();save();
    };
  }
  if(!dlg.open)dlg.showModal();
}
$('cardClose').onclick=()=>$('card').close();
async function preview(m){
  simToken++;$('cardSim').replaceChildren();$('cardTop').replaceChildren(h('p',{textContent:'Chargement…'}));$('cardEps').replaceChildren();$('card').open||$('card').showModal();
  try{const b=await build(m);openCard(null,{title:b.title,img:b.img,total:b.total,info:b.info},()=>{items[newId()]=make(b);save()})}
  catch(e){$('card').close();say('Impossible de charger la fiche.')}
}

/* ---------- liste : les cartes inchangées sont réutilisées ---------- */
let tab='all',picked=new Set();
const cards=new Map();
const TABS=[['all','Tous',()=>true],['s:En cours','Reprendre',a=>a.status==='En cours'],...STATUS.map(s=>['s:'+s,s,a=>a.status===s]),['fav','♥ Favoris',a=>a.fav]];
function card(id,a){
  const n=note(a),sig=[a.title,a.status,a.seen,a.total,a.fav,n,a.img].join('|'),c=cards.get(id);
  if(c&&c.sig===sig)return c.el;
  const el=h('article',{tabIndex:0},a.img?h('img',{className:'cover',loading:'lazy',decoding:'async',src:a.img,alt:''}):h('div',{className:'cover',textContent:a.title[0]}),
    h('h2',{textContent:(a.fav?'♥ ':'')+a.title}),h('div',{className:'meta'},h('b',{textContent:n!==null?'★ '+n.toFixed(1):a.status,title:a.status}),h('span',{textContent:'Ép. '+(a.seen||0)+(a.total?' / '+a.total:'')})),+a.total>0&&h('i',{className:'prog',style:'--p:'+Math.min(100,100*(+a.seen||0)/a.total)+'%'}));
  el.dataset.id=id;cards.set(id,{sig,el});return el;
}
function render(){
  if(!$('v-stats').hidden)stats();
  const all=Object.entries(items),count={},gcount={};
  for(const [,a] of all){for(const [id,,t] of TABS)if(t(a))count[id]=(count[id]||0)+1;for(const g of a.info?.genres||[])gcount[g]=(gcount[g]||0)+1}
  $('tabs').replaceChildren(...TABS.map(([id,l])=>{const b=btn(l+' ('+(count[id]||0)+')',()=>{tab=id;schedule()},'pill');b.setAttribute('aria-pressed',id===tab);return b}));
  const genres=Object.keys(gcount).sort((a,b)=>fr(a).localeCompare(fr(b),'fr'));
  picked=new Set([...picked].filter(g=>gcount[g]));
  $('tagsum').textContent='Genres'+(picked.size?' ('+picked.size+')':'');
  $('taglist').replaceChildren(...genres.map(g=>h('label',{},h('input',{type:'checkbox',checked:picked.has(g),onchange:e=>{e.target.checked?picked.add(g):picked.delete(g);schedule()}}),fr(g)+' ('+gcount[g]+')')));
  const test=TABS.find(d=>d[0]===tab)[2],q=norm($('q').value),by=$('sort').value,gs=[...picked];
  const shown=all.filter(([,a])=>test(a)&&gs.every(g=>a.info?.genres?.includes(g))&&okYear(a.info?.year,$('hyear').value)&&okLen(+a.total,$('hlen').value)&&(!$('hmin').value||note(a)>=+$('hmin').value)&&(!q||norm(a.title+' '+(a.info?.native||'')).includes(q)))
    .sort(([,a],[,b])=>by==='title'?a.title.localeCompare(b.title,'fr'):by==='score'?(note(b)??-1)-(note(a)??-1):b.at-a.at);
  for(const k of cards.keys())items[k]||cards.delete(k);
  $('list').replaceChildren(...shown.map(([id,a])=>card(id,a)));
  if(!shown.length)$('list').append(h('p',{textContent:all.length?'Aucun anime ne correspond.':'Ton carnet est vide. Ajoute ton premier anime.'}));
}
const onList=e=>{const a=e.target.closest('article');if(a&&a.dataset.id)openCard(a.dataset.id)};
$('list').onclick=onList;$('list').onkeydown=e=>e.key==='Enter'&&onList(e);
let qt=0;$('q').oninput=()=>{clearTimeout(qt);qt=setTimeout(schedule,150)};$('sort').onchange=schedule;

/* ---------- ajouter / modifier ---------- */
let editing=null,pick=null,timer=0,seq=0;
function reset(){seq++;clearTimeout(timer);editing=null;pick=null;$('f').reset();$('sug').replaceChildren();$('save').textContent='Ajouter';go('home')}
function edit(id){const a=items[id];editing=id;$('title').value=a.title;$('status').value=a.status;$('note').value=a.note||'';$('save').textContent='Enregistrer';go('add')}
$('cancel').onclick=reset;
$('title').oninput=()=>{
  seq++;clearTimeout(timer);pick=null;const n=seq,t=$('title').value.trim();
  $('sug').replaceChildren();if(editing||t.length<2)return;
  timer=setTimeout(async()=>{try{
    const list=(await find(t)).filter(m=>!isSequel(m));if(n!==seq)return;
    $('sug').replaceChildren(...list.slice(0,8).map(m=>{const b=h('button',{type:'button'},h('img',{src:m.coverImage.large,alt:'',loading:'lazy'}),nameOf(m));b.onclick=()=>{pick=m;$('title').value=nameOf(m);$('sug').replaceChildren()};return b}));
  }catch(e){}},400);
};
$('f').onsubmit=async e=>{
  e.preventDefault();const t=$('title').value.trim();if(!t)return;
  if(editing){Object.assign(items[editing],{title:t,status:$('status').value,note:$('note').value.trim()});save();reset();return}
  $('save').disabled=true;
  try{
    let m=pick&&norm(nameOf(pick))===norm(t)?pick:null,b=null;
    if(!m)try{m=(await find(t)).find(x=>names(x).includes(norm(t)))||null}catch(e){}
    if(m)try{b=await build(m)}catch(e){}
    const item=b?make(b,$('status').value,$('note').value.trim()):{title:t,img:'',total:'',info:null,status:$('status').value,score:'',seen:'',note:$('note').value.trim(),at:Date.now(),eps:{},fav:false,cols:[]};
    if(has(item.title)){say('« '+item.title+' » est déjà dans ta liste.');scrollTo(0,0)}else{items[newId()]=item;say('');save();reset()}
  }finally{$('save').disabled=false}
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
  $('dmodes').replaceChildren(...[['you','Pour toi'],['trend','Tendances de la saison'],['all','Tous']].map(([m,l])=>{const b=btn(l,()=>{disc.mode=m;disc.sel.clear();discover(1)},'pill');b.setAttribute('aria-pressed',disc.mode===m&&(m==='trend'||!disc.sel.size));return b}));
  $('dgenres').replaceChildren(...Object.keys(FR).map(g=>h('label',{},h('input',{type:'checkbox',checked:disc.sel.has(g),onchange:e=>{e.target.checked?disc.sel.add(g):disc.sel.delete(g);disc.mode=disc.mode==='trend'?'trend':'genres';discover(1)}}),fr(g))));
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
    $('recs').append(...list.map(m=>{disc.media.set(m.id,m);const a=h('article',{tabIndex:0},h('img',{className:'cover',loading:'lazy',decoding:'async',src:m.coverImage.large,alt:''}),h('h2',{textContent:nameOf(m)}));a.dataset.mid=m.id;return a}));
    $('dmsg').textContent=want.length?want.map(fr).join(' + '):disc.mode==='trend'?'Tendances : les anime en cours de diffusion':disc.mode==='you'?'Pour toi : '+top.map(fr).join(', '):'Les plus populaires';
    disc.page=page;disc.more=d.pageInfo.hasNextPage;disc.busy=false;loadMore();
  }catch(e){if(n===disc.ticket){disc.busy=false;disc.more=false;$('dmsg').textContent='Chargement impossible pour le moment. ';$('dmsg').append(btn('Réessayer',()=>discover(page)))}}
}
const openRec=e=>{const a=e.target.closest('article');if(a&&a.dataset.mid)preview(disc.media.get(+a.dataset.mid))};
$('recs').onclick=openRec;$('recs').onkeydown=e=>e.key==='Enter'&&openRec(e);
const loadMore=()=>{if(disc.more&&!disc.busy&&!$('v-disc').hidden&&$('more').getBoundingClientRect().top<innerHeight+800)setTimeout(()=>{if(disc.more&&!disc.busy)discover(disc.page+1)},250)};
addEventListener('scroll',loadMore,{passive:true});addEventListener('resize',loadMore);
$('random').onclick=()=>{
  const list=[...disc.media.values()];
  if(list.length)preview(list[Math.floor(Math.random()*list.length)]);
  else $('dmsg').textContent='Patiente un instant : les propositions se chargent.';
};

/* ---------- statistiques ---------- */
const tile=(v,l,i,txt)=>h('div',{className:'tile'+(txt?' txt':'')},h('span',{className:'lab',textContent:i+' '+l}),h('b',{textContent:v}));
const bars=rows=>{const max=Math.max(1,...rows.map(r=>r[1]));return rows.map(([l,n,t])=>{const i=h('i');i.style.setProperty('--w',Math.round(n/max*100)+'%');return h('div',{className:'bar'},h('span',{textContent:l}),i,h('em',{textContent:t??n}))})};
const dur=min=>{const hr=Math.round(min/60);return hr>=48?Math.floor(hr/24)+' j '+hr%24+' h':hr+' h'};
function stats(){
  const list=Object.values(items),box=$('stats');
  if(!list.length){box.replaceChildren(h('p',{textContent:'Ajoute des anime pour voir tes statistiques.'}));return}
  const done=list.filter(a=>a.status==='Terminé').length,fav=list.filter(a=>a.fav).length;
  const seen=list.reduce((t,a)=>t+(+a.seen||0),0),mins=list.reduce((t,a)=>t+(+a.seen||0)*(a.info?.duration||24),0);
  const rated=list.filter(a=>note(a)!==null),avgN=rated.length?rated.reduce((t,a)=>t+note(a),0)/rated.length/2:null;
  const epsRated=list.reduce((t,a)=>t+Object.keys(a.eps||{}).length,0);
  const tally=(f,w=()=>1)=>{const c={};for(const a of list)if(a.status!=='À voir'&&a.status!=='Abandonné')for(const x of f(a))c[x]=(c[x]||0)+w(a);return Object.entries(c).sort((a,b)=>b[1]-a[1])};
  const split=v=>v?v.split(', '):[];
  const genres=tally(a=>a.info?.genres||[]),genreTime=tally(a=>a.info?.genres||[],a=>(+a.seen||0)*(a.info?.duration||24));
  const studios=tally(a=>split(a.info?.studio)),authors=tally(a=>split(a.info?.author));
  const decades=tally(a=>a.info?.year?[Math.floor(a.info.year/10)*10+'s']:[]).sort((a,b)=>a[0].localeCompare(b[0]));
  const byTotal=list.filter(a=>+a.total).sort((a,b)=>b.total-a.total);
  const best=rated.sort((a,b)=>note(b)-note(a)).slice(0,3);
  const statusRows=['En cours',...STATUS].map(x=>[x==='En cours'?'Reprendre':x,list.filter(a=>a.status===x).length]);
  const top=a=>a[0]?a[0][0]:'–';
  box.replaceChildren(
    h('div',{className:'tiles'},tile(list.length,'Anime dans ton carnet','📚'),tile(list.filter(a=>a.status==='Terminé').length,'Terminés','✅'),tile(list.filter(a=>a.status==='En cours').length,'En cours','▶️'),
      tile(list.filter(a=>a.status==='À voir').length,'À voir','🕓'),tile(list.filter(a=>a.status==='En pause').length,'En pause','⏸️'),tile(list.filter(a=>a.status==='Abandonné').length,'Abandonnés','🚫'),
      tile(fav,'Favoris','♥'),tile(seen,'Épisodes vus','📺'),tile(dur(mins),'Temps passé','⏱️'),
      tile(avgN===null?'–':(Math.round(avgN*10)/10+'').replace('.',',')+' ★','Note moyenne','⭐'),tile(epsRated,'Épisodes notés','📝')),
    h('h3',{textContent:'Tes préférences'}),
    h('div',{className:'tiles'},tile(top(genres)==='–'?'Pas encore':fr(top(genres)),'Genre le plus vu','🎭',1),tile(top(genreTime)==='–'?'Pas encore':fr(top(genreTime)),'Genre le plus long à regarder','🕒',1),
      tile(top(studios)==='–'?'Pas encore':top(studios),'Studio préféré','🎬',1),tile(top(authors)==='–'?'Pas encore':top(authors),'Auteur préféré','✍️',1),
      tile(byTotal[0]?byTotal[0].title:'Pas encore',byTotal[0]?'Série la plus longue ('+byTotal[0].total+' épisodes)':'Série la plus longue','📏',1),
      tile(best[0]?best[0].title:'Note des épisodes',best[0]?'Le mieux noté ('+(Math.round(note(best[0])/2*10)/10+'').replace('.',',')+' ★)':'Le mieux noté','🏆',1)),
    h('h3',{textContent:'Genres vus (nombre d’anime)'}),...bars(genres.slice(0,8).map(([g,n])=>[fr(g),n])),
    h('h3',{textContent:'Temps par genre'}),...bars(genreTime.slice(0,6).map(([g,n])=>[fr(g),n,dur(n)])),
    h('h3',{textContent:'Par statut'}),...bars(statusRows),
    decades.length&&h('h3',{textContent:'Par époque de sortie'}),...bars(decades)
  );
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
    const rows=out.filter(m=>m.nextAiringEpisode).sort((a,b)=>a.nextAiringEpisode.airingAt-b.nextAiringEpisode.airingAt);
    $('cal').replaceChildren(...rows.map(m=>{
      const a=owners.get(m.id),n=a.info.ids.indexOf(m.id)+1,d=new Date(m.nextAiringEpisode.airingAt*1000);
      return h('p',{},h('b',{textContent:d.toLocaleString('fr-FR',{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'})}),' : '+a.title+(a.info.ids.length>1?', saison '+n:'')+', épisode '+m.nextAiringEpisode.episode);
    }));
    $('cmsg').textContent=rows.length?'':'Aucune sortie annoncée pour tes anime.';calAt=Date.now();
  }catch(e){$('cmsg').textContent='Impossible de charger le calendrier pour le moment.'}
}
/* ---------- navigation ---------- */
function go(v){
  for(const x of ['home','disc','cal','stats','add'])$('v-'+x).hidden=x!==v;
  document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-current',b.dataset.v===v?'page':'false'));
  if(v==='disc'&&!$('recs').children.length&&!disc.busy)discover(1);
  if(v==='cal')loadCal();
  if(v==='stats')stats();
  scrollTo(0,0);
}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{if(b.dataset.v==='add'&&editing)reset();go(b.dataset.v)});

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
render();go('home');sync();
