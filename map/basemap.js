// 共用 Google 地圖功能（音遊雷達、Alpha 送貨路線）。金鑰在 config.js。

const gmScript=(src,sri)=>new Promise((ok,no)=>{const s=document.createElement('script');s.src=src;
  if(sri){s.integrity=sri;s.crossOrigin='anonymous'}s.onload=ok;s.onerror=()=>no(new Error('載入失敗 '+src.split('?')[0]));document.head.appendChild(s)});

// 載入 Google Maps 程式（只載一次；單純載入不算地圖次數）
let gmLoading=null;const gmAuthFail=[];
window.gm_authFailure=()=>gmAuthFail.forEach(f=>f());
function googleReady(){
  const key=String(window.GMAPS_KEY||'').trim();
  if(!key)return Promise.reject(new Error('沒有金鑰'));
  if(!gmLoading){
    gmLoading=new Promise((ok,no)=>{window.gmReady=ok;setTimeout(()=>no(new Error('Google 地圖載入逾時')),12000);
      gmScript('https://maps.googleapis.com/maps/api/js?key='+encodeURIComponent(key)+'&language=zh-TW&region=TW&loading=async&callback=gmReady').catch(no)});
    gmLoading.catch(()=>{gmLoading=null});
  }
  return gmLoading;
}

// 底圖：先顯示 OpenStreetMap，Google 圖磚確實載入後才換過去；沒填金鑰、載入失敗或金鑰無效就維持 OpenStreetMap
function addBaseMap(map){
  const osm=L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,
    attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
  const state=map.baseState={google:false,failed:false};
  if(!String(window.GMAPS_KEY||'').trim())return;
  let gm=null;
  const useOSM=()=>{state.failed=true;state.google=false;
    if(gm){try{map.removeLayer(gm)}catch(e){}gm=null}
    if(!map.hasLayer(osm))osm.addTo(map)};
  gmAuthFail.push(useOSM);
  Promise.all([googleReady(),
    gmScript('https://unpkg.com/leaflet.gridlayer.googlemutant@0.14.1/dist/Leaflet.GoogleMutant.js','sha384-KjtN2k5BmItwm/9RNbodjINlsn1Z6ylCyF1JfHLtZIwhfNmZuxCn8pGJOXGReEJr')
  ]).then(()=>{
    if(state.failed)return;
    gm=L.gridLayer.googleMutant({type:'roadmap',maxZoom:19});
    gm.on('load',()=>{if(!state.failed){state.google=true;map.removeLayer(osm)}});
    gm.addTo(map);
  }).catch(useOSM);
}

// 地址 → 座標。查過的地址存在這台裝置 30 天，不重複計次。
// 回傳 {lat,lng,name,type,partial}；查無此地址回傳 null；連線、金鑰或次數用完則丟出錯誤
const GEO_KEY='gmaps-geo-v1',GEO_TTL=30*864e5;
async function googleGeocode(address){
  let c={};try{c=JSON.parse(localStorage.getItem(GEO_KEY))||{}}catch(e){}
  const hit=c[address];
  if(hit&&Date.now()-hit.t<GEO_TTL)return hit.r;
  await googleReady();
  const {Geocoder}=await google.maps.importLibrary('geocoding');
  let r=null;
  try{
    const res=await Promise.race([
      new Geocoder().geocode({address,region:'TW',componentRestrictions:{country:'TW'}}),
      new Promise((_,no)=>setTimeout(()=>no(new Error('地址定位逾時')),10000))]);
    const x=res.results[0];
    if(x)r={lat:x.geometry.location.lat(),lng:x.geometry.location.lng(),name:x.formatted_address,type:x.geometry.location_type,partial:!!x.partial_match};
  }catch(e){if(e.code!=='ZERO_RESULTS')throw e}
  for(const k in c)if(Date.now()-c[k].t>=GEO_TTL)delete c[k];
  c[address]={r,t:Date.now()};
  try{localStorage.setItem(GEO_KEY,JSON.stringify(c))}catch(e){}
  return r;
}
