// בדיקה זמנית: מוצא את כתובות הנתונים של אתרי התרעות
const sites=['https://attack.co.il','https://www.clearmap.co.il','https://malleralert.com','https://redalert.orielhaim.com'];
const tg=['red_color','RocketLiveIL'];
const UA={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/141 Safari/537.36'};
const get=async u=>{try{const r=await fetch(u,{headers:UA,signal:AbortSignal.timeout(15000)});return [r.status,await r.text()]}catch(e){return [0,String(e)]}};
const pat=/(wss?:\/\/[^"'`\s)]+|https?:\/\/[^"'`\s)]*(api|json|alert|socket|events|sse|oref|stream)[^"'`\s)]*|["'`]\/[a-z0-9_\-\/]*(api|alerts?|events|socket|stream|sse)[a-z0-9_\-\/.?=]*["'`])/gi;
(async()=>{
 for(const s of sites){
  const [st,h]=await get(s); console.log('\n#####',s,'status',st,'len',h.length);
  const found=new Set((h.match(pat)||[]));
  const host=new URL(s).host.replace('www.','');
  const js=[...h.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map(m=>new URL(m[1],s).href).filter(u=>u.includes(host)).slice(0,8);
  for(const j of js){const [,t]=await get(j);(t.match(pat)||[]).forEach(x=>found.add(x));}
  console.log('scripts:',js.join(' '));
  [...found].filter(x=>!/googletag|google-analytics|gstatic|fonts|schema.org|w3.org|cdnjs|jsdelivr|unpkg|cloudflareinsights/.test(x)).slice(0,40).forEach(x=>console.log('  ',x));
 }
 for(const c of tg){const [st,h]=await get('https://t.me/s/'+c);const msgs=[...h.matchAll(/tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/g)].slice(-3).map(m=>m[1].replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').slice(0,160));const dates=[...h.matchAll(/datetime="([^"]+)"/g)].slice(-1).map(m=>m[1]);console.log('\n##### tg',c,'status',st,'last:',dates[0]);msgs.forEach(m=>console.log('   ',m));}
})();
