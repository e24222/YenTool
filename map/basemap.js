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
// shopsFrom：放大到這一級以上才顯示 Google 的店家圖示（學校、公園、醫院等地標一直都有）；不給就一律顯示
function addBaseMap(map,{shopsFrom=0}={}){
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
    const styles=()=>map.getZoom()<shopsFrom?[{featureType:'poi.business',stylers:[{visibility:'off'}]}]:[];
    gm=L.gridLayer.googleMutant({type:'roadmap',maxZoom:19,styles:styles()});
    let hidden=map.getZoom()<shopsFrom;
    if(shopsFrom)map.on('zoomend',()=>{
      const h=map.getZoom()<shopsFrom;
      if(gm&&gm._mutant&&h!==hidden){hidden=h;gm._mutant.setOptions({styles:styles()})}
    });
    gm.on('load',()=>{if(!state.failed){state.google=true;map.removeLayer(osm)}});
    gm.addTo(map);
  }).catch(useOSM);
}

// 地址 → 座標。查過的地址存在這台裝置 30 天，不重複計次。
// address 也可以是 {placeId}（地名建議選到的地點）。
// 回傳 {lat,lng,name,type,partial}；查無此地址回傳 null；連線、金鑰或次數用完則丟出錯誤
const GEO_KEY='gmaps-geo-v1',GEO_TTL=30*864e5;
async function googleGeocode(address){
  const load=()=>{try{return JSON.parse(localStorage.getItem(GEO_KEY))||{}}catch(e){return {}}};
  let c=load();
  const pid=address.placeId,ck=pid?'id:'+pid:address,hit=c[ck];
  if(hit&&Date.now()-hit.t<GEO_TTL)return hit.r;
  await googleReady();
  const {Geocoder}=await google.maps.importLibrary('geocoding');
  let r=null;
  try{
    const res=await Promise.race([
      new Geocoder().geocode(pid?{placeId:pid}:{address,region:'TW',componentRestrictions:{country:'TW'}}),
      new Promise((_,no)=>setTimeout(()=>no(new Error('地址定位逾時')),10000))]);
    const x=res.results[0];
    if(x)r={lat:x.geometry.location.lat(),lng:x.geometry.location.lng(),name:x.formatted_address,type:x.geometry.location_type,partial:!!x.partial_match};
  }catch(e){if(e.code!=='ZERO_RESULTS')throw e}
  c=load(); // 重新讀取再寫入，避免同時查多個地址時互相蓋掉
  for(const k in c)if(Date.now()-c[k].t>=GEO_TTL)delete c[k];
  c[ck]={r,t:Date.now()};
  try{localStorage.setItem(GEO_KEY,JSON.stringify(c))}catch(e){}
  return r;
}

// Places API 共用呼叫；次數用完或失敗時丟出錯誤（e.quota 代表當日次數用完）
async function placesCall(path,fields,body){
  const key=String(window.GMAPS_KEY||'').trim();
  if(!key)throw new Error('沒有金鑰');
  const res=await fetch('https://places.googleapis.com/v1/'+path,{method:body?'POST':'GET',signal:AbortSignal.timeout(8000),
    headers:{...(body?{'Content-Type':'application/json'}:{}),'X-Goog-Api-Key':key,'X-Goog-FieldMask':fields},body:body&&JSON.stringify(body)});
  const j=await res.json();
  if(!res.ok){const e=new Error((j.error&&j.error.message)||res.status);e.quota=res.status===429;throw e}
  return j;
}

// 邊打邊列的地名、景點建議。near：地圖中心 {lat,lng}，附近的優先。回傳 [{id,name,sub}]
const sugCache=new Map();
async function googleSuggest(input,near){
  if(sugCache.has(input))return sugCache.get(input);
  const j=await placesCall('places:autocomplete','suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat',
    {input,languageCode:'zh-TW',regionCode:'tw',includedRegionCodes:['tw'],
      ...(near?{locationBias:{circle:{center:{latitude:near.lat,longitude:near.lng},radius:50000}}}:{})});
  const list=(j.suggestions||[]).filter(s=>s.placePrediction).map(({placePrediction:p})=>({id:p.placeId,
    name:p.structuredFormat.mainText.text,sub:p.structuredFormat.secondaryText?p.structuredFormat.secondaryText.text:''}));
  sugCache.set(input,list);
  return list;
}

// 某一點周圍的地點，知名度高的在前。回傳 [{id,name,lat,lng,url}]
async function googleNearby(at,radius){
  const j=await placesCall('places:searchNearby','places.id,places.displayName,places.location,places.googleMapsUri',
    {languageCode:'zh-TW',regionCode:'tw',maxResultCount:6,locationRestriction:{circle:{center:{latitude:at.lat,longitude:at.lng},radius}}});
  return (j.places||[]).map(p=>({id:p.id,name:p.displayName.text,lat:p.location.latitude,lng:p.location.longitude,url:p.googleMapsUri}));
}

// 地點詳情（評分、電話、營業時間）。同一次開頁內不重複查
const detCache=new Map();
async function googlePlace(id){
  if(!detCache.has(id))detCache.set(id,await placesCall('places/'+encodeURIComponent(id)+'?languageCode=zh-TW&regionCode=tw',
    'displayName,formattedAddress,location,primaryTypeDisplayName,rating,userRatingCount,nationalPhoneNumber,websiteUri,googleMapsUri,businessStatus,currentOpeningHours.openNow,regularOpeningHours.weekdayDescriptions'));
  return detCache.get(id);
}
