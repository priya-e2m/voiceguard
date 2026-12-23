import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';

const privateValues = ['SUPABASE_JWT_SECRET','DATABASE_URL','GEMINI_API_KEY','SUPABASE_SERVICE_ROLE_KEY']
  .map(name=>process.env[name]).filter(value=>value && value.length >= 8);
function files(dir) {
  return readdirSync(dir,{withFileTypes:true}).flatMap(e=>
    e.isDirectory()?files(join(dir,e.name)):[join(dir,e.name)]);
}
let failed=false;
for(const file of files('dist')) {
  if(!/\.(js|html|css|map)$/.test(file))continue;
  const content=readFileSync(file,'utf8');
  const serviceJwt=[...content.matchAll(/eyJ[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+/g)]
    .some(m=>{try{return JSON.parse(Buffer.from(m[1],'base64url').toString()).role==='service_role';}catch{return false;}});
  if(serviceJwt || /sb_secret_[A-Za-z0-9_-]{12,}/.test(content) || privateValues.some(v=>content.includes(v))) {
    console.error('Possible private credential in build output:',file);
    failed=true;
  }
}
if(failed)process.exit(1);
console.log('Bundle credential scan passed.');
