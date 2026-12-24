const base=process.env.VOICEGUARD_API_URL||'https://voiceguard-production-5216b7cb.up.railway.app';
async function call(path,method='GET'){
  const response=await fetch(base+path,{method});
  if(!response.ok)throw Error(await response.text());
  return response.json();
}
try{
  let state=await call('/setup','POST');
  let previous='';
  while(state){
    const progress=state.clients.map(c=>c.name+' '+c.status+' ('+c.stage+')').join(' | ');
    if(progress!==previous){console.log(progress);previous=progress;}
    if(state.clients.every(c=>['completed','failed'].includes(c.status)))break;
    await new Promise(resolve=>setTimeout(resolve,2000));
    state=await call('/setup');
  }
  if(state?.clients.some(c=>c.status==='failed')){
    for(const c of state.clients.filter(c=>c.status==='failed'))console.error(c.name,c.error);
    process.exitCode=1;
  }
}catch(error){console.error(String(error));process.exitCode=1;}
