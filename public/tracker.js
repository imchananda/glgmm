"use strict";

const stages = [
  ["announce","เปิดตัว","+"],["read","อ่านบท","≡"],["workshop","เวิร์กช็อป","W"],
  ["fitting","ฟิตติ้ง","F"],["shoot","ถ่ายทำ","Q"],["wrap","ปิดกล้อง","■"],["air","ออนแอร์","▶"]
];
const airStatuses = {unknown:"ยังไม่ประกาศวันฉาย",scheduled:"มีกำหนดฉาย",airing:"กำลังออนแอร์",ended:"ฉายจบแล้ว",postponed:"เลื่อนฉาย"};
const mediaTypes = {pilot:"Pilot",teaser:"ทีเซอร์",trailer:"ตัวอย่างเต็ม",other:"คลิปอื่น ๆ"};
const defaultLineups = ["GMMTV2026","GMMTVNEXT"];
const episodeStates = {current:"กำลังทำ",done:"ยืนยันแล้ว"};
const fixture = [
  {id:"demo-1",lineup:"GMMTV2026",name:"ดาวตกที่ป้ายรถเมล์",english:"Last Stop, Starlight",director:"กานต์ วัฒน์",cast:"พิมพ์ · รับบท ม่าน\nนที · รับบท ริว",episodes:"12",air_status:"unknown",summary:"รถเมล์เที่ยวสุดท้ายพาคนสองคนมาพบกันที่ป้ายเดิมทุกคืน",published:true},
  {id:"demo-2",lineup:"GMMTV2026",name:"ฤดูที่ใจเริ่มจำ",english:"When It Felt Like Spring",director:"มีนา ศรี",cast:"ขวัญ · รับบท ลิน\nอันดา · รับบท เพลง",air_status:"unknown",published:true},
  {id:"demo-3",lineup:"GMMTV2026",name:"เทปม้วนสุดท้าย",english:"The Last Tape",director:"ธันวา วีร์",cast:"เก้า · รับบท ภู\nต้นน้ำ · รับบท วิน",episodes:"10",air_status:"scheduled",air_date:"2027-01-15",channel:"ช่องทางตัวอย่าง",published:true},
  {id:"demo-4",lineup:"GMMTV2026",name:"ร้านกาแฟหลังเลิกเรียน",english:"The After School Café",director:"กานต์ วัฒน์",cast:"พิมพ์ · รับบท มายด์\nน้ำฟ้า · รับบท แก้ว",episodes:"8",air_status:"airing",air_date:"2026-11-22",published:true},
  {id:"demo-5",lineup:"GMMTVNEXT",name:"โพสต์การ์ดจากอนาคต",english:"Postcards from Tomorrow",air_status:"unknown",published:true},
];
const sampleStages = [["announce","read","workshop","fitting","shoot"],["announce","workshop"],["announce","read","workshop","fitting","shoot","wrap"],["announce","read","workshop","fitting","shoot","wrap"],["announce"]];
const eventSamples = fixture.flatMap((series,i)=>sampleStages[i].map((stage,j)=>{
  const current = (i===0 && stage==="shoot") || (i===1 && stage==="workshop");
  return {id:series.id+"-"+stage,series_id:series.id,stage,state:current?"current":"done",date:"2026-"+(stage==="shoot"?"11":"10")+"-"+String(11+j*4).padStart(2,"0"),detail:stage==="shoot"&&i===0?"อัปเดตเบื้องหลังการถ่ายทำจากข้อมูลตัวอย่าง":"เหตุการณ์สมมติสำหรับทดลองใช้งาน",queue:stage==="shoot"&&i===0?"12":""};
}));
const DEMO = {series:fixture,updates:eventSamples,media:[]};
const KEY = "gmmtv-tracker-demo-v1";
const view = document.getElementById("view");
const dialog = document.getElementById("detail");
const connection = document.getElementById("connection");
const state = {data:null, mode:"loading",admin:false,page:"tracker",lineup:"GMMTV2026",filter:"all",search:"",expanded:null,mobile:new Set(),pending:false,calendarMonth:null,calendarDay:null};

