import observations from './old-faithful-observations.json';

const byId=id=>document.getElementById(id);
const subscribe=byId('subscribe'),cancel=byId('cancelAlert'),notice=byId('plumeNotice');
let generation=0;
let timer;
function reportReplay(event,step){
  window.dispatchEvent(new CustomEvent('incarta:replay',{detail:{event,clock:step.clock,timestamp:step.timestamp,verdict:step.verdict,plumeChange:step.plumeChange,responseId:step.responseId,sourceSha256:step.sourceSha256}}));
}
function controls(running,label) {
  subscribe.disabled=running;
  subscribe.textContent=label;
  cancel.hidden=!running;
}
function showFrame(step) {
  byId('plumeFrame').src=step.image;
  byId('plumeFrame').alt=step.description;
  byId('frameTime').dateTime=step.timestamp;
  byId('frameTime').textContent=step.clock;
}
async function showStep(index,run) {
  const step=observations[index];
  // The alert and camera clock advance only after the matching frame has loaded.
  const image=new Image();
  image.src=step.image;
  try {
    await image.decode();
  } catch {
    if(run===generation){
      controls(false,'Try again');
      byId('watchStatus').textContent='This replay frame could not load.';
    }
    return;
  }
  if(run!==generation)return;
  showFrame(step);
  reportReplay('observation',step);
  if(step.verdict==='eruption_like_transition' && step.plumeChange==='sustained_expansion'){
    notice.hidden=false;
    reportReplay('alert',step);
    byId('watchStatus').textContent='Demo alert delivered in this tab.';
    controls(false,'Replay alert');
    return;
  }
  byId('watchStatus').textContent=step.status;
  if(index+1<observations.length)timer=setTimeout(()=>showStep(index+1,run),4000);
  else controls(false,'Replay alert');
}
subscribe.addEventListener('click',()=>{
  if(subscribe.disabled)return;
  clearTimeout(timer);
  notice.hidden=true;
  controls(true,'Watching replay…');
  byId('watchStatus').textContent='Alert armed. Checking the recorded frames…';
  showStep(0,++generation);
});
cancel.addEventListener('click',()=>{
  ++generation;clearTimeout(timer);notice.hidden=true;
  controls(false,'Notify me');showFrame(observations[0]);
  byId('watchStatus').textContent='Alert canceled.';
  subscribe.focus();
});
