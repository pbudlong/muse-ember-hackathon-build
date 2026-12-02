const el = id => document.getElementById(id);
const form = el('searchForm');
const field = el('question');
let currentFrame = null;
let pending = false;
function updateAge() {
  if (!currentFrame) return;
  const { time, clock, checkedAt, receivedAt } = currentFrame;
  const seconds = Math.max(0, Math.floor((Date.parse(checkedAt) - Date.parse(time) + performance.now() - receivedAt)/1000));
  let relative = seconds < 60 ? seconds + ' sec' : Math.floor(seconds/60) + ' min';
  if(seconds>=3600) relative=Math.floor(seconds/3600)+' hr '+Math.floor(seconds%3600/60)+' min';
  el('age').textContent = (clock==='captured'?'Captured ':'Snapshot published ') + relative + ' ago';
}
setInterval(updateAge,1000);
function feedback(state, kind, title, message) {
  currentFrame=null;el('sourceCredit').hidden=true;el('operatorLogo').hidden=true;
  el('feature').hidden=true;
  const box=el('feedback');box.hidden=false;box.dataset.state=state;
  el('resultKind').textContent=kind;el('resultTitle').textContent=title;el('reason').textContent=message;
  el('coverage').textContent='';el('resultPlace').textContent='';el('reasonTitle').textContent='';
  el('resultImg').removeAttribute('src');el('resultFigure').hidden=true;el('liveLink').hidden=true;el('liveLink').removeAttribute('href');el('liveLink').firstChild.nodeValue='Open live camera ';
}
async function findView() {
  const question=field.value.trim();
  if (!question || pending) {if(!question){field.value='';field.reportValidity();}return;}
  if(/\bold faithful\b/i.test(question) && /\b(?:plume|steam|eruption|erupt(?:s|ing)?)\b/i.test(question) && /\b(?:notify|alert|ping|let me know|tell me when)\b/i.test(question)){
    location.assign('/demo/old-faithful-alert');return;
  }
  pending=true;el('submit').disabled=true;field.readOnly=true;
  el('submitText').textContent='Searching…';
  for(const chip of document.querySelectorAll('[data-example]')) chip.disabled=true;
  feedback('loading','Searching cameras','Checking the views…','Finding cameras near your place or scene and checking their latest frames.');
  el('status').textContent='Checking recent camera frames.';
  if(matchMedia('(max-width:700px)').matches)el('view-column').scrollIntoView({block:'nearest'});
  try {
    const res=await fetch('/api/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question}),signal:AbortSignal.timeout(95000)});
    let data;
    try{data=await res.json();}catch{throw Error('The search service is temporarily unavailable. Please try again.');}
    if(!res.ok)throw Error(data.error || 'The search did not finish. Please try again.');
    const matched=data.status==='match';
    if(!matched && data.status!=='no_match')throw Error('The service returned an incomplete answer. Please try again.');
    feedback(data.status,matched?'Best view':'Search result',matched?data.camera.name:'No clear match',data.reason);
    el('coverage').textContent=data.checked+' recent frames compared · '+data.total.toLocaleString()+' views indexed';
    if(matched){
      el('resultPlace').textContent=data.camera.location;el('reasonTitle').textContent='Why this view';
      const img=el('resultImg');img.alt=data.camera.name+' webcam frame. '+data.reason;img.src=data.frame.url;
      el('operatorLogo').hidden=data.camera.provider!=='Yosemite Conservancy';el('resultFigure').hidden=false;el('liveLink').href=data.camera.liveUrl;el('liveLink').hidden=false;
      currentFrame={...data.frame,checkedAt:data.checkedAt,receivedAt:performance.now()};
      el('frameClock').textContent=new Intl.DateTimeFormat('en-US',{timeZone:data.camera.zone,month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit',timeZoneName:'short'}).format(new Date(data.frame.time));
      const credit=el('sourceCredit').firstElementChild;credit.href=data.camera.creditUrl;credit.textContent=data.camera.credit+(data.camera.provider==='Vegagerðin'?' · Retrieved '+data.checkedAt.slice(0,10):'');el('sourceCredit').hidden=false;
      updateAge();
    } else {
      el('resultPlace').textContent='No match in the recent frames checked for this search.';
      if(data.requestedView){el('liveLink').href=data.requestedView.liveUrl;el('liveLink').hidden=false;el('liveLink').firstChild.nodeValue='Open '+data.requestedView.name+' camera ';}

    }
    el('status').textContent=matched?'Best view found at '+data.camera.name+'. '+el('age').textContent:'No clear match in the available camera frames.';
  } catch(err) {
    const message=err.name==='TimeoutError'?'The cameras took too long to answer. Please try again.':err.message;
    feedback('error','Search unavailable','Couldn’t finish this search',message);el('status').textContent=message;
  } finally {
    pending=false;el('submit').disabled=false;field.readOnly=false;el('submitText').textContent='Find my view';
    for(const chip of document.querySelectorAll('[data-example]'))chip.disabled=false;
    el('feedback').focus({preventScroll:true});
  }
}
form.addEventListener('submit',evt=>{evt.preventDefault();findView();});
field.addEventListener('keydown',evt=>{if(evt.key==='Enter' && !evt.shiftKey && !evt.isComposing){evt.preventDefault();form.requestSubmit();}});
for(const chip of document.querySelectorAll('[data-example]'))chip.addEventListener('click',()=>{field.value=chip.dataset.example;form.requestSubmit();});
let directoryPage=0,directoryRequest=0,directoryTimer;
async function directory() {
  const seq=++directoryRequest;
  const params=new URLSearchParams({q:el('directoryQuery').value.trim(),provider:el('directorySource').value,page:String(directoryPage)});
  try {
    const response=await fetch('/api/directory?'+params);
    if(!response.ok)throw Error();
    const data=await response.json();if(seq!==directoryRequest)return;
    if(el('directorySource').length===1)for(const [name,count] of data.providers){
      el('directorySource').add(new Option(name+' ('+count.toLocaleString()+')',name));
    }
    el('catalogSize').textContent=data.total.toLocaleString()+' indexed views · '+data.providers.length+' sources';
    el('directoryCount').textContent=data.count?'Showing '+(data.offset+1)+'–'+(data.offset+data.views.length)+' of '+data.count.toLocaleString()+' views':'No camera in the directory matches those terms.';
    const items=data.views.map(v=>{
      const li=document.createElement('li'),a=document.createElement('a'),span=document.createElement('span');
      a.href=v.liveUrl;a.target='_blank';a.rel='noopener noreferrer';a.textContent=v.name;
      span.textContent=[v.location,v.provider].join(' · ');li.append(a,span);return li;
    });
    el('directoryRows').replaceChildren(...items);
    el('prev').disabled=directoryPage===0;el('next').disabled=data.offset+data.views.length>=data.count;
  }catch{if(seq===directoryRequest)el('directoryCount').textContent='The camera directory is temporarily unavailable.';}
}
function filterDirectory(){directoryRequest++;directoryPage=0;clearTimeout(directoryTimer);directoryTimer=setTimeout(directory,180);}
el('directoryQuery').addEventListener('input',filterDirectory);el('directorySource').addEventListener('change',filterDirectory);
for(const [id,step] of [['prev',-1],['next',1]])el(id).addEventListener('click',()=>{directoryPage+=step;directory();});
const initial=new URLSearchParams(location.search);
field.value=(initial.get('q')||'').slice(0,450);
el('directoryQuery').value=(initial.get('place')||'').slice(0,150);
directory();
