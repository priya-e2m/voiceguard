const fs=require('fs');
const data=JSON.parse(fs.readFileSync('seed/workspace.json','utf8'));
const texts=require('./editorial.cjs');
const titles=[
  ['Evening routine launch email','Evening routine social post'],
  ['Planning dashboard blog','Account overview social post'],
  ['Studio launch press release','Studio open house social thread'],
  ['Coastal seasonal offer','Autumn booking ad'],
  ['Classroom reading onboarding guide','Teacher webinar promotion'],
  ['Virtual visit patient article','Patient follow-up email'],
  ['Board workflow product announcement','Loop Boards product description']
];
for(let i=0;i<data.length;i++)for(let j=0;j<2;j++){
  const text=texts[i][j];
  data[i].drafts[j]={title:titles[i][j],text,initial:text.replace(/flawless skin by morning|guaranteed returns|easy|luxurious|genius|Loop boards/g,x=>({
    'flawless skin by morning':'a comfortable finish','guaranteed returns':'historical results','easy':'simple',
    'luxurious':'timber-furnished','genius':'confident','Loop boards':'Loop Boards'
  })[x]),writer:['Maya Lin','Jordan Patel','Sam Rivera','Alex Morgan','Rae Chen'][(i+j)%5]};
  if(i===0&&j===0)data[i].drafts[j].initial=text.replace('flawless skin by morning','a miracle overnight');
}
fs.writeFileSync('seed/workspace.json',JSON.stringify(data,null,2)+'\n');
