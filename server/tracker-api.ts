export type TrackerEnv = {
  SHEETS_ID?: string;
  GOOGLE_CLIENT_EMAIL?: string;
  GOOGLE_PRIVATE_KEY?: string;

};

type RecordRow = Record<string, string | boolean>;
type Table = "Series" | "Updates" | "Media" | "Lineups";
const columns = {
  Series: ["id","lineup","name","english","director","cast","episodes","air_status","air_date","air_window","channel","summary","published","watch_url","air_configured","weekly_episodes"],
  Updates: ["id","series_id","stage","state","date","queue","detail","url","edited_at","edited_by","hidden"],
  Media: ["id","series_id","type","title","url","date"],
  Lineups: ["id","launch_date"],
};
const tables = Object.keys(columns) as Table[];
const googleTokenEndpoint = "https://oauth2.googleapis.com/token";
const sheetScope = "https://www.googleapis.com/auth/spreadsheets";
const canonicalLineup = (name:string) => name==="GMMTVNEXTGEN"?"GMMTVNEXT":name;
const rowFields = {
  series: {lineup:60,name:160,english:160,director:200,cast:2000,episodes:3,air_status:20,air_date:10,air_window:100,channel:200,summary:2000,published:5,watch_url:1500,weekly_episodes:5},
  update: {stage:10,state:10,date:10,queue:3,detail:2000,url:1500},
  media: {type:10,title:160,url:1500,date:10},
};
type MutationType = keyof typeof rowFields;
class TrackerError extends Error {
  constructor(public status:number, message:string) { super(message); }
}
function assert(condition:unknown, message:string, status=400): asserts condition {
  if (!condition) throw new TrackerError(status,message);
}
const json = (body:unknown,status=200) => Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const base64Url = (bytes:Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
const encode = (s:string) => base64Url(new TextEncoder().encode(s));
let tokenCache: {email:string,token:string,expires:number}|undefined;
async function getAccessToken(env:Required<Pick<TrackerEnv,"GOOGLE_CLIENT_EMAIL"|"GOOGLE_PRIVATE_KEY">>) {
  const now = Math.floor(Date.now()/1000);
  if(tokenCache?.email===env.GOOGLE_CLIENT_EMAIL && tokenCache.expires>now+90) return tokenCache.token;
  const claim = encode(JSON.stringify({alg:"RS256",typ:"JWT"}))+"."+encode(JSON.stringify({
    iss:env.GOOGLE_CLIENT_EMAIL,scope:sheetScope,aud:googleTokenEndpoint,iat:now,exp:now+3500,
  }));
  const pem=env.GOOGLE_PRIVATE_KEY.replaceAll("\\n","\n").replace(/-----[^-]+-----|\s/g,"");
  const key = await crypto.subtle.importKey("pkcs8",Uint8Array.from(atob(pem),x=>x.charCodeAt(0)),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,new TextEncoder().encode(claim));
  const res=await fetch(googleTokenEndpoint,{method:"POST",body:new URLSearchParams({
    grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:claim+"."+base64Url(new Uint8Array(signature)),
  })});
  assert(res.ok,"Google ปฏิเสธสิทธิ์เชื่อมต่อ ตรวจการตั้งค่าบัญชีบริการ",502);
  const data = await res.json() as {access_token:string,expires_in:number};
  tokenCache={email:env.GOOGLE_CLIENT_EMAIL,token:data.access_token,expires:now+data.expires_in};
  return tokenCache.token;
}
type SheetFetch = <T>(path:string,body?:unknown)=>Promise<T>;
function sheetFetch(id:string,token:string):SheetFetch {
  return async function<T>(path:string,body?:unknown) {
    const response=await fetch("https://sheets.googleapis.com/v4/spreadsheets/"+encodeURIComponent(id)+path,{
      method:body?"POST":"GET",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined,
    });
    assert(response.ok,response.status===429?"Google Sheets มีคำขอจำนวนมาก โปรดลองใหม่":"เข้าถึง Google Sheets ไม่สำเร็จ ตรวจรหัสไฟล์และสิทธิ์ของบัญชีบริการ",response.status===429?503:502);
    return await response.json() as T;
  };
}
type SheetIds = Partial<Record<Table,number>>;
type SheetRows = Record<Table,RecordRow[]>;
function cells(values:(string|boolean)[]) {
  return values.map(value=>({userEnteredValue:typeof value==="boolean"?{boolValue:value}:{stringValue:value}}));
}
function valuesFor(table:Table,row:RecordRow) { return cells(columns[table].map(key=>row[key]??"")); }
function append(tableId:number,table:Table,row:RecordRow) {
  return {appendCells:{sheetId:tableId,rows:[{values:valuesFor(table,row)}],fields:"userEnteredValue"}};
}
async function getSheetIds(api:SheetFetch) {
  const metadata=await api<{sheets?:{properties:{title:string,sheetId:number}}[]}>("?fields=sheets(properties(title,sheetId))");
  return Object.fromEntries((metadata.sheets??[]).map(({properties})=>[properties.title,properties.sheetId])) as SheetIds;
}
async function initialize(api:SheetFetch,ids:SheetIds) {
  const missing=tables.filter(table=>ids[table]===undefined);
  if(!missing.length)return ids;
  const random = new Uint32Array(missing.length);
  crypto.getRandomValues(random);
  const created = {...ids};
  const used = new Set(Object.values(ids));
  const requests = missing.flatMap((table,i)=>{
    let sheetId = random[i] % 2_000_000_000;
    while(used.has(sheetId))sheetId++;
    used.add(sheetId);
    created[table]=sheetId;
    return [
      {addSheet:{properties:{title:table,sheetId,gridProperties:{frozenRowCount:1}}}},
      {updateCells:{start:{sheetId,rowIndex:0,columnIndex:0},rows:[{values:cells(columns[table])}],fields:"userEnteredValue"}},
    ];
  });
  await api(":batchUpdate",{requests});
  return created;
}
function sheetText(key:string,value:string|boolean|number|undefined) {
  if(["date","air_date","launch_date"].includes(key)&&typeof value==="number"&&Number.isFinite(value)) {
    const date=new Date(Date.UTC(1899,11,30)+Math.floor(value)*86_400_000);
    if(Number.isFinite(+date))return date.toISOString().slice(0,10);
  }
  return String(value??"");
}
async function getRows(api:SheetFetch,ids:SheetIds) {
  const available=tables.filter(t=>ids[t]!==undefined);
  const records:SheetRows={Series:[],Updates:[],Media:[],Lineups:[]};
  if (!available.length) return records;
  const ranges=new URLSearchParams({valueRenderOption:"UNFORMATTED_VALUE"});
  available.forEach(t=>ranges.append("ranges",t+"!A1:"+String.fromCharCode(64+columns[t].length)));
  const result=await api<{valueRanges:{values?:(string|boolean|number)[][]}[]}>("/values:batchGet?"+ranges);
  available.forEach((table,i)=>{
    const [header,...rows]=result.valueRanges[i]?.values??[];
    if(!header?.length) return;
    assert(columns[table].every((name,j)=>header[j]===name||((["hidden","watch_url","air_configured","weekly_episodes"].includes(name))&&!header[j])),"หัวตาราง "+table+" ไม่ตรงกับระบบ กรุณาใช้ชีตเปล่าสำหรับเริ่มต้น",409);
    records[table]=rows.map((r,index)=>Object.assign(
      Object.fromEntries(columns[table].map((key,j)=>[key,["published","hidden","air_configured","weekly_episodes"].includes(key)?String(r[j]).toLowerCase()==="true":key==="lineup"?canonicalLineup(String(r[j]??"")):sheetText(key,r[j])])),
      {_index:String(index+1)},
    )).filter(row=>row.id);
  });
  return records;
}
function output(rows:SheetRows,admin:boolean) {
  const series = rows.Series.filter(s=>admin||s.published);
  const visible = new Set(series.map(s=>s.id));
  const clean=(row:RecordRow)=>Object.fromEntries(Object.entries(row).filter(([key])=>!["_index","edited_at","edited_by"].includes(key)));
  return {mode:"sheets",admin,lineups:rows.Lineups.map(clean),series:series.map(clean),
    updates:rows.Updates.filter(e=>visible.has(e.series_id)&&(admin||!e.hidden)).map(clean),
    media:rows.Media.filter(m=>visible.has(m.series_id)).map(clean)};
}
function validateDate(value:string) {
  if(!value)return;
  assert(/^\d{4}-\d{2}-\d{2}$/.test(value),"วันที่ไม่ถูกต้อง");
  const parsed=new Date(value+"T00:00:00Z");
  assert(!Number.isNaN(+parsed)&&parsed.toISOString().slice(0,10)===value,"วันที่ไม่ถูกต้อง");
}
function validateValues(type:MutationType,values:Record<string,unknown>) {
  const entries=Object.entries(rowFields[type]);
  const payload:Record<string,string>=Object.fromEntries(entries.map(([key,max])=>{
    const value=typeof values?.[key]==="string"?values[key].trim():"";
    assert(value.length<=max,"ข้อมูลยาวเกินขนาด");
    return [key,value];
  }));
  validateDate(payload.date||payload.air_date);
  const link=payload.url||payload.watch_url;
  if(link) {
    let url:URL|undefined;
    try { url = new URL(link); } catch {}
    assert(url && (url.protocol==="https:" || url.protocol==="http:") && !url.username && !url.password,"กรุณาใช้ลิงก์ HTTP หรือ HTTPS ที่ถูกต้อง");
  }
  if(type==="series") {
    assert(payload.name&&payload.lineup,"กรุณากรอกชื่อซีรีส์และไลน์อัป");
    payload.lineup=canonicalLineup(payload.lineup);
    assert(["unknown","scheduled","airing","ended","postponed"].includes(payload.air_status),"สถานะออนแอร์ไม่ถูกต้อง");
    assert(payload.air_status!=="scheduled"||payload.air_date||payload.air_window,"กรุณาระบุวันที่หรือช่วงฉาย");
    assert(!payload.weekly_episodes||["true","false"].includes(payload.weekly_episodes),"รูปแบบตารางรายตอนไม่ถูกต้อง");
    assert(payload.weekly_episodes!=="true"||(payload.air_date&&payload.episodes),"กรุณากรอกวันที่เริ่มฉายและจำนวนตอนเพื่อสร้างตารางรายสัปดาห์");
    assert(!payload.episodes||/^[1-9]\d{0,2}$/.test(payload.episodes),"จำนวนตอนไม่ถูกต้อง");
  } else if(type==="update") {
    assert(["announce","read","workshop","fitting","shoot","wrap","air"].includes(payload.stage),"ขั้นตอนไม่ถูกต้อง");
    assert(["done","current"].includes(payload.state),"สถานะขั้นตอนไม่ถูกต้อง");
    if(payload.stage!=="shoot")payload.queue="";
    assert(!payload.queue||/^[1-9]\d{0,2}$/.test(payload.queue),"เลขคิวไม่ถูกต้อง");
  } else {
    assert(["pilot","teaser","trailer","other"].includes(payload.type)&&payload.url,"กรุณาระบุประเภทและลิงก์คลิป");
  }
  return payload;
}
const duplicateUpdateMessage="มีอัปเดตนี้อยู่แล้ว เปิดจัดการอัปเดตเพื่อแก้ไขรายการเดิม";
function sameUpdate(first:RecordRow,second:RecordRow) {
  return ["series_id",...Object.keys(rowFields.update)].every(key=>String(first[key]??"")===String(second[key]??""));
}
function backupRecord(value:unknown) {
  assert(value&&typeof value==="object"&&!Array.isArray(value),"ข้อมูลที่ย้ายมาไม่ถูกต้อง");
  return value as Record<string,unknown>;
}
async function importBackup(api:SheetFetch,ids:SheetIds,rows:SheetRows,body:Record<string,unknown>) {
  const {sourceId,series,updates,media}=body;
  assert(typeof sourceId==="string"&&/^[a-f0-9-]{36}$/.test(sourceId),"ข้อมูลอ้างอิงของการย้ายไม่ถูกต้อง");
  assert(Array.isArray(series)&&Array.isArray(updates)&&Array.isArray(media),"ข้อมูลที่ย้ายมาไม่ครบ");
  const imported:SheetRows={Series:[],Updates:[],Media:[],Lineups:[]};
  const importedIds=new Set(rows.Series.map(s=>s.id));
  const migratedId=(id:unknown)=>{
    assert(typeof id==="string"&&/^[a-zA-Z0-9-]{1,100}$/.test(id),"รหัสรายการที่ย้ายไม่ถูกต้อง");
    return sourceId+"-"+id;
  };
  for(const entry of series) {
    const value=backupRecord(entry);
    const id=migratedId(value.id);
    if(importedIds.has(id))continue;
    const fields=validateValues("series",{...value,published:"false"});
    imported.Series.push({...fields,id,published:false,weekly_episodes:fields.weekly_episodes==="true"});
    importedIds.add(id);
  }
  for(const [type,entries,table] of [["update",updates,"Updates"],["media",media,"Media"]] as const) {
    const present=new Set(rows[table].map(row=>row.id));
    for(const entry of entries) {
      const value=backupRecord(entry);
      const id=migratedId(value.id),series_id=migratedId(value.series_id);
      assert(importedIds.has(series_id),"ไม่พบซีรีส์สำหรับรายการที่ย้ายมา");
      if(present.has(id))continue;
      const fields=validateValues(type,value);
      const row:RecordRow={...fields,id,series_id};
      if(type==="update") {
        if(rows.Updates.concat(imported.Updates).some(old=>!old.hidden&&sameUpdate(old,row)))continue;
        Object.assign(row,{hidden:false,edited_at:new Date().toISOString(),edited_by:"admin"});
      }
      imported[table].push(row);
      present.add(id);
    }
  }
  const available=await initialize(api,ids);
  const requests=tables.flatMap(table=>imported[table].map(row=>append(available[table]!,table,row)));
  if(requests.length)await api(":batchUpdate",{requests});
  return output(await getRows(api,available),true);
}
async function handleMutation(request:Request,api:SheetFetch,ids:SheetIds,rows:SheetRows) {
  assert(request.headers.get("origin")===new URL(request.url).origin,"คำขอไม่ถูกต้อง",403);
  assert(request.headers.get("content-type")?.startsWith("application/json"),"รูปแบบคำขอไม่ถูกต้อง");
  const raw=await request.text();
  assert(raw.length<=350_000,"คำขอมีขนาดใหญ่เกินไป",413);
  let body;
  try { body=JSON.parse(raw); } catch { throw new TrackerError(400,"ข้อมูลไม่ถูกต้อง"); }
  if(body?.type==="lineup") {
    assert(typeof body.id==="string"&&body.id.trim()&&body.id.length<=60,"ชื่อไลน์อัปไม่ถูกต้อง");
    const launch_date=body.values?.launch_date;
    assert(typeof launch_date==="string"&&launch_date,"กรุณาระบุวันเปิดตัว");
    validateDate(launch_date);
    const id=canonicalLineup(body.id);
    const available=await initialize(api,ids);
    const previous=rows.Lineups.find(row=>row.id===id);
    const row={id,launch_date};
    const sheetId=available.Lineups!;
    const patch=previous?{updateCells:{start:{sheetId,rowIndex:Number(previous._index),columnIndex:0},rows:[{values:valuesFor("Lineups",row)}],fields:"userEnteredValue"}}:append(sheetId,"Lineups",row);
    await api(":batchUpdate",{requests:[patch]});
    return output(await getRows(api,available),true);
  }
  if(body?.type==="import")return importBackup(api,ids,rows,body);
  assert(raw.length<=16_000,"คำขอมีขนาดใหญ่เกินไป",413);
  assert(body?.type==="series"||body?.type==="update"||body?.type==="media","ประเภทการบันทึกไม่ถูกต้อง");
  const type=body.type as MutationType;
  const action=body.action??"save";
  assert(action==="save"||(type==="update"&&(action==="hide"||action==="restore")),"คำสั่งอัปเดตไม่ถูกต้อง");
  const values=action==="save"?validateValues(type,body.values):{};
  const previous=rows.Series.find(s=>s.id===body.id);
  assert(!body.id||previous,"ไม่พบซีรีส์นี้",404);
  if(type!=="series")assert(previous,"ไม่พบซีรีส์นี้",404);
  const available=await initialize(api,ids);
  const requests:unknown[]=[];
  if(type==="series") {
    const row:RecordRow={...values,id:previous?.id??crypto.randomUUID(),published:values.published==="true",air_configured:true,weekly_episodes:values.weekly_episodes==="true"};
    if(previous && !Object.hasOwn(body.values,"watch_url")) row.watch_url=previous.watch_url;
    if(previous && !Object.hasOwn(body.values,"weekly_episodes")) row.weekly_episodes=previous.weekly_episodes;
    const optionalHeaders=columns.Series.slice(-3);
    requests.push({updateCells:{start:{sheetId:available.Series,rowIndex:0,columnIndex:columns.Series.length-optionalHeaders.length},rows:[{values:cells(optionalHeaders)}],fields:"userEnteredValue"}});
    if(previous) {
      requests.push({updateCells:{start:{sheetId:available.Series,rowIndex:Number(previous._index),columnIndex:0},rows:[{values:valuesFor("Series",row)}],fields:"userEnteredValue"}});
    } else requests.push(append(available.Series!,"Series",row));
  } else if(type==="update") {
    const old=rows.Updates.find(e=>e.id===body.updateId&&e.series_id===previous!.id);
    assert((!body.updateId&&action==="save")||old,"ไม่พบอัปเดตนี้",404);
    const row:RecordRow=action==="save"?{...values,series_id:previous!.id,id:old?.id??crypto.randomUUID(),hidden:old?.hidden??false}:{...old!,hidden:action==="hide"};
    assert(row.hidden||!rows.Updates.some(e=>!e.hidden&&e.id!==row.id&&sameUpdate(e,row)),duplicateUpdateMessage,409);
    assert(action!=="save"||!["air","announce"].includes(String(row.stage)),"แก้วันที่เปิดตัวหรือข้อมูลออนแอร์จากฟอร์มของไลน์อัปหรือซีรีส์");
    const saved={...row,edited_at:new Date().toISOString(),edited_by:"admin"};
    if(old) {
      requests.push({updateCells:{start:{sheetId:available.Updates,rowIndex:0,columnIndex:columns.Updates.length-1},rows:[{values:cells(["hidden"])}],fields:"userEnteredValue"}});
      requests.push({updateCells:{start:{sheetId:available.Updates,rowIndex:Number(old._index),columnIndex:0},rows:[{values:valuesFor("Updates",saved)}],fields:"userEnteredValue"}});
    } else requests.push(append(available.Updates!,"Updates",saved));
  } else {
    requests.push(append(available.Media!,"Media",{...values,series_id:previous!.id,id:crypto.randomUUID()}));
  }
  await api(":batchUpdate",{requests});
  return output(await getRows(api,available),true);
}
export async function trackerApi(request:Request,env:TrackerEnv,admin:boolean) {
  try {
    if(request.method!=="GET"&&request.method!=="POST")return json({message:"วิธีเรียกใช้งานไม่ถูกต้อง"},405);
    const {SHEETS_ID,GOOGLE_CLIENT_EMAIL,GOOGLE_PRIVATE_KEY}=env;
    if(!SHEETS_ID||!GOOGLE_CLIENT_EMAIL||!GOOGLE_PRIVATE_KEY) {
      const missing=Object.entries({SHEETS_ID,GOOGLE_CLIENT_EMAIL,GOOGLE_PRIVATE_KEY}).filter(([,value])=>!value).map(([name])=>name);
      return json({message:"ยังไม่ได้ตั้งค่า "+missing.join(", ")+" บน Vercel"},503);
    }

    if(request.method==="POST")assert(admin,"บัญชีนี้ไม่มีสิทธิ์แก้ไขข้อมูล",403);
    const token=await getAccessToken({GOOGLE_CLIENT_EMAIL,GOOGLE_PRIVATE_KEY});
    const api=sheetFetch(SHEETS_ID,token);
    const ids=await getSheetIds(api);
    const rows=await getRows(api,ids);
    return json(request.method==="POST"?await handleMutation(request,api,ids,rows):output(rows,admin));
  } catch(error) {
    if(error instanceof TrackerError)return json({message:error.message},error.status);
    console.error("Tracker API:",error instanceof Error?error.name:"Unknown error");
    return json({message:"เชื่อมต่อข้อมูลไม่สำเร็จ กรุณาตรวจการตั้งค่าแล้วลองใหม่"},502);
  }
}