import json, base64, os, sys, time, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
B='http://localhost:8787'
CHROME=os.environ.get('CHROME') or next((p for p in ['/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] if os.path.exists(p)),None)
SHOTS=os.path.join(os.path.dirname(os.path.abspath(__file__)),'screenshots'); os.makedirs(SHOTS,exist_ok=True)
failed=[]
def b64(o): return base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
def jwt(email, prov='google'): return b64({'alg':'none','typ':'JWT'})+'.'+b64({'role':'authenticated','email':email,'sub':'u1','exp':int(time.time())+86400,'app_metadata':{'provider':prov,'providers':[prov]}})+'.x'
def rpc(fn,args={},tok=None):
    r=urllib.request.Request(f'{B}/rest/v1/rpc/{fn}',json.dumps(args).encode(),{'content-type':'application/json',**({'authorization':'Bearer '+tok} if tok else {})})
    try: return 200, json.loads(urllib.request.urlopen(r).read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read())
def ok(n,c,x=''):
    print(('PASS ' if c else 'FAIL ')+n, '' if c else x)
    if not c: failed.append(n)
W=jwt('writer@gmail.com')
for n,t in [('no sign-in',None),('stranger',jwt('someone@gmail.com')),('right email but not via Google',jwt('writer@gmail.com','email'))]:
    c,x=rpc('list_articles',{},t); ok('blocked: '+n, c==403, (c,x))
ok('case-insensitive email', rpc('whoami',{},jwt('Writer@Gmail.com'))[1]=={'email':'writer@gmail.com','role':'editor'})
GDOC='''<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><h1 dir="ltr"><span style="font-size:20pt;font-weight:400;">The test piece</span></h1><p dir="ltr"><span style="font-weight:400;font-style:normal;">First para with </span><span style="font-weight:700;">bold</span><span style="font-weight:400;"> and </span><span style="font-weight:400;font-style:italic;">italic</span><span style="font-weight:400;"> and a </span><a href="https://www.google.com/url?q=https://example.org/a&sa=D"><span>link</span></a><span>. '''+'word '*60+'''</span></p><br><p><span style="font-weight:700">A bold line as heading</span></p><p><span>'''+'second '*90+'''</span></p><p><img src="x"></p><h2><span>Part three</span></h2><ul><li><p><span>one item here</span></p></li><li><p><span>two item here</span></p></li></ul><p><span onclick="x"><script>alert(1)</script>'''+'third '*120+'''<a href="javascript:alert(1)">bad</a></span></p><h2>Part four</h2><p>'''+'fourth '*200+'''</p><p>'''+'fifth '*150+'''</p></b>'''
with sync_playwright() as p:
    br=p.chromium.launch(executable_path=CHROME)
    errs=[]
    def watch(pg): pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m: errs.append(m.text) if m.type=='error' else None); return pg
    cx=br.new_context(viewport={'width':1200,'height':850})
    cx.add_init_script("if(!localStorage.__s){localStorage.__s=1;localStorage.setItem('sb-localhost-auth-token',JSON.stringify(%s))}"%json.dumps({'access_token':W,'refresh_token':'r','token_type':'bearer','expires_in':86400,'expires_at':int(time.time())+86400,'user':{'id':'u1','email':'writer@gmail.com'}}))
    pg=watch(cx.new_page()); pg.goto(B+'/'); pg.get_by_text('No articles yet').wait_for()
    pg.get_by_role('button',name='New article').click()
    pg.wait_for_selector('.edit')
    pg.evaluate("""h=>{const e=document.querySelector('.edit');e.focus();const d=new DataTransfer();d.setData('text/html',h);d.setData('text/plain','x');e.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))}""",GDOC)
    pg.get_by_text('Saved').wait_for()
    st,arts=rpc('list_articles',{},W); aid=arts[0]['id']; art=rpc('get_article',{'p_article':aid},W)[1]; v=art['versions'][0]
    ok('title taken from first heading', v['title']=='The test piece', v['title'])
    ok('block types', [b['type'] for b in v['blocks']]==['p','h','p','h','li','li','p','h','p','p'], [b['type'] for b in v['blocks']])
    r0=v['blocks'][0]['runs']; ok('inline formatting', any(r.get('b') and r['t']=='bold' for r in r0) and any(r.get('i') and r['t']=='italic' for r in r0) and any(r.get('a')=='https://example.org/a' for r in r0), r0[:7])
    ok('script and javascript: links dropped','alert' not in json.dumps(v['blocks']) and 'javascript' not in json.dumps(v['blocks']))
    ids=[b['id'] for b in v['blocks']]
    # edit: type at end of first paragraph, split it, save, ids kept
    pg.locator('.edit p').first.click(); pg.keyboard.press('Control+Home'); pg.keyboard.type('Zed '); pg.keyboard.press('End'); pg.keyboard.press('Enter'); pg.keyboard.type('new line')
    time.sleep(1.6)
    v=rpc('get_article',{'p_article':aid},W)[1]['versions'][0]; n=[b['id'] for b in v['blocks']]
    ok('ids survive editing, split gets a new one', len(n)==len(set(n)) and all(i in n for i in ids), (ids,n))
    pg.reload(); pg.wait_for_selector('.edit p'); ok('reload keeps the text', 'Zed First' in pg.inner_text('.edit'))
    pg.get_by_role('button',name='Preview').click(); pg.wait_for_selector('.frame .stopbar'); 
    pg.locator('.frame').get_by_role('button',name='I’mma bounce').click(); pg.screenshot(path=os.path.join(SHOTS,'live_preview.png'))
    pg.get_by_role('button',name='Readers').click(); pg.fill('#password','neem-river-42'); pg.locator('#names').click(); pg.fill('#names','Meera, Joseph'); pg.get_by_role('button',name='Add',exact=True).click(); pg.get_by_text('Not opened').first.wait_for()
    rs=rpc('get_results',{'p_version':v['id']},W)[1]; tok=rs[0]['token'] if rs[0]['name']=='Meera' else rs[1]['token']; tok2=[r['token'] for r in rs if r['token']!=tok][0]
    ok('locked text', rpc('save_version',{'p_version':v['id'],'p_title':'x','p_standfirst':'','p_blocks':[]},W)[1]['message']=='version_locked')
    ok('password saved', rpc('get_article',{'p_article':aid},W)[1]['password']=='neem-river-42')
    # reader on a phone
    ph=br.new_context(**p.devices['iPhone 13']); m=watch(ph.new_page()); m.goto(B+'/?r='+tok); m.fill('#pw','wrong'); m.get_by_role('button',name='Start reading').click(); m.get_by_text("doesn't match").wait_for()
    ok('no title before the password','test piece' not in m.content())
    m.screenshot(path=os.path.join(SHOTS,'gate_phone.png')); m.fill('#pw',' Neem-River-42 '); m.get_by_role('button',name='Start reading').click(); m.wait_for_selector('.stopbar'); 
    time.sleep(3); m.mouse.wheel(0,500); time.sleep(3); m.screenshot(path=os.path.join(SHOTS,'read_phone.png'))
    m.reload(); m.wait_for_selector('.stopbar'); ok('reload resumes without password', True)
    m.get_by_role('button',name='I’mma bounce').click(); time.sleep(.6); m.screenshot(path=os.path.join(SHOTS,'sheet_phone.png')); marked=m.inner_text('.marked')
    m.fill('#why','Lost me here'); m.get_by_role('button',name='Bounce',exact=True).click(); m.get_by_text('And you’re off').wait_for()
    r=[x for x in rpc('get_results',{'p_version':v['id']},W)[1] if x['name']=='Meera'][0]
    ok('stop recorded with comment', r['stops'][-1]['kind']=='stopped' and r['stops'][-1]['comment']=='Lost me here', r['stops'])
    bl={b['id']:''.join(q['t'] for q in b['runs']) for b in v['blocks']}; ok('stop is on the marked paragraph', bl[r['stops'][-1]['block']]==marked.strip(), (marked[:40]))
    tot=sum(r['times'].values()); ok('time roughly right (6 to 10 s)', 5000<tot<10500, tot); print('  ms total',tot,'visits',r['visits'],r['devices'])
    m.get_by_role('button',name='Bounce back in').click(); m.wait_for_selector('.stopbar'); m.evaluate("window.scrollTo(0,document.body.scrollHeight)"); m.wait_for_selector('.theend'); time.sleep(.5)
    ok('stop button hides at the end', 'away' in m.get_attribute('.stopbar','class')); m.screenshot(path=os.path.join(SHOTS,'end_phone.png'))
    m.fill('#endnote','Good ending'); m.get_by_role('button',name='Done').click(); m.get_by_text('Nothing but net').wait_for()
    r=[x for x in rpc('get_results',{'p_version':v['id']},W)[1] if x['name']=='Meera'][0]; ok('resume then finish keeps both', [(s['kind'],s['resumed']) for s in r['stops']]==[('stopped',True),('finished',False)], r['stops'])
    # lockout, revoke
    codes=[rpc('open_article',{'p_token':tok2,'p_password':'no','p_device':'phone'})[1]['error'] for _ in range(11)]; ok('locks after ten tries', codes[:9]==['wrong_password']*9 and codes[9]=='locked' and rpc('open_article',{'p_token':tok2,'p_password':'neem-river-42','p_device':'phone'})[1]=={'error':'locked'}, codes)
    rpc('set_reader_active',{'p_reader':r['id'],'p_active':False},W); ok('link off stops the open tab', 'error' in rpc('open_article',{'p_token':tok,'p_password':'neem-river-42','p_device':'phone'})[1]); m.reload(); m.get_by_text('tell us where you bounced').wait_for(); ok('and the saved visit', True)
    ok('unknown link', rpc('open_article',{'p_token':'zzz','p_password':'x','p_device':'phone'})[1]=={'error':'link_closed'})
    pg.get_by_role('button',name='Results').click(); pg.wait_for_selector('.grid')
    ok('no report until shared', rpc('get_report_link',{'p_version':v['id']},W)[1] is None)
    pg.get_by_role('button',name='Share report').click(); pg.get_by_role('button',name='Copy link').wait_for(); sh=rpc('get_report_link',{'p_version':v['id']},W)[1]
    ok('strangers cannot make a report link', rpc('set_report_link',{'p_version':v['id'],'p_on':True,'p_names':True})[0]==403)
    ok('report needs the password', rpc('open_report',{'p_token':sh['token'],'p_password':'no'})[1]=={'error':'wrong_password'})
    rep=json.dumps(rpc('open_report',{'p_token':sh['token'],'p_password':'neem-river-42'})[1]); ok('report hides names and reader links', 'Reader 1' in rep and 'Meera' not in rep and 'Joseph' not in rep and tok not in rep and tok2 not in rep and '"token"' not in rep)
    q=watch(br.new_context(**p.devices['iPhone 13']).new_page()); q.goto(B+'/?s='+sh['token']); q.fill('#pw','neem-river-42'); q.get_by_role('button',name='Open the report').click(); q.wait_for_selector('.grid'); ok('report opens on a phone, read-only', q.locator('.tabs, .share').count()==0 and 'Good ending' in q.inner_text('.said')); q.screenshot(path=os.path.join(SHOTS,'report_phone.png'))
    pg.get_by_label('Show readers’ names').check(); time.sleep(.4); ok('names can be shown', 'Meera' in json.dumps(rpc('open_report',{'p_token':sh['token'],'p_password':'neem-river-42'})[1]))
    pg.get_by_role('button',name='Turn off').click(); pg.get_by_role('button',name='Share report').wait_for(); ok('turned-off report is closed', rpc('open_report',{'p_token':sh['token'],'p_password':'neem-river-42'})[1]=={'error':'link_closed'})
    print('  headline:',pg.inner_text('.results h1'))
    pg.get_by_role('button',name='Write').click(); pg.get_by_role('button',name='Edit as version 2').click(); pg.wait_for_selector('.edit'); ok('version 2 editable', pg.locator('.version option').count()==2)
    ok('ids carry into version 2', [b['id'] for b in rpc('get_article',{'p_article':aid},W)[1]['versions'][0]['blocks']]==n)
    pg.get_by_role('button',name='Delete article').click(); pg.get_by_role('button',name='Delete',exact=True).click(); pg.get_by_text('No articles yet').wait_for(); ok('delete', rpc('list_articles',{},W)[1]==[])
    s=watch(br.new_context().new_page()); s.goto(B+'/'); s.get_by_role('button',name='Continue with Google').wait_for(); s.screenshot(path=os.path.join(SHOTS,'signin.png')); ok('sign-in page',True)
    errs=[e for e in errs if '403' not in e]; ok('no browser errors', not errs, errs)
    br.close()
sys.exit(1 if failed else 0)