const esc = value => String(value ?? "").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
const dateFormat = new Intl.DateTimeFormat("th-TH-u-ca-gregory",{timeZone:"UTC",day:"numeric",month:"short",year:"numeric"});
const shortFormat = new Intl.DateTimeFormat("th-TH-u-ca-gregory",{timeZone:"UTC",day:"numeric",month:"short"});
const bangkokDate = new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"});
function todayInBangkok(now=new Date()) {
  const {year,month,day}=Object.fromEntries(bangkokDate.formatToParts(now).map(({type,value})=>[type,value]));
  return year+"-"+month+"-"+day;
}
function dateText(date,short=false) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date??"")) return "";
  const parsed = new Date(date+"T00:00:00Z");
  return Number.isNaN(+parsed)?"":(short?shortFormat:dateFormat).format(parsed);
}
function safeLinkUrl(value) {
  let safe;
  try { safe = new URL(value); } catch { return ""; }
  if ((safe.protocol!=="https:" && safe.protocol!=="http:") || safe.username || safe.password) return "";
  return safe.href;
}
function dataLink(value,label) {
  const url=safeLinkUrl(value);
  return url?'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+'</a>':"";
}
function canonicalLineup(value) {
  return value==="GMMTVNEXTGEN"?"GMMTVNEXT":value;
}
function demoData() {
  try {
    const saved=JSON.parse(localStorage.getItem(KEY));
    if (saved?.series && saved?.updates && saved?.media) {
      for (const series of saved.series) series.lineup=canonicalLineup(series.lineup);
      return saved;
    }
  } catch {}
  return structuredClone(DEMO);
}
function markConnection(message) {
  connection.dataset.mode=state.mode;
  connection.textContent=message??({loading:"กำลังโหลดข้อมูล",demo:"ข้อมูลสมมติ · การแก้ไขบันทึกในเบราว์เซอร์นี้",sheets:"",error:"โหลดข้อมูลไม่สำเร็จ ลองกดรีเฟรชอีกครั้ง"})[state.mode];
}
function syncConfig(data) {
  state.mode=data.mode;
  state.admin=data.admin;
  state.data=data.mode==="demo"?demoData():data;
  if (!lineups().includes(state.lineup)) state.lineup=lineups()[0];
  markConnection();
}
async function readTrackerResponse(response,fallback) {
  let result;
  try { result=await response.json(); }
  catch { throw new Error("เซิร์ฟเวอร์ตอบกลับผิดรูปแบบ (HTTP "+response.status+")"); }
  if(!response.ok)throw new Error(result?.message||fallback);
  return result;
}
async function refresh() {
  try {
    const res=await fetch("/api/tracker",{cache:"no-store"});
    const result=await readTrackerResponse(res,"โหลดข้อมูลล่าสุดไม่สำเร็จ");
    syncConfig(result);
    render();
  } catch(error) {
    if (!state.data) state.mode="error";
    markConnection(error.message||"โหลดข้อมูลล่าสุดไม่สำเร็จ · ลองกดรีเฟรช");
    if(!state.data) render();
  }
}
function lineups() {
  return [...new Set([...defaultLineups,...(state.data?.series??[]).filter(s=>s.published||state.admin).map(s=>s.lineup)])];
}
function lineupSelect() {
  return '<select id="lineup" aria-label="ไลน์อัป">'+lineups().map(l=>'<option'+(l===state.lineup?' selected':'')+'>'+esc(l)+'</option>').join("")+'</select>';
}
function eventsFor(id,stage,includeHidden=false) {
  return state.data.updates.filter(e=>e.series_id===id && (includeHidden||!e.hidden) && (!stage || e.stage===stage))
    .slice().reverse().sort((a,b)=>(b.date??"").localeCompare(a.date??""));
}
function stageInfo(series,stage) {
  const latest=eventsFor(series.id,stage)[0];
  if(stage==="air") {
    const {status,date}=airInfo(series);
    if(status==="airing")return ["current","กำลังฉาย","play"];
    if(status==="ended")return ["done","ฉายจบแล้ว","check"];
    if(status==="postponed")return ["none","เลื่อนฉาย","dash"];
    if(status==="scheduled")return ["planned",dateText(date,true)||"มีกำหนด","calendar"];
    return ["none","รออัปเดต","waiting"];
  }
  if(stage==="announce") {
    const launch=state.data.lineups?.find(item=>item.id===series.lineup)?.launch_date;
    return dayNumber(launch)!==null&&launch<=todayInBangkok()?["done",dateText(launch,true),"check"]:["none","รอตั้งวัน","waiting"];
  }
  if (!latest) return ["none","รออัปเดต","waiting"];
  return [latest.state,latest.queue&&stage==="shoot"?"Q"+latest.queue:episodeStates[latest.state],latest.state==="done"?"check":stage==="shoot"?"camera":"hourglass"];
}
function production(s) {
  if(stageInfo(s,"wrap")[0]==="done") return "ปิดกล้องแล้ว";
  const newest=eventsFor(s.id).find(e=>e.stage!=="air");
  if(newest?.stage==="shoot") return newest.queue?"พบอัปเดตถึง Q"+newest.queue:"กำลังถ่ายทำ";
  return newest ? stages.find(([k])=>k===newest.stage)?.[1] ?? "" : "รออัปเดตการผลิต";
}
function airInfo(series,today=todayInBangkok()) {
  let status=series.air_status||"unknown";
  if(status==="postponed")return {status,date:""};
  let date=dayNumber(series.air_date)===null?"":series.air_date;
  if(!series.air_configured&&(!date||status==="unknown")) {
    const history=eventsFor(series.id,"air").filter(event=>event.state==="done"&&!String(event.detail??"").includes(" → "));
    const legacyDate=history.map(event=>event.date).filter(value=>dayNumber(value)!==null).sort()[0];
    date=date||legacyDate||"";
    if(status==="unknown"&&history.length)status="airing";
  }
  if(date>today||(status==="unknown"&&date))status="scheduled";
  return {status,date};
}
function hasAired(series) {
  return ["airing","ended"].includes(airInfo(series).status);
}
const filters={
  all:()=>true,
  shoot:s=>!hasAired(s)&&eventsFor(s.id,"shoot").length>0&&!eventsFor(s.id,"wrap").some(event=>event.state==="done"),
  waiting:s=>!hasAired(s)&&(airInfo(s).status==="scheduled"||stageInfo(s,"wrap")[0]==="done"),
  airing:hasAired
};
const metricDefs=[["all","ซีรีส์ทั้งหมด","▦"],["shoot","กำลังถ่ายทำ","Q"],["waiting","รอออนแอร์","▣"],["airing","ออนแอร์แล้ว","▶"]];
function publicSeries() {
  return state.data.series.filter(s=>s.published && s.lineup===state.lineup);
}
function seriesSearch(s) {
  return [s.name,s.english,s.cast,s.director].some(v=>String(v??"").toLowerCase().includes(state.search.trim().toLowerCase()));
}
function mediaFor(id) { return state.data.media.filter(m=>m.series_id===id); }
function mediaLinks(id) {
  const media=mediaFor(id);
  return media.length?media.map(m=>'<li>'+dataLink(m.url,m.title||mediaTypes[m.type])+(m.date?" · "+esc(dateText(m.date)):"")+'</li>').join(""):"<li>ยังไม่มีลิงก์คลิป</li>";
}
function airText(s) {
  const {status,date}=airInfo(s);
  if(status==="postponed")return airStatuses.postponed;
  return dateText(date)||s.air_window||airStatuses[status]||airStatuses.unknown;
}
function dayNumber(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value??"")) return null;
  const date=new Date(value+"T00:00:00Z");
  return Number.isNaN(+date)||date.toISOString().slice(0,10)!==value?null:+date/86_400_000;
}
function airTiming(series,today=todayInBangkok()) {
  const {status,date}=airInfo(series,today);
  if(status==="airing"||status==="ended")return null;
  const day=dayNumber(today);
  const announced=dayNumber(state.data.lineups?.find(item=>item.id===series.lineup)?.launch_date);
  const starts=status==="scheduled"?dayNumber(date):null;
  const elapsed=announced===null||announced>day?null:day-announced;
  const remaining=starts===null?null:starts-day;
  const total=announced!==null&&starts!==null&&starts>=announced?starts-announced:null;
  return {elapsed,remaining,total};
}
function airClockText(series,detailed=false) {
  const timing=airTiming(series);
  if (!timing) return "";
  const {elapsed,remaining,total}=timing;
  const since=elapsed===null?"ยังไม่มีวันเปิดตัว":"เปิดตัวมาแล้ว "+elapsed+" วัน";
  let until="";
  if (remaining!==null) {
    until=remaining>0?"อีก "+remaining+" วันฉาย":remaining===0?"มีกำหนดฉายวันนี้":"รอยืนยันสถานะออนแอร์";
  }
  return '<span class="clock-elapsed">'+esc(since)+'</span>'
    +(until?'<strong class="clock-remaining">'+esc(until)+'</strong>':"")
    +(detailed&&total!==null?'<span class="clock-total">เปิดตัวถึงกำหนดฉาย '+total+' วัน</span>':"");
}
function airClock(series,detailed=false) {
  const text=airClockText(series,detailed);
  return text?'<span class="air-clock" data-air-clock="'+esc(series.id)+'"'+(detailed?" data-detailed":"")+'>'+text+'</span>':"";
}
function timelineTiming(series,today=todayInBangkok()) {
  const launch=state.data.lineups?.find(item=>item.id===series.lineup)?.launch_date;
  const {status,date}=airInfo(series,today);
  const stopped=status==="airing"||status==="ended";
  const finish=stopped?date:today;
  const startDay=dayNumber(launch);
  const endDay=dayNumber(finish);
  const days=startDay!==null&&endDay!==null&&endDay>=startDay?endDay-startDay:null;
  return {status,stopped,launch:startDay===null?"":launch,finish,days};
}
function launchBadge(series) {
  const {launch,finish,stopped,days}=timelineTiming(series);
  if(!launch)return '<span class="launch-badge"><small>รอตั้งวันเปิดตัวไลน์อัป</small></span>';
  if(!finish)return '<span class="launch-badge"><small>รอวันที่เริ่มออนแอร์</small></span>';
  if(days===null)return '<span class="launch-badge"><small>ตรวจสอบวันเปิดตัวและวันฉาย</small></span>';
  const rangeLabel="จาก "+dateText(launch)+" ถึง "+dateText(finish)+(stopped?" (วันเริ่มออนแอร์)":" (วันนี้)");
  const start=new Date(launch+"T00:00:00Z"), end=new Date(finish+"T00:00:00Z");
  let months=(end.getUTCFullYear()-start.getUTCFullYear())*12+end.getUTCMonth()-start.getUTCMonth();
  const anchor=count=>{
    const d=new Date(start); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth()+count);
    const last=new Date(d); last.setUTCMonth(last.getUTCMonth()+1); last.setUTCDate(0);
    d.setUTCDate(Math.min(start.getUTCDate(),last.getUTCDate()));return d;
  };
  if(anchor(months)>end)months--;
  const quantities=[[Math.floor(months/12),"ปี"],[months%12,"เดือน"],[(end-anchor(months))/86400000,"วัน"]];
  return '<span class="launch-badge '+(stopped?"launch-finished":"launch-running")+'"><span class="pixel-clock" role="img" aria-label="'+rangeLabel+'" title="'+rangeLabel+'"></span><span>'+quantities.filter(([n,unit])=>n||(unit==="วัน"&&finish===launch)).map(([n,unit])=>'<b>'+n+'</b> '+unit).join(' ')+'</span></span>';
}
view.addEventListener("submit",async event=>{
  if(!event.target.matches("[data-lineup-settings]"))return;
  event.preventDefault();
  if(state.pending)return;
  const launch_date=new FormData(event.target).get("launch_date");
  state.pending=true;
  try{await saveTracker({type:"lineup",id:state.lineup,values:{launch_date}});render();markConnection("บันทึกวันเปิดตัวไลน์อัปแล้ว");}
  catch(error){markConnection(error.message);}
  finally{state.pending=false;}
});
function eventList(events) {
  return events.length?'<ol class="events">'+events.map(e=>'<li>'+(e.date?'<time datetime="'+esc(e.date)+'">'+esc(dateText(e.date))+'</time> ':"")+'<b>'+esc(stages.find(([k])=>k===e.stage)?.[1]??"อัปเดต")+(e.queue?' · Q'+esc(e.queue):'')+'</b>'+(e.detail?' · '+esc(e.detail):'')+(e.url?' · '+dataLink(e.url,"แหล่งอ้างอิง"):'')+'</li>').join("")+'</ol>':'<p>ยังไม่มีอัปเดตในขั้นตอนนี้</p>';
}
function seriesPlayback(series) {
  const {status}=airInfo(series);
  if(status!=="airing"&&status!=="ended")return null;
  const url=safeLinkUrl(series.watch_url);
  const replay=status==="ended";
  const label=replay?"ดูย้อนหลัง":"รับชม";
  return {url,replay,label,aria:label+" "+series.name+" (เปิดแท็บใหม่)"};
}
function seriesProgressBadge(series,playback) {
  if(playback) {
    const icon='<i aria-hidden="true">▶</i>';
    if(!playback.url)return '<span class="mobile-progress air">'+icon+'<strong>'+(playback.replay?"ฉายจบแล้ว":"กำลังฉาย")+'</strong></span>';
    return '<a class="mobile-progress watch-link'+(playback.replay?' replay':'')+'" href="'+esc(playback.url)+'" target="_blank" rel="noopener noreferrer" aria-label="'+esc(playback.aria)+'">'+icon+'<strong>'+playback.label+'</strong></a>';
  }
  const step=[...stages].reverse().find(([key])=>key!=="air"&&key!=="announce"&&stageInfo(series,key)[0]!=="none");
  const {status,date}=airInfo(series);
  const hasAir=status!=="unknown";
  const [key,label,glyph]=step??["","รออัปเดต","…"];
  const shot=key==="shoot"?eventsFor(series.id,"shoot")[0]:null;
  const title=hasAir?airStatuses[status]:key==="wrap"?"ปิดกล้องแล้ว":label;
  const detail=hasAir?(status==="scheduled"?dateText(date,true)||series.air_window:""):shot?.queue?"Q"+shot.queue:"";
  const theme=hasAir?(status==="scheduled"?"planned":"air"):key==="shoot"?"shoot":"";
  return '<span class="mobile-progress '+theme+'"><i aria-hidden="true">'+(hasAir?"▶":glyph)+'</i><span><strong>'+esc(title)+'</strong>'+(detail?'<small>'+esc(detail)+'</small>':'')+'</span></span>';
}
function seriesRow(s) {
  const thaiName=String(s.name??"").trim();
  const englishName=String(s.english??"").trim();
  const title=englishName&&englishName!==thaiName
    ? '<span lang="en">'+esc(englishName)+'</span><br><span class="series-name-th" lang="th">'+esc(thaiName)+'</span>'
    : esc(thaiName);
  const current=state.expanded?.id===s.id?state.expanded.stage:null;
  const mobileOpen=state.mobile.has(s.id);
  const playback=seriesPlayback(s);
  const teaser=mediaFor(s.id).find(m=>m.type==="teaser");
  const steps=stages.map(([key])=>stageInfo(s,key));
  const latest=steps.findLastIndex(([style,,icon],index)=>index>0&&(style!=="none"||icon==="dash"));
  return '<div class="series'+(mobileOpen?' mobile-open':'')+'"><div class="series-info"><div class="series-copy"><span class="lineup-tag">'+esc(s.lineup)+'</span><button class="series-name" data-detail="'+esc(s.id)+'">'+title+'</button>'+launchBadge(s)+(teaser?'<span class="series-meta">'+dataLink(teaser.url,"ดูทีเซอร์")+'</span>':"")+'</div>'+seriesProgressBadge(s,playback)+'</div><button class="quiet mobile-toggle" data-mobile="'+esc(s.id)+'" aria-expanded="'+mobileOpen+'">'+(mobileOpen?"ซ่อนไทม์ไลน์":"ดูไทม์ไลน์")+'</button>'+stages.map(([key,label],i)=>{
    const [style,text,icon]=steps[i];
    const connected=style==="done"&&steps[i-1]?.[0]==="done";
    const watch=key==="air"&&playback?.url;
    const replay=watch&&playback.replay?" replay":"";
    const iconMarkup='<span class="stage-icon" data-icon="'+(watch?"play":icon)+'" aria-hidden="true"></span>';
    const control=watch
      ? '<a class="stage-button '+style+replay+'" href="'+esc(playback.url)+'" target="_blank" rel="noopener noreferrer" aria-label="'+esc(playback.aria)+'">'+iconMarkup+'</a>'
      : '<button type="button" class="stage-button '+style+'" data-stage="'+key+'" data-series="'+esc(s.id)+'" aria-label="'+esc(s.name+' · '+label+' · '+text)+'" aria-expanded="'+(current===key)+'">'+iconMarkup+'</button>';
    const caption=i===latest?'<span class="stage-caption '+style+replay+'">'+esc(replay?playback.label:text)+'</span>':"";
    return '<div class="stage-cell'+(connected?" connected":"")+(i===0?" stage-first":"")+(i===6?" stage-last":"")+'">'+control+'<span class="stage-mobile">'+label+'</span>'+caption+'</div>';
  }).join("")+'</div>'+(current?'<div class="row-more"><h3>'+esc(stages.find(([k])=>k===current)[1])+' · '+esc(s.name)+'</h3>'+(current==="air"?airSummary(s):eventList(eventsFor(s.id,current)))+'</div>':"");
}
function sortedTimeline(seriesList) {
  const today=todayInBangkok();
  return seriesList.map(series=>{
    const {status,days}=timelineTiming(series,today);
    const group=status==="ended"?2:status==="airing"?1:0;
    const updates=group===0?eventsFor(series.id).filter(event=>event.stage!=="announce"&&event.stage!=="air"):[];
    const shooting=updates.find(event=>event.stage==="shoot"&&Number(event.queue)>0);
    return {series,group,days:days??-1,updateCount:updates.length,queue:Number(shooting?.queue)||0};
  }).sort((a,b)=>
    a.group-b.group||b.days-a.days||a.updateCount-b.updateCount||a.queue-b.queue
  ).map(entry=>entry.series);
}
function trackerUI() {
  const all=sortedTimeline(publicSeries());
  const matches=all.filter(s=>filters[state.filter](s)&&seriesSearch(s));
  return '<div class="metrics" aria-label="กรองตามสถานะ">'+metricDefs.map(([key,label,icon])=>'<button class="metric" data-filter="'+key+'" aria-pressed="'+(state.filter===key)+'"><span class="metric-icon" aria-hidden="true">'+icon+'</span><span><small>'+label+'</small><strong>'+all.filter(filters[key]).length+'</strong></span></button>').join("")+'</div><div class="panel"><div class="toolbar"><h2 class="panel-title">ซีรีส์ในไลน์อัป</h2><div class="group tracker-tools">'+lineupSelect()+'<div class="search-tools"><input id="search" type="search" placeholder="ค้นหาเรื่องหรือนักแสดง" aria-label="ค้นหาซีรีส์" value="'+esc(state.search)+'"><button class="ctrl refresh-icon" type="button" data-refresh aria-label="รีเฟรชข้อมูล" title="รีเฟรชข้อมูล"><span aria-hidden="true">⟳</span></button></div></div></div><div class="timeline-head"><b>ซีรีส์ / อัปเดตล่าสุด</b>'+stages.map(([,label])=>'<b>'+label+'</b>').join("")+'</div><div id="rows">'+(matches.length?matches.map(seriesRow).join(""):'<p class="empty">ไม่มีซีรีส์ที่ตรงกับการค้นหา</p>')+'</div></div>';
}
const weekdayShort = ["จ.","อ.","พ.","พฤ.","ศ.","ส.","อา."];
const weekdayLong = ["จันทร์","อังคาร","พุธ","พฤหัสบดี","ศุกร์","เสาร์","อาทิตย์"];
const monthFormat = new Intl.DateTimeFormat("th-TH-u-ca-gregory",{timeZone:"UTC",month:"long",year:"numeric"});
function monthStart(month) {
  return new Date(month+"-01T00:00:00Z");
}
function shiftMonth(month,step) {
  const date=monthStart(month);
  date.setUTCMonth(date.getUTCMonth()+step);
  return date.toISOString().slice(0,7);
}
function monthLayout(month) {
  const first=monthStart(month);
  const offset=(first.getUTCDay()+6)%7;
  const days=(+monthStart(shiftMonth(month,1)) - +first)/86_400_000;
  return {offset,days};
}
function calendarDay(date,today,releases,isWeekend) {
  const count=releases?.length??0;
  const isToday=date===today;
  const description=dateText(date)+(count?" · มีตารางฉาย "+count+" เรื่อง":"");
  const status=(isToday?'<span class="calendar-today-tag">วันนี้</span>':"")
    +(count?'<span class="calendar-count"><i></i><span>'+count+' เรื่อง</span></span>':"");
  return '<button type="button" class="calendar-day'+(isWeekend?' weekend':'')+(count?' premiere':'')+'" data-cal-day="'+date+'" aria-label="'+esc(description)+'" aria-pressed="'+(date===state.calendarDay)+'"'+(isToday?' aria-current="date"':'')+'><span class="calendar-number">'+Number(date.slice(-2))+'</span>'+(status?'<span class="calendar-day-status" aria-hidden="true">'+status+'</span>':"")+'</button>';
}
function calendarSchedule(series,today) {
  const {date}=airInfo(series,today);
  if(!date)return [];
  const count=Number(series.episodes);
  if(!series.weekly_episodes||!Number.isInteger(count)||count<1||count>999)return [{series,date}];
  const first=dayNumber(date);
  return Array.from({length:count},(_,index)=>({
    series,
    date:new Date((first+index*7)*86_400_000).toISOString().slice(0,10),
    episode:index+1,
    count,
  }));
}
function calendarRows(items) {
  return items.map(({series,date,episode,count})=>{
    const label=episode?"EP."+episode+" / "+count+(episode===count?" · ตอนจบ":"")+(episode>1?" · ตามรอบรายสัปดาห์":""):"";
    return '<div class="calendar-release"><span class="calendar-release-date">'+esc(date?dateText(date):airText(series))+'</span><button class="series-name" data-detail="'+esc(series.id)+'">'+esc(series.name)+'</button>'+(label?'<span class="series-meta">'+esc(label)+'</span>':"")+(!episode||episode===1?airClock(series):"")+'</div>';
  }).join("");
}
function calendarUI() {
  const today=todayInBangkok();
  const month=state.calendarMonth??today.slice(0,7);
  const {offset,days}=monthLayout(month);
  const dateMap=new Map();
  const waiting=[];
  for(const series of publicSeries()) {
    const schedule=calendarSchedule(series,today);
    if(!schedule.length)waiting.push({series});
    for(const entry of schedule) {
      const releases=dateMap.get(entry.date)??[];
      releases.push(entry);
      dateMap.set(entry.date,releases);
    }
  }
  const dates=[...dateMap.keys()].sort();
  const visible=state.calendarDay?dateMap.get(state.calendarDay)??[]:dates.filter(date=>date.startsWith(month+"-")).flatMap(date=>dateMap.get(date));
  const next=dates.find(date=>date.slice(0,7)>month);
  const cells=Array.from({length:offset+days},(_,index)=>{
    if(index<offset)return '<span class="calendar-gap" aria-hidden="true"></span>';
    const date=month+"-"+String(index-offset+1).padStart(2,"0");
    return calendarDay(date,today,dateMap.get(date),index%7>=5);
  }).join("");
  const entries=visible.length?calendarRows(visible):'<p class="calendar-empty">'+(state.calendarDay?"ไม่มีตารางฉายในวันที่เลือก":"เดือนนี้ยังไม่มีตารางฉาย")+'</p>'+(!state.calendarDay&&next?'<button class="ctrl calendar-jump" data-cal-jump="'+esc(next)+'">ดูวันฉาย '+esc(dateText(next))+'</button>':"");
  return '<div class="calendar-layout"><div class="calendar-lineup"><label for="lineup">ไลน์อัป</label>'+lineupSelect()+'</div><section class="calendar-main" aria-labelledby="calendar-month"><div class="calendar-toolbar"><div class="calendar-month-nav"><button class="ctrl calendar-nav" type="button" aria-label="เดือนก่อน" data-cal-step="-1"><span aria-hidden="true">‹</span></button><h2 id="calendar-month" aria-live="polite">'+esc(monthFormat.format(monthStart(month)))+'</h2><button class="ctrl calendar-nav" type="button" aria-label="เดือนถัดไป" data-cal-step="1"><span aria-hidden="true">›</span></button></div><button class="ctrl calendar-today" data-cal-today type="button">วันนี้</button></div><div class="calendar-week">'+weekdayShort.map((label,i)=>'<abbr title="'+weekdayLong[i]+'">'+label+'</abbr>').join("")+'</div><div class="calendar-grid" aria-label="วันในเดือน">'+cells+'</div><div class="calendar-legend"><span><i class="legend-today"></i>วันนี้</span><span><i class="legend-premiere"></i>มีตารางฉาย</span></div></section><aside class="calendar-sidebar" aria-label="รายละเอียดกำหนดฉาย"><section class="calendar-list" aria-labelledby="calendar-selection" aria-live="polite"><div class="calendar-list-heading"><h3 id="calendar-selection" tabindex="-1">'+(state.calendarDay?esc(dateText(state.calendarDay)):"ตารางฉายเดือนนี้")+'</h3>'+(state.calendarDay?'<button type="button" class="quiet" data-cal-clear>ดูทั้งเดือน</button>':"")+'</div>'+entries+'</section><section class="calendar-list calendar-waiting"><div class="calendar-list-heading"><h3>รอยืนยันวันฉาย</h3></div>'+(waiting.length?calendarRows(waiting):'<p class="calendar-empty">ไม่มีเรื่องรอยืนยันวันฉาย</p>')+'</section></aside></div>';
}
function adminUI() {
  if(!state.admin) return '<div class="panel"><p class="empty">เข้าสู่ระบบด้วยบัญชีแอดมินเพื่อจัดการข้อมูล · <a href="/api/tracker?login=1" target="_top">เข้าสู่ระบบ</a></p></div>';
  const series=state.data.series.filter(s=>s.lineup===state.lineup);
  const launch=state.data.lineups?.find(item=>item.id===state.lineup)?.launch_date??"";
  const lineupForm='<form class="lineup-settings" data-lineup-settings><label for="lineup-date">วันเปิดตัว '+esc(state.lineup)+'</label><input id="lineup-date" name="launch_date" type="date" value="'+esc(launch)+'" required><button class="ctrl primary">บันทึกวันเปิดตัว</button></form>';
  const backup=state.mode==="sheets"?demoBackup():null;
  const importAction=backup?.series.length?'<div class="list-section backup-actions"><span>พบข้อมูลที่คุณกรอกในโหมดทดลอง '+backup.series.length+' เรื่อง</span><button class="ctrl" data-import-demo>ย้ายไป Google Sheets เป็นฉบับร่าง</button></div>':"";
  return '<div class="panel">'+importAction+lineupForm+'<div class="toolbar"><h2 class="panel-title">จัดการซีรีส์</h2><div class="group">'+lineupSelect()+'<button class="ctrl primary" data-form="series">+ เพิ่มซีรีส์</button></div></div><div class="list-section">'+(series.map(s=>'<div class="list-row"><div><button class="series-name" data-detail="'+esc(s.id)+'">'+esc(s.name)+'</button><small>'+(s.published?"เผยแพร่แล้ว":"ฉบับร่าง")+' · '+esc(airStatuses[airInfo(s).status])+'</small></div><div class="group"><button class="ctrl" data-form="series" data-id="'+esc(s.id)+'">แก้ข้อมูลซีรีส์</button><button class="ctrl" data-form="media" data-id="'+esc(s.id)+'">+ คลิป</button><button class="ctrl" data-manage-updates="'+esc(s.id)+'">ความคืบหน้าการผลิต</button></div></div>').join("")||'<p>ยังไม่มีซีรีส์ในไลน์อัป</p>')+'</div></div>';
}
function render() {
  document.body.dataset.page=state.page;
  const titles={tracker:["GMMTV <br class=\"hero-mobile-break\"><span>GL Series <br class=\"hero-mobile-break\">Tracker</span>",""],calendar:["ปฏิทิน<span>ออนแอร์</span>","ดูวันเริ่มฉาย ตารางรายตอน และเรื่องที่รอยืนยันกำหนด"],admin:["จัดการ<span>ซีรีส์</span>","แก้ไขข้อมูลซีรีส์และบันทึกความคืบหน้าล่าสุด"]};
  document.querySelector("#page-title").innerHTML=titles[state.page][0];
  document.querySelector("#page-description").textContent=titles[state.page][1];
  document.querySelectorAll("button[data-view]").forEach(b=>{if(b.dataset.view===state.page)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");});
  view.innerHTML=state.data?{tracker:trackerUI,calendar:calendarUI,admin:adminUI}[state.page]():state.mode==="error"?'<button class="ctrl" data-refresh>ลองโหลดอีกครั้ง</button>':"";
}
function airSummary(series) {
  const status=airStatuses[airInfo(series).status];
  const date=airText(series);
  return '<p>'+esc(status)+(date!==status?' · '+esc(date):'')+'</p>';
}
function seriesHistory(series) {
  const entries=stages.filter(([stage])=>stage!=="air").flatMap(([stage])=>eventsFor(series.id,stage));
  const {status,date}=airInfo(series);
  if(status!=="unknown")entries.push({stage:"air",date,detail:airStatuses[status]});
  return eventList(entries);
}
function launchDaysText(series) {
  const {days,stopped}=timelineTiming(series);
  if(days===null)return "ยังคำนวณไม่ได้";
  return days.toLocaleString("en-US")+" วัน "+(stopped?"ถึงวันเริ่มออนแอร์":"ถึงวันนี้");
}
function drawDetail(s) {
  if (!s) return;
  dialog.innerHTML='<header><div><span class="lineup-tag">'+esc(s.lineup)+'</span><h2 id="detail-title">'+esc(s.name)+'</h2>'+(s.english?'<p>'+esc(s.english)+'</p>':"")+'</div><button class="ctrl" data-close>ปิด</button></header><section><div class="detail-grid"><div><b>ผู้กำกับ</b>'+esc(s.director||"ยังไม่ประกาศ")+'</div><div><b>จำนวนตอน</b>'+esc(s.episodes?s.episodes+" ตอน":"ยังไม่ประกาศ")+'</div><div><b>ออนแอร์</b>'+esc(airText(s))+airClock(s,true)+'</div><div class="detail-channel"><b>ช่องทางรับชม</b>'+esc(s.channel||"ยังไม่ประกาศ")+'</div><div class="span-two"><b>จำนวนวันตั้งแต่เปิดตัว</b><span data-launch-days="'+esc(s.id)+'">'+esc(launchDaysText(s))+'</span></div><div class="span-two"><b>นักแสดง</b>'+esc(s.cast||"ยังไม่ประกาศ").replace(/\n/g,"<br>")+'</div></div>'+(s.summary?'<h3>เรื่องย่อ</h3><p>'+esc(s.summary)+'</p>':"")+'<h3>คลิป</h3><ul class="events">'+mediaLinks(s.id)+'</ul><h3>ประวัติความคืบหน้า</h3>'+seriesHistory(s)+'</section>';
  if(!dialog.open) dialog.showModal();
}
function input(label,name,value="",options="") {
  return '<label><span>'+label+'</span><input name="'+name+'" value="'+esc(value)+'" '+options+'></label>';
}
function select(label,name,items,selected) {
  return '<label><span>'+label+'</span><select name="'+name+'">'+Object.entries(items).map(([k,t])=>'<option value="'+esc(k)+'"'+(k===selected?' selected':'')+'>'+esc(t)+'</option>').join("")+'</select></label>';
}
function textarea(label,name,value="") { return '<label class="span-two"><span>'+label+'</span><textarea name="'+name+'" maxlength="2000">'+esc(value)+'</textarea></label>'; }
function drawUpdateManager(s,message="") {
  if(!s)return;
  const rows=eventsFor(s.id,null,true).filter(e=>e.stage!=="air"&&e.stage!=="announce").map(e=>{
    const stage=stages.find(([key])=>key===e.stage)?.[1]??"อัปเดต";
    const summary=stage+(e.queue?" · Q"+e.queue:"");
    return '<article class="update-manage-row"><div><small>'+esc(dateText(e.date))+(e.hidden?' · ซ่อนแล้ว':'')+'</small><strong>'+esc(summary)+'</strong>'+(e.detail?'<p>'+esc(e.detail)+'</p>':"")+'</div><div class="update-manage-actions"><button class="ctrl" data-form="update" data-id="'+esc(s.id)+'" data-update-id="'+esc(e.id)+'">แก้ไข</button><button class="ctrl" data-update-visibility="'+(e.hidden?"restore":"hide")+'" data-id="'+esc(s.id)+'" data-update-id="'+esc(e.id)+'">'+(e.hidden?"แสดงอีกครั้ง":"ซ่อน")+'</button></div></article>';
  }).join("");
  dialog.innerHTML='<header><h2 id="detail-title">ความคืบหน้าการผลิต · '+esc(s.name)+'</h2><button class="ctrl" data-close>ปิด</button></header><section><div class="update-manage-actions"><button class="ctrl primary" data-form="update" data-id="'+esc(s.id)+'" data-return-updates>+ เพิ่มอัปเดต</button></div><p id="updates-message" role="status">'+esc(message)+'</p>'+(rows||'<p>ยังไม่มีอัปเดต</p>')+'</section>';
  if(!dialog.open) dialog.showModal();
}
function updateStageOptions(series) {
  const updates=eventsFor(series.id);
  return Object.fromEntries(stages.filter(([key])=>key!=="announce"&&key!=="air").map(([key,label])=>{
    const records=updates.filter(event=>event.stage===key);
    if(key==="shoot"){
      const queue=records.reduce((latest,event)=>Math.max(latest,Number(event.queue)||0),0);
      return [key,queue?label+" · Q"+queue:label];
    }
    return [key,records.some(event=>event.state==="done")?label+" ✓":label];
  }));
}
function drawForm(type,s,record,returnUpdates=false) {
  let fields="";
  if(type==="series") {
    const air=s?airInfo(s):null;
    fields=input("ชื่อซีรีส์","name",s?.name,"required maxlength=160")+input("ชื่ออังกฤษ","english",s?.english,"maxlength=160")+input("ไลน์อัป","lineup",s?.lineup??state.lineup,"required maxlength=60 list=known-lineups")+'<datalist id="known-lineups">'+lineups().map(l=>'<option>'+esc(l)+'</option>').join("")+'</datalist>'+input("ผู้กำกับ","director",s?.director,"maxlength=200")+textarea("นักแสดงและบท (หนึ่งคนต่อบรรทัด)","cast",s?.cast)+input("จำนวนตอน","episodes",s?.episodes,"type=number min=1 max=999")+select("ตารางรายตอน","weekly_episodes",{"false":"เฉพาะวันเริ่มฉาย","true":"ฉายสัปดาห์ละ 1 ตอน"},String(s?.weekly_episodes??false))+input("ช่องหรือแพลตฟอร์ม","channel",s?.channel,"maxlength=200")+input("ลิงก์รับชม (ถ้ามี)","watch_url",s?.watch_url,"type=url maxlength=1500")+select("สถานะออนแอร์","air_status",airStatuses,s?.air_status==="ended"||s?.air_status==="airing"?s.air_status:air?.status??"unknown")+input("วันที่เริ่มฉาย","air_date",s?.air_date||air?.date,"type=date")+input("ช่วงฉาย (เช่น ม.ค. 2027)","air_window",s?.air_window,"maxlength=100")+select("การเผยแพร่","published",{"false":"ฉบับร่าง","true":"เผยแพร่"},String(s?.published??false))+textarea("เรื่องย่อ","summary",s?.summary);
  } else if(type==="update") {
    fields=select("ขั้นตอน","stage",updateStageOptions(s),record?.stage??"shoot")+'<label class="check-stage"><input type="checkbox" name="completed" '+(record?.state==="current"?"":"checked")+'> ทำขั้นตอนนี้แล้ว</label>'+input("วันที่ (ถ้ามี)","date",record?.date,"type=date")+input("คิวถ่าย (ถ้ามี)","queue",record?.queue,"type=number min=1 max=999")+textarea("รายละเอียด (ถ้ามี)","detail",record?.detail);
  } else {
    fields=select("ประเภทคลิป","type",mediaTypes,"teaser")+input("ชื่อคลิป","title","","maxlength=160")+input("ลิงก์คลิป","url","","type=url required maxlength=1500")+input("วันที่เผยแพร่","date","","type=date");
  }
  const title={series:s?"แก้ไขซีรีส์":"เพิ่มซีรีส์",update:record?"แก้ไขอัปเดต":"เพิ่มอัปเดต",media:"เพิ่มคลิป"}[type];
  const back=returnUpdates?'data-manage-updates="'+esc(s.id)+'"':"data-close";
  dialog.innerHTML='<header><h2 id="detail-title">'+title+(s&&type!=="series"?" · "+esc(s.name):"")+'</h2><button class="ctrl" data-close>ปิด</button></header><form id="editor" data-kind="'+type+'" data-id="'+esc(s?.id??"")+'" data-update-id="'+esc(record?.id??"")+'"><div class="form-grid">'+fields+'</div><p id="save-error" class="form-error" role="alert"></p><div class="form-actions"><button type="button" class="ctrl" '+back+'>ยกเลิก</button><button class="ctrl primary" type="submit">บันทึก</button></div></form>';
  if(!dialog.open) dialog.showModal();
}
const updateFields=["stage","state","date","queue","detail","url"];
const seriesFields=["lineup","name","english","director","cast","episodes","air_status","air_date","air_window","channel","summary","watch_url","weekly_episodes"];
const sameFields=(a,b,fields)=>fields.every(k=>String(a[k]??"")===String(b[k]??""));
const duplicateUpdateMessage="มีอัปเดตนี้อยู่แล้ว เปิดจัดการอัปเดตเพื่อแก้ไขรายการเดิม";
function demoBackup() {
  try {
    if(!localStorage.getItem(KEY)||localStorage.getItem(KEY+"-imported"))return null;
  } catch {return null;}
  const saved=demoData();
  const updates=saved.updates.filter(e=>!e.hidden&&!DEMO.updates.some(sample=>sample.id===e.id&&sameFields(sample,e,updateFields)));
  const media=saved.media;
  const series=saved.series.flatMap(s=>{
    const sample=DEMO.series.find(e=>e.id===s.id);
    if(sample&&sameFields(sample,s,seriesFields)&&!updates.some(e=>e.series_id===s.id)&&!media.some(m=>m.series_id===s.id))return [];
    const values={id:s.id,lineup:s.lineup,name:s.name,air_status:"unknown"};
    for (const field of seriesFields) if (!sample||!sameFields(sample,s,[field])) values[field]=String(s[field]??"");
    return [values];
  });
  return {series,updates,media};
}
function writeDemo({type,id,values={},updateId,action="save"}) {
  const draft=structuredClone(state.data);
  if(type==="lineup") {
    draft.lineups=(draft.lineups??[]).filter(item=>item.id!==id);
    draft.lineups.push({id,launch_date:values.launch_date});
  } else if(type==="series") {
    const index=draft.series.findIndex(s=>s.id===id);
    const old=draft.series[index];
    const record={...values,air_configured:true,weekly_episodes:values.weekly_episodes==="true",published:values.published==="true",id:id||crypto.randomUUID()};
    if(old)draft.series[index]=record;else draft.series.push(record);
  } else if(type==="update") {
    const index=draft.updates.findIndex(e=>e.id===updateId&&e.series_id===id);
    const old=draft.updates[index];
    if(updateId&&!old)throw new Error("ไม่พบอัปเดตนี้");
    const record=action==="save"?{...values,queue:values.stage==="shoot"?values.queue:"",series_id:id,id:old?.id??crypto.randomUUID(),hidden:old?.hidden??false}:{...old,hidden:action==="hide"};
    if(!record.hidden&&draft.updates.some(e=>!e.hidden&&e.series_id===id&&e.id!==record.id&&sameFields(e,record,updateFields)))throw new Error(duplicateUpdateMessage);
    if(old)draft.updates[index]=record;else draft.updates.push(record);
  } else {
    draft.media.push({...values,series_id:id,id:crypto.randomUUID()});
  }
  localStorage.setItem(KEY,JSON.stringify(draft));
  state.data=draft;
  if(type==="series")state.lineup=values.lineup;
}
async function saveTracker(payload) {
  if(state.mode==="demo"){writeDemo(payload);return;}
  const res=await fetch("/api/tracker",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
  const result=await readTrackerResponse(res,"บันทึกไม่สำเร็จ");
  if(payload.type==="series")state.lineup=payload.values.lineup;
  syncConfig(result);
}
async function submitEditor(form) {
  if (state.pending) return;
  const values=Object.fromEntries(new FormData(form));
  Object.keys(values).forEach(key=>{values[key]=values[key].trim();});
  const {kind:type,id,updateId}=form.dataset;
  const errorLabel=document.getElementById("save-error");
  if(type==="update"){values.state=values.completed?"done":"current";delete values.completed;}
  if (type==="series") values.lineup=canonicalLineup(values.lineup);
  if(type==="series"&&(!values.name||!values.lineup)) { errorLabel.textContent="กรุณากรอกชื่อซีรีส์และไลน์อัป"; return; }
  if(type==="series"&&values.weekly_episodes==="true"&&(!values.air_date||!values.episodes)) {
    errorLabel.textContent="กรุณากรอกวันที่เริ่มฉายและจำนวนตอนเพื่อสร้างตารางรายสัปดาห์";return;
  }
  if(type==="series"&&values.air_status==="scheduled"&&!values.air_date&&!values.air_window) { errorLabel.textContent="กรุณาระบุวันที่หรือช่วงฉาย"; return; }
  const button=form.querySelector("button[type=submit]");
  state.pending=true; button.disabled=true;
  try {
    await saveTracker({type,id,values,updateId});
    render();markConnection("บันทึกข้อมูลแล้ว"+(state.mode==="demo"?" · โหมดทดลอง":" · Google Sheets"));
    if(type==="update")drawUpdateManager(state.data.series.find(s=>s.id===id),"บันทึกอัปเดตแล้ว");else dialog.close();
  } catch(error) { errorLabel.textContent=error.message; }
  finally { button.disabled=false;state.pending=false; }
}
async function setUpdateVisibility(button) {
  const {id,updateId,updateVisibility:action}=button.dataset;
  state.pending=true;button.disabled=true;
  try {
    await saveTracker({type:"update",id,updateId,action});
    render();
    drawUpdateManager(state.data.series.find(s=>s.id===id),action==="hide"?"ซ่อนอัปเดตจากไทม์ไลน์แล้ว":"แสดงอัปเดตบนไทม์ไลน์อีกครั้งแล้ว");
  } catch (error) {
    document.getElementById("updates-message").textContent=error.message;
  } finally {state.pending=false;button.disabled=false;}
}
async function importDemo(button) {
  const backup=demoBackup();
  if(!backup?.series.length)return;
  state.pending=true;button.disabled=true;
  try {
    const key=KEY+"-import-id";
    const sourceId=localStorage.getItem(key)||crypto.randomUUID();
    localStorage.setItem(key,sourceId);
    await saveTracker({type:"import",sourceId,...backup});
    localStorage.setItem(KEY+"-imported","true");
    state.lineup=backup.series[0].lineup;
    render();markConnection("ย้ายข้อมูลไป Google Sheets เป็นฉบับร่างแล้ว");
  } catch(error) { markConnection(error.message); }
  finally {state.pending=false;button.disabled=false;}
}
function calendarAction(button) {
  const {calDay,calStep,calJump,calToday,calClear}=button.dataset;
  const today=todayInBangkok();
  let focus;
  if (calStep) {
    state.calendarMonth=shiftMonth(state.calendarMonth??today.slice(0,7),Number(calStep));
    state.calendarDay=null;
    focus='[data-cal-step="'+calStep+'"]';
  } else if (calToday!==undefined||calJump||calDay) {
    const date=calJump??calDay??today;
    state.calendarMonth=date.slice(0,7);
    state.calendarDay=date;
    focus='[data-cal-day="'+date+'"]';
  } else if (calClear!==undefined) {
    state.calendarDay=null;
    focus="#calendar-selection";
  } else return false;
  render();
  view.querySelector(focus)?.focus({preventScroll:true});
  return true;
}
document.addEventListener("click",event=>{
  const b=event.target.closest("button");if(!b)return;
  const d=b.dataset;
  if(d.view){historyReplace(d.view==="tracker"?"":d.view);state.page=d.view;render();return;}
  if("close" in d){if(!state.pending)dialog.close();return;}
  if("refresh" in d){refresh();return;}
  if(state.page==="calendar"&&calendarAction(b))return;
  if(d.filter){state.filter=d.filter;render();view.querySelector('[data-filter="'+d.filter+'"]')?.focus();return;}
  if(d.mobile){if(state.mobile.has(d.mobile))state.mobile.delete(d.mobile);else state.mobile.add(d.mobile);render();[...view.querySelectorAll("[data-mobile]")].find(x=>x.dataset.mobile===d.mobile)?.focus();return;}
  const series=state.data?.series.find(s=>s.id===(d.id||d.detail||d.series));
  if(d.stage){state.expanded=state.expanded?.id===d.series&&state.expanded.stage===d.stage?null:{id:d.series,stage:d.stage};render();[...view.querySelectorAll("[data-stage]")].find(x=>x.dataset.series===d.series&&x.dataset.stage===d.stage)?.focus();return;}
  if(d.detail){drawDetail(series);return;}
  if(!state.admin||state.pending)return;
  if(d.manageUpdates){drawUpdateManager(state.data.series.find(s=>s.id===d.manageUpdates));return;}
  if(d.updateVisibility){setUpdateVisibility(b);return;}
  if("importDemo" in d){importDemo(b);return;}
  if(d.form)drawForm(d.form,series,state.data?.updates.find(e=>e.id===d.updateId&&e.series_id===series?.id),"returnUpdates" in d||Boolean(d.updateId));
});
function historyReplace(page){window.history.replaceState(null,"",page?"#"+page:location.pathname);}
view.addEventListener("change",event=>{if(event.target.id==="lineup"){state.lineup=event.target.value;state.expanded=null;render();view.querySelector("#lineup")?.focus();}});
view.addEventListener("input",event=>{
  if(event.target.id==="search"){
    state.search=event.target.value;
    const rows=sortedTimeline(publicSeries().filter(s=>filters[state.filter](s)&&seriesSearch(s)));
    document.getElementById("rows").innerHTML=rows.map(seriesRow).join("")||'<p class="empty">ไม่มีซีรีส์ที่ตรงกับการค้นหา</p>';
  }
});
dialog.addEventListener("submit",event=>{event.preventDefault();submitEditor(event.target);});
dialog.addEventListener("cancel",event=>{if(state.pending)event.preventDefault();});
if(location.hash==="#admin"||location.hash==="#calendar")state.page=location.hash.slice(1);
markConnection();render();refresh();
let displayedDay=todayInBangkok();
function updateDisplayedDay() {
  const today=todayInBangkok();
  if (today===displayedDay) return;
  displayedDay=today;
  if((state.page==="calendar"||state.page==="tracker")&&state.data)render();
  const launchDays=dialog.querySelector("[data-launch-days]");
  if(dialog.open&&launchDays) {
    const series=state.data?.series.find(item=>item.id===launchDays.dataset.launchDays);
    if(series)launchDays.textContent=launchDaysText(series);
  }
  for (const clock of document.querySelectorAll("[data-air-clock]")) {
    const series=state.data?.series.find(item=>item.id===clock.dataset.airClock);
    if(series) clock.innerHTML=airClockText(series,Object.hasOwn(clock.dataset,"detailed"));
  }
}
setInterval(updateDisplayedDay,60_000);
document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState==="visible")updateDisplayedDay();
});
window.addEventListener("pageshow",updateDisplayedDay);