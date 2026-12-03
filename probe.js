const UA={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/141 Safari/537.36'};
(async()=>{for(const c of ['PikudHaOref_1','PikudHaOref_2','PikudHaOref_3','PikudHaOref_all']){
 const r=await fetch('https://t.me/s/'+c,{headers:UA});const h=await r.text();
 const posts=[...h.matchAll(/js-message_text[^>]*>([\s\S]*?)<\/div>/g)].slice(-2);const d=[...h.matchAll(/datetime="([^"]+)"/g)].slice(-1)[0];
 console.log('\n#####',c,r.status,'last',d&&d[1]);posts.forEach(p=>console.log(JSON.stringify(p[1]).slice(0,700)));}})();
