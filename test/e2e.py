import json, os, subprocess, sys, time, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
B='http://localhost:8787'
CHROME=os.environ.get('CHROME') or next((p for p in ['/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] if os.path.exists(p)),None)
SHOTS=os.path.join(os.path.dirname(os.path.abspath(__file__)),'screenshots'); os.makedirs(SHOTS,exist_ok=True)
failed=[]
def rpc(fn,args={},tok=None,raw=False):
    r=urllib.request.Request(f'{B}/api/rpc',json.dumps({'fn':fn,'args':{k[2:]:v for k,v in args.items()}}).encode(),{'content-type':'application/json',**({'cookie':'__Host-bounce='+tok} if tok else {})})
    try:
        x=urllib.request.urlopen(r); d=json.loads(x.read()); return (200,d,x.headers.get('set-cookie')) if raw else (200,d)
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read())
def sql(q): return subprocess.run(os.environ['PSQL'].split()+['-c',q],capture_output=True,text=True,check=True).stdout.strip()
def ok(n,c,x=''):
    print(('PASS ' if c else 'FAIL ')+n, '' if c else x)
    if not c: failed.append(n)
SETUP=os.environ['SETUP']; PW='a long test phrase'
for n,tk in [('no sign-in',None),('made-up cookie','abc'),('the stored hash used as a cookie','e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')]:
    c,x=rpc('list_articles',{},tk); ok('blocked: '+n, c==401, (c,x))
ok('cookie cannot be passed as an argument', rpc('list_articles',{'p_auth':'x'})[0]==401)
ok('internal functions are not reachable', all(rpc(f,{'p_username':'x','p_version':None})[0]==404 for f in ['invite','results','hash','article_payload','constructor','__proto__']))
r=urllib.request.Request(B+'/api/rpc',b'{"fn":"whoami"}',{'content-type':'application/json','sec-fetch-site':'cross-site'})
try: urllib.request.urlopen(r); ok('other sites blocked',False)
except urllib.error.HTTPError as e: ok('other sites blocked', e.code==403)
ok('no sign-in before setup', rpc('sign_in',{'p_username':'writer','p_password':''})[1]=={'error':'wrong_login'})
ok('short password refused', rpc('finish_setup',{'p_code':SETUP,'p_password':'short'})[1]=={'error':'password_length'})
GDOC='''<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><h1 dir="ltr"><span style="font-size:20pt;font-weight:400;">The test piece</span></h1><p dir="ltr"><span style="font-weight:400;font-style:normal;">First para with </span><span style="font-weight:700;">bold</span><span style="font-weight:400;"> and </span><span style="font-weight:400;font-style:italic;">italic</span><span style="font-weight:400;"> and a </span><a href="https://www.google.com/url?q=https://example.org/a&sa=D"><span>link</span></a><span>. '''+'word '*60+'''</span></p><br><p><span style="font-weight:700">A bold line as heading</span></p><p><span>'''+'second '*90+'''</span></p><p><img src="x"></p><h2><span>Part three</span></h2><ul><li><p><span>one item here</span></p></li><li><p><span>two item here</span></p></li></ul><p><span onclick="x"><script>alert(1)</script>'''+'third '*120+'''<a href="javascript:alert(1)">bad</a></span></p><h2>Part four</h2><p>'''+'fourth '*200+'''</p><p>'''+'fifth '*150+'''</p></b>'''
with sync_playwright() as p:
    br=p.chromium.launch(executable_path=CHROME)
    errs=[]
    def watch(pg): pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m: errs.append(m.text) if m.type=='error' else None); return pg
    cx=br.new_context(viewport={'width':1200,'height':850})
    pg=watch(cx.new_page()); pg.goto(B+'/?setup='+SETUP); pg.get_by_text('Hello, writer').wait_for(); pg.screenshot(path=os.path.join(SHOTS,'setup.png')); pg.fill('#pass',PW); pg.get_by_role('button',name='Save and sign in').click(); pg.get_by_text('No articles yet').wait_for()
    ok('setup link signs in and leaves the address bar', 'setup' not in pg.url); ck=[c for c in cx.cookies() if c['name']=='__Host-bounce'][0]; ok('cookie is locked down', ck['httpOnly'] and ck['secure'] and ck['sameSite']=='Strict')
    ok('setup link works once', rpc('setup_info',{'p_code':SETUP})[1]=={'error':'setup_closed'} and rpc('finish_setup',{'p_code':SETUP,'p_password':PW})[1]=={'error':'setup_closed'})
    ok('nothing readable stored', PW not in sql('select * from app.editors') and ck['value'] not in sql('select * from app.logins'))
    c,d,sc=rpc('sign_in',{'p_username':' Writer ','p_password':PW},raw=True); W=sc.split(';')[0].split('=',1)[1]; ok('sign in with username and password', d=={'username':'writer'} and rpc('whoami',{},W)[1]=={'username':'writer'})
    pg.get_by_role('button',name='New article').click()
    pg.wait_for_selector('.edit')
    pg.evaluate("""h=>{const e=document.querySelector('.edit');e.focus();const d=new DataTransfer();d.setData('text/html',h);d.setData('text/plain','x');e.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))}""",GDOC)
    pg.get_by_text('Saved').wait_for()
    st,arts=rpc('list_articles',{},W); aid=arts[0]['id']; art=rpc('get_article',{'p_article':aid},W)[1]; v=art['versions'][0]
    ok('title taken from first heading', v['title']=='The test piece', v['title'])
    ok('block types', [b['type'] for b in v['blocks']]==['p','h2','p','h2','li','li','p','h2','p','p'], [b['type'] for b in v['blocks']])
    r0=v['blocks'][0]['runs']; ok('inline formatting', any(r.get('b') and r['t']=='bold' for r in r0) and any(r.get('i') and r['t']=='italic' for r in r0) and any(r.get('a')=='https://example.org/a' for r in r0), r0[:7])
    ok('script and javascript: links dropped','alert' not in json.dumps(v['blocks']) and 'javascript' not in json.dumps(v['blocks']))
    ids=[b['id'] for b in v['blocks']]
    ok('no notice about long headings on a clean draft', pg.get_by_text('set as heading').count()==0)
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
    ok('strangers cannot make a report link', rpc('set_report_link',{'p_version':v['id'],'p_on':True,'p_names':True})[0]==401)
    ok('report needs the password', rpc('open_report',{'p_token':sh['token'],'p_password':'no'})[1]=={'error':'wrong_password'})
    rep=json.dumps(rpc('open_report',{'p_token':sh['token'],'p_password':'neem-river-42'})[1]); ok('report hides names and reader links', 'Reader 1' in rep and 'Meera' not in rep and 'Joseph' not in rep and tok not in rep and tok2 not in rep and '"token"' not in rep)
    q=watch(br.new_context(**p.devices['iPhone 13']).new_page()); q.goto(B+'/?s='+sh['token']); q.fill('#pw','neem-river-42'); q.get_by_role('button',name='Open the report').click(); q.wait_for_selector('.grid'); ok('report opens on a phone, read-only', q.locator('.tabs, .share').count()==0 and 'Good ending' in q.inner_text('.said')); q.screenshot(path=os.path.join(SHOTS,'report_phone.png'))
    pg.get_by_label('Show readers’ names').check(); time.sleep(.4); ok('names can be shown', 'Meera' in json.dumps(rpc('open_report',{'p_token':sh['token'],'p_password':'neem-river-42'})[1]))
    pg.get_by_role('button',name='Turn off').click(); pg.get_by_role('button',name='Share report').wait_for(); ok('turned-off report is closed', rpc('open_report',{'p_token':sh['token'],'p_password':'neem-river-42'})[1]=={'error':'link_closed'})
    print('  headline:',pg.inner_text('.results h1'))
    pg.get_by_role('button',name='Write').click(); pg.get_by_role('button',name='Edit as version 2').click(); pg.wait_for_selector('.edit'); ok('version 2 editable', pg.locator('.version option').count()==2)
    ok('ids carry into version 2', [b['id'] for b in rpc('get_article',{'p_article':aid},W)[1]['versions'][0]['blocks']]==n)
    # the editor itself
    pg.wait_for_selector('.edit'); pg.locator('.edit > p').last.click(); pg.keyboard.press('Control+End'); pg.keyboard.press('Enter'); pg.keyboard.type('## Typed heading'); pg.keyboard.press('Enter'); pg.keyboard.type('Some words to mark up'); pg.keyboard.press('Shift+Home')
    pg.get_by_role('button',name='Bold',exact=True).click(); pg.get_by_role('button',name='Link',exact=True).click(); pg.fill('#link-url','example.com/page'); pg.get_by_role('button',name='Apply').click(); time.sleep(.15); pg.keyboard.press('Enter')
    pg.get_by_role('button',name='Numbered list').click(); pg.keyboard.type('one'); pg.keyboard.press('Enter'); pg.keyboard.press('Tab'); pg.keyboard.type('inner'); pg.keyboard.press('Enter'); pg.keyboard.press('Shift+Tab'); pg.keyboard.type('two'); pg.keyboard.press('Enter'); pg.keyboard.press('Enter')
    pg.get_by_role('button',name='Quote',exact=True).click(); pg.keyboard.type('said someone'); pg.keyboard.press('Enter'); pg.keyboard.press('Enter'); pg.get_by_role('button',name='Heading 1').click(); pg.keyboard.type('Big one'); pg.keyboard.press('Enter'); pg.keyboard.type('line a'); pg.keyboard.press('Shift+Enter'); pg.keyboard.type('line b'); time.sleep(1.7)
    vv=rpc('get_article',{'p_article':aid},W)[1]['versions'][0]['blocks']; tail=[(b['type'],b.get('ol',0),b.get('d',0),''.join(r['t'] for r in b['runs'])) for b in vv[-8:]]
    ok('typing and toolbar', tail==[('h2',0,0,'Typed heading'),('p',0,0,'Some words to mark up'),('li',1,0,'one'),('li',1,1,'inner'),('li',1,0,'two'),('q',0,0,'said someone'),('h1',0,0,'Big one'),('p',0,0,'line a\nline b')], tail)
    ok('bold and link', vv[-7]['runs']==[{'t':'Some words to mark up','b':1,'a':'https://example.com/page'}], vv[-7]); ok('every id is its own', len({b['id'] for b in vv})==len(vv))
    n0=len(vv); pg.keyboard.press('Control+z'); pg.keyboard.press('Control+z'); time.sleep(.2); ok('undo works', 'line b' not in pg.inner_text('.edit')); pg.keyboard.press('Control+Shift+z'); pg.keyboard.press('Control+Shift+z')
    # a draft saved by the first version, with whole paragraphs stuck as headings
    L='This is a whole paragraph that Google Docs was calling a heading, which nobody had noticed, and it goes on for quite a while. '*3
    old=[{'id':'o1','type':'h','runs':[{'t':'Real heading'}]},{'id':'o2','type':'p','runs':[{'t':L}]},{'id':'o3','type':'h','runs':[{'t':L}]},{'id':'o4','type':'h','runs':[{'t':L}]},{'id':'o5','type':'q','runs':[{'t':'Quoted'}]}]
    oid=rpc('create_article',{'p_title':'Old draft','p_standfirst':'','p_blocks':old,'p_password':'neem-river-42'},W)[1]
    pg.goto(B+'/#/'+oid+'/write'); pg.reload(); pg.get_by_text('2 long paragraphs are set as headings').wait_for(); time.sleep(1.2)
    ok('opening an old draft changes nothing by itself', rpc('get_article',{'p_article':oid},W)[1]['versions'][0]['blocks']==old); pg.screenshot(path=os.path.join(SHOTS,'strays.png'))
    pg.get_by_role('button',name='Make body text').click(); time.sleep(1.7); nb=rpc('get_article',{'p_article':oid},W)[1]['versions'][0]['blocks']
    ok('one tap fixes them', [(b['id'],b['type']) for b in nb]==[('o1','h2'),('o2','p'),('o3','p'),('o4','p'),('o5','q')], [(b['id'],b['type']) for b in nb]); ok('words untouched', [''.join(r['t'] for r in b['runs']).strip() for b in nb]==[b['runs'][0]['t'].strip() for b in old])
    # paste into a new article and leave straight away
    pg.get_by_role('button',name='Bounce',exact=True).click(); pg.get_by_role('button',name='New article').click(); pg.wait_for_selector('.edit')
    pg.evaluate("""h=>{const d=new DataTransfer();d.setData('text/html',h);d.setData('text/plain','x');document.querySelector('.edit').dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))}""",'<h1>Quick one</h1><h2>'+L+'</h2><p>'+L+'</p>')
    pg.get_by_role('button',name='Preview',exact=True).click(); pg.wait_for_selector('.frame article'); ok('leaving right after a paste keeps the text', 'whole paragraph' in pg.inner_text('.frame article') and pg.locator('.frame .prose h2').count()==0)
    for x in rpc('list_articles',{},W)[1]:
        if x['id']!=aid: rpc('delete_article',{'p_article':x['id']},W)
    pg.goto(B+'/#/'+aid+'/write'); pg.reload(); pg.wait_for_selector('.edit')
    pg.get_by_role('button',name='Delete article').click(); pg.get_by_role('button',name='Delete',exact=True).click(); pg.get_by_text('No articles yet').wait_for(); ok('delete', rpc('list_articles',{},W)[1]==[])
    pg.get_by_role('button',name='Sign out').click(); pg.get_by_label('Username').wait_for(); pg.screenshot(path=os.path.join(SHOTS,'signin.png')); ok('sign out ends that login', not [c for c in cx.cookies() if c['name']=='__Host-bounce'] and rpc('whoami',{},ck['value'])[1] is None and rpc('whoami',{},W)[1] is not None)
    pg.fill('#user','writer'); pg.fill('#pass','nope nope nope'); pg.get_by_role('button',name='Sign in').click(); pg.get_by_text("don't match").wait_for(); pg.fill('#pass',PW); pg.get_by_role('button',name='Sign in').click(); pg.get_by_text('No articles yet').wait_for(); ok('sign in on the page',True)
    x=[rpc('sign_in',{'p_username':'writer','p_password':'no'})[1]['error'] for _ in range(9)]; ok('sign-in locks after eight wrong tries', x[:8]==['wrong_login']*8 and x[8]=='locked' and rpc('sign_in',{'p_username':'writer','p_password':PW})[1]=={'error':'locked'}, x); ok('unknown user gets the same answer', rpc('sign_in',{'p_username':'ghost','p_password':'no'})[1]=={'error':'wrong_login'})
    new=sql("select app.invite('writer')"); c,d,sc=rpc('finish_setup',{'p_code':new,'p_password':PW+' two'},raw=True); ok('a new setup link resets the password and signs out other devices', d=={'username':'writer'} and rpc('whoami',{},W)[1] is None and rpc('sign_in',{'p_username':'writer','p_password':PW})[1]=={'error':'wrong_login'})
    sql("update app.logins set expires_at = now() - interval '1 minute'"); ok('sign-in runs out', rpc('list_articles',{},sc.split(';')[0].split('=',1)[1])[0]==401)
    errs=[e for e in errs if '401' not in e]; ok('no browser errors', not errs, errs)
    br.close()
sys.exit(1 if failed else 0)
