// 共用底圖（音Game 地圖、雷達）。金鑰在 config.js。
// 先顯示 OpenStreetMap，Google 圖磚確實載入後才換過去；沒填金鑰、載入失敗或金鑰無效就維持 OpenStreetMap。
function addBaseMap(map){
  const osm=L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,
    attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
  const key=String(window.GMAPS_KEY||'').trim();
  const state=map.baseState={google:false,failed:false};
  if(!key)return;
  let gm=null;
  const useOSM=()=>{state.failed=true;state.google=false;
    if(gm){try{map.removeLayer(gm)}catch(e){}gm=null}
    if(!map.hasLayer(osm))osm.addTo(map)};
  window.gm_authFailure=useOSM;
  const script=(src,sri)=>new Promise((ok,no)=>{const s=document.createElement('script');s.src=src;
    if(sri){s.integrity=sri;s.crossOrigin='anonymous'}s.onload=ok;s.onerror=no;document.head.appendChild(s)});
  Promise.all([
    new Promise((ok,no)=>{window.gmReady=ok;setTimeout(no,12000);
      script('https://maps.googleapis.com/maps/api/js?key='+encodeURIComponent(key)+'&language=zh-TW&region=TW&loading=async&callback=gmReady').catch(no)}),
    script('https://unpkg.com/leaflet.gridlayer.googlemutant@0.14.1/dist/Leaflet.GoogleMutant.js','sha384-KjtN2k5BmItwm/9RNbodjINlsn1Z6ylCyF1JfHLtZIwhfNmZuxCn8pGJOXGReEJr')
  ]).then(()=>{
    if(state.failed)return;
    gm=L.gridLayer.googleMutant({type:'roadmap',maxZoom:19});
    gm.on('load',()=>{if(!state.failed){state.google=true;map.removeLayer(osm)}});
    gm.addTo(map);
  }).catch(useOSM);
}
