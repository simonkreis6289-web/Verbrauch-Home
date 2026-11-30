import ICAL from 'ical.js';
const KEY='calendar-state-v1';
const empty=()=>({calendars:[],events:[]});
let lastManual=0;
let cachedState, cachedAt=0;
const failures=new Set();
let queue=Promise.resolve();
function serialize(fn){const p=queue.then(fn,fn);queue=p.catch(()=>{});return p;}
const dayFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'});
const day=d=>dayFormat.format(d);
function shift(s,n){const d=new Date(s+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function parseTime(t){
  if(t.isDate)return new Date(t.toString()+'T00:00:00Z');
  if(t.zone.tzid==='floating'){
    const naive=Date.UTC(t.year,t.month-1,t.day,t.hour,t.minute,t.second);
    const f=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
    const parts=Object.fromEntries(f.formatToParts(new Date(naive)).map(p=>[p.type,p.value]));
    return new Date(naive-(Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute,+parts.second)-naive));
  }
  return t.toJSDate();
}
export function parseCalendar(text,id,now=new Date()){
  const root=new ICAL.Component(ICAL.parse(text));
  if(root.name!=='vcalendar')throw Error('Keine ICS-Kalenderdatei');
  for(const z of root.getAllSubcomponents('vtimezone'))ICAL.TimezoneService.register(new ICAL.Timezone(z));
  const components=root.getAllSubcomponents('vevent');
  const events=components.map(c=>new ICAL.Event(c));
  const startWindow=new Date(now);startWindow.setUTCMonth(startWindow.getUTCMonth()-1);
  const endWindow=new Date(now);endWindow.setUTCMonth(endWindow.getUTCMonth()+6);
  const result=[],seen=new Set();
  function emit(event,start,end,recurrence){
    if(event.component.getFirstPropertyValue('status')==='CANCELLED')return;
    const a=parseTime(start),b=parseTime(end);if(b<startWindow||a>endWindow)return;
    const startDay=start.isDate?start.toString():day(a);
    const endDay=end.isDate?shift(end.toString(),-1):day(new Date(Math.max(a.getTime(),b.getTime()-1)));
    const key=id+':'+event.uid+':'+(recurrence||start.toString());if(seen.has(key))return;
    seen.add(key);result.push({id:key,calendarId:id,title:String(event.summary||'(Ohne Titel)').slice(0,300),allDay:start.isDate,start:a.toISOString(),end:b.toISOString(),startDay,endDay:endDay<startDay?startDay:endDay});
  }
  for(const e of events){
    if(e.isRecurrenceException())continue;
    for(const ex of events.filter(x=>x.isRecurrenceException()&&x.uid===e.uid))e.relateException(ex);
    if(!e.isRecurring()){emit(e,e.startDate,e.endDate,'');continue;}
    const it=e.iterator();let steps=0;
    for(let next=it.next();next;next=it.next()){
      if(++steps>20000)throw Error('Terminserie zu groß');
      if(parseTime(next)>endWindow)break;
      const detail=e.getOccurrenceDetails(next);emit(detail.item,detail.startDate,detail.endDate,next.toString());
    }
  }
  for(const ex of events.filter(x=>x.isRecurrenceException()))if(ex.component.getFirstPropertyValue('status')!=='CANCELLED'&&ex.startDate)emit(ex,ex.startDate,ex.endDate,ex.recurrenceId.toString());
  return result.sort((a,b)=>a.start.localeCompare(b.start)||a.id.localeCompare(b.id));
}
function sourceUrl(raw,env){
  const u=new URL(String(raw).replace(/^webcal:/i,'https:'));
  const allowed=(env.CALENDAR_HOSTS||'').split(',').map(x=>x.trim().toLowerCase());
  const apple=/^p[0-9]+-caldav\.icloud\.com$/.test(u.hostname);
  if(u.protocol!=='https:'||u.username||u.password||u.port||(!allowed.includes(u.hostname)&&!apple))throw Error('Kalenderanbieter nicht freigegeben');
  return u;
}
async function retrieve(c,env){
  let u=sourceUrl(c.url,env);
  let r;
  for(let i=0;i<4;i++){
    r=await fetch(u.href,{redirect:'manual',signal:AbortSignal.timeout(12000)});
    if(![301,302,303,307,308].includes(r.status))break;
    const location=r.headers.get('Location');
    if(!location||i===3)throw Error('Ungültige Kalenderweiterleitung');
    u=sourceUrl(new URL(location,u).href,env);
  }
  if(!r.ok)throw Error('Kalenderanbieter nicht erreichbar');
  const reader=r.body.getReader();let size=0,txt='';const decoder=new TextDecoder();
  for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>2_000_000){await reader.cancel();throw Error('Kalenderdatei zu groß');}txt+=decoder.decode(value,{stream:true});}txt+=decoder.decode();
  return parseCalendar(txt,c.id);
}
async function state(env,cache=false){if(cache&&cachedState&&Date.now()-cachedAt<60000)return cachedState;const value=await env.CALENDAR_KV.get(KEY,'json')||empty();cachedState=value;cachedAt=Date.now();return value;}
async function save(env,before,after){const raw=JSON.stringify(after);if(raw!==JSON.stringify(before)){await env.CALENDAR_KV.put(KEY,raw);cachedState=after;cachedAt=Date.now();}}
async function refresh(env){
  const old=await state(env),next=structuredClone(old);
  for(const c of next.calendars.filter(c=>c.active)){
    try{const events=await retrieve(c,env);next.events=next.events.filter(e=>e.calendarId!==c.id).concat(events);failures.delete(c.id);}
    catch{failures.add(c.id);console.warn('Kalenderabruf fehlgeschlagen',c.id);/* retain previous data; no status-only KV write */}
  }
  next.events.sort((a,b)=>a.start.localeCompare(b.start)||a.id.localeCompare(b.id));
  // Do not persist transient status changes alone.
  if(JSON.stringify(next.events)!==JSON.stringify(old.events))await save(env,old,next);
  return {message:'Aktualisierung beendet; bei Anbieterfehlern bleiben bisherige Termine erhalten.'};
}
const publicCalendar=({url,...c})=>c;
const hash=async s=>'"'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('')+'"';
export default {
  scheduled(_event,env,ctx){ctx.waitUntil(serialize(()=>refresh(env)));},
  async fetch(req,env){
    const origin=req.headers.get('Origin'),headers={'Cache-Control':'private, no-store','Content-Type':'application/json','Vary':'Origin, Authorization','Access-Control-Expose-Headers':'ETag'};
    if(origin===env.ALLOWED_ORIGIN)headers['Access-Control-Allow-Origin']=origin;
    const respond=(value,status=200,extra={})=>new Response(value===null?null:JSON.stringify(value),{status,headers:{...headers,...extra}});
    if(origin&&origin!==env.ALLOWED_ORIGIN)return respond({error:'Nicht erlaubter Ursprung'},403);
    if(req.method==='OPTIONS')return respond(null,204,{'Access-Control-Allow-Methods':'GET, POST, DELETE, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type, If-None-Match','Access-Control-Max-Age':'86400'});
    const token=req.headers.get('Authorization')||'',admin=!!env.ADMIN_TOKEN&&token==='Bearer '+env.ADMIN_TOKEN,reader=!!env.READ_TOKEN&&token==='Bearer '+env.READ_TOKEN;
    const path=new URL(req.url).pathname;
    if(!admin&&!(reader&&path==='/events'&&req.method==='GET'))return respond({error:'Nicht autorisiert'},401);
    try{
      if(path==='/events'&&req.method==='GET'){
        const s=await state(env,true),active=s.calendars.filter(c=>c.active);
        const payload={calendars:s.calendars.map(c=>({...publicCalendar(c),stale:failures.has(c.id)})),events:s.events.filter(e=>active.some(c=>c.id===e.calendarId))};
        const tag=await hash(JSON.stringify(payload));return req.headers.get('If-None-Match')===tag?respond(null,304,{ETag:tag}):respond(payload,200,{ETag:tag});
      }
      if(path==='/admin'&&req.method==='GET')return respond({calendars:(await state(env)).calendars});
      if(path==='/refresh'&&req.method==='POST')return await serialize(async()=>{if(Date.now()-lastManual<300000)return respond({error:'Bitte fünf Minuten warten'},429);lastManual=Date.now();return respond(await refresh(env));});
      if(path==='/admin'&&['POST','DELETE'].includes(req.method))return await serialize(async()=>{
        const raw=await req.text();if(raw.length>10000)return respond({error:'Anfrage zu groß'},400);const b=JSON.parse(raw),old=await state(env),next=structuredClone(old);
        if(req.method==='DELETE'){next.calendars=next.calendars.filter(c=>c.id!==b.id);next.events=next.events.filter(e=>e.calendarId!==b.id);}
        else{
          if(!b.name||!/^#[0-9a-f]{6}$/i.test(b.color))return respond({error:'Name und Farbe erforderlich'},400);
          if(!b.id&&next.calendars.length>=10)return respond({error:'Maximal zehn Kalender'},400);
          const c={id:b.id||crypto.randomUUID(),name:String(b.name).slice(0,80),url:sourceUrl(b.url,env).href,color:b.color,type:String(b.type||'').slice(0,40),active:b.active!==false};
          if(b.id&&!next.calendars.some(x=>x.id===b.id))return respond({error:'Kalender nicht gefunden'},404);
          const events=await retrieve(c,env);next.calendars=next.calendars.filter(x=>x.id!==c.id).concat(c);next.events=next.events.filter(e=>e.calendarId!==c.id).concat(events).sort((a,b)=>a.start.localeCompare(b.start)||a.id.localeCompare(b.id));
        }
        await save(env,old,next);return respond({ok:true});
      });
      return respond({error:'Unbekannter Endpunkt'},404);
    }catch{ return respond({error:'Kalender konnte nicht verarbeitet werden. Anbieter, ICS-Adresse und Freigabe prüfen.'},400); }
  }
};
