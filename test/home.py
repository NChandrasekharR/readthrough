"""The landing page, the waitlist, and the promise that writers and readers never notice either."""
import json, os, subprocess, sys, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
from playwright.sync_api import sync_playwright
B='http://localhost:8787'; CHROME=next((p for p in ['/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] if os.path.exists(p)),None); PW='a long test phrase'
failed=[]
def ok(n,c,x=''):
    print(('PASS ' if c else 'FAIL ')+n, x if not c else '')
    if not c: failed.append(n)
def sql(q): return subprocess.check_output(os.environ['PSQL'].split()+['-c',q],text=True).strip()
def rpc(fn,args={},ip='1.1.1.1',cookie=''):
    r=urllib.request.Request(B+'/api/rpc',json.dumps({'fn':fn,'args':args}).encode(),{'content-type':'application/json','x-real-ip':ip,**({'cookie':cookie} if cookie else {})})
    try:
        x=urllib.request.urlopen(r); return json.loads(x.read()), [c.split(';')[0] for c in x.headers.get_all('set-cookie') or []]
    except urllib.error.HTTPError as e: return {'status':e.code}, []
def page(path,cookie=''):
    x=urllib.request.urlopen(urllib.request.Request(B+path,headers={'cookie':cookie} if cookie else {})); return x.read().decode(errors='replace'), x.headers
is_app=lambda p,c='': 'src="/app.js"' in page(p,c)[0] or 'src="app.js"' in page(p,c)[0]
is_home=lambda p,c='': 'home.js' in page(p,c)[0]

code=sql("select app.invite('deepa')")
ok('strangers get the landing page', is_home('/') and is_home('/home'))
ok('reader, report, setup and demo links skip it', all(is_app(p) for p in ['/?r=abc','/?s=abc','/?setup=abc','/?demo=1','/login','/?utm=x&r=abc']))
ok('a reader link says nothing about the waitlist, even in a link preview', not any(w in page('/?r=abc')[0].lower() for w in ['waitlist','og:']))
ok('only the landing page can be listed by search engines', 'noindex' not in str(page('/')[1])+page('/')[0] and all('noindex' in str(page(p)[1]) for p in ['/?r=abc','/?s=abc','/?setup=abc','/login','/og.png','/results.js']) and 'noindex' in page('/login')[0])

with sync_playwright() as p:
    br=p.chromium.launch(executable_path=CHROME); errs=[]
    def tab(cx):
        g=cx.new_page(); g.on('pageerror',lambda e:errs.append(str(e))); g.on('console',lambda m: errs.append(m.text) if m.type=='error' else None); g.seen=[]; g.docs=[]
        g.on('request',lambda q:g.seen.append(json.loads(q.post_data)['fn']) if q.url.endswith('/api/rpc') else None)
        g.on('framenavigated',lambda f:g.docs.append(f.url)); return g
    # ---- a writer
    w=br.new_context(viewport={'width':1200,'height':850}); g=tab(w); g.goto(B+'/?setup='+code); g.fill('#pass',PW); g.get_by_role('button',name='Save and sign in').click(); g.get_by_text('No articles yet').wait_for(); ok('setup ends at the main address', g.url==B+'/')
    jar={c['name']:c for c in w.cookies()}; dev,ses=jar['__Host-bounce-device'],jar['__Host-bounce']; ok('device cookie is locked down and opens nothing', dev['httpOnly'] and dev['secure'] and rpc('list_articles',{},cookie='__Host-bounce-device='+dev['value'])[0]=={'status':401})
    g.goto(B+'/'); g.get_by_text('No articles yet').wait_for(); ok('signed in, the main address is her articles', 'home.js' not in g.content())
    g.get_by_role('button',name='New article').click(); g.wait_for_selector('.edit'); g.locator('.edit').click(); g.keyboard.type('Some words to read here.'); g.get_by_text('Saved').wait_for(); here=g.url
    g.goto(B+'/login'); g.get_by_text('Articles').wait_for(); ok('Log in while signed in goes to her articles, at the main address', g.url==B+'/')
    g.goto(here); g.reload(); g.wait_for_selector('.edit'); ok('a saved address still opens its article', g.url==here)
    g.get_by_role('button',name='Readers').click(); g.fill('#names','Meera'); g.get_by_role('button',name='Add',exact=True).click(); g.get_by_text('Not opened').wait_for()
    tok=sql('select token from app.readers limit 1'); pw=g.input_value('#password')
    g.get_by_role('button',name='Sign out').click(); g.get_by_label('Username').wait_for(); g.reload(); g.get_by_label('Username').wait_for(); ok('after signing out she still gets the sign-in screen, unchanged', 'home.js' not in g.content() and g.get_by_text('waitlist').count()==0 and g.get_by_text('Just looking? Try the demo').count()==1)
    # a login from before this change has no device cookie
    c1,cs=rpc('sign_in',{'username':'deepa','password':PW}); old=cs[0]
    ok('a sign-in from before this change goes straight to the app', is_app('/',old)); x,cs2=rpc('whoami',{},cookie=old); ok('and the device is remembered from then on', x=={'username':'deepa'} and len(cs2)==1 and cs2[0].startswith('__Host-bounce-device=deepa.'))
    ok('a sign-in link from another site skips the landing page too', is_app('/',cs2[0]))
    # if the server's shortcut ever failed, the landing page would hand a signed-in writer over by itself
    q=br.new_context(); u=tab(q); u.goto(B+'/login'); u.fill('#user','deepa'); u.fill('#pass',PW); u.get_by_role('button',name='Sign in').click(); u.get_by_role('heading',name='Articles').wait_for()
    u.route(B+'/',lambda r: r.fulfill(body=page('/')[0],content_type='text/html') if r.request.resource_type=='document' else r.continue_()); u.goto(B+'/'); u.get_by_role('heading',name='Articles').wait_for(); ok('without the shortcut she still ends up at her articles', u.url==B+'/'); q.close()
    # ---- a reader
    r=br.new_context(**p.devices['iPhone 13']); m=tab(r); m.goto(B+'/?r='+tok); m.fill('#pw',pw); m.get_by_role('button',name='Start reading').click(); m.wait_for_selector('.reading article'); ok('reader links work as before', 'Some words to read here' in m.inner_text('article'))
    # ---- a stranger
    s=br.new_context(**p.devices['iPhone 13']); v=tab(s); v.goto(B+'/'); v.wait_for_selector('.ball-in'); ok('header has Log in and Join the waitlist', v.locator('.top').get_by_role('link',name='Log in').get_attribute('href')=='/login' and v.locator('.top').get_by_role('link',name='Join the waitlist').count()==1)
    ok('nothing to bounce from yet, so no button', 'away' in v.get_attribute('.stopbar','class')); v.locator('.ball-in').tap()
    v.evaluate("document.querySelector('#lines').scrollIntoView({behavior:'instant'})"); v.wait_for_timeout(4000); ok('it measures the visitor', v.locator('.lines .me.l1, .lines .me.l2').count()>=1)
    v.get_by_role('button',name='I’mma bounce',exact=True).click(); v.wait_for_timeout(2500); ok('and shows them where they bounced', v.inner_text('#verdict').startswith('You bounced at “') and v.locator('#results .bar').count()==3, v.inner_text('#verdict'))
    ok('their reading is never sent', set(v.seen)=={'whoami'}, v.seen)
    f=v.locator('#join'); send=f.get_by_role('button',name='Join the waitlist'); send.click(); ok('empty email is explained', 'email address' in v.inner_text('#join-error')); v.fill('#email','nope@'); send.click(); ok('bad email is explained', 'email address' in v.inner_text('#join-error'))
    v.fill('#email',' Someone@Example.com '); v.fill('#writes','Long features'); send.click(); v.get_by_text('You’re on the list').wait_for(); ok('joining saves the email', sql('select email,writes from app.waitlist')=='someone@example.com|Long features', sql('select * from app.waitlist'))
    v.goto(B+'/'); v.wait_for_selector('.ball-in'); v.locator('.top').get_by_role('link',name='Log in').click(); v.get_by_label('Username').wait_for(); ok('Log in opens the sign-in page', v.url==B+'/login' and v.get_by_text('No login yet? Join the waitlist').count()==1)
    v.fill('#user','deepa'); v.fill('#pass',PW); v.get_by_role('button',name='Sign in').click(); v.get_by_role('heading',name='Articles').wait_for(); ok('signing in there ends at the main address', v.url==B+'/'); v.goto(B+'/home'); v.wait_for_selector('.ball-in'); ok('writers can still visit the landing page at /home', v.url==B+'/home')
    z=tab(br.new_context()); z.goto(B+'/?demo'); z.get_by_text('Demo with a sample article').wait_for(); ok('old demo links still work', True); z=tab(br.new_context()); z.goto(here.replace('localhost','localhost')); z.get_by_label('Username').wait_for(); ok('an article address on a new device asks for a sign-in', True)
    inview="()=>{const r=document.querySelector('#email').getBoundingClientRect();return r.top>0&&r.bottom<innerHeight}"
    for nm,o in (('phone',p.devices['iPhone 13']),('desktop',dict(viewport={'width':1280,'height':800}))):
        z=tab(br.new_context(**o)); z.goto(B+'/'); z.wait_for_selector('.ball-in'); z.locator('.hero').get_by_role('link',name='Join the waitlist').click(); z.wait_for_timeout(2500); ok(f'{nm}: Join the waitlist lands on the form', z.evaluate(inview)); ok(f'{nm}: passing the report doesn’t end the reading', z.inner_text('#verdict')=='Your report on this page')
        z.evaluate("document.querySelector('#verdict').scrollIntoView({behavior:'instant',block:'center'})"); z.wait_for_timeout(1200); ok(f'{nm}: skipping everything is noticed', 'skipped' in z.inner_text('#verdict') or 'got as far as' in z.inner_text('#verdict'), z.inner_text('#verdict'))
        z=tab(br.new_context(**o)); z.goto(B+'/home#waitlist'); z.wait_for_timeout(1200); ok(f'{nm}: the waitlist link from the sign-in page lands on the form', z.evaluate(inview))
    # ---- the hoop
    def story(g,name):
        g.get_by_role('button',name='Shoot one for me').click(); g.get_by_text('Ben read 3 paragraphs.' if name!='reduced motion' else 'Asha read 80%.').wait_for(); ok(f'{name}: one basket, one reader', True)
        g.get_by_role('button',name='Send everyone in').click(); g.get_by_text('4 of 8 readers bounced at paragraph 6.').wait_for(); ok(f'{name}: they pile up at the slow paragraph', g.locator('.para').nth(5).locator('.mark').count()==4 and g.locator('.mark').count()==8)
        g.get_by_role('button',name='Cut paragraph 6 and try again').click(); g.get_by_text('7 of 8 readers made it to the end.').wait_for(); ok(f'{name}: cutting it gets them to the end', g.locator('.the-end .mark').count()==7)
        g.get_by_role('button',name='Start again').click(); ok(f'{name}: and it starts again', g.locator('.mark').count()==0 and g.get_by_role('button',name='Send everyone in').is_visible())
    d=tab(br.new_context(viewport={'width':1280,'height':800})); d.goto(B+'/'); d.get_by_text('Asha read 80%.').wait_for(); ok('the ball follows the headline and scores by itself, once', d.locator('.mark').count()==1); story(d,'desktop')
    d.locator('.ball-in').focus(); d.wait_for_timeout(700); d.keyboard.press('Enter'); d.get_by_text('Asha read 80%.').wait_for(); ok('the keyboard can score too', True)
    bx=d.locator('.ball-in').bounding_box(); x,y=bx['x']+26,bx['y']+26; d.wait_for_timeout(900); d.mouse.move(x,y); d.mouse.down(); d.mouse.move(x-40,y+100,steps=4)
    for k in range(8): d.mouse.move(x-40+k*40,y+100-k*42); d.wait_for_timeout(14)
    d.mouse.up(); d.get_by_text('Ben read 3 paragraphs.').wait_for(); ok('and so can a throw', True); d.wait_for_timeout(2500); ok('it sleeps when nothing moves', d.evaluate("new Promise(r=>{let c=0;const o=requestAnimationFrame;window.requestAnimationFrame=f=>{c++;return o(f)};setTimeout(()=>r(c),500)})")==0)
    calm=tab(br.new_context(reduced_motion='reduce')); calm.goto(B+'/'); calm.wait_for_selector('.ball-in'); calm.wait_for_timeout(900); ok('nothing moves for people who asked for less motion', calm.evaluate('document.getAnimations().length')==0 and calm.locator('.mark').count()==0); story(calm,'reduced motion')
    ok('no browser errors', not errs, errs); br.close()

# ---- abuse
ok('joining twice gives the same answer and one row', rpc('join_waitlist',{'email':'someone@example.com'},'2.2.2.2')[0]=={'joined':True} and sql('select count(*) from app.waitlist')=='1')
ok('bots that fill the hidden field are dropped quietly', rpc('join_waitlist',{'email':'bot@example.com','website':'x'},'2.2.2.2')[0]=={'joined':True} and sql('select count(*) from app.waitlist')=='1')
ok('odd addresses are refused', all(rpc('join_waitlist',{'email':e},'2.2.2.3')[0]=={'error':'email'} for e in ['a@b','x y@z.com','<a@b.com>','a@b..com','@b.com','a'*300+'@b.com',None,{'a':1}]))
a=[rpc('join_waitlist',{'email':f'n{i}@example.com'},'3.3.3.3')[0] for i in range(22)]; ok('one visitor can add twenty an hour', a[:20]==[{'joined':True}]*20 and a[20:]==[{'error':'slow_down'}]*2 and rpc('join_waitlist',{'email':'late@example.com'},'4.4.4.4')[0]=={'joined':True})
ok('nothing on the server can read the list', all(rpc(f)[0]=={'status':404} for f in ['waitlist','get_waitlist','list_waitlist','may_sign_in']) and 'from app.waitlist' not in open('lib/auth.js').read()+open('api/rpc.js').read())
ok('no network address is stored', not any(x in sql('select * from app.tries') for x in ['2.2.2.2','3.3.3.3','1.1.1.1']))
wrong=lambda ip,name='deepa',c='': rpc('sign_in',{'username':name,'password':'nope'},ip,c)[0].get('error')
e=[wrong('9.9.9.9') for _ in range(10)]; ok('a stranger guessing is stopped after eight', e==['wrong_login']*8+['locked']*2, e)
ok('and the writer can still sign in', rpc('sign_in',{'username':'deepa','password':PW},'1.1.1.1')[0]=={'username':'deepa'})
with ThreadPoolExecutor(24) as t: e=list(t.map(lambda i: wrong('8.8.8.8'),range(24)))
ok('guessing all at once doesn’t get round it', e.count('wrong_login')==8, e)
e=[wrong('7.7.7.7',f'name{i}') for i in range(42)]; ok('one visitor can’t try many names', e.count('wrong_login')==40, e.count('wrong_login'))
for i in range(12): [wrong(f'10.0.0.{i}') for _ in range(8)]
ok('a crowd guessing one name is stopped', wrong('10.0.1.1')=='locked'); ok('but her own device still gets in', rpc('sign_in',{'username':'deepa','password':PW},'10.0.1.2',cs2[0])[0]=={'username':'deepa'} and rpc('sign_in',{'username':'deepa','password':PW},'10.0.1.2',cs2[0][:-3]+'abc')[0]=={'error':'locked'})
sys.exit(1 if failed else 0)
