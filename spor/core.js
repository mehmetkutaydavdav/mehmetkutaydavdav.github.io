(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.RunCore=api;})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const types={Run:'Koşu',TrailRun:'Patika koşusu',Orienteering:'Oryantiring',Walk:'Yürüyüş',Hike:'Doğa yürüyüşü',Ride:'Bisiklet',Swim:'Yüzme',Workout:'Diğer spor'};
  const isRun=a=>['Run','TrailRun','Orienteering'].includes(a.type);
  const finite=(v,fallback=null)=>v!==null&&v!==''&&v!==undefined&&Number.isFinite(Number(v))?Number(v):fallback;
  const positive=v=>Math.max(0,finite(v,0));
  const day=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  function haversine(a,b){const rad=Math.PI/180,dl=(b[0]-a[0])*rad,dn=(b[1]-a[1])*rad;const h=Math.sin(dl/2)**2+Math.cos(a[0]*rad)*Math.cos(b[0]*rad)*Math.sin(dn/2)**2;return 6371000*2*Math.asin(Math.sqrt(Math.min(1,h)));}
  function decodePolyline(s){let i=0,lat=0,lng=0,out=[];if(typeof s!=='string'||s.length>2000000)return out;while(i<s.length){const nums=[];for(let k=0;k<2;k++){let value=0,shift=0,b;do{if(i>=s.length||shift>30)return [];b=s.charCodeAt(i++)-63;if(b<0||b>63)return [];value|=(b&31)<<shift;shift+=5;}while(b>=32);nums.push(value&1?~(value>>1):value>>1);}lat+=nums[0];lng+=nums[1];out.push([lat/1e5,lng/1e5]);}return out;}
  function normalize(raw){
    if(!raw||typeof raw!=='object')throw Error('Geçersiz aktivite.');
    const strava=raw.start_date!==undefined;
    const start=raw.start||raw.start_date;if(!start||!Number.isFinite(Date.parse(start)))throw Error('Aktivite tarihi eksik veya geçersiz.');
    let route=Array.isArray(raw.route)?raw.route:decodePolyline(raw.map?.summary_polyline||raw.map?.polyline||'');
    route=route.filter(p=>Array.isArray(p)&&finite(p[0])!==null&&finite(p[1])!==null&&Math.abs(Number(p[0]))<=90&&Math.abs(Number(p[1]))<=180).map(p=>[Number(p[0]),Number(p[1]),finite(p[2]),finite(p[3]),finite(p[4]),!!p[5]]);
    if(route.length>100000)throw Error('Tek aktivitede en fazla 100.000 GPS noktası destekleniyor.');
    const rawType=raw.type||raw.sport_type||'Workout';
    let type=types[raw.sport_type||rawType]?raw.sport_type||rawType:(/running|run/i.test(rawType)?'Run':'Workout');
    if(/oryantiring|orienteering/i.test(raw.name||''))type='Orienteering';
    const source=strava?'Strava':String(raw.source||'Dosya').slice(0,50),externalId=String(raw.externalId||raw.id||'');
    const id=strava?'strava-'+raw.id:String(raw.id||`file-${Date.parse(start)}-${Math.round(positive(raw.distance))}`);
    let localDate=String(raw.localDate||raw.start_date_local||start).slice(0,10);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(localDate)||!Number.isFinite(Date.parse(localDate)))localDate=day(new Date(start));
    return {id,externalId,source,name:String(raw.name||'İsimsiz aktivite').slice(0,200),type,start:new Date(start).toISOString(),localDate,distance:positive(raw.distance),movingTime:positive(raw.movingTime??raw.moving_time),elapsedTime:positive(raw.elapsedTime??raw.elapsed_time),elevation:positive(raw.elevation??raw.total_elevation_gain),heartRate:finite(raw.heartRate??raw.average_heartrate),route,device:String(raw.device||raw.device_name||'').slice(0,100),note:String(raw.note||'').slice(0,3000),timeBasis:raw.timeBasis==='elapsed'?'elapsed':'moving'};
  }
  function merge(existing,incoming){const out=existing.slice();let added=0,updated=0;for(const item of incoming){const a=normalize(item);let i=out.findIndex(b=>b.id===a.id);if(i<0)i=out.findIndex(b=>b.source!==a.source&&Math.abs(Date.parse(b.start)-Date.parse(a.start))<=30000&&Math.abs(b.distance-a.distance)<=Math.max(50,a.distance*.02));if(i<0){out.push(a);added++;}else{const old=out[i];out[i]={...a,route:a.route.length?a.route:old.route,note:old.note||a.note,type:old.type==='Orienteering'?old.type:a.type};updated++;}}return {activities:out.sort((a,b)=>b.start.localeCompare(a.start)),added,updated};}
  function filter(all,{from='',to='',type='all',query=''}={}){const q=query.toLocaleLowerCase('tr');return all.filter(a=>(!from||a.localDate>=from)&&(!to||a.localDate<=to)&&(type==='all'||type==='running'&&isRun(a)||a.type===type)&&(!q||a.name.toLocaleLowerCase('tr').includes(q)));}
  function stats(all){const sum=k=>all.reduce((s,a)=>s+(a[k]||0),0),runs=all.filter(isRun),timed=runs.filter(a=>a.movingTime>0&&a.distance>0),runDistance=timed.reduce((s,a)=>s+a.distance,0);return {count:all.length,distance:sum('distance'),time:sum('movingTime'),elevation:sum('elevation'),days:new Set(all.map(a=>a.localDate)).size,pace:runDistance?timed.reduce((s,a)=>s+a.movingTime,0)/runDistance*1000:null,mapped:all.filter(a=>a.route.length>1).length,longest:runs.reduce((best,a)=>!best||a.distance>best.distance?a:best,null)};}
  function monday(d){const x=new Date(d);x.setHours(0,0,0,0);x.setDate(x.getDate()-(x.getDay()+6)%7);return x;}
  function weeks(all,now=new Date(),count=12){const start=monday(now);start.setDate(start.getDate()-7*(count-1));return Array.from({length:count},(_,i)=>{const d=new Date(start);d.setDate(d.getDate()+i*7);const end=new Date(d);end.setDate(end.getDate()+6);const rows=filter(all,{from:day(d),to:day(end)});return {start:day(d),end:day(end),...stats(rows)};});}
  function tiles(all,z=14){const set=new Set;for(const a of all)for(const p of a.route){const lat=Math.max(-85.0511,Math.min(85.0511,p[0]))*Math.PI/180,n=2**z;set.add(`${Math.floor((p[1]+180)/360*n)},${Math.floor((1-Math.asinh(Math.tan(lat))/Math.PI)/2*n)}`);}return set.size;}
  function nearSegment(a,b,c,meters){const rad=Math.PI/180,k=6371000*rad,scale=Math.cos(c[0]*rad);const ax=(a[1]-c[1])*k*scale,ay=(a[0]-c[0])*k,bx=(b[1]-c[1])*k*scale,by=(b[0]-c[0])*k,dx=bx-ax,dy=by-ay;const t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy||1)));return Math.hypot(ax+t*dx,ay+t*dy)<meters;}
  function trimRoute(route,meters){if(!meters||route.length<2)return route;const first=route[0],last=route.at(-1),out=[];let previous=-2;for(let i=0;i<route.length;i++){const p=route[i];if(haversine(first,p)<meters||haversine(last,p)<meters)continue;out.push([p[0],p[1],p[2]??null,p[3]??null,p[4]??null,!!p[5]||i!==previous+1||(previous>=0&&(nearSegment(route[previous],p,first,meters)||nearSegment(route[previous],p,last,meters)))]);previous=i;}return out;}
  function segments(route){const out=[];let current=[];for(const p of route){if(p[5]&&current.length){out.push(current);current=[];}current.push(p);}if(current.length)out.push(current);return out;}
  function sampleHeat(all,privacy=0){const out=[];for(const a of all){const route=trimRoute(a.route,privacy),seen=new Set();for(const seg of segments(route)){for(let i=0;i<seg.length;i++){const p=seg[i],prev=seg[i-1],steps=prev?Math.min(200,Math.max(1,Math.ceil(haversine(prev,p)/60))):1;for(let j=1;j<=steps;j++){const lat=prev?prev[0]+(p[0]-prev[0])*j/steps:p[0],lon=prev?prev[1]+(p[1]-prev[1])*j/steps:p[1],key=`${lat.toFixed(4)},${lon.toFixed(4)}`;if(!seen.has(key)){out.push([lat,lon,.45]);seen.add(key);}}}}}return out;}
  function pace(sec){if(!Number.isFinite(sec)||sec<=0)return '—';const rounded=Math.round(sec);return `${Math.floor(rounded/60)}:${String(rounded%60).padStart(2,'0')}`;}
  function duration(sec){if(!sec)return '—';const m=Math.round(sec/60);return m>=60?`${Math.floor(m/60)} sa ${m%60} dk`:`${m} dk`;}
  return {types,isRun,finite,positive,day,haversine,decodePolyline,normalize,merge,filter,stats,monday,weeks,tiles,trimRoute,segments,sampleHeat,pace,duration};
});
