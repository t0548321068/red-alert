const UA={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/141 Safari/537.36'};
(async()=>{
 const js=await (await fetch('https://attack.co.il/static/alert-map/alert_map.js',{headers:UA})).text();
 for(const k of ['function processEvents','function classifyState','function parseTs','function handleEarlyWarning']){const i=js.indexOf(k);console.log('\n>>',k,'@',i);if(i>=0)console.log(js.slice(i,i+1800));}
})();
