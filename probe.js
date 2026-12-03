// בדיקה זמנית: פורמט ההודעות של @red_color, ואיך המפה של attack.co.il קוראת את ההתרעות (הקוד הציבורי שלה)
const UA={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/141 Safari/537.36'};
(async()=>{
 const h=await (await fetch('https://t.me/s/red_color',{headers:UA})).text();
 const posts=[...h.matchAll(/js-message_text[^>]*>([\s\S]*?)<\/div>/g)].slice(-8);
 posts.forEach(p=>console.log('-----\n'+JSON.stringify(p[1])));
 const js=await (await fetch('https://attack.co.il/static/alert-map/alert_map.js',{headers:UA})).text();
 console.log('\n===== alert_map.js',js.length);
 for(const k of ['/ws/alert-map','/api/alert-map/active','onmessage','JSON.parse']){let i=-1;while((i=js.indexOf(k,i+1))>=0){console.log('\n>>',k,'@',i);console.log(js.slice(Math.max(0,i-300),i+900));}}
})();
