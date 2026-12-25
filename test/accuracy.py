"""Sends simulated readers through real links and compares what they did with what the results say.
Time is simulated, so a 25-minute read takes seconds. Everything else is the real app, server and database."""
import json, os, random, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright
B='http://localhost:8787'; CHROME=os.environ.get('CHROME') or next((p for p in ['/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] if os.path.exists(p)),None)
failed=[]
def ok(n,c,x=''):
    print(('PASS ' if c else 'FAIL ')+n, x if (x!='' ) else '')
    if not c: failed.append(n)
def rpc(fn,args={},tok=None,raw=False):
    r=urllib.request.Request(f'{B}/api/rpc',json.dumps({'fn':fn,'args':args}).encode(),{'content-type':'application/json',**({'cookie':'__Host-bounce='+tok} if tok else {})})
    x=urllib.request.urlopen(r); d=json.loads(x.read()); return (d,x.headers.get('set-cookie')) if raw else d
random.seed(int(os.environ.get('SEED',7)))
W='the river moved past a quiet town where nobody had thought to ask what happens when water keeps rising and people stay'.split()
def para(n): return ' '.join(random.choice(W) for _ in range(n)).capitalize()+'.'
blocks=[]; k=0
for s in range(7):
    if s: blocks.append({'id':f'h{s}','type':'h2','runs':[{'t':f'Section {s+1}'}]})
    for _ in range(random.randint(9,12)): blocks.append({'id':f'p{k}','type':'p','runs':[{'t':para(random.randint(35,125))}]}); k+=1
TEXT=[b for b in blocks if b['type']=='p']; WORDS=[len(b['runs'][0]['t'].split()) for b in TEXT]; N=len(TEXT)
print(f'article: {N} paragraphs, {sum(WORDS)} words')
d,c=rpc('finish_setup',{'code':os.environ['SETUP'],'password':'a long test phrase'},raw=True); T=c.split(';')[0].split('=',1)[1]
aid=rpc('create_article',{'title':'Accuracy','standfirst':'','blocks':blocks,'password':'neem-river-42'},T); vid=rpc('get_article',{'article':aid},T)['versions'][0]['id']
PHONE=dict(viewport={'width':390,'height':760},device_scale_factor=2,is_mobile=True,has_touch=True); DESK=dict(viewport={'width':1280,'height':800})

class Reader:
    def __init__(s,br,name,screen,eye=.34):
        s.eye=eye
        rpc('add_readers',{'version':vid,'names':[name]},T); s.name=name; s.br=br; s.screen=screen; s.true=[0.0]*N; s.at=0
        s.tok=[r for r in rpc('get_results',{'version':vid},T) if r['name']==name][0]['token']; s.open()
    def open(s):
        s.cx=s.br.new_context(**s.screen); s.g=s.cx.new_page(); s.g.clock.install(); s.g.goto(f'{B}/?r={s.tok}'); s.g.fill('#pw','neem-river-42'); s.g.get_by_role('button',name='Start reading').click(); s.g.wait_for_selector('.stopbar')
    def look(s,i,part=0.0): # puts that spot of paragraph i a third of the way down, as people do
        s.g.evaluate("""([id,part,eye])=>{const r=document.querySelector(`[data-id=${id}]`).getBoundingClientRect();window.scrollBy(0,r.top+r.height*part-innerHeight*eye)}""",[f'p{i}',part,s.eye]); s.at=i
    def pass_(s,ms): s.g.clock.run_for(int(ms))
    def read(s,a,b,wpm=240):
        for i in range(a,b+1):
            ms=WORDS[i]/wpm*60000; steps=max(1,round(ms/4000))
            for q in range(steps): s.look(i,q/steps); s.pass_(ms/steps)
            s.true[i]+=ms
    def settle(s): s.pass_(9000 if False else 1); time.sleep(.15)
    def close(s): # what a phone does: hidden, then gone
        s.g.evaluate("()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))}"); time.sleep(.25); s.cx.close()
    def bounce(s,note=''):
        s.g.get_by_role('button',name='I’mma bounce').click(); s.pass_(400); s.g.wait_for_selector('.sheet:not([hidden])'); 
        if note: s.g.fill('#why',note)
        s.g.get_by_role('button',name='Bounce',exact=True).click(); time.sleep(.2); s.pass_(1500); s.g.get_by_text('And you’re off').wait_for(); s.cx.close()

with sync_playwright() as p:
    br=p.chromium.launch(executable_path=CHROME); R={}
    def new(n,scr,eye=.34): R[n]=Reader(br,n,scr,eye); return R[n]
    t0=time.time()
    r=new('phone finishes',PHONE); r.read(0,N-1); r.g.evaluate('window.scrollTo(0,document.body.scrollHeight)'); r.g.get_by_role('button',name='Done').click(); r.g.get_by_text('Nothing but net').wait_for(); r.cx.close()
    r=new('phone bounces at 30',PHONE); r.read(0,30); r.bounce('Lost me')
    r=new('desktop bounces at 41',DESK); r.read(0,41); r.bounce()
    ends=[('phone',PHONE,e) for e in (5,14,23,37,52)]+[('desktop',DESK,e) for e in (5,14,23,37,52)]
    for n,scr,e in ends: r=new(f'{n} vanishes at {e}',scr); r.read(0,e); r.close()
    r=new('fast reader, 400 wpm',PHONE); r.read(0,25,400); r.close()
    r=new('skims 11 to 20',PHONE); r.read(0,10); r.read(11,20,1100); r.read(21,30); r.close()
    r=new('skims then leaves at 24',PHONE); r.read(0,12); r.read(13,24,900); r.close()
    r=new('jumps ahead to 45 and leaves',DESK); r.read(0,6); r.read(45,46); r.close()
    r=new('flicks to the end',PHONE); r.read(0,2)
    for i in range(3,N,2): r.look(i); r.pass_(250)
    r.close()
    r=new('puts phone down 30 min',PHONE); r.read(0,8); r.pass_(1800000); r.read(9,12); r.close()
    r=new('switches app 10 min',PHONE); r.read(0,8)
    r.g.evaluate("()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))}"); r.pass_(600000)
    r.g.evaluate("()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'))}"); r.read(9,12); r.close()
    r=new('no signal for a while',PHONE); r.read(0,5); r.cx.set_offline(True); r.read(6,12); r.cx.set_offline(False); r.read(13,15); r.close()
    r=new('server trouble',PHONE); r.read(0,5); r.g.route('**/api/rpc',lambda x: x.fulfill(status=500,body='{}')); r.read(6,12); r.g.unroute('**/api/rpc'); r.read(13,15); r.close()
    r=new('phone kills the tab',PHONE); r.read(0,12); time.sleep(.2); r.g.route('**/api/rpc',lambda x:x.abort()); r.cx.close()
    r=new('comes back tomorrow on a laptop',PHONE); r.read(0,12); r.close(); r.screen=DESK; r.open(); r.read(13,24); r.close()
    r=new('reloads twice',PHONE); r.read(0,6); time.sleep(.2); r.g.evaluate("window.dispatchEvent(new Event('pagehide'))"); time.sleep(.2); r.g.reload(); r.g.wait_for_selector('.stopbar'); r.read(7,12); r.g.evaluate("window.dispatchEvent(new Event('pagehide'))"); time.sleep(.2); r.g.reload(); r.g.wait_for_selector('.stopbar'); r.read(13,16); r.close()
    print(f'simulated in {time.time()-t0:.0f}s')
    # Preview: the same page readers get, with nothing recorded
    MIX=[{'id':'a1','type':'p','runs':[{'t':para(60)},{'t':' bold','b':1},{'t':' italic','i':1},{'t':' link','a':'https://example.org'}]},{'id':'a2','type':'h1','runs':[{'t':'A main heading'}]},{'id':'a3','type':'p','runs':[{'t':para(80)}]},{'id':'a4','type':'q','runs':[{'t':para(25)}]},{'id':'a5','type':'h2','runs':[{'t':'A section'}]},{'id':'a6','type':'li','runs':[{'t':'one thing'}]},{'id':'a7','type':'li','runs':[{'t':'another thing'}]},{'id':'a8','type':'hr','runs':[]},{'id':'a9','type':'h3','runs':[{'t':'A smaller one'}]},{'id':'b1','type':'p','runs':[{'t':para(90)}]},{'id':'b2','type':'p','runs':[{'t':para(120)}]}]
    a2=rpc('create_article',{'title':'Preview check','standfirst':'A line under the title','blocks':MIX,'password':'neem-river-42'},T); v2=rpc('get_article',{'article':a2},T)['versions'][0]['id']
    rows=lambda: subprocess.check_output(os.environ['PSQL'].split()+['-c','select (select count(*) from app.sessions),(select count(*) from app.block_time),(select count(*) from app.stops),(select count(*) from app.readers)'],text=True).strip()
    SHAPE="""root=>[...root.querySelectorAll('article h1,article h2,article h3,article h4,article p,article li,article blockquote,article hr,article a,article strong,article em')].map(e=>{const c=getComputedStyle(e),r=e.getBoundingClientRect();return [e.tagName,e.textContent,c.fontFamily,c.fontSize,c.lineHeight,c.fontWeight,c.fontStyle,c.color,Math.round(r.width),Math.round(r.height)].join('|')})"""
    before=rows(); w=br.new_context(viewport={'width':390,'height':760},device_scale_factor=2,is_mobile=True,has_touch=True).new_page(); w.goto(B+'/login'); w.fill('#user','writer') if w.locator('#user').count() else w.locator('input').first.fill('writer'); w.locator('input[type=password]').fill('a long test phrase'); w.keyboard.press('Enter'); w.get_by_text('Preview check').wait_for()
    w.goto(f'{B}/#/{a2}/preview'); w.wait_for_selector('.frame .stopbar'); prev=w.eval_on_selector('.frame',SHAPE); w.evaluate("document.querySelector('.scroller').scrollTo(0,300)"); w.wait_for_timeout(9500)
    w.screenshot(path='/tmp/preview.png'); w.locator('.frame').get_by_role('button',name='I’mma bounce').click(); w.wait_for_timeout(500); w.locator('.frame').get_by_role('button',name='Bounce',exact=True).click(); w.wait_for_timeout(1500)
    ok('reading and bouncing in Preview records nothing', rows()==before, (before,rows()))
    rpc('add_readers',{'version':v2,'names':['a reader']},T); tk=rpc('get_results',{'version':v2},T)[0]['token']; g=br.new_context(viewport={'width':390,'height':760},device_scale_factor=2,is_mobile=True,has_touch=True).new_page(); g.goto(f'{B}/?r={tk}'); g.fill('#pw','neem-river-42'); g.get_by_role('button',name='Start reading').click(); g.wait_for_selector('.stopbar'); real=g.eval_on_selector('body',SHAPE); g.screenshot(path='/tmp/real.png')
    ok('Preview on a phone matches what readers get, element by element', prev==real and len(real)>=12, [x for x in zip(prev,real) if x[0]!=x[1]][:4] or f'{len(real)} elements')
    big=br.new_context(viewport={'width':1280,'height':900}).new_page(); big.goto(B+'/login'); big.locator('input').first.fill('writer'); big.locator('input[type=password]').fill('a long test phrase'); big.keyboard.press('Enter'); big.get_by_text('Preview check').wait_for(); big.goto(f'{B}/#/{a2}/preview'); big.wait_for_selector('.frame.phone .stopbar'); onbig=big.eval_on_selector('.frame',SHAPE)
    ok('Preview set to Phone on a laptop matches a real phone', onbig==real, [x for x in zip(onbig,real) if x[0]!=x[1]][:3] or '')
    big.get_by_role('button',name='Desktop').click(); big.wait_for_selector('.frame.desktop .stopbar'); onbig=big.eval_on_selector('.frame',SHAPE); big.goto(f'{B}/?r={tk}'); big.fill('#pw','neem-river-42'); big.get_by_role('button',name='Start reading').click(); big.wait_for_selector('.stopbar'); real=big.eval_on_selector('body',SHAPE)
    ok('Preview set to Desktop matches a real desktop', onbig==real, [x for x in zip(onbig,real) if x[0]!=x[1]][:3] or '')
    if os.environ.get('SWEEP'):
        for scr,nm in ((PHONE,'ph'),(DESK,'dk')):
            for eye in (.18,.34,.55):
                for wpm in (170,240,380):
                    e=random.randint(4,30); r=new(f'sw {nm} {eye} {wpm} {e}',scr,eye); r.read(0,e,wpm); r.close()
    raw={x['name']:x for x in rpc('get_results',{'version':vid},T)}
    pg=br.new_page(); pg.goto(B+'/?demo')
    A={x['name']:x for x in pg.evaluate("""async([v,r])=>{const m=await import('./results.js');const d=m.analyse(v,r,Date.now()+7200000);return d.people.map(p=>({name:p.name,state:p.state,end:p.end,levels:p.levels}))}""",[{'blocks':blocks},list(raw.values())])}
    head=pg.evaluate("""async([v,r])=>{const m=await import('./results.js');return m.headline(m.analyse(v,r,Date.now()+7200000))}""",[{'blocks':blocks},list(raw.values())])
    got=lambda n:sum(raw[n]['times'].values())/1000; tru=lambda n:sum(R[n].true)/1000; off=lambda n:(got(n)-tru(n))/tru(n)*100
    print(f'{"reader":34}{"really read":>12}{"recorded":>10}{"off":>8}  result')
    for n in R: print(f'{n:34}{tru(n):>11.0f}s{got(n):>9.0f}s{off(n):>7.1f}%  {A[n]["state"]}, ends at paragraph {A[n]["end"]}')
    ok('finisher counts as finished, all read', A['phone finishes']['state']=='finished' and all(l==2 for l in A['phone finishes']['levels']))
    ok('bounces land on the exact paragraph', A['phone bounces at 30']['end']==30 and A['desktop bounces at 41']['end']==41 and raw['phone bounces at 30']['stops'][-1]['comment']=='Lost me', (A['phone bounces at 30']['end'],A['desktop bounces at 41']['end']))
    for kind in ('phone','desktop'):
        e=[(A[f'{n} vanishes at {x}']['end']-x) for n,_,x in ends if n==kind]; ok(f'{kind}: silent leavers placed within {"one paragraph" if kind=="phone" else "two paragraphs"}', max(map(abs,e))<=(1 if kind=='phone' else 2), f'paragraphs off: {e}')
    ok('someone who skims, then leaves, is placed where they left', abs(A['skims then leaves at 24']['end']-24)<=1, A['skims then leaves at 24']['end']); ok('jumping ahead is placed where they left', abs(A['jumps ahead to 45 and leaves']['end']-46)<=2, A['jumps ahead to 45 and leaves']['end'])
    mid=['puts phone down 30 min','switches app 10 min','no signal for a while','server trouble','phone kills the tab','comes back tomorrow on a laptop','reloads twice','fast reader, 400 wpm','skims 11 to 20']; e=[A[n]['end']-max(i for i,x in enumerate(R[n].true) if x) for n in mid]; ok('interruptions do not move where they left', max(map(abs,e))<=1, e)
    normal=[n for n in R if n not in ('flicks to the end','puts phone down 30 min','phone kills the tab')]
    ok('total time within 5%', all(abs(off(n))<=5 for n in normal), f'worst {max(abs(off(n)) for n in normal):.1f}%')
    ok('fast reader still counts as reading (bar the opening paragraph, which shares its screen)', all(l==2 for l in A['fast reader, 400 wpm']['levels'][1:25]))
    s=A['skims 11 to 20']['levels']; ok('skimmed stretch shows as skimmed', sum(l==1 for l in s[12:20])>=7 and all(l==2 for l in s[:10]) and all(l==2 for l in s[22:30]), ''.join(map(str,s[:32])))
    f=A['flicks to the end']; ok('flicking to the end is not reading', f['state']!='finished' and sum(l==2 for l in f['levels'][6:])==0, f"{f['state']}, read {sum(l==2 for l in f['levels'])}")
    ok('phone left on the table stops counting', got('puts phone down 30 min')-tru('puts phone down 30 min')<150, f"{got('puts phone down 30 min')-tru('puts phone down 30 min'):.0f}s extra out of 1800s")
    ok('time in another app is not counted', abs(got('switches app 10 min')-tru('switches app 10 min'))<5)
    ok('nothing lost to a dead signal', abs(off('no signal for a while'))<3); ok('nothing lost to server errors', abs(off('server trouble'))<3)
    ok('a killed tab loses 9 seconds at most', 0<=tru('phone kills the tab')-got('phone kills the tab')<=9, f"{tru('phone kills the tab')-got('phone kills the tab'):.1f}s lost")
    ok('two devices add up, once', abs(off('comes back tomorrow on a laptop'))<5 and raw['comes back tomorrow on a laptop']['visits']==2); ok('reloads do not double count', abs(off('reloads twice'))<5 and raw['reloads twice']['visits']==1)
    if os.environ.get('SWEEP'):
        e=[A[n]['end']-max(i for i,x in enumerate(R[n].true) if x) for n in R if n.startswith('sw ')]; ok('18 more leavers: slow to fast, page held high or low, phone and desktop', max(map(abs,e))<=2, e)
    print('headline:',head); br.close()
sys.exit(1 if failed else 0)
