"""Generates the dark-mode remap of light Tailwind color utilities appended to src/app/globals.css.
Run: python3 scripts/gen-dark-theme.py > /tmp/dark.css"""
import re, sys
NEUTRAL={'slate','zinc','gray','neutral','stone'}
TINT={'teal':('#5eead4','#14b8a6'),'sky':('#7dd3fc','#0ea5e9'),'emerald':('#6ee7b7','#10b981'),'green':('#86efac','#22c55e'),'amber':('#fcd34d','#f59e0b'),'yellow':('#fde047','#eab308'),'red':('#fca5a5','#ef4444'),'rose':('#fda4af','#f43f5e'),'violet':('#c4b5fd','#8b5cf6'),'purple':('#d8b4fe','#a855f7'),'pink':('#f9a8d4','#ec4899'),'orange':('#fdba74','#f97316'),'blue':('#93c5fd','#3b82f6'),'indigo':('#a5b4fc','#6366f1'),'cyan':('#67e8f9','#06b6d4'),'lime':('#bef264','#84cc16'),'fuchsia':('#f0abfc','#d946ef')}
NB={50:'#152033',100:'#1a2436',200:'#243045',300:'#2e3a50'}
NT={950:'#f1f5f9',900:'#e5e7eb',800:'#e2e8f0',700:'#d1d5db',600:'#b6bcc6',500:'#9aa3b2',400:'#7d8796',300:'#5b6577'}
NBR={50:'#1e293b',100:'#263247',200:'#263247',300:'#334155',400:'#3a4660'}
def hexa(h,a):
    h=h.lstrip('#'); r,g,b=int(h[0:2],16),int(h[2:4],16),int(h[4:6],16); return f'rgba({r},{g},{b},{a})'
def esc(c): return re.sub(r'([:/\[\].])', r'\\\1', c)
def all_classes():
    fams=['white']+sorted(NEUTRAL)+sorted(TINT)
    ops=['','/80','/70','/60','/50','/40','/30']
    out=[]
    for fam in fams:
        shades=[None] if fam=='white' else [50,100,200,300,400,500,600,700,800,900,950]
        for s in shades:
            name=fam if s is None else f'{fam}-{s}'
            for kind in ['bg','text','border','border-t','border-b','border-l','border-r','divide']:
                for op in (ops if kind=='bg' else ['']):
                    base=f'{kind}-{name}{op}'
                    out.append(base)
                    if kind in ('bg','text','border'): out.append('hover:'+base)
                    if kind=='text': out.append('group-hover:'+base)
    return out
rules={}
for c in all_classes():
    parts=c.split(':'); base=parts[-1]; variants=parts[:-1]
    if any(v not in ('hover','group-hover') for v in variants): continue
    m=re.match(r'^(bg|text|border|border-t|border-b|border-l|border-r|divide)-([a-z]+)(?:-(\d+))?(?:/(\d+))?$',base)
    if not m: continue
    kind,fam,shade,op=m.group(1),m.group(2),m.group(3),m.group(4)
    shade=int(shade) if shade else None
    val=None; prop=None
    if kind=='bg':
        prop='background-color'
        if fam=='white': val='var(--card)'
        elif fam in NEUTRAL and shade in NB: val=NB[shade]
        elif fam in TINT and shade in (50,100,200): val=hexa(TINT[fam][1],{50:0.12,100:0.18,200:0.26}[shade])
    elif kind=='text':
        prop='color'
        if fam in NEUTRAL and shade in NT: val=NT[shade]
        elif fam in TINT and shade and shade>=600: val=TINT[fam][0]
        elif fam in TINT and shade==500: val=TINT[fam][0]
    elif kind.startswith('border') or kind=='divide':
        prop={'border':'border-color','border-t':'border-top-color','border-b':'border-bottom-color','border-l':'border-left-color','border-r':'border-right-color','divide':'border-color'}[kind]
        if fam=='white': val='var(--border)'
        elif fam in NEUTRAL and shade in NBR: val=NBR[shade]
        elif fam in TINT and shade and shade<=400: val=hexa(TINT[fam][1],0.4)
    if not val: continue
    sel='.'+esc(c)
    if variants==['hover']: sel=f'.dark {sel}:hover'
    elif variants==['group-hover']: sel=f'.dark .group:hover {sel}'
    else: sel=f'.dark {sel}'
    if kind=='divide': sel=f'{sel} > :not(:last-child)'
    rules.setdefault((prop,val),[]).append(sel)
out=['/* ── Modo oscuro: remapeo de utilidades de color claras (generado por scripts/gen-dark-theme) ── */']
for (prop,val),sels in sorted(rules.items()):
    out.append(',\n'.join(sels)+' { '+prop+': '+val+'; }')
print('\n'.join(out))
