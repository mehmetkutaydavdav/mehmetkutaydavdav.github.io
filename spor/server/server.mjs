// Personal Strava sync service. Node 22+. No dependencies. Secrets never reach the client.
import http from 'node:http';
import {readFile,writeFile,rename,mkdir} from 'node:fs/promises';
import {resolve,dirname,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import Core from '../core.js';

export const safeEqual=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function validateOrigin(value){const u=new URL(value);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('PUBLIC_URL must be an origin, without a path.');if(u.protocol!=='https:'&&!['localhost','127.0.0.1','[::1]'].includes(u.hostname))throw Error('Public hosting requires HTTPS.');return u.origin;}
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const hosts=new Set(['127.0.0.1','localhost','::1']);
export function createRunService(options={}){
 const env=options.env||process.env,fetcher=options.fetch||fetch,port=Number(env.PORT||8787),host=env.HOST||'127.0.0.1';
 const origin=validateOrigin(env.PUBLIC_URL||`http://localhost:${port}`),urlOrigin=new URL(origin),secure=urlOrigin.protocol==='https:';
 const password=env.APP_PASSWORD||'';
 if((!hosts.has(host)||!hosts.has(urlOrigin.hostname))&&password.length<20)throw Error('Remote hosting requires APP_PASSWORD (at least 20 characters).');
 const dir=resolve(env.RUN_DATA_DIR||resolve(root,'.private-run')),dataPath=resolve(dir,'state.json');
 const clientId=env.STRAVA_CLIENT_ID,clientSecret=env.STRAVA_CLIENT_SECRET,configured=!!(clientId&&clientSecret),sessions=new Map(),states=new Map();
 let data={activities:[],token:null,athleteId:null,lastSync:null,error:null,historyComplete:false,backfillBefore:null,reconcile:null},syncPromise=null,writePromise=Promise.resolve(),retryAt=0,timer;
 const persist=()=>{const snapshot=JSON.stringify(data);writePromise=writePromise.then(async()=>{await mkdir(dir,{recursive:true,mode:0o700});await writeFile(dataPath+'.tmp',snapshot,{mode:0o600});await rename(dataPath+'.tmp',dataPath);});return writePromise;};
 const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
 const redirect=(res,path,cookie)=>{res.writeHead(302,{Location:path,...(cookie?{'Set-Cookie':cookie}:{}),'Cache-Control':'no-store'});res.end();};
 const cookie=(name,value,maxAge=3600)=>`${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure?'; Secure':''}`;
 const cookies=req=>Object.fromEntries((req.headers.cookie||'').split(';').map(v=>v.trim().split('=')));
 const loggedIn=req=>{if(!password)return true;const value=cookies(req).run_session;if(!value)return false;const expiry=sessions.get(value);if(!expiry||expiry<Date.now()){sessions.delete(value);return false;}return true;};
 async function body(req){let raw='';for await(const part of req){raw+=part;if(raw.length>16384)throw Object.assign(Error('Request too large'),{status:413});}return raw;}
 async function provider(url,options={}){const r=await fetcher(url,{...options,signal:AbortSignal.timeout(25000)});let j;try{j=await r.json();}catch{throw Error('Strava geçerli bir yanıt döndürmedi.');}if(r.status===429){retryAt=Date.now()+Math.max(900,Number(r.headers.get('Retry-After'))||0)*1000;throw Error('Strava kullanım sınırına ulaşıldı. En az 15 dakika sonra yeniden denenecek.');}if(!r.ok){const error=Error(r.status===401?'Strava yetkisi geçersiz; hesabını yeniden bağla.':`Strava isteği başarısız (${r.status}).`);error.status=r.status;throw error;}return j;}
 async function token(){if(!data.token)throw Error('Strava bağlı değil.');if(data.token.expires_at*1000>Date.now()+60000)return data.token.access_token;const t=await provider('https://www.strava.com/oauth/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,grant_type:'refresh_token',refresh_token:data.token.refresh_token})});if(!t.access_token||!t.refresh_token)throw Error('Strava erişim anahtarı eksik.');data.token=t;await persist();return t.access_token;}
 async function strava(path){return provider('https://www.strava.com/api/v3'+path,{headers:{Authorization:'Bearer '+await token()}});}
 async function page(before,after){const params=new URLSearchParams({per_page:'200',page:'1'});if(before)params.set('before',String(before));if(after)params.set('after',String(after));const rows=await strava('/athlete/activities?'+params);if(!Array.isArray(rows))throw Error('Strava aktivite listesi okunamadı.');return rows;}
 function adopt(rows){const normalized=rows.map(Core.normalize);data.activities=Core.merge(data.activities,normalized).activities;}
 async function doSync(){if(!data.token)throw Error('Strava bağlı değil.');if(Date.now()<retryAt)throw Error('Strava sınırı nedeniyle bir sonraki eşitleme bekleniyor.');try{
   // Incremental pagination uses a fixed upper bound, then walks backwards so a new activity cannot shift page boundaries.
   let before=Math.floor(Date.now()/1000)+1;const after=data.lastSync?Math.floor(Date.parse(data.lastSync)/1000)-7*86400:0;let recentComplete=false;
   for(let i=0;i<5;i++){const rows=await page(before,after);adopt(rows);if(!data.lastSync||rows.length<200){recentComplete=true;break;}before=Math.floor(Date.parse(rows.at(-1).start_date)/1000);}
   if(recentComplete)data.lastSync=new Date().toISOString();
   // Full scans reconcile old edits/deletions and progressively backfill unlimited history, up to 5 pages per cycle.
   if(!data.reconcile&&(!data.historyComplete||!data.reconciledAt||Date.now()-Date.parse(data.reconciledAt)>86400000))data.reconcile={before:Math.floor(Date.now()/1000)+1,seen:[],startedAt:new Date().toISOString()};
   if(data.reconcile){for(let i=0;i<5;i++){const rows=await page(data.reconcile.before,0);adopt(rows);data.reconcile.seen.push(...rows.map(a=>'strava-'+a.id));if(rows.length<200){const seen=new Set(data.reconcile.seen),start=data.reconcile.startedAt;data.activities=data.activities.filter(a=>seen.has(a.id)||a.start>=start);data.historyComplete=true;data.reconciledAt=new Date().toISOString();data.reconcile=null;break;}data.reconcile.before=Math.floor(Date.parse(rows.at(-1).start_date)/1000);}}
   data.error=null;await persist();return {count:data.activities.length,historyComplete:data.historyComplete};
 }catch(e){if(e.status===401)await clearProvider();data.error=e.message;await persist();throw e;}}
 function sync(){if(syncPromise)return syncPromise;syncPromise=doSync().finally(()=>syncPromise=null);return syncPromise;}
 function clearProvider(){data={activities:[],token:null,athleteId:null,lastSync:null,error:null,historyComplete:false,reconcile:null};return persist();}
 const server=http.createServer(async(req,res)=>{try{
   res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Cache-Control','no-store');
   // Reject DNS rebinding and unexpected proxy hosts. Reverse proxy must preserve the configured Host.
   if(req.headers.host!==urlOrigin.host){json(res,400,{message:'Invalid host.'});return;}
   const u=new URL(req.url,origin),path=u.pathname,post=req.method==='POST';
   if(!['GET','POST','HEAD'].includes(req.method)){json(res,405,{message:'Method not allowed.'});return;}
   if(post&&path!=='/api/run/webhook'&&req.headers.origin!==origin){json(res,403,{message:'Origin mismatch.'});return;}
   if(path==='/login'&&post){const value=new URLSearchParams(await body(req)).get('password')||'';const key=req.socket.remoteAddress;const attempt=states.get('login-'+key)||{count:0,time:Date.now()};if(Date.now()-attempt.time>600000){attempt.count=0;attempt.time=Date.now();}if(++attempt.count>10){json(res,429,{message:'Çok fazla deneme. 10 dakika bekle.'});return;}states.set('login-'+key,attempt);if(!safeEqual(value,password)){json(res,403,{message:'Parola yanlış.'});return;}const session=randomBytes(32).toString('hex');sessions.set(session,Date.now()+86400000);redirect(res,'/spor/index.html',cookie('run_session',session,86400));return;}
   if(path==='/api/run/webhook'){
     const verify=env.STRAVA_WEBHOOK_VERIFY_TOKEN,subscription=env.STRAVA_SUBSCRIPTION_ID;
     if(!verify||!subscription){json(res,503,{message:'Webhook yapılandırılmamış.'});return;}
     if(req.method==='GET'){if(u.searchParams.get('hub.mode')!=='subscribe'||!safeEqual(u.searchParams.get('hub.verify_token'),verify)){json(res,403,{message:'Invalid verification.'});return;}json(res,200,{'hub.challenge':u.searchParams.get('hub.challenge')});return;}
     const event=JSON.parse(await body(req));if(String(event.subscription_id)!==String(subscription)||String(event.owner_id)!==String(data.athleteId)){json(res,403,{message:'Invalid event.'});return;}json(res,200,{received:true});
     // Notifications are not signed. Confirm data against Strava before deleting or changing it.
     setImmediate(async()=>{try{if(syncPromise)await syncPromise;if(event.object_type==='activity'&&/^\d+$/.test(String(event.object_id))){try{const activity=await strava('/activities/'+event.object_id);if(String(activity.athlete?.id)===String(data.athleteId))adopt([activity]);}catch(e){if(e.status===404)data.activities=data.activities.filter(a=>a.id!=='strava-'+event.object_id);else throw e;}await persist();}else if(event.object_type==='athlete'&&event.updates?.authorized==='false'){try{await strava('/athlete');}catch(e){if(e.status===401)await clearProvider();}}}catch{ /* Next scheduled reconciliation recovers a failed notification. */ }});return;
   }
   if(!loggedIn(req)){if(path.startsWith('/api/')&&path!=='/api/run/callback'){json(res,401,{message:'Özel panele giriş gerekli.'});return;}res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(`<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Koşu atlası · giriş</title><body style="background:#101112;color:#eee;font:16px system-ui;padding:10vh 24px"><form method="POST" action="/login" style="max-width:360px;margin:auto"><h1>Koşu atlasın, sana özel.</h1><p>Bu paneli açmak için servis parolanı gir.</p><label>Parola <input name="password" type="password" required autocomplete="current-password" style="display:block;padding:12px;width:90%;margin:20px 0"></label><button style="padding:12px 24px;background:#fc4c02;color:white;border:0">Giriş yap</button></form></body></html>`);return;}
   if(path==='/api/run/status'){json(res,200,{configured,connected:!!data.token,lastSync:data.lastSync,historyComplete:data.historyComplete,error:data.error,count:data.activities.length});return;}
   if(path==='/api/run/activities'){json(res,200,{activities:data.activities});return;}
   if(path==='/api/run/connect'&&req.method==='GET'){if(!configured){json(res,503,{message:'Strava uygulama bilgileri eksik.'});return;}const state=randomBytes(32).toString('hex');states.set(state,Date.now()+600000);const q=new URLSearchParams({client_id:clientId,redirect_uri:origin+'/api/run/callback',response_type:'code',approval_prompt:'force',scope:'activity:read,activity:read_all',state});redirect(res,'https://www.strava.com/oauth/authorize?'+q,cookie('run_oauth_state',state,600));return;}
   if(path==='/api/run/callback'&&req.method==='GET'){const state=u.searchParams.get('state'),expiry=states.get(state);states.delete(state);if(!state||!expiry||expiry<Date.now()||!safeEqual(cookies(req).run_oauth_state,state)){json(res,403,{message:'Bağlantı doğrulaması başarısız. Yeniden başlat.'});return;}if(u.searchParams.get('error')){redirect(res,'/spor/index.html',cookie('run_oauth_state','',0));return;}const scopes=(u.searchParams.get('scope')||'').split(/[ ,]+/);if(!scopes.includes('activity:read_all')){json(res,403,{message:'Özel aktiviteleri de görebilmek için aktivite okuma izni gerekli. Yeniden bağlan.'});return;}const t=await provider('https://www.strava.com/oauth/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,grant_type:'authorization_code',code:u.searchParams.get('code')||''})});if(!t.access_token||!t.refresh_token||!t.athlete?.id)throw Error('Strava bağlantısı doğrulanamadı.');if(syncPromise)await syncPromise.catch(()=>{});await clearProvider();data.token=t;data.athleteId=t.athlete.id;await persist();redirect(res,'/spor/index.html',cookie('run_oauth_state','',0));sync().catch(()=>{});return;}
   if(path==='/api/run/sync'&&post){json(res,200,await sync());return;}
   if(path==='/api/run/disconnect'&&post){if(syncPromise)await syncPromise.catch(()=>{});if(data.token){try{const accessToken=await token();await provider('https://www.strava.com/oauth/deauthorize',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({access_token:accessToken})});}catch(e){if(e.status!==401&&e.status!==400)throw e;}}await clearProvider();json(res,200,{disconnected:true});return;}
   if(path.startsWith('/api/')){json(res,404,{message:'Endpoint not found.'});return;}
   if(post){json(res,405,{message:'Method not allowed.'});return;}
   let relative=decodeURIComponent(path==='/'?'/spor/index.html':path).replace(/^\//,'');
   if(relative.endsWith('/'))relative+='index.html';
   const allowed=/^(spor\/(index\.html|app\.js|core\.js|import\.js|world\.js|demo\.js|spor\.css|KULLANIM\.md|vendor\/[a-zA-Z0-9._/-]+)|ortak\/(tema\.css|ayarlar\.js)|index\.html)$/.test(relative);
   const file=resolve(root,relative);if(!allowed||!file.startsWith(root+sep)||relative.split('/').some(p=>p.startsWith('.'))){json(res,404,{message:'Not found.'});return;}
   const bytes=await readFile(file),mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.md':'text/plain; charset=utf-8'}[extname(file)]||'text/plain';res.writeHead(200,{'Content-Type':mime});res.end(req.method==='HEAD'?undefined:bytes);
 }catch(e){json(res,e.code==='ENOENT'?404:e.status===413?413:502,{message:e.code==='ENOENT'?'Not found.':e.message});}});
 return {server,async start(){try{const saved=JSON.parse(await readFile(dataPath,'utf8'));data={...data,...saved};}catch(e){if(e.code!=='ENOENT')throw Error('Stored state could not be read; refusing to overwrite it.');}await new Promise(ok=>server.listen(port,host,ok));timer=setInterval(()=>{if(data.token)sync().catch(()=>{});for(const[k,v]of states)if(typeof v==='number'&&v<Date.now())states.delete(k);for(const[k,v]of sessions)if(v<Date.now())sessions.delete(k);},15*60000);timer.unref();if(data.token)sync().catch(()=>{});return {origin,port:server.address().port};},async stop(){clearInterval(timer);await syncPromise?.catch(()=>{});await writePromise;await new Promise(ok=>server.close(ok));},sync};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){const service=createRunService();const info=await service.start();console.log(`Koşu atlası: ${info.origin}/spor/index.html`);console.log('Strava bağlantısı özel panelden tamamlanır. Aktiviteler 15 dakikada bir kontrol edilir.');process.on('SIGINT',async()=>{await service.stop();process.exit(0);});process.on('SIGTERM',async()=>{await service.stop();process.exit(0);});}
