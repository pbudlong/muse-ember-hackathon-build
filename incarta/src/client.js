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
  currentFrame=null;
  el('feature').hidden=true;
  const box=el('feedback');box.hidden=false;box.dataset.state=state;
  el('resultKind').textContent=kind;el('resultTitle').textContent=title;el('reason').textContent=message;
  el('coverage').textContent='';el('resultPlace').textContent='';el('reasonTitle').textContent='';
  el('resultImg').removeAttribute('src');el('resultFigure').hidden=true;el('liveLink').hidden=true;el('liveLink').removeAttribute('href');
}
async function findView() {
  const question=field.value.trim();
  if (!question || pending) {if(!question){field.value='';field.reportValidity();}return;}
  pending=true;el('submit').disabled=true;field.readOnly=true;
  el('submitText').textContent='Searching…';
  for(const chip of document.querySelectorAll('[data-example]')) chip.disabled=true;
  feedback('loading','Searching cameras','Checking the views…','Fetching recent frames from Mount Rainier and Yellowstone, then comparing them with your request.');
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
    el('coverage').textContent=data.checked+' of '+data.total+' cameras checked';
    if(matched){
      el('resultPlace').textContent=data.camera.park+' National Park';el('reasonTitle').textContent='Why this view';
      const img=el('resultImg');img.alt=data.camera.name+' webcam frame. '+data.reason;img.src=data.frame.url;
      el('resultFigure').hidden=false;el('liveLink').href=data.camera.liveUrl;el('liveLink').hidden=false;
      currentFrame={...data.frame,checkedAt:data.checkedAt,receivedAt:performance.now()};
      el('frameClock').textContent=new Intl.DateTimeFormat('en-US',{timeZone:data.camera.zone,month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit',timeZoneName:'short'}).format(new Date(data.frame.time));
      updateAge();
    } else {
      el('resultPlace').textContent='No recent frame clearly showed what you asked for.';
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
