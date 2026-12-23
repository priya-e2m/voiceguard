module.exports = {
 content: ['./index.html','./src/**/*.{ts,tsx}'],
 theme: {extend:{
   colors:Object.fromEntries(['paper','ink','muted','quiet','surface','panel','subtle','line','edge','keyline','code','ai','accepted'].map(k=>[k,'var(--'+k+')'])),
   fontFamily:{sans:['var(--font)'],action:['var(--action)']},
   fontSize:{hero:['var(--hero)',{lineHeight:'1',letterSpacing:'-.03em'}],heading:['var(--heading)',{lineHeight:'1.1',letterSpacing:'-.04em'}]},
   maxWidth:{frame:'var(--measure)'},spacing:{gutter:'var(--gutter)',stripe:'var(--stripe)'},
   transitionTimingFunction:{reveal:'var(--reveal)'}
 }}
}
