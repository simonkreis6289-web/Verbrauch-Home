import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{parseCalendar} from './worker.js';
const wrap=s=>'BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'+s+'\r\nEND:VCALENDAR';
const event=(s)=>'BEGIN:VEVENT\r\n'+s+'\r\nEND:VEVENT';
const now=new Date('2026-11-30T12:00:00Z');
test('recurrence, exclusion, moved occurrence and all-day boundaries',()=>{
 const text=wrap([event('UID:a\r\nDTSTART;VALUE=DATE:20261130\r\nDTEND;VALUE=DATE:20261202\r\nSUMMARY:Mehr Tage'),event('UID:b\r\nDTSTART:20261201T100000Z\r\nDTEND:20261201T110000Z\r\nRRULE:FREQ=DAILY;COUNT=4\r\nEXDATE:20261202T100000Z\r\nSUMMARY:Serie'),event('UID:b\r\nRECURRENCE-ID:20261203T100000Z\r\nDTSTART:20261203T150000Z\r\nDTEND:20261203T160000Z\r\nSUMMARY:Verschoben')].join('\r\n'));
 const rows=parseCalendar(text,'x',now);
 assert.equal(rows.length,4);assert.equal(rows[0].endDay,'2026-12-01');assert.equal(rows.filter(x=>x.title==='Verschoben').length,1);
});
test('unauthorized request never reads KV',async()=>{const r=await worker.fetch(new Request('https://example.org/events'),{READ_TOKEN:'read',ADMIN_TOKEN:'admin'});assert.equal(r.status,401);});
test('reader never sees secret URL',async()=>{const env={READ_TOKEN:'read',ADMIN_TOKEN:'admin',CALENDAR_KV:{get:async()=>({calendars:[{id:'a',active:true,url:'secret'}],events:[]})}};const r=await worker.fetch(new Request('https://example.org/events',{headers:{Authorization:'Bearer read'}}),env);assert.equal(r.status,200);assert.ok(!(await r.text()).includes('secret'));});
