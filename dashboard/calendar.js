(() => {
  const $ = id => document.getElementById(id);
  const key = 'verbrauch-calendar-v1:' + (localStorage.getItem('verbrauch-dashboard-household-id-v1') || localStorage.getItem('verbrauch-household-id-v1') || 'zuhause-haupt');
  let prefs = {enabled:false,mode:'list',count:5,days:30,returnMinutes:5,weeks:false,times:true,names:false,selected:null};
  try { Object.assign(prefs,JSON.parse(localStorage.getItem(key)||'{}')); } catch {}
  let data = {calendars:[],events:[]}, etag='', offset=0, returned=0;
  const status = msg => { $('calendar-status').textContent=msg; };
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  const dateFmt=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'});
  const dayKey=d=>{const p=Object.fromEntries(dateFmt.formatToParts(d).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
  const utc=s=>new Date(s+'T12:00:00Z');
  const plus=(s,n)=>{const d=utc(s);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
  const display=(s,options)=>new Intl.DateTimeFormat('de-DE',{timeZone:'UTC',...options}).format(utc(s));
  const time=s=>new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'}).format(new Date(s));
  const today=()=>dayKey(new Date());
  function endpoint(){const u=new URL(prefs.endpoint);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error('HTTPS-Worker-Adresse erforderlich');return u.origin;}
  async function api(path,method='GET',body,admin=false){
    const headers={Authorization:'Bearer '+(admin?$('calendar-admin-token').value:prefs.token)};
    if(body)headers['Content-Type']='application/json';
    if(path==='/events'&&etag)headers['If-None-Match']=etag;
    const r=await fetch(endpoint()+path,{method,headers,body:body?JSON.stringify(body):undefined,cache:'no-store'});
    if(r.status===304)return data;
    if(!r.ok){let msg='Verbindung fehlgeschlagen ('+r.status+')';try{msg=(await r.json()).error||msg;}catch{}throw Error(msg);}
    if(path==='/events')etag=r.headers.get('ETag')||'';
    return r.json();
  }
  function visible(){return data.events.filter(e=>data.calendars.some(c=>c.id===e.calendarId&&c.active&&(prefs.selected===null||prefs.selected.includes(c.id))));}
  function row(e,compact=false){const c=data.calendars.find(c=>c.id===e.calendarId),r=el('div',null,'cal-row');r.style.setProperty('--calendar-color',c?.color||'#888');if(prefs.times&&!compact)r.append(el('small',e.allDay?'Ganztägig':time(e.start)));const title=el('span',e.title+(prefs.names&&c?' · '+c.name:''));title.title=e.title;r.append(title);return r;}
  function onDay(e,d){return e.startDay<=d&&e.endDay>=d;}
  function weekStart(d){return plus(d,-((utc(d).getUTCDay()+6)%7));}
  function weekNumber(d){const x=utc(d);x.setUTCDate(x.getUTCDate()+4-(x.getUTCDay()||7));return Math.ceil(((x-new Date(Date.UTC(x.getUTCFullYear(),0,1)))/86400000+1)/7);}
  function render(){
    const root=$('calendar-content'),nav=$('calendar-nav');if(!root)return;
    root.replaceChildren();nav.replaceChildren();const now=today(),events=visible();
    if(prefs.mode==='list'){
      let last='',n=0;
      for(const e of events.filter(e=>(e.allDay?e.endDay>=now:Date.parse(e.end)>=Date.now())&&e.startDay<=plus(now,+prefs.days)).sort((a,b)=>a.start.localeCompare(b.start))){
        if(n>=+prefs.count)break;const d=e.startDay<now?now:e.startDay;
        const nodes=[];if(d!==last)nodes.push(el('div',d===now?'Heute':d===plus(now,1)?'Morgen':display(d,{weekday:'short',day:'numeric',month:'short'}),'cal-day'+(d===now?' cal-today':'')));
        nodes.push(row(e));root.append(...nodes);if(root.clientHeight&&root.scrollHeight>root.clientHeight){nodes.forEach(x=>x.remove());break;}last=d;n++;
      }
      if(!n)root.append(el('p','Keine anstehenden Termine'));return;
    }
    const month=prefs.mode==='month';
    let start=weekStart(now), label, monthFirst, dayCount=7;
    if(month){const d=utc(now);d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+offset);const first=d.toISOString().slice(0,10);monthFirst=first;start=weekStart(first);const end=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0,12));dayCount=Math.ceil((Math.round((end-utc(start))/86400000)+1)/7)*7;label=display(first,{month:'long',year:'numeric'});}else{start=plus(start,offset*7);label='KW '+weekNumber(start)+' · '+display(start,{day:'numeric',month:'short'})+' – '+display(plus(start,6),{day:'numeric',month:'short'});}
    for(const [text,delta] of [['‹',-1],[label,0],['›',1]]){const b=el(delta?'button':'strong',text);if(delta){b.type='button';b.onclick=()=>{offset+=delta;returned=Date.now();render();};}nav.append(b);}
    const grid=el('div',null,month?'cal-month'+(prefs.weeks?' with-weeks':''):'cal-week');
    if(month){if(prefs.weeks)grid.append(el('span','KW'));for(const d of ['Mo','Di','Mi','Do','Fr','Sa','So'])grid.append(el('strong',d));grid.style.gridTemplateRows='auto repeat('+(dayCount/7)+',minmax(0,1fr))';}
    for(let i=0;i<dayCount;i++){const d=plus(start,i);if(month&&prefs.weeks&&i%7===0)grid.append(el('span',weekNumber(d)));const box=el('div',null,'cal-cell'+(d===now?' cal-today':'')+(i%7>=5?' cal-weekend':'')+(month&&d.slice(0,7)!==monthFirst.slice(0,7)?' cal-outside':''));box.append(el('strong',month?+d.slice(-2):display(d,{weekday:'short',day:'numeric',month:'numeric'})));const list=events.filter(e=>onDay(e,d));for(const e of list.slice(0,2))box.append(row(e,month));if(list.length>2)box.append(el('small','+'+(list.length-2)+' weitere','cal-more'));grid.append(box);}
    root.append(grid);
    if(month)for(const box of grid.querySelectorAll('.cal-cell')){
      const rows=[...box.querySelectorAll('.cal-row')];
      const d=plus(start,[...grid.querySelectorAll('.cal-cell')].indexOf(box));
      const total=events.filter(e=>onDay(e,d)).length;
      let more=box.querySelector('.cal-more');
      while(box.scrollHeight>box.clientHeight&&rows.length){
        rows.pop().remove();
        if(!more){more=el('small','','cal-more');box.append(more);}
        more.textContent='+'+(total-rows.length)+' weitere';
      }
    }
  }
  async function load(){try{data=await api('/events');status('');if(data.calendars.some(c=>c.stale))status('Ein Kalender ist möglicherweise nicht aktuell.');try{localStorage.setItem(key+':cache',JSON.stringify({data,etag,endpoint:prefs.endpoint}));}catch{}render();return true;}catch(e){status('Kalender: '+e.message+' · letzter verfügbarer Stand');return false;}}
  const form=$('calendar-device');
  if(form){
    for(const input of form.elements){if(!input.name)continue;if(input.type==='checkbox')input.checked=!!prefs[input.name];else input.value=prefs[input.name]??'';}
    function selection(){const root=$('calendar-selection');root.replaceChildren();for(const c of data.calendars){const l=el('label'),b=el('input');b.type='checkbox';b.checked=prefs.selected===null||prefs.selected.includes(c.id);b.value=c.id;l.append(b,document.createTextNode(' '+c.name));root.append(l);}}
    form.onsubmit=async e=>{e.preventDefault();const oldEndpoint=prefs.endpoint,oldToken=prefs.token;for(const input of form.elements){if(!input.name)continue;prefs[input.name]=input.type==='checkbox'?input.checked:input.value;}if(oldEndpoint!==prefs.endpoint||oldToken!==prefs.token){localStorage.removeItem(key+':cache');data={calendars:[],events:[]};prefs.selected=null;}const boxes=[...$('calendar-selection').querySelectorAll('input')];if(boxes.length&&oldEndpoint===prefs.endpoint&&oldToken===prefs.token)prefs.selected=boxes.filter(b=>b.checked).map(b=>b.value);localStorage.setItem(key,JSON.stringify(prefs));etag='';if(prefs.endpoint&&prefs.token&&await load()){selection();status('Gerät gespeichert und verbunden.');}else if(!prefs.enabled)status('Gerät gespeichert.');};
    const edit=$('calendar-edit');
    async function adminList(){try{const result=await api('/admin','GET',null,true);const list=$('calendar-admin-list');list.replaceChildren();for(const c of result.calendars){const r=el('div'),label=el('span',c.name+' · '+(c.active?'aktiv':'inaktiv'));label.style.borderLeft='4px solid '+c.color;r.append(label);const b=el('button','Bearbeiten');b.onclick=()=>{for(const f of edit.elements){if(f.name in c){if(f.type==='checkbox')f.checked=c[f.name];else f.value=c[f.name];}}};const del=el('button','Löschen');del.onclick=async()=>{if(!confirm('Kalender löschen?'))return;try{await api('/admin','DELETE',{id:c.id},true);await adminList();}catch(e){status(e.message);}};r.append(b,del);list.append(r);}status('Verwaltung geladen.');}catch(e){status(e.message);}}
    $('calendar-admin-load').onclick=adminList;
    $('calendar-refresh').onclick=async()=>{try{const r=await api('/refresh','POST',{},true);status(r.message);etag='';await load();selection();}catch(e){status(e.message);}};
    edit.onsubmit=async e=>{e.preventDefault();const body=Object.fromEntries(new FormData(edit));body.active=edit.elements.active.checked;try{await api('/admin','POST',body,true);edit.reset();edit.elements.id.value='';await adminList();etag='';await load();selection();}catch(e){status(e.message);}};
    edit.onreset=()=>{setTimeout(()=>edit.elements.id.value='',0);};
    if(prefs.endpoint&&prefs.token&&prefs.enabled)load().then(selection);return;
  }
  if(!prefs.enabled)return;
  document.body.classList.add('calendar-enabled');$('personal-calendar').hidden=false;
  try{const c=JSON.parse(localStorage.getItem(key+':cache')||'null');if(c?.endpoint===prefs.endpoint){data=c.data;etag=c.etag;}}catch{}
  render();load();setInterval(load,30*60*1000);
  let lastDay=today();setInterval(()=>{if(today()!==lastDay||(offset&&Date.now()-returned>+prefs.returnMinutes*60000)){lastDay=today();offset=0;render();}},60000);
})();
