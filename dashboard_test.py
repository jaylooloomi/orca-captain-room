from pathlib import Path
import re

# Translation catalogs and tests contain localized text. Runtime modules send codes.
for source in [*Path('src').glob('*.ts'), Path('src/dashboard.js')]:
    if source.name.endswith('.test.ts') or source.name == 'status-label.ts':
        continue
    for line in source.read_text(encoding='utf8').splitlines():
        if not line.strip().startswith(('//','/*','*')):
            assert not re.search('[一-鿿]',line.split('//')[0]), (source,line)

from playwright.sync_api import sync_playwright
import tempfile
import subprocess
import json
import shutil

# Exercise the production parser on a synthetic item show reply before rendering.
node = shutil.which("node") or "node"
if Path(node).parent.name.lower() == "volta":
    node = subprocess.check_output(["volta", "which", "node"], encoding="utf8").strip()
details = subprocess.check_output([node, "--input-type=module", "-"], input=r"""
import { itemDetail } from './src/parse.ts'
const text = '說明\n\n題目？\n   - 選項一\n   - 選項二'
const ask = {context:'說明',questions:[
  {prompt:'題目？',options:[{label:'選項一',detail:'包含測試資料'},{label:'選項二'}]},
  {prompt:'其他建議？'}
]}
const event = {id:'current',kind:'commented',data:{text,ask,images:[{},{}]}}
const item = {uid:'demo',title:'確認下一次更新內容',status:'needs-you',question:{eventId:'current',text,
  decisions:[{question:'題目？',replies:[{label:'選項一'},{label:'選項二'}]}]}}
const read = (item,events)=>itemDetail({ok:true,result:{item,events}},'demo')
console.log(JSON.stringify({
  waiting:read(item,[event]),
  plain:read(item,[{id:'current',data:{text}}]),
  unavailable:read({...item,question:null,lastEventId:'later'},[event])
}))
""", cwd=Path(__file__).parent, encoding="utf8")
if not details.strip():
    raise RuntimeError("Node 未輸出待答測試資料，無法啟動面板測試")
try:
    fixtures = json.loads(details)
except json.JSONDecodeError as error:
    raise RuntimeError("Node 輸出的待答測試資料不是有效的 JSON") from error
for name, state in {"waiting": "waiting", "plain": "waiting", "unavailable": "unavailable"}.items():
    fixture = fixtures.get(name) if isinstance(fixtures, dict) else None
    if not isinstance(fixture, dict) or fixture.get("state") != state:
        raise RuntimeError(f"待答測試資料缺少 {name} 或狀態不符，預期為 {state}")

manifest=json.loads(Path('orca-plugin.json').read_text(encoding='utf8'))
defaults={s['key']:s['default'] for s in manifest['contributes']['settings']}
assert defaults['duetWorkspace']=='orca-duet-channel'
out = Path(tempfile.mkdtemp(prefix="captain-"))
print(out)
with sync_playwright() as engine:
    browser = engine.chromium.launch(channel="msedge", ignore_default_args=["--hide-scrollbars"])
    page = browser.new_page(locale="zh-TW", viewport={"width":700,"height":800})
    page.set_default_timeout(2500)
    page.on("pageerror",lambda error:print(error))
    errors=[]
    page.on("console",lambda m:errors.append(m.text) if m.type=="error" else None)
    checker=(Path(__file__).parent/"src/strict-json.js").read_text(encoding="utf8")
    bridge=checker.replace("export function strictJson","function strictJson")+"""
    const wire=value=>structuredClone(strictJson(value))
    function checked(host){
      const {request}=host.plugin, {get,set}=host.storage
      host.plugin.request=async (key,...args)=>{
        const reply=await request(key,...wire(args))
        try{return wire(reply)}
        catch {throw Object.assign(Error("private-fixture answered with a non-JSON value"),{code:"invalid_result"})}
      }
      host.storage.get=async k=>wire(await get(k))
      host.storage.set=async (k,v)=>set(k,wire(v))
      return host
    }
    """
    fixture=bridge+"""
    const projects=Array.from({length:6},(_,i)=>"Project "+(i+1))
    const bots=Array.from({length:13},(_,i)=>({id:"b"+i,name:i===4?"04 特別長的測試名稱".repeat(6):"0"+i+" "+["設計","編輯","工程","企劃"][i%4],reachable:true,avatarKey:"mascot:"+["A1","B1","D1","E1","F1","G1","H1"][i%7],workers:i%2?[]:[{state:"working",agent:"Agent",sessionId:"s"+i,worktreeId:null,botName:"bot",title:"測試工作 "+i,projectId:"p"+i%5,project:projects[i%5]}]}))
    const groups=["Demo Live","Demo Video","Demo Dev"].map((name,i)=>({id:"g"+i,name,folderWorkspaceId:null,members:bots.slice(i*4,i*4+4)}))
    const mail=Array.from({length:20},(_,i)=>({key:"k"+i,botName:bots[i%13].name,text:i%3?"確認下一次更新內容":"測試超長內容".repeat(20),agent:"Agent",project:projects[i%5],status:i<2?"needs-you":i===2?"failed":i<17?"in-progress":"done",workerCount:i===1?3:1,updatedAt:i===6?0:Date.now()-([0,5,120,1440,4320,12000][i]??10)*60000,open:{kind:"bot",botName:bots[i%13].name}}))
    mail[1].itemId="demo"
    mail[0].agent="claude"
    mail[1].agents=["claude","codex","codex"]
    mail[2].agent="unknown"
    mail[3].agent="antigravity"
    mail[4].agent="gemini"
    mail[5].agents=["claude","codex","gemini","antigravity"]
    mail[5].workerCount=4
    bots[0].workers[0].agent="codex"
    window.duetValues={duetWorkspace:'orca-duet-channel',duetBossBot:'',duetAskBots:'[]',duetSessionName:'Orca Boss Channel'}
    window.workspaces=['orca-duet-channel','Example One','Example Two','Duplicate','Duplicate',...Array.from({length:40},(_,i)=>'Sandbox '+(i+1))]
    // The worker owns these rules; worker-duet.test.ts and duet-guard-ask.test.ts check the real ones.
    window.limits={duetWorkspace:4096,duetBossBot:128,duetAskBots:10000,duetSessionName:512}
    window.ambiguous=()=>{const key=b=>b.name.replace(/\\s/g,'').toLowerCase();return data.bots.filter(b=>data.bots.some(o=>o!==b&&key(o)===key(b))).map(b=>b.id)}
    window.faults=[];window.calls={};window.intervals=new Map();window.delays=new Map()
    window.setInterval=(fn,ms)=>{intervals.set(fn,ms);return fn}
    window.clearInterval=id=>intervals.delete(id)
    window.nativeTimer=window.setTimeout
    window.setTimeout=(fn,ms)=>{delays.set(fn,ms);return fn}
    window.clearTimeout=id=>delays.delete(id)
    window.data={groupsFresh:true,botsReady:true,countStatus:"live",version:1,projects:projects.map((name,i)=>({id:"p"+i,name,workspaceId:"main"+i})),bots,mail,groups,unassigned:[]}
    window.db=location.hash?{preferences:{lead:'b1',pins:['b2','b1'],done:false},seen:{demo:true},other:42}:{}
    if(location.hash==="#bad")Object.assign(db.preferences,{pins:{},memberOrder:17})
    if(location.hash==="#legacy")Object.assign(db.preferences,{hiddenGroups:{},split:"bad",groupOrder:{},memberOrder:{g0:42},ungroupedOrder:"bad"})
    if(location.hash==="#restore"){
      db.preferences={pins:["b1","b2"],everyone:true,projects:true,done:true}
      data.view={activeId:"b2",mode:1,filter:"in-progress",tree:40,list:52,header:0}
    }
    window.orca=checked({storage:{get:async k=>db[k]??null,set:async(k,v)=>{if(window.failSave)throw Error();db[k]=structuredClone(v)},delete:async k=>{if(window.failDelete===k)throw Error();delete db[k]}},plugin:{on:(k,f)=>{if(k==="captain.changed")window.update=f;else(window.otherListeners=window.otherListeners||{})[k]=f},request:async(k,v)=>{
    calls[k]=(calls[k]||0)+1
    if(k==="captain.detail"){
      if(window.details[window.detail])return {...window.details[window.detail],updatedAt:Date.now()}
      if(window.detail==="loading")return new Promise(()=>{})
      return {state:window.detail||"waiting",title:"確認下一次更新內容",updatedAt:Date.now(),
        text:"請確認這次的發布範圍。",attachments:2,questions:Array.from({length:window.long?20:1},()=>({
          question:"這次要包含哪些功能？",options:["部門顯示與回覆預覽","僅調整部門顯示","<img src=x> 保留文字"]}))}
    }
    if(k==="captain.fault"){faults.push(v);if(window.failFault)throw Error();return {ok:true}}
    if(k==="captain.heartbeat")return {version:window.version||1}
    if(k==="captain.avatar" && window.avatarReply)return avatarReply(v)
    if(k==="captain.avatar"){if(calls[k]===1)throw Error();return {dataUrl:icons.A1}}
    if(k==="captain.snapshot"&&window.coldStart&&!location.hash)return {loading:true,bots:[],groups:[],mail:[],unassigned:[],countStatus:"unknown",notice:"尚未讀到資料",version:0}
    if(k==="captain.snapshot"){if(!data)throw Error();return data}
    if(k==="captain.duet.setup")return {values:duetValues,invalidBots:!!window.badAsk,ambiguousBots:ambiguous(),ambiguousText:window.ambiguousText||'AMBIGUOUS',limits,workspaces,truncated:false,problem:''}
    if(k==="captain.duet.set"){if(window.saveHook && !await saveHook(v))return {ok:false};duetValues[v.key]=v.value;return {ok:true}}
    if(k==="captain.duet.firstMate"){window.duetMate=v.firstMate;return {ok:true}}
    if(k==="captain.duet.state")return {state:"off"};
    if(k==="captain.duet.open"&&window.duetReply){window.duetOpenCalls=(window.duetOpenCalls||0)+1;return window.duetReply}
    if(k.startsWith("captain.duet."))return {ok:true};
    window.last=v;return {ok:true}
    }}})
    """
    # Settings use the same floating picker as the pin list.
    for lang in ['zh-TW','en']:
        setup=browser.new_page(locale=lang,viewport=dict(width=420,height=800))
        setup.set_default_timeout(4000)
        setup.add_init_script(fixture+'''
if(navigator.language==='en')data.bots.forEach((b,i)=>{b.name='Sample Bot '+i;b.workers.forEach(w=>w.title='Sample task '+i)})''')
        setup.goto((Path(__file__).parent/'src/dashboard.html').resolve().as_uri()+'#saved')
        setup.locator('.settingsButton').click()
        workspace=setup.locator('button[data-setting=duetWorkspace]')
        boss=setup.locator('button[data-setting=duetBossBot]')
        session=setup.locator('.duetSetup input')
        setup.wait_for_function("document.querySelector('.duetSetup button')?.innerText.includes('orca-duet-channel')")
        assert session.input_value()=='Orca Boss Channel'
        assert setup.evaluate("document.querySelector('[data-setting=duetBossBot]').innerText.includes(bots.find(b=>b.id===prefs.pins[0]).name)")
        ask=setup.locator('[data-setting=duetAskBots]').first
        ask.click()
        multi=setup.locator('.picker[aria-multiselectable=true]')
        assert multi.locator('button').count()==13
        assert multi.locator(':disabled[aria-selected=true]').count()==1
        multi.locator('button').last.click()
        setup.wait_for_function("JSON.parse(duetValues.duetAskBots)[0]?.id==='b12'")
        setup.evaluate("async()=>{await readDuetSetup();render()}")
        assert multi.locator('[aria-selected=true]').count()==2
        multi.locator('button').last.click()
        setup.wait_for_function("duetValues.duetAskBots==='[]'")
        setup.keyboard.press('Escape')
        setup.evaluate("async()=>{window.badAsk=true;duetValues.duetAskBots='bad';await readDuetSetup()}")
        assert setup.locator('.askStatus').inner_text()
        ask.click()
        assert multi.locator('[aria-selected=true]').count()==1
        setup.keyboard.press('Escape')
        setup.evaluate("async()=>{window.badAsk=false;duetValues.duetAskBots='[]';await readDuetSetup()}")
        workspace.scroll_into_view_if_needed()
        setup.screenshot(path=out/f'duet-before-{lang}.png')
        workspace.focus()
        before=[n.bounding_box() for n in [workspace,boss,session]]
        workspace.press('ArrowDown')
        menu=setup.locator('.picker[role=listbox]')
        assert menu.locator('[role=option]').count()==46
        assert menu.locator(':disabled').count()==2
        assert menu.evaluate("n=>getComputedStyle(n).position==='fixed' && n.scrollHeight>n.clientHeight")
        assert before==[n.bounding_box() for n in [workspace,boss,session]]
        assert menu.evaluate("n=>{const r=n.getBoundingClientRect();return r.top>=0 && r.bottom<=innerHeight && n.contains(document.elementFromPoint(r.x+10,r.y+20))}")
        setup.screenshot(path=out/f'duet-workspaces-{lang}.png')
        # Wheel scrolling moves the viewport independently of keyboard focus.
        menu.hover()
        setup.mouse.wheel(0, 720)
        setup.wait_for_function("popup.scrollTop>=700")
        wheel_top=menu.evaluate('n=>n.scrollTop')
        assert setup.evaluate("document.activeElement.getBoundingClientRect().bottom<popup.getBoundingClientRect().top")
        for change in ["workspaces.push('Added')", "workspaces.pop()", "workspaces.shift()"]:
            setup.evaluate("async()=>{"+change+";await readDuetSetup()}")
            assert menu.evaluate('n=>n.scrollTop')==wheel_top, change
            assert setup.evaluate("popup.contains(document.activeElement)&&!document.activeElement.disabled")
        setup.evaluate("async()=>{workspaces.unshift('orca-duet-channel');await readDuetSetup()}")
        setup.keyboard.press('End')
        assert menu.evaluate("n=>n.scrollTop>0")
        setup.keyboard.press('Enter')
        setup.wait_for_function("duetValues.duetWorkspace==='Sandbox 40'")
        boss.click()
        assert menu.locator('[role=option]').count()==14
        setup.keyboard.press('ArrowDown')
        setup.keyboard.press('Enter')
        setup.wait_for_function("duetValues.duetBossBot===bots[0].name")
        session.fill('Example session')
        session.press('Enter')
        setup.wait_for_function("duetValues.duetSessionName==='Example session'")
        setup.evaluate("Object.assign(duetValues,{duetWorkspace:'Example Two',duetBossBot:'',duetSessionName:'External edit'});window.dispatchEvent(new Event('focus'))")
        setup.wait_for_function("document.querySelector('.duetSetup button').innerText==='Example Two'")
        assert session.input_value()=='External edit'
        assert setup.evaluate("document.querySelector('[data-setting=duetBossBot]').innerText.includes(bots.find(b=>b.id===prefs.pins[0]).name)")
        workspace.click()
        setup.keyboard.press('Escape')
        assert not menu.count() and workspace.evaluate('n=>n===document.activeElement')
        workspace.click()
        setup.keyboard.press('Home')
        setup.keyboard.press('Enter')
        setup.wait_for_function("duetValues.duetWorkspace===''")
        failures=setup.evaluate('''async()=>{
          const failures=[]
          const check=(ok,name)=>{if(!ok) failures.push(name)}
          const trigger=key=>document.querySelector('[data-setting="'+key+'"]')
          const ws='duetWorkspace', boss='duetBossBot', name='duetSessionName'
          const choose=(key,index)=>{
            trigger(key).click()
            popup.querySelectorAll('button')[index].click()
          }
          const settle=async()=>{await setupWrites; await readDuetSetup()}
          await settle()
          trigger(ws).click()
          const last=popup.lastElementChild
          last.focus()
          const top=popup.scrollTop
          duetValues[name]='Updated'
          workspaces.splice(5,0,'Added')
          await readDuetSetup()
          check(popup && document.activeElement.innerText==='Sandbox 40' && popup.scrollTop>=top
            && document.activeElement.getBoundingClientRect().bottom<=popup.getBoundingClientRect().bottom+1 && popup.innerText.includes('Added'),'live list')
          if(popup){
            workspaces.pop()
            await readDuetSetup()
            check(document.activeElement.innerText==='Sandbox 39','removed focus')
            closePicker()
          }
          for(const [first,second] of [[1,0],[0,1]]){
            duetValues[ws]=second?'orca-duet-channel':''
            await readDuetSetup()
            let release
            window.saveHook=()=>new Promise(resolve=>{release=resolve})
            choose(ws,first)
            await Promise.resolve()
            choose(ws,second)
            window.saveHook=null
            release(true)
            await settle()
            check(duetValues[ws]===(second?'orca-duet-channel':''),'last choice '+second)
          }
          let finish
          window.saveHook=v=>v.key===name?new Promise(resolve=>{finish=resolve}):true
          writeDuetSetting(name,'Rejected')
          await Promise.resolve()
          choose(ws,2)
          finish(false)
          await settle()
          const error=k=>document.querySelector('[data-error="'+k+'"]')?.innerText
          check(error(name)&&duetValues[ws]==='Example One','independent error')
          window.saveHook=()=>false
          choose(ws,3)
          choose(boss,1)
          await settle()
          check([ws,boss,name].every(error),'three errors')
          window.saveHook=null
          choose(ws,3)
          await settle()
          check(!error(ws)&&error(boss)&&error(name),'only successful field clears')
          return failures
        }''')
        assert not failures, failures
        setup.evaluate("window.saveHook=()=>{window.extraWrites++;return true};window.extraWrites=0")
        session.fill('Cancel this')
        session.press('Escape')
        assert session.is_visible() and session.input_value()=='Updated'
        assert setup.evaluate("duetValues.duetSessionName==='Updated'")
        session.blur()
        assert setup.evaluate("async()=>{await setupWrites;return extraWrites===0}")
        session.fill('x'*513)
        session.press('Enter')
        assert setup.locator('[data-error=duetSessionName]').inner_text()
        assert setup.evaluate("duetValues.duetSessionName==='Updated'")
        assert setup.evaluate("async()=>{await setupWrites;return extraWrites===0}")
        setup.locator('[data-error=duetBossBot] button').click()
        assert not setup.locator('[data-error=duetBossBot]').inner_text()
        boss.click()
        setup.keyboard.press('End')
        focused=setup.evaluate("document.activeElement.value")
        setup.evaluate("async()=>{bots[1].name=bots[0].name;render();await readDuetSetup()}")
        assert setup.evaluate("document.activeElement.value")==focused and focused
        assert menu.locator(':disabled').count()==2
        setup.keyboard.press('Escape')
        setup.evaluate("async()=>{duetValues.duetBossBot='Gone';await readDuetSetup()}")
        assert setup.locator('.bossStatus').inner_text()
        height=boss.bounding_box()['height']
        setup.evaluate("async()=>{duetValues.duetBossBot='B'.repeat(160);workspaces.push('W'.repeat(4100));await readDuetSetup()}")
        assert '128' in setup.locator('.bossStatus').inner_text() and boss.bounding_box()['height']==height
        workspace.click()
        assert '4096' in menu.locator('button').last.inner_text()[:32]
        setup.keyboard.press('Escape')
        assert '512' not in setup.evaluate("settingIssue('duetSessionName','x'+String.fromCharCode(7))")
        setup.close()
    # Names that differ only by case or spaces: none can be picked as the boss bot, and the card says why in every
    # language, at a narrow and a wide panel, in both themes, without clipping or covering the next field.
    conflict_texts=json.loads(subprocess.check_output([node,"--input-type=module","-"],input=r"""
import { duetText } from './src/status-label.ts'
console.log(JSON.stringify(Object.fromEntries(['en','zh','zh-Hant','ko','ja','es','fr','pt','ru','tr','de'].map(l=>[l,duetText(l,'ambiguousBoss')]))))
""",encoding="utf8",cwd=Path(__file__).parent))
    assert len(set(conflict_texts.values()))==11
    for lang,reason in conflict_texts.items():
        clash=browser.new_page(locale={'zh':'zh-CN','zh-Hant':'zh-TW'}.get(lang,lang),viewport=dict(width=320,height=900))
        clash.set_default_timeout(4000)
        clash.add_init_script(fixture+";data.bots[1].name='Sample Bot';data.bots[2].name='sample  BOT';data.bots[3].name='Other';window.ambiguousText="+json.dumps(reason))
        clash.goto((Path(__file__).parent/'src/dashboard.html').resolve().as_uri()+'#saved')
        clash.locator('.settingsButton').click()
        clash.wait_for_function("document.querySelector('.bossStatus')?.textContent===ambiguousText")
        for width in [320,960]:
            clash.set_viewport_size(dict(width=width,height=2400))
            for theme in ['light','dark']:
                clash.evaluate("v=>document.documentElement.className=v",theme)
                assert clash.evaluate('''()=>{
                  const n=document.querySelector('.bossStatus'), r=n.getBoundingClientRect(), box=document.querySelector('.duetSetup').getBoundingClientRect()
                  const range=document.createRange();range.selectNodeContents(n);const text=range.getBoundingClientRect()
                  const above=document.querySelector('[data-setting=duetBossBot]').getBoundingClientRect(), below=document.querySelector('[data-setting=duetAskBots]').getBoundingClientRect()
                  return document.body.scrollWidth<=innerWidth && n.scrollWidth<=n.clientWidth && text.left>=box.left && text.right<=box.right &&
                    r.top>=above.bottom && r.bottom<=below.top && text.bottom<=r.bottom+1 && r.height>0
                }'''),(lang,width,theme)
                clash.screenshot(path=out/f'conflict-{lang}-{width}-{theme}.png')
                clash.locator('[data-setting=duetBossBot]').click()
                menu=clash.locator('.picker[role=listbox]')
                assert clash.evaluate('''()=>{
                  const rows=[...popup.querySelectorAll('button')].filter(n=>/sample/i.test(n.value))
                  return rows.length===2 && rows.every(n=>n.disabled && n.innerText.startsWith(t('DuetDuplicate')+' · ') && n.getBoundingClientRect().right<=innerWidth) &&
                    !popup.querySelector('button[value=Other]').disabled && !popup.firstElementChild.disabled
                }'''),(lang,width,theme)
                clash.screenshot(path=out/f'conflict-menu-{lang}-{width}-{theme}.png')
                clash.keyboard.press('Escape')
        # A saved boss with such a name keeps its value and shows the reason; another bot clears it.
        clash.evaluate("async()=>{duetValues.duetBossBot='sample  BOT';await readDuetSetup()}")
        assert clash.locator('.bossStatus').inner_text()==reason
        clash.evaluate("async()=>{duetValues.duetBossBot='Other';await readDuetSetup()}")
        assert clash.locator('.bossStatus').inner_text()==''
        # Renaming the other bot while the settings are open clears it without waiting for the timer.
        clash.evaluate("async()=>{duetValues.duetBossBot='';await readDuetSetup()}")
        assert clash.locator('.bossStatus').inner_text()==reason
        clash.evaluate("async()=>{data=structuredClone(data);data.bots[2].name='Renamed';await update()}")
        clash.wait_for_function("document.querySelector('.bossStatus').textContent===''")
        clash.close()
    layout=browser.new_page(locale="zh-TW")
    layout.add_init_script(fixture)
    layout.goto((Path(__file__).parent/'src/dashboard.html').resolve().as_uri()+'#saved')
    layout.wait_for_selector('.heading')
    layout.locator('.settingsButton').click()
    layout.add_style_tag(content="""
      .overflow-test::after {content:""; display:block; height:3000px}
    """)
    for width in [700,320,400,503,960,1200]:
        baseline=None
        for theme in ['light','dark']:
            layout.evaluate("v=>document.documentElement.className=v",theme)
            for confirm in [False,True]:
                if confirm:
                    layout.locator('.list article .actions button').first.click()
                for upper,lower in [(True,False),(False,True),(False,False),(True,True)]:
                    layout.set_viewport_size(dict(width=width,height=2400))
                    edges,scroll,gaps,styles=layout.evaluate("""flags=>{
                      const panes=['section','.list'].map(s=>document.querySelector(s))
                      panes.forEach((n,i)=>n.classList.toggle('overflow-test',flags[i]))
                      const cards=[...document.querySelectorAll('.grouped article')]
                      const reset=document.querySelector('.list article')
                      const boxes=cards.map(n=>n.getBoundingClientRect())
                      const r=reset.getBoundingClientRect()
                      const style=(n,title)=>{
                        const c=getComputedStyle(n), h=getComputedStyle(n.querySelector(title))
                        return [c.padding,c.borderRadius,c.border,h.fontSize,h.fontWeight]
                      }
                      return [[Math.min(...boxes.map(b=>b.left)),Math.max(...boxes.map(b=>b.right)),r.left,r.right],
                        panes.map(n=>n.scrollHeight>n.clientHeight),
                        [boxes[0].top-panes[0].getBoundingClientRect().top-panes[0].clientTop,
                         r.top-panes[1].getBoundingClientRect().top],
                        [style(cards[0],'.heading'),style(reset,'h3')]]
                    }""",[upper,lower])
                    case=(width,theme,confirm,upper,lower,edges,scroll,gaps)
                    if theme=='light' and not confirm and upper and not lower:
                        print(case)
                        layout.screenshot(path=out/f'reset-{width}.png')
                    assert scroll==[upper,lower],case
                    assert abs(gaps[0]-gaps[1])<=1,case
                    baseline=baseline or edges[:2]
                    assert all(abs(a-b)<=1 for a,b in zip(edges,baseline*2)),case
                    assert styles[0]==styles[1],(case,styles)
                if confirm:
                    layout.locator('.list article .actions button').first.click()
    layout.close()
    probe=browser.new_page(locale="zh-TW",viewport=dict(width=700,height=900))
    probe.add_init_script(fixture)
    probe.goto((Path(__file__).parent/'src/dashboard.html').resolve().as_uri()+'#saved')
    probe.wait_for_selector(".heading")
    assert probe.evaluate("prefs.showLoose && prefs.showCrew && prefs.pins.length===2")
    probe.evaluate("""()=>{
      window.queue=[]
      const original=orca.plugin.request
      orca.plugin.request=(key,arg)=>key==='captain.open'?new Promise((resolve,reject)=>queue.push({arg,resolve,reject})):original(key,arg)
      window.pin=id=>document.querySelector('.pins [data-key="'+id+'"]')
      window.chosen=()=>document.querySelector('.pins [aria-pressed=true]')?.dataset.key
      window.pick=id=>{const start=performance.now();pin(id).click();return chosen()===id && performance.now()-start<50}
    }""")
    assert probe.evaluate("pick('b2') && !queue.length")
    probe.wait_for_function("queue.length===1")
    probe.wait_for_timeout(2000)
    assert probe.evaluate("chosen()==='b2' && queue[0].arg.view.activeId==='b2'")
    probe.evaluate("queue.shift().resolve({ok:false})")
    assert probe.evaluate("chosen()==='b1'")
    for index in [1,0]:
        assert probe.evaluate("pick('b2') && pick('b1')")
        probe.wait_for_function("queue.length===2")
        probe.evaluate("i=>queue.splice(i,1)[0].resolve({ok:true})",index)
        assert probe.evaluate("chosen()==='b1'")
        probe.evaluate("ok=>queue.shift().resolve({ok})",bool(index))
        assert probe.evaluate("chosen()")==('b1' if index else 'b2')
    for late_success in [False,True]:
        assert probe.evaluate("pick('b1') && pick('b2')")
        probe.wait_for_function("queue.length===2")
        probe.evaluate("queue.pop().resolve({ok:false})")
        assert probe.evaluate("chosen()==='b2' && pendingOpen===null")
        probe.evaluate("ok=>queue.shift().resolve({ok})",late_success)
        assert probe.evaluate("chosen()")==('b1' if late_success else 'b2')
    assert probe.evaluate("pick('b2')")
    probe.wait_for_function("queue.length===1")
    assert probe.evaluate("async()=>{await update();return chosen()==='b2'}")
    probe.evaluate("queue.shift().reject(Error())")
    assert probe.evaluate("chosen()==='b1' && pendingOpen===null")
    probe.evaluate("""()=>{
      window.raf=requestAnimationFrame
      window.stubTimer=setTimeout
      window.setTimeout=nativeTimer
      window.requestAnimationFrame=fn=>{window.paused=fn;return 0}
      pick('b2')
    }""")
    probe.wait_for_timeout(150)
    assert probe.evaluate("queue.length===1")
    probe.evaluate("paused();queue.shift().resolve({ok:true})")
    probe.wait_for_timeout(80)
    assert probe.evaluate("!queue.length && chosen()==='b2' && pendingOpen===null")
    assert probe.evaluate("""()=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:true})
      pick('b1')
      delete document.hidden
      window.requestAnimationFrame=raf
      window.setTimeout=stubTimer
      return queue.length===1
    }""")
    probe.evaluate("queue.shift().resolve({ok:true})")
    assert probe.evaluate("chosen()==='b1' && pendingOpen===null")
    for width in [320,700]:
        probe.set_viewport_size(dict(width=width,height=900))
        for mask in range(16):
            delta=probe.evaluate("""async mask=>{
              if(editing)showSettings()
              data.groups=[{id:'demo',name:'Demo',members:data.bots.slice(0,mask&1?-1:undefined)}]
              data.unassigned=mask&2?[{...data.bots[0].workers[0],botName:null}]:[]
              await update()
              await save({...prefs,showLoose:!!(mask&4),showCrew:!!(mask&8)})
              const rects=()=>Object.fromEntries([...document.querySelectorAll('.grouped article')].map(n=>{
                const {x,y,width,height}=n.getBoundingClientRect()
                return [n.querySelector('.heading,.extraHeading').textContent,[x,y,width,height]]
              }))
              const before=rects()
              if(Object.keys(before).length!==1+Number((mask&5)===5)+Number((mask&10)===10))throw Error(mask)
              showSettings()
              const after=rects()
              if(Object.keys(after).length!==3 || document.querySelectorAll('.grouped [role=switch]').length!==3)throw Error(mask)
              return Math.max(...Object.keys(before).flatMap(k=>before[k].map((v,i)=>Math.abs(v-after[k][i]))))
            }""",mask)
            assert delta<=1,(width,mask,delta)
            if mask==12:
                probe.locator(".ungrouped").scroll_into_view_if_needed()
                probe.screenshot(path=out/f'empty-{width}.png')
    for name in ['未分組','自由船員','Demo']:
        probe.get_by_role("switch",name=name,exact=True).press("Space")
    probe.keyboard.press("Escape")
    assert probe.get_by_text("所有卡片都已隱藏，按齒輪即可開啟。").count()==1
    assert probe.evaluate("!db.preferences.showCrew && !db.preferences.showLoose && db.preferences.pins.length===2")
    probe.close()
    # Orca 樣式規格，2026-12-29 右側欄量測。對比下限為船長室明暗主題回歸門檻。
    spec=dict(visible=True,gap=4,padding=8,height=28,icon=16,border=0,graySpread=10,
              contrast=1.7,shift=1,center=.5,widthDelta=.5,hit=24,badge=14)
    maxima=[0,0,0]
    for lang in ['en','zh','zh-Hant','ko','ja','es','fr','pt','ru','tr','de']:
        sample=browser.new_page(locale='fr' if lang=='en' else 'en',viewport={'width':320,'height':800})
        sample.add_init_script(fixture+f";orca.locale='{lang}';Object.assign(db.preferences,{{everyone:true,projects:true,done:true}})")
        sample.goto((Path(__file__).parent/'src/dashboard.html').resolve().as_uri()+'#saved')
        sample.wait_for_selector('.heading')
        assert sample.evaluate('document.documentElement.lang')==lang
        assert sample.evaluate('''()=>Object.values(messages).every(row=>row.length===11&&row.every(s=>
          /\\p{L}/u.test(s) && JSON.stringify(s.match(/[{][^}]+[}]/g))===JSON.stringify(row[0].match(/[{][^}]+[}]/g)))) &&
          ['zh-TW','zh-Hant','zh-HK','zh-MO','zh-Hans','zh-CN','zz'].map(language).join()==='zh-Hant,zh-Hant,zh-Hant,zh-Hant,zh,zh,en' &&
          Object.values(messages).every(row=>row.every((s,i)=>[1,2,4].includes(i)||!/[一-鿿]/.test(s)))''')
        # 直接測排序函式，不依賴 DOM。
        assert sample.evaluate("""()=>{
          const rows=['010-X','Zulu','02-X','Alpha','01-X','中文','00-X','Alpha','A']
            .map((name,id)=>({name,id:String(id),workers:[1,8].includes(id)?[{}]:[]}))
          const ids=()=>orderEveryone([...rows].reverse(),locale).map(b=>b.id).join('')
          const tail='Alpha'.localeCompare('中文',locale)<0?'375':'537'
          if(ids()!=='816420'+tail) return false
          rows[0].name='00-A'
          return ids()==='810642'+tail
        }"""),lang
        for width in [320,596,700,1200]:
            sample.set_viewport_size(dict(width=width,height=800))
            for theme in ['light','dark']:
                sample.evaluate("v=>document.documentElement.className=v",theme)
                for setting in [False,True]:
                    if setting: sample.locator('.settingsButton').click()
                    values=sample.evaluate("""()=>{
                      const tabs=[...document.querySelectorAll('main>nav button')]
                      const widths=tabs.map(t=>t.getBoundingClientRect().width)
                      const offsets=tabs.map(t=>{
                        const range=document.createRange()
                        range.selectNodeContents(t.querySelector('span'))
                        const r=range.getBoundingClientRect(), b=t.getBoundingClientRect()
                        return [Math.abs(r.left+r.right-b.left-b.right)/2,Math.abs(r.top+r.bottom-b.top-b.bottom)/2]
                      })
                      const pins=[...document.querySelectorAll('.chip button[aria-pressed]')]
                      const rect=n=>n.getBoundingClientRect()
                      const measurements={}
                      const boxes=[]
                      for(const [label,nodes] of [['檢視分頁',tabs],['Bot',pins]]) {
                        nodes.forEach((n,i)=>{
                          const r=rect(n), style=getComputedStyle(n), key=label+i
                          boxes.push(r.x,r.y,r.width,r.height)
                          if(i && r.y===rect(nodes[i-1]).y)
                            measurements[key+' 間隔']=['gap',r.x-rect(nodes[i-1]).right]
                          measurements[key+' 左留白']=['padding',parseFloat(style.paddingLeft)]
                          measurements[key+' 右留白']=['padding',parseFloat(style.paddingRight)]
                          if(nodes===tabs) measurements[key+' 高度']=['height',r.height]
                        })
                      }
                      const rgb=color=>{
                        const ctx=document.createElement('canvas').getContext('2d')
                        ctx.fillStyle=color
                        ctx.fillRect(0,0,1,1)
                        return [...ctx.getImageData(0,0,1,1).data]
                      }
                      const lum=c=>rgb(c).slice(0,3).reduce((sum,x,i)=>{
                        x/=255
                        return sum+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
                      },.05)
                      const card=getComputedStyle(document.querySelector('section article'))
                      const ratio=lum(card.borderTopColor)/lum(card.backgroundColor)
                      measurements['卡片框線對比']=['contrast',Math.max(ratio,1/ratio),'>=']
                      const sel=getComputedStyle(tabs[0]), gray=rgb(sel.backgroundColor).slice(0,3)
                      measurements['選取灰底色差']=['graySpread',Math.max(...gray)-Math.min(...gray),'<=']
                      measurements['選取背景可見']=['visible',rgb(sel.backgroundColor)[3]===255 && lum(sel.backgroundColor)!==lum(card.backgroundColor)]
                      measurements['選取框線']=['border',parseFloat(sel.borderWidth)]
                      measurements['設定圖示']=['icon',rect(document.querySelector('.settingsButton svg')).width]
                      for(const [i,n] of document.querySelectorAll('.chip .flat').entries()){
                        const r=rect(n)
                        measurements['叉號'+i]=['hit',Math.min(r.width,r.height),'>=']
                        measurements['叉號範圍'+i]=['gap',r.right-rect(n.parentNode).right,'<=']
                      }
                      const labels=[...document.querySelectorAll('main>nav button span,.chip button[aria-pressed] span:last-child')]
                      for(const [i,n] of document.querySelectorAll('main>nav .corner,.chip .corner').entries()){
                        const r=rect(n), parent=rect(n.closest('nav,header'))
                        measurements['標記大小'+i]=['badge',r.width]
                        measurements['標記完整且避開文字'+i]=['visible',r.top>=parent.top && r.right<=parent.right &&
                          document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')===n.closest('button') &&
                          labels.every(l=>{const b=rect(l);return r.left>=b.right || r.right<=b.left || r.bottom<=b.top || r.top>=b.bottom})]
                      }
                      return [boxes,measurements,[Math.max(...widths)-Math.min(...widths),...offsets.flat(),
                        ...Array.from(document.querySelectorAll('nav,nav button span'),n=>Math.max(0,n.scrollWidth-n.clientWidth))]]
                    }""")
                    boxes,measurements,values=values
                    if setting:
                        measurements['設定前後最大位移']=['shift',max(abs(a-b) for a,b in zip(boxes,normal,strict=True)),'<=']
                    else:
                        normal=boxes
                    measurements['分頁寬差']=['widthDelta',values[0],'<=']
                    measurements['文字置中偏移']=['center',max(values[1:7]),'<=']
                    for component,(key,actual,*op) in measurements.items():
                        expected=spec[key]
                        relation=op[0] if op else '='
                        ok={'=':actual==expected,'<=':actual<=expected,'>=':actual>=expected}[relation]
                        assert ok,f'{lang} {width} {theme} 設定={setting} {component} 應為 {relation} {expected}，實際 {actual}'
                    assert max(values[7:])==0,(lang,width,setting,values)
                    for i,v in enumerate([values[0],max(values[1:7:2]),max(values[2:7:2])]):
                        maxima[i]=max(maxima[i],v)
                    if setting: sample.keyboard.press("Escape")

        for width in [320,700,1200]:
            sample.set_viewport_size(dict(width=width,height=800))
            sample.locator('.settingsButton').click()
            assert sample.evaluate('''()=>[...document.querySelectorAll('nav,header,.list,nav button span,.actions button span')].every(n=>n.scrollWidth<=n.clientWidth+1)'''),(lang,width)
            assert sample.evaluate("""()=>{
              const button=document.querySelector('footer .mark')
              const r=button.querySelector('.corner').getBoundingClientRect()
              const others=[...button.querySelectorAll('span,b'),button.previousElementSibling]
              return r.right<=innerWidth && others.every(n=>n.getBoundingClientRect().right<=r.left)
            }"""),(lang,width)
            assert sample.evaluate('''()=>[...document.querySelectorAll('.corner')].every(icon=>{
              const rect=icon.getBoundingClientRect(), button=icon.closest('button')
              const label=button.closest('.chip')?.querySelector('button span:last-child') || button.querySelector('span:last-of-type')
              return rect.width===14 && rect.height===14 && button.offsetHeight>=24 && button.offsetWidth>=24 &&
                (!label || label.getBoundingClientRect().right<=rect.left+1 || label.getBoundingClientRect().top>=rect.bottom)
            }) && [...document.querySelectorAll('.grouped .choice input')].every(n=>{
              const r=n.getBoundingClientRect(), card=n.closest('article'), h=card.querySelector('.heading,.extraHeading').getBoundingClientRect()
              return Math.abs((r.top+r.bottom-h.top-h.bottom)/2)<1 && Math.abs(card.getBoundingClientRect().right-r.right-11)<1
            })'''),(lang,width)
            sample.screenshot(path=out/f'{lang}-{width}.png')
            sample.keyboard.press('Escape')
        assert sample.evaluate('''async()=>{
          const request=orca.plugin.request
          for (const code of ['noHome','noWorkspace','cliTimeout']) {
            orca.plugin.request=async(k,...args)=>k==='captain.open'?{ok:false,message:code}:request(k,...args)
            await openTarget({kind:'bot',botName:'Demo'})
            if(document.querySelector('aside').textContent!==messages[code][languages.indexOf(locale)])return false
          }
          data.notice='groupsStale'
          await update()
          return document.querySelector('aside').textContent===t('groupsStale')
        }'''),lang
        sample.close()
    page.add_init_script(fixture)
    print("tab maxima",maxima)
    for locale,names in [("en-US",["Departments","Everyone","Projects"]),("zh-TW",["部門群組","全員集合","專案總覽"])]:
        narrow=browser.new_page(locale=locale,viewport={"width":320,"height":800})
        narrow.add_init_script(fixture+"""
        Object.assign(db.preferences,{everyone:true,projects:true,done:true,hiddenGroups:["g1"],groupOrder:["g2","g1","g0"]})
        Object.assign(data.mail[2],{agents:["claude","claude"],workerCount:2})
        Object.assign(data.mail[3],{agents:["","codex",""],workerCount:3})
        const types=["gemini","codex","claude","pi"]
        Object.assign(data.mail[4],{agents:types.concat(types),workerCount:8})
        """)
        narrow.goto((Path(__file__).parent/"src/dashboard.html").resolve().as_uri()+"#saved")
        narrow.wait_for_selector(".heading")
        assert [n.splitlines()[0] for n in narrow.locator(".heading").all_inner_texts()][:2]==["Demo Dev","Demo Live"]
        for name in names:
            assert narrow.get_by_text(name,exact=True).evaluate("n=>n.scrollWidth<=n.clientWidth && n.getBoundingClientRect().right<=320 && n.offsetHeight<=32")
        badges=narrow.locator(".row .agent")
        assert badges.nth(0).inner_text()==""
        assert badges.nth(2).inner_text()=="x2"
        assert badges.nth(3).locator("svg[data-icon=bot]").count()==1
        if locale=="en-US":
            assert badges.nth(3).get_attribute("aria-label")=="3 workers: Unknown agent 2, Codex 1"
        assert badges.nth(4).locator(".more").inner_text()=="+4"
        assert badges.nth(4).evaluate("n=>n.previousElementSibling.previousElementSibling.offsetWidth>=48")
        narrow.set_viewport_size({"width":700,"height":800})
        narrow.wait_for_function("document.querySelectorAll('.row .agent')[4].innerText.includes('+2')")
        narrow.evaluate("""async()=>{
          data.mail=data.mail.slice(3,9).map((m,i)=>({...m,agents:i?[]:["claude","claude"],workerCount:i===0?2:i===1?0:1}))
          await update()
        }""")
        working=narrow.get_by_role("button",name="Working" if locale=="en-US" else "進行中",exact=True)
        assert working.inner_text().endswith("7")
        assert working.get_attribute("data-tip")==("7 workers, 6 tasks" if locale=="en-US" else "7 位 worker，6 項工作")
        working.click()
        assert badges.count()==6
        narrow.evaluate('''async()=>{
          data.mail=[{...data.mail[0],workerCount:1,agents:['gemini']}]
          const at=Date.now()-60000
          data.recent=[{...data.mail[0],status:'done',updatedAt:at,doneAt:at,workerCount:2,
            completions:[{agent:'codex',at},{agent:'codex',at:at-1000}]}]
          await update()
        }''')
        assert working.inner_text().endswith('1')
        done=narrow.locator('footer nav button').last
        assert done.inner_text().endswith('2')
        done.click()
        assert narrow.locator('.row').count()==1 and badges.inner_text()=='x2'
        narrow.locator('footer nav button').first.click()
        assert narrow.locator('.row.in-progress').count()==1 and narrow.locator('.row').count()==1
        narrow.close()
    page.add_init_script("window.coldStart=true;window.details="+details)
    page.goto((Path(__file__).parent/"src/dashboard.html").resolve().as_uri())
    page.add_style_tag(content=".dark{--orca-background:#0a0a0a;--orca-card:#171717;--orca-foreground:#f0f0f0;--orca-muted-foreground:#acacac}")
    assert "讀取中" in page.locator("main").inner_text()
    assert not page.locator("form").count()
    page.evaluate("async()=>{coldStart=false;await update()}")
    def click(name):
        page.get_by_role("button",name=name,exact=True).first.click()
    def shot(name):
        assert page.evaluate("['body','main','header','section','.list','form'].every(s=>{const n=document.querySelector(s);return !n||n.scrollWidth<=n.clientWidth})"),name
        page.evaluate("()=>Promise.all(document.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished.catch(()=>{})))")
        page.screenshot(path=out/(name+".png"))
    page.locator(".mates input").nth(2).check()
    page.locator(".mates input").nth(0).check()
    failures=[]
    def check(name,expr):
        if not page.evaluate(expr): failures.append(name)
    stable="async()=>{const s=document.querySelector('form input');s.focus();await update();return document.activeElement===s&&s.checked}"
    check("引導焦點",stable)
    def scroll_shots(selector,name):
        area=page.locator(selector).first
        area.evaluate("n=>n.scrollTop=0")
        assert area.evaluate("n=>n.scrollHeight>n.clientHeight && getComputedStyle(n,'::-webkit-scrollbar').width==='12px'"),name
        box=area.bounding_box()
        page.mouse.move(1,1)
        shot("scroll-"+name)
        page.mouse.move(box["x"]+box["width"]-6,box["y"]+15)
        shot("thumb-"+name)
        page.mouse.move(1,1)
    def hover(selector,name):
        target=page.locator(selector).first
        target.hover()
        page.wait_for_timeout(180)
        print(name,target.evaluate("""n=>{let p=n.parentElement
          while(p.parentElement&&getComputedStyle(p).backgroundColor==='rgba(0, 0, 0, 0)')p=p.parentElement
          return [getComputedStyle(n).backgroundColor,getComputedStyle(p).backgroundColor]}"""))
        shot("hover-"+name)
    shot("guide1")
    assert page.evaluate("""async()=>{
      const input=document.querySelector('.mates input')
      data.bots[0].avatarKey='mascot:B1'
      await update()
      return input.checked && document.activeElement===input && document.querySelector('.mates img').src===icons.B1
    }""")
    shot("avatar-guide")
    page.evaluate("async()=>{data.bots[0].avatarKey='mascot:A1';await update()}")
    for theme in ["light","dark"]:
        page.evaluate("x=>document.documentElement.className=x",theme)
        page.set_viewport_size(dict(width=360,height=500))
        scroll_shots(".mates","guide-"+theme)
    page.set_viewport_size(dict(width=700,height=800))
    click("下一步")
    assert page.locator(".departments input").count()==5
    assert page.locator(".departments .crest").count()==3
    def check_crests(selector):
        page.locator(selector+" .crest").evaluate_all("ns=>Promise.all(ns.map(n=>n.decode()))")
        assert page.locator(selector+" .crest").evaluate_all("""nodes=>nodes.length===3&&
          nodes.every(n=>n.complete&&n.naturalWidth&&n.alt===''&&n.getAttribute('aria-hidden')==='true')""")
    check_crests(".departments")
    shot("guide2")
    page.locator(".departments input").first.click()
    for width in [320,360,619,620,700,1200]:
        for theme in ["light","dark"]:
            page.set_viewport_size(dict(width=width,height=800))
            page.evaluate("x=>document.documentElement.className=x",theme)
            assert page.locator("form").bounding_box()["width"]==width
            shot(f"guide2-{width}-{theme}")
    page.locator(".departments input").first.click()
    click("下一步")
    assert page.locator("input").count()==2 and not page.locator("input:checked").count()
    assert not page.get_by_text("全部顯示").count()
    for i in range(2): page.locator("input").nth(i).check()
    shot("guide3")
    click("進入船長室")
    assert page.evaluate("db.preferences.pins.join() === 'b2,b0' && db.preferences.done")
    check_crests(".heading")
    from PIL import Image
    geometry = '''()=>[...document.querySelectorAll('.pins button[data-order],nav button,section article:not(:has(.extraHeading + p.muted)),.split')].flatMap(n=>{
      const {x,y,width,height}=n.getBoundingClientRect()
      return [x,y,width,height]
    })'''
    for width in [320,596,700,1200]:
        page.set_viewport_size(dict(width=width,height=800))
        before=page.evaluate(geometry)
        shot(f"before-{width}")
        click("設定")
        after=page.evaluate(geometry)
        assert len(before)==len(after) and max(abs(a-b) for a,b in zip(before,after))<=1,(before,after)
        shot(f"after-{width}")
        pair=Image.new("RGB",(2*width,800))
        for i,name in enumerate(["before","after"]):
            pair.paste(Image.open(out/f"{name}-{width}.png"),(i*width,0))
        pair.save(out/f"pair-{width}.png")
        page.keyboard.press("Escape")
        assert page.locator(".settingsButton").evaluate("n=>document.activeElement===n")
    agents=page.locator(".row .agent")
    assert agents.nth(1).get_attribute("aria-label")=="3 位 worker：Codex 2、Claude 1"
    assert agents.nth(1).locator(".workerCount").all_text_contents()==["x2","x1"]
    assert agents.nth(1).locator("svg").count()==2
    assert agents.nth(2).locator("svg[data-icon=bot]").count()==1
    assert agents.nth(5).locator(".more").inner_text()=="+1"
    assert page.locator(".task .agent").count()>0
    page.locator(".row").first.focus()
    page.keyboard.press("Tab")
    assert page.locator(".tip").inner_text()=="3 位 worker：Codex 2、Claude 1"
    page.keyboard.press("Escape")
    tools=page.locator(".pins .iconButton")
    assert tools.count()==2
    assert tools.evaluate_all("""ns=>ns.every(n=>{
        const svg=n.querySelector('svg'), style=getComputedStyle(n)
        return n.offsetWidth===28 && n.offsetHeight===28 && style.borderWidth==='0px' &&
          n.dataset.tip===n.getAttribute('aria-label') && svg.getBoundingClientRect().width===16 &&
          Object.entries({'aria-hidden':'true',viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',
            'stroke-width':'2','stroke-linecap':'round','stroke-linejoin':'round'})
          .every(([k,v])=>svg.getAttribute(k)===v)
    })""")
    for theme in ["dark","light"]:
        page.evaluate("x=>document.documentElement.className=x",theme)
        page.mouse.move(1,1)
        if theme=="dark":
            assert page.evaluate("getComputedStyle(document.body).backgroundColor==='rgb(23, 23, 23)'")
        shot("icons-main-"+theme)
        agents.nth(1).hover()
        assert page.locator(".tip").inner_text()=="3 位 worker：Codex 2、Claude 1"
        for w in [320,700,1200]:
            page.set_viewport_size(dict(width=w,height=900))
            assert agents.nth(1).is_visible()
            assert agents.nth(3).locator("img").evaluate("n=>n.complete && n.naturalWidth>0")
            assert agents.nth(5).locator(".more").inner_text()==("+2" if w==320 else "+1")
            shot(f"agents-{w}-{theme}")
        page.set_viewport_size(dict(width=700,height=800))
        tools.last.hover()
        assert page.locator(".tip").inner_text()=="設定"
        shot("icons-hover-"+theme)
        tools.first.press("Enter")
        assert tools.first.get_attribute("aria-expanded")=="true"
        assert page.locator(".picker [aria-checked=true] svg").count()==2
        shot("icons-open-"+theme)
        page.keyboard.press("Escape")
        assert tools.first.evaluate("n=>document.activeElement===n")
        shot("icons-focus-"+theme)
        tools.last.press("Enter")
        crumb=page.locator(".breadcrumb")
        assert crumb.text_content().strip()=="船長室/設定",repr(crumb.text_content())
        assert crumb.bounding_box()["height"]==28
        assert crumb.locator("svg[data-icon=chevron-left]").count()==1
        shot("icons-settings-"+theme)
        crumb.get_by_role("button",name="船長室" if theme=="dark" else "返回").press("Enter")
        assert tools.last.evaluate("n=>document.activeElement===n")
    page.evaluate("async()=>{data.groups.push({id:'extra',name:'Demo',members:[],folderWorkspaceId:null});await update()}")
    page.set_viewport_size(dict(width=700,height=1000))
    for theme in ["light","dark"]:
        page.evaluate("x=>document.documentElement.className=x",theme)
        page.locator(".crest").last.evaluate("n=>n.decode()")
        assert page.locator(".crest").last.get_attribute("data-crest")=="general"
        shot("crests-"+theme)
    page.evaluate("async()=>{data.groupsFresh=false;await update()}")
    assert page.locator("section article").evaluate_all("ns=>ns.every(n=>n.offsetWidth>640)")
    page.evaluate("async()=>{data.groupsFresh=true;await update()}")
    page.evaluate("async()=>{data.groups.pop();await update()}")
    page.set_viewport_size(dict(width=700,height=800))
    check("徽章優先序與完整單字","""async()=>{
      for(const [name,expected] of Object.entries({
        "軟體":"dev","測試開發":"dev","DeV live video":"dev","影片":"video","影音":"video",
        "VIDEO 直播":"video","直播":"live","vTuBe":"live","LIVE":"live","device":"general",
        "delivery":"general","Demo":"general","live2":"general","Demo Live":"live"})){
        data.groups[0].name=name
        await update()
        if(document.querySelector('.heading .crest').dataset.crest!==expected)return false
      }
      return true
    }""")
    click("加人到最上面")
    page.locator(".picker button").nth(0).click()
    assert page.locator(".picker button").nth(2).is_disabled()
    page.locator(".picker button").nth(2).press("Enter")
    assert page.evaluate("db.preferences.pins.join()==='b2'")
    page.evaluate("window.failSave=true")
    page.locator(".picker button").nth(0).click()
    assert page.evaluate("db.preferences.pins.join()==='b2'")
    page.evaluate("window.failSave=false")
    page.locator(".picker button").nth(0).click()
    page.locator(".picker button").nth(1).click()
    assert page.evaluate("db.preferences.pins.join()==='b2,b0,b1'")
    check("加人清單改名","async()=>{data.bots[2].name='NewName';await update();return document.querySelector('.picker').innerText.includes('NewName')}")
    check("保留清單","async()=>{const p=document.querySelector('.picker');p.scrollTop=70;data.notice='demo';await update();return p.isConnected&&p.scrollTop===70}")
    page.keyboard.press("Escape")
    assert page.locator(".plus").evaluate("n=>document.activeElement===n")
    page.evaluate("async()=>{data.notice='';await update()}")
    page.evaluate('''async()=>{
        window.originalData=data
        const worker={sessionId:"s",worktreeId:"w",botName:null,title:"整理文件",state:"working",agent:"Agent",projectId:"p0",project:"Project 1"}
        const bot={...data.bots[2],name:"自由船員",avatarKey:null,workers:[{...worker,botName:"自由船員",sessionId:"other"}]}
        data={...data,bots:[bot,...data.bots.slice(0,2)],groups:[{id:"g",name:"Demo",members:[bot]}],unassigned:[worker],
          mail:["","自由船員"].map((botName,i)=>({key:"sample"+i,status:"needs-you",botName,text:"整理文件",updatedAt:1,open:{kind:"worker",sessionId:"s",worktreeId:"w"}}))}
        await update()
    }''')
    loose=page.locator(".ungrouped")
    assert loose.locator(".person").count()==2
    assert loose.locator("h3 .crest[data-crest=general]").count()==1
    page.evaluate("async()=>{data.groups.push({id:'empty',name:'Demo',members:[]});await update()}")
    for width in [320,459,460,619,620,700,960,1200]:
        page.set_viewport_size(dict(width=width,height=800))
        cards=page.locator("section article").evaluate_all("ns=>ns.map(n=>n.getBoundingClientRect().toJSON())")
        left=cards[:-2]
        assert len(left)==2 and left[0]["bottom"]<=left[1]["top"]
        assert all(c["x"]==left[0]["x"] for c in left),width
        assert cards[-1]["x"]==cards[-2]["x"]
        assert (cards[-2]["x"]>left[0]["x"])==(width>=620)
        for theme in ["light","dark"]:
            page.evaluate("x=>document.documentElement.className=x",theme)
            shot(f"groups-{width}-{theme}")
    page.set_viewport_size(dict(width=700,height=800))
    page.evaluate("async()=>{data.groups.pop();await update()}")
    assert loose.locator("h3[data-order]").count()==0
    assert page.locator("article.ungrouped + article .crewIcon").count()==1
    loose.locator(".person").first.press("Alt+ArrowDown")
    assert page.evaluate("db.preferences.ungroupedOrder.join()==='b1,b0'")
    loose.locator(".autoOrder").click()
    loose.locator(".person").first.drag_to(loose.locator(".person").last)
    assert page.evaluate("db.preferences.ungroupedOrder.join()==='b1,b0'")
    loose.locator(".autoOrder").click()
    loose.locator("h3").hover()
    assert page.locator(".tip").inner_text()=="還沒分到群組的 Bot"
    for theme in ["light","dark"]:
        page.evaluate("x=>document.documentElement.className=x",theme)
        shot("ungrouped-"+theme)
    page.evaluate("async()=>{data.groupsFresh=false;await update()}")
    assert loose.count()==0
    page.evaluate("async()=>{data.groupsFresh=true;data.groups[0].members.push(...data.bots.slice(1));await update()}")
    assert loose.count()==0
    page.evaluate("async()=>{data.groups[0].members.splice(1);await update()}")
    assert page.locator(".row .crewIcon").count()==1
    assert page.locator(".row").nth(1).locator(".icon").count()==1
    for mode in ["部門群組","全員集合","專案總覽"]:
        click(mode)
        crew=page.locator("section .crewIcon")
        assert crew.count()==1 and crew.evaluate("n=>n.complete&&n.naturalWidth>0")
        for theme in ["light","dark"]:
            page.evaluate("x=>document.documentElement.className=x",theme)
            crew.hover()
            assert page.locator(".tip").inner_text()=="沒有 Bot 負責的 Agent"
            page.screenshot(path=out/("crew-"+mode+"-"+theme+".png"))
    click("全員集合")
    page.evaluate("""async()=>{
        const [first,second,idle]=data.bots
        const extras=["010-資料","Beta","02-設計","測試","00-編輯","測試","01-工程","Alpha"]
            .map((name,i)=>({...idle,id:"demo"+i,name,workers:[]}))
        data.bots=[...extras.reverse(),{...first,name:"Zulu"},second]
        await update()
    }""")
    def everyone_ids():
        return page.locator("section article").evaluate_all("""cards=>cards.map(card=>
            card.querySelector('[data-portrait]')?.dataset.portrait ?? 'crew')""")
    active=["b2","b0","crew"]
    mixed=page.evaluate("""()=>data.bots.filter(b=>!b.workers.length && !/^0/.test(b.name))
        .sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant') || a.id.localeCompare(b.id)).map(b=>b.id)""")
    assert mixed.index("demo3") < mixed.index("demo5")
    for width in [596,700]:
        page.set_viewport_size(dict(width=width,height=950))
        assert everyone_ids()==active+["demo4","demo6","demo2","demo0"]+mixed
        page.mouse.move(0,0)
        page.screenshot(path=out/f"everyone-{width}.png",full_page=True)
    page.evaluate("async()=>{data.bots.find(b=>b.id==='demo0').name='03-資料';await update()}")
    page.evaluate("async()=>{data.bots.find(b=>b.id==='demo2').name='09-設計';await update()}")
    assert everyone_ids()==active+["demo4","demo6","demo0","demo2"]+mixed
    click("部門群組")
    page.evaluate("async()=>{data=originalData;await update()}")
    for width in [360,700]:
        page.set_viewport_size(dict(width=width,height=800))
        for theme in ["light","dark"]:
            page.evaluate("x=>document.documentElement.className=x",theme)
            assert page.get_by_role("separator").count()==1
            key=f"{width}-{theme}"
            shot(f"mail-{key}")
            bar=page.get_by_role("separator")
            bar.press("Home")
            shot("top-"+key)
            bar.press("End")
            shot("bottom-"+key)
            before=page.evaluate("db.preferences.split")
            box=bar.bounding_box()
            page.mouse.move(100,box["y"]+5)
            page.mouse.down()
            page.mouse.move(100,400)
            check("拖動保留","async()=>{const b=document.querySelector('.moving');data.notice='demo';await update();return b&&b.isConnected}")
            assert page.evaluate("db.preferences.split")==before
            shot("drag-"+key)
            page.mouse.up()
            assert page.evaluate("db.preferences.split")!=before
            bar.dblclick()
            assert page.evaluate("db.preferences.split")==0.6
            page.evaluate("async()=>{data.notice='';await update()}")
            for state in ["waiting","plain","unavailable","long","error","answered","missing","loading"]:
                page.evaluate("s=>{window.detail=s==='long'?null:s;window.long=s==='long'}",state)
                n=page.evaluate("calls['captain.detail']||0")
                page.locator(".row").nth(1).click()
                assert page.locator("dialog").is_visible()
                assert not page.locator(".detailBody img").count()
                body=page.locator(".detailBody").inner_text()
                if state in ["waiting","plain"]:
                    assert all(body.count(part)==1 for part in ["說明","題目？","選項一","選項二"])
                if state=="waiting":
                    assert "包含測試資料" in body and "其他建議？" in body
                if state=="unavailable":
                    assert "無法讀取內容，請按「去回覆」查看" in body and "題目？" not in body
                if state in ["answered","missing"]:
                    assert not page.locator(".row[data-key=k1]").count()
                    assert page.locator("dialog button:disabled").evaluate("n=>getComputedStyle(n).opacity")=="0.5"
                shot(state+"-"+key)
                if state=="long":
                    scroll_shots(".detailBody","dialog-"+key)
                    check("保留詳情位置","async()=>{const n=document.querySelector('.detailBody');n.scrollTop=120;data.notice='demo';await update();return n.scrollTop===120&&n.isConnected}")
                    page.evaluate("async()=>{data.mail[1].status='done';await update()}")
                    assert "不再需要" in page.locator("dialog").inner_text()
                    page.evaluate("async()=>{data.mail[1].status='needs-you';data.notice='';await update()}")
                if state=="error":
                    click("去回覆")
                    page.wait_for_function("window.last?.kind==='bot' && last.replyId==='demo'")
                elif state=="waiting":
                    page.mouse.click(1,1)
                elif state=="answered": click("關閉")
                else: page.keyboard.press("Escape")
                if state in ["answered","missing"]:
                    page.evaluate("async()=>await update()")
                assert not page.locator("dialog").count()
                assert page.evaluate("calls['captain.detail']")==n+1
            assert page.evaluate("calls['captain.cancel']>0 && document.activeElement.dataset.key==='k1'")
            assert page.locator("button[aria-pressed]").evaluate_all("""ns=>ns.every(n=>{
                const s=getComputedStyle(n)
                return s.borderWidth==='0px' && Number(s.fontWeight)<=500
            })""")
            page.locator("main>nav").screenshot(path=out/f"tabs-{key}.png")
            hover("main>nav button[aria-pressed=true]","selected-"+key)
            hover("main>nav button[aria-pressed=false]","tab-"+key)
            scroll_shots(".list","mail-"+key)
            page.set_viewport_size(dict(width=width,height=520))
            scroll_shots("section","tree-"+key)
            page.set_viewport_size(dict(width=width,height=800))
            click("加人到最上面")
            shot(f"picker-{width}-{theme}")
            page.set_viewport_size(dict(width=width,height=480))
            scroll_shots(".picker","picker-"+key)
            page.set_viewport_size(dict(width=width,height=800))
            page.keyboard.press("Escape")
            for target in ["task","row"]:
                page.locator("."+target).first.hover()
                assert page.locator("."+target).first.evaluate("n=>getComputedStyle(n).boxShadow==='none'")
                hover("."+target,target+"-"+key)
            click("設定")
            assert page.locator(".top button svg").count()==1
            assert page.locator(".chip button svg").count()>0
            check("設定焦點","async()=>{await update();return document.activeElement.matches('button')}")
            click("部門群組")
            assert page.locator(".mark").count()==3
            for panel in [320,459,460,619,620,960,1200,width]:
                page.set_viewport_size(dict(width=panel,height=800))
                shot(f"settings-{panel}-{theme}")

            page.locator("footer .mark").scroll_into_view_if_needed()
            shot(f"settings-inbox-{width}-{theme}")
            switches=page.locator(".grouped input")
            assert switches.count()==5
            switches.first.click()
            assert page.evaluate("db.preferences.hiddenGroups.join()==='g0'")
            hover(".grouped .choice","switch-"+key)
            shot(f"partial-{width}-{theme}")
            for index in range(2):
                switches.nth(index).screenshot(path=out/f"switch-{index}-{key}.png")
            page.set_viewport_size(dict(width=width,height=1400))
            shot("full-"+key)
            for index in range(2):
                switches.nth(index).evaluate("n=>n.style.zoom=3")
            shot("zoom-"+key)
            switches.evaluate_all("ns=>ns.forEach(n=>n.style.zoom='')")
            page.set_viewport_size(dict(width=width,height=520))
            scroll_shots("section","settings-"+key)
            page.set_viewport_size(dict(width=width,height=800))
            switches.nth(1).click()
            switches.nth(2).click()
            shot(f"off-{width}-{theme}")
            click("返回")
            assert not page.locator(".heading").count()
            assert page.locator(".ungrouped .person").count()==1
            assert page.locator(".ungrouped .person").get_attribute("data-key")=="b12"
            shot(f"hidden-{width}-{theme}")
            click("去設定")
            for index in range(3): switches.nth(index).click()
            click("重新設定船長室")
            shot(f"reset-{width}-{theme}")
            click("取消")
            click("返回")
    assert page.locator("time").nth(6).inner_text()=="—"
    page.evaluate("async()=>{data.mail[1].open={kind:'worker',sessionId:'demo'};await update()}")
    page.locator(".row").nth(1).click()
    page.wait_for_function("window.last?.kind==='worker'&&!document.querySelector('dialog')")
    page.evaluate("async()=>{data.mail[1].open={kind:'bot',botName:'demo'};await update()}")
    assert "3 位 worker" in page.locator(".row").nth(1).get_attribute("data-tip")
    assert page.locator(".row").count()==20
    for width in [360,700,960]:
        page.set_viewport_size(dict(width=width,height=800))
        for theme in ["light","dark"]:
            page.evaluate("x=>document.documentElement.className=x",theme)
            for i,name in enumerate(["部門群組","全員集合","專案總覽"]):
                click(name)
                assert page.locator(".crest").count()==(4 if i==0 else 0)
                shot(f"{width}-{theme}-{i}")
            hover(".projectLink.muted",f"project-{width}-{theme}")
            page.locator(".projectLink.muted").first.click()
            page.wait_for_function("window.last?.workspaceId==='main5'")
            page.locator(".projectLink.heading").first.click()
            page.wait_for_function("window.last?.workspaceId==='main0'")
    click("部門群組")
    page.set_viewport_size(dict(width=320,height=680))
    page.evaluate("window.detail='waiting'")
    page.locator(".row").nth(1).click()
    shot("detail-320")
    page.keyboard.press("Escape")
    page.set_viewport_size(dict(width=1000,height=800))
    page.evaluate("window.detail='waiting'")
    page.locator(".row").nth(1).click()
    shot("detail-1000")
    click("關閉")
    bar.press("ArrowUp")
    assert 0.55 < page.evaluate("db.preferences.split") < 0.57
    box=bar.bounding_box()
    page.mouse.move(100,box["y"]+5)
    page.mouse.down()
    page.mouse.move(100,365)
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    page.mouse.up()
    assert not page.locator(".moving").count()
    page.evaluate("window.failSave=true")
    bar.press("Home")
    assert page.locator("section").evaluate("n=>n.offsetHeight") == 120
    assert "無法儲存分隔線位置" in page.locator("aside").inner_text()
    page.evaluate("window.failSave=false")
    bar.dblclick()
    pins = page.locator(".pins button[data-order]")
    assert pins.count() >= 2
    before = page.evaluate("db.preferences.pins")
    page.evaluate("window.last=null")
    split_before=page.evaluate("db.preferences.split")
    height=page.locator("section").evaluate("n=>n.offsetHeight")
    bar.hover()
    page.mouse.down()
    box=bar.bounding_box()
    page.mouse.move(box["x"]+20,box["y"]-40)
    assert page.locator("section").evaluate("n=>n.offsetHeight")!=height
    page.keyboard.press("Escape")
    page.mouse.up()
    assert page.locator("section").evaluate("n=>n.offsetHeight")==height
    assert page.evaluate("db.preferences.split")==split_before
    pins.first.hover()
    page.mouse.down()
    pins.nth(1).hover()
    page.keyboard.press("Escape")
    assert not page.locator(".dropLine").count()
    page.wait_for_timeout(80)
    page.mouse.up()
    assert page.evaluate("last===null") and page.evaluate("db.preferences.pins")==before
    pins.first.hover()
    page.mouse.down()
    pins.nth(1).hover()
    page.evaluate("async()=>{data.notice='更新';await update()}")
    assert page.locator(".dropLine").is_visible()
    shot("drag-pins")
    page.mouse.up()
    assert page.evaluate("last===null")
    assert page.evaluate("db.preferences.pins") == [before[1],before[0],*before[2:]]
    pins.first.press("Alt+ArrowRight")
    assert page.evaluate("db.preferences.pins") == before
    headings=page.locator(".heading")
    headings.first.press("Alt+ArrowDown")
    assert page.evaluate("db.preferences.groupOrder[0]")=="g1"
    headings.nth(1).press("Alt+ArrowUp")
    assert "Demo Live" in headings.first.inner_text()
    headings.first.drag_to(headings.nth(1))
    assert page.evaluate("db.preferences.groupOrder[0]") == "g1"
    click("設定")
    assert "Demo Video" in page.locator(".grouped article").first.inner_text()
    click("返回")
    people=page.locator(".person")
    people.first.drag_to(people.nth(4))
    assert page.evaluate("!db.preferences.memberOrder?.g1")
    people.first.drag_to(people.nth(1))
    assert page.evaluate("db.preferences.memberOrder.g1[0]") == "b6"
    page.locator(".autoOrder").first.click()
    click("設定")
    for theme in ["light","dark"]:
        page.evaluate("x=>document.documentElement.className=x",theme)
        shot("reset-order-"+theme)
    click("恢復部門原本順序")
    assert not page.get_by_text("恢復部門原本順序").count()
    assert page.evaluate("db.preferences.groupOrder.length===0")
    click("返回")
    assert "Demo Live" in headings.first.inner_text()
    page.evaluate("async()=>{data.groups.push(...Array.from({length:25},(_,i)=>({id:'extra'+i,name:'Team '+i,members:[],folderWorkspaceId:null})));await update()}")
    area=page.locator("section")
    area.evaluate("n=>n.scrollTop=0")
    headings.first.hover()
    page.mouse.down()
    rect=area.bounding_box()
    page.mouse.move(rect["x"]+60,rect["y"]+rect["height"]-6)
    page.wait_for_function("document.querySelector('section').scrollTop>40",timeout=2000)
    page.keyboard.press("Escape")
    page.mouse.up()
    assert page.evaluate("db.preferences.groupOrder.length===0")
    # 游標留在原處，捲動後放置線和實際儲存的目標都要跟著變。
    area.evaluate("n=>n.scrollTop=0")
    headings.first.hover()
    page.mouse.down()
    x,y=rect["x"]+60,rect["y"]+100
    page.mouse.move(x,y)
    target=headings.nth(4)
    target_id=target.get_attribute("data-key")
    area.evaluate("(n,d)=>n.scrollTop+=d",target.bounding_box()["y"]+8-y)
    page.wait_for_function('''() => {
        const line=document.querySelector(".dropLine")
        const card=document.querySelectorAll(".heading")[4].closest("article")
        return !line.hidden && Math.abs(line.getBoundingClientRect().top-card.getBoundingClientRect().bottom)<1
    }''',timeout=2000)
    shot("scroll-drop")
    page.mouse.up()
    assert page.evaluate("db.preferences.groupOrder.slice(3,5)")==[target_id,"g0"]
    click("設定")
    click("恢復部門原本順序")
    click("返回")
    page.evaluate("async()=>{data.groups.splice(3);await update()}")
    for selector,kind in [(".pins button","bot"),(".heading","group"),(".task","worker")]:
        page.locator(selector).first.click()
        page.wait_for_function("k=>window.last?.kind===k",arg=kind)
    click("等我回覆")
    page.locator(".row").first.click()
    click("專案總覽")
    assert page.locator(".row").count()==2
    click("剛完成")
    page.locator(".row").first.click()
    page.wait_for_selector(".row.muted")
    assert page.locator(".row.muted").count()==1 and page.locator(".row").count()==3
    click("全部")
    click("部門群組")
    def check_waiting(state):
        page.locator(".list").evaluate("n=>n.scrollTop=0")
        shot(state)
        check(state+" 列與圖示顏色","""()=>{
            const row=document.querySelector('.row.needs-you')
            const expected=getComputedStyle(document.querySelector(data.countStatus==='live'?'.alert':'.row.in-progress')).color
            return [row,row.querySelector('i')].every(n=>getComputedStyle(n).color===expected)
        }""")
    check_waiting("live")
    check("只改時間不重畫","async()=>{const n=document.querySelector('.row');n.focus();data.mail[0].updatedAt=Date.now()-60000;await update();return document.activeElement===n&&n.querySelector('time').textContent==='1 分鐘前'}")
    check("即時紅圈","document.querySelector('footer b')?.textContent==='2'")
    check("捲動","async()=>{document.querySelector('.list').scrollTop=120;await update();return document.querySelector('.list').scrollTop===120}")
    check("捲動錨點","async()=>{const list=document.querySelector('.list');list.scrollTop=120;await update();const n=document.querySelector('.list');void n.offsetHeight;n.firstChild.style.height='18px';void n.offsetHeight;const y=n.scrollTop;n.firstChild.style.height='';return y===120}")
    check("心跳版本","async()=>{const beat=[...intervals.keys()][0],n=calls['captain.snapshot'];await beat();if(calls['captain.snapshot']!==n)return false;window.version=2;await beat();window.version=1;return calls['captain.snapshot']===n+1}")
    check("頭像重試與去重","""async()=>{
        data.bots[0].avatarKey='upload:1'
        await update()
        await update()
        const [fn,ms]=[...delays][0]||[]
        if(ms!==5000)return false
        delays.delete(fn)
        await fn()
        await update()
        return calls['captain.avatar']===2
    }""")
    check("過期失敗","async()=>{data.mail[2].settledAt=Date.now()-604790000;await update();const now=Date.now;Date.now=()=>now()+20000;await [...intervals.keys()][0]();Date.now=now;return !document.querySelector('.failed')}")
    page.evaluate("async()=>{data.countStatus='stale';data.notice='資料已過期，顯示上次結果';await update()}")
    check_waiting("stale")
    check("舊數字","!document.querySelector('footer b')&&document.querySelector('footer nav').innerText.includes('舊')")
    page.evaluate("async()=>{data.notice='資料不完整';data.countStatus='unknown';await update()}")
    check_waiting("unknown")
    page.evaluate("async()=>{data.notice='';data.bots=data.bots.slice(1);data.botsReady=false;await update()}")
    check("尚未讀到 Bot","!document.querySelector('header').innerText.includes('重新選擇')")
    page.evaluate("async()=>{data.botsReady=true;data.countStatus='live';await update()}")
    check("部分遺失","document.querySelector('header').innerText.includes('部分大副')")
    page.evaluate("async()=>{data.bots=data.bots.slice(2);await update()}")
    shot("missing")
    check("大副遺失","document.querySelector('header').innerText.includes('重新選擇')")
    page.evaluate("async()=>{data.mail=[];data.countStatus='unknown';await update()}")
    shot("unknown-empty")
    check("未知","document.querySelector('footer nav').innerText.includes('?')&&document.querySelector('.list').innerText.includes('資料不完整')")
    page.set_viewport_size(dict(width=320,height=680))
    assert page.locator("body").evaluate("n=>n.scrollWidth===320")
    check("無 Bot 標示","async()=>{data.mail=[{key:'test',status:'needs-you',botName:'',text:'Demo'}];await update();return document.querySelector('.row').textContent.includes('自由船員')}")
    page.evaluate("async()=>{data={countStatus:'live',groups:[],bots:[],unassigned:[],mail:[]};await update()}")
    shot("empty")
    check("空清單內距","document.querySelector('.list p').getBoundingClientRect().left>0")
    page.evaluate("async()=>{data.invalid={field:undefined};await update()}")
    check("紀錄送至 worker","faults.some(f=>f.source==='refresh'&&f.code==='invalid_result')")
    assert not any("private-fixture" in e for e in errors)
    shot("error")
    check("退避","async()=>{for(const ms of [5000,10000,20000,40000,60000,60000]){const [fn,d]=[...delays][0]||[];if(d!==ms)return false;delays.delete(fn);await fn()}return true}")
    check("持續失敗只記一次","""async()=>{
        const retry=async()=>{const [fn]=delays.keys();delays.delete(fn);await fn()}
        for(let i=0;i<60;i++)await retry()
        const count=()=>faults.filter(f=>f.source==='refresh'&&f.code==='invalid_result').length
        if(count()!==1)return false
        delete data.invalid;await retry()
        window.failFault=true;data.invalid={field:undefined};await update()
        await retry()
        return count()===2&&!JSON.stringify(faults).includes("private-fixture")
    }""")
    check("隱藏","()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));return !intervals.size&&!delays.size}")
    page.evaluate("async()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));await Promise.resolve()}")
    check("卸載","()=>{dispatchEvent(new Event('pagehide'));return !intervals.size&&!delays.size}")
    english=browser.new_page(locale="en-US",viewport={"width":320,"height":680})
    english.add_init_script(bridge+"window.orca=checked({storage:{get:async()=>null},plugin:{on(){},request:async()=>({bots:[],groups:[],mail:[],unassigned:[]})}})")
    english.goto(page.url)
    english.get_by_text("Choose first mate",exact=False).first.wait_for()
    page.set_viewport_size(dict(width=320,height=680))
    assert page.locator("body").evaluate("n=>n.scrollWidth===320")
    page.goto("about:blank")
    page.goto((Path(__file__).parent/"src/dashboard.html").resolve().as_uri()+"#bad")
    page.wait_for_selector(".heading")
    assert page.evaluate("db.preferences.pins.join()==='b1' && !db.preferences.done && !Object.keys(db.preferences.memberOrder).length")
    page.goto("about:blank")
    page.goto((Path(__file__).parent/"src/dashboard.html").resolve().as_uri()+"#legacy")
    assert page.wait_for_selector(".heading")
    assert page.evaluate("db.preferences.hiddenGroups.length===0&&db.preferences.split===0.6")
    click("設定")
    assert page.evaluate("db.preferences.pins.join()==='b1,b2'&&!db.preferences.done")
    page.evaluate("""()=>{
      window.setAvatar=async key=>{data.bots[1].avatarKey=key;await update()}
      window.avatarReply=v=>new Promise(resolve=>window.deliver=resolve)
      window.shows=icon=>{
        const nodes=[...document.querySelectorAll('[data-portrait=b1]')]
        return nodes.length>0&&nodes.every(n=>n.src===icons[icon])
      }
      window.retryAvatar=async()=>{
        const [fn,ms]=[...delays].find(([fn])=>fn!==readDuetSetup)
        delays.delete(fn)
        await fn()
        return ms
      }
    }""")
    for width,theme in [(360,"light"),(700,"dark")]:
        page.set_viewport_size(dict(width=width,height=620))
        page.evaluate("x=>document.documentElement.className=x",theme)
        key=f"{width}-{theme}"
        page.evaluate("""async()=>{
          window.avatarReply=v=>new Promise(resolve=>window.deliver=resolve)
          await setAvatar('mascot:B1')
        }""")
        page.locator("section input").first.focus()
        page.evaluate("document.querySelector('section').scrollTop=36")
        shot("avatar-before-"+key)
        assert page.evaluate("""async()=>{
          const focused=document.activeElement, form=document.querySelector('section')
          await setAvatar('demo-a')
          return shows('B1')&&document.querySelector("section").scrollTop===36&&document.activeElement.matches("section input")
        }""")
        page.evaluate("deliver({dataUrl:icons.D1})")
        page.wait_for_function("shows('D1')")
        shot("avatar-upload-"+key)
        page.evaluate("async()=>{data.bots[1].name='Demo '+innerWidth;await update()}")
        assert page.locator(".chip").first.inner_text().startswith("Demo "+str(width))
        assert page.evaluate("document.activeElement===document.querySelector('section input')&&document.querySelector('section').scrollTop===36")
        click("加人到最上面")
        page.locator(".picker button").nth(1).focus()
        page.evaluate("""async()=>{
          window.picker=document.querySelector('.picker')
          window.focused=document.activeElement
          window.avatarReply=async()=>({dataUrl:'data:image/png;base64,AA=='})
          await setAvatar('demo-b')
        }""")
        page.wait_for_function("[...delays.keys()].filter(fn=>fn!==readDuetSetup).length===1")
        assert page.evaluate("shows('D1')&&picker.isConnected&&document.activeElement===focused")
        page.evaluate("()=>{window.avatarReply=async v=>({dataUrl:v.reload?icons.E1:icons.A1})}")
        assert page.evaluate("retryAvatar()")==5000
        assert page.evaluate("shows('E1')&&picker.isConnected&&document.activeElement===focused")
        shot("avatar-picker-"+key)
        page.evaluate("""async()=>{
          window.avatarReply=v=>new Promise(resolve=>window.deliver=resolve)
          await setAvatar('late')
          await setAvatar('mascot:F1')
          deliver({dataUrl:icons.A1})
        }""")
        assert page.evaluate("shows('F1')&&picker.isConnected")
        page.keyboard.press("Escape")
        shot("avatar-builtin-"+key)
        click("返回")
        page.evaluate("async()=>{window.avatarReply=async()=>({dataUrl:icons.B1});await setAvatar('demo-a')}")
        page.wait_for_function("shows('B1')")
        shot("avatar-main-"+key)
        click("設定")
    page.set_viewport_size(dict(width=320,height=680))
    page.evaluate("window.failSave=true")
    page.locator(".grouped input").last.click()
    assert page.locator(".grouped input").last.is_checked()
    page.locator("footer .mark").click()
    assert page.locator("footer .mark").get_attribute("aria-pressed")=="false"
    page.evaluate("window.failSave=false")
    page.locator(".grouped input").first.click()
    click("返回")
    check("改名與新部門","""async()=>{
      data.groups[0].name='Renamed'
      data.groups.push({id:'new',name:'New',members:[],folderWorkspaceId:null})
      await update()
      return document.querySelectorAll('.heading').length===3&&!document.querySelector('section').innerText.includes('Renamed')
    }""")
    page.evaluate("async()=>{data.groups=[];await update()}")
    click("設定")
    page.locator(".mark").first.click()
    assert page.evaluate("db.preferences.hiddenGroups.join()==='g0'")
    page.evaluate("window.failSave=false;window.failDelete='preferences'")
    click("重新設定船長室")
    click("確認重新設定")
    assert page.evaluate("db.seen.demo&&db.preferences.pins.length===2")
    page.evaluate("window.failDelete=null")
    click("確認重新設定")
    assert page.evaluate("Object.keys(db).join()==='other'")
    assert page.locator(".mates input").count()==13
    page.goto("about:blank")
    page.goto((Path(__file__).parent/"src/dashboard.html").resolve().as_uri()+"#restore")
    page.wait_for_selector(".row")
    assert page.locator(".list").evaluate("n=>n.scrollTop")==52
    assert page.locator("section").evaluate("n=>n.scrollTop")==40
    assert page.locator(".pins button:not(.duetBadge)").nth(1).get_attribute("aria-pressed")=="true"
    assert page.evaluate("typeof window.duetMate==='string' && window.duetMate.length>0 && !!document.querySelector('.pins .chip .duetBadge')")
    assert page.locator(".row.in-progress").count()==14
    page.locator(".pins button").first.click()
    page.wait_for_function("window.last?.view.mode===1 && last.view.filter==='in-progress' && last.view.activeId==='b1' && last.view.list===52 && last.view.tree===40")
    assert page.evaluate("!('view' in db.preferences)&&!('view' in db)")
    # The badge's failure reason: a row under the header (role=status, always present, no height while empty). For
    # every language's own no-workspace text, at a narrow and a wide panel, the reason must be inside the window and
    # between the header and the nav, must not be clipped by any ancestor, and must not move the header, pins, badge
    # or settings button. Success, a badge change and the next click clear or replace it.
    reasons = json.loads(subprocess.check_output([node, "--input-type=module", "-"], input=r"""
import { duetText } from './src/status-label.ts'
const locales = ['en', 'zh', 'zh-Hant', 'ko', 'ja', 'es', 'fr', 'pt', 'ru', 'tr', 'de']
console.log(JSON.stringify(locales.map((l) => duetText(l, 'noWorkspace'))))
""", encoding="utf8", cwd=str(Path(__file__).parent)))
    assert len(reasons)==11 and all(reasons),reasons
    FIT="n=>{const r=n.getBoundingClientRect();const h=document.querySelector('header').getBoundingClientRect();const nav=document.querySelector('nav').getBoundingClientRect();if(!(r.top>=h.bottom-0.5&&r.bottom<=nav.top+0.5))return 'outside header and nav';if(r.left<-0.5||r.right>innerWidth+0.5||r.bottom>innerHeight)return 'outside window';if(n.scrollWidth>n.clientWidth+1)return 'text cut';let p=n.parentElement;while(p&&p!==document.body){if(getComputedStyle(p).overflow!=='visible'){const b=p.getBoundingClientRect();if(r.left<b.left-0.5||r.right>b.right+0.5||r.top<b.top-0.5||r.bottom>b.bottom+0.5)return 'clipped by '+p.tagName}p=p.parentElement}return ''}"
    boxes=lambda: duet.evaluate("()=>[...document.querySelectorAll('header,.pins button:not(.duetBadge),.pins .chip,.duetBadge,.settingsButton')].map(n=>{const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round)})")
    for width in (320, 900):
        for text in reasons:
            duet=browser.new_page(locale="zh-TW",viewport=dict(width=width,height=800))
            duet.add_init_script(fixture+";window.duetReply={ok:false,message:'noWorkspace',text:"+json.dumps(text)+",state:'off'}")
            duet.goto((Path(__file__).parent/"src/dashboard.html").resolve().as_uri()+"#saved")
            duet.wait_for_selector(".duetBadge")
            before=boxes()
            status=duet.locator(".duetReason")
            assert status.count()==1 and status.get_attribute("role")=="status",(width,text)
            assert duet.evaluate("document.querySelector('.duetReason').getBoundingClientRect().height")==0,(width,text)
            duet.locator(".duetBadge").first.click()
            duet.wait_for_function("document.querySelector('.duetReason')?.textContent.length>0")
            assert status.is_visible(),(width,text)
            assert status.evaluate(FIT)=="",(width,text,status.evaluate(FIT))
            assert boxes()==before,("another element moved",width,text,before,boxes())
            duet.close()
    # The badge hangs on the first mate's avatar. A click on the avatar away from the badge still opens the first mate
    # and never the channel; a click on the badge only opens the channel; in edit mode (where the badge is not shown)
    # the remove button is the element under the pointer and removes the first mate.
    for width in (320, 900):
        duet=browser.new_page(locale="zh-TW",viewport=dict(width=width,height=800))
        duet.add_init_script(fixture+";window.duetReply={ok:true,state:'starting'}")
        duet.goto((Path(__file__).parent/"src/dashboard.html").resolve().as_uri()+"#saved")
        duet.wait_for_selector(".duetBadge")
        # The badge hangs on the avatar image's lower-right corner. The button is wider (it holds the name), so measure the image.
        avatar=duet.locator(".pins .chip > button:not(.duetBadge) img, .pins .chip > button:not(.duetBadge) .icon").first
        badge=duet.locator(".chip > .duetBadge").first
        ab=avatar.bounding_box(); bb=badge.bounding_box()
        assert ab and bb,(width,ab,bb)
        assert bb["x"]+bb["width"]>ab["x"]+ab["width"]-2 and bb["y"]+bb["height"]>ab["y"]+ab["height"]/2,("badge not on the lower-right corner",width,ab,bb)
        # The badge must not cover the avatar's centre: that click opens the first mate, never the channel.
        ax,ay=ab["x"]+ab["width"]/2,ab["y"]+ab["height"]/2
        assert not (bb["x"]<=ax<=bb["x"]+bb["width"] and bb["y"]<=ay<=bb["y"]+bb["height"]),("badge covers the avatar centre",width,ab,bb)
        topmost=lambda x,y,sel: duet.evaluate("([x,y,s])=>{const e=document.elementFromPoint(x,y);return !!e&&!!e.closest(s)}",[x,y,sel])
        assert topmost(ax,ay,'.pins .chip > button:not(.duetBadge)'),("avatar centre not reachable",width)
        duet.evaluate("()=>{window.__last=window.last;window.__opens=window.duetOpenCalls||0}")
        duet.mouse.click(ax,ay)
        duet.wait_for_function("window.last&&window.last!==window.__last")
        assert duet.evaluate("window.last.kind==='bot'"),("avatar click did not open the first mate",width)
        assert duet.evaluate("(window.duetOpenCalls||0)===window.__opens"),("avatar click opened the channel",width)
        cx,cy=bb["x"]+bb["width"]/2,bb["y"]+bb["height"]/2
        assert topmost(cx,cy,'.duetBadge'),("badge centre is covered by something else",width)
        duet.evaluate("()=>{window.__last=window.last;window.__opens=window.duetOpenCalls||0}")
        duet.mouse.click(cx,cy)
        duet.wait_for_function("(window.duetOpenCalls||0)===window.__opens+1")
        assert duet.evaluate("window.last===window.__last"),("badge click also opened the first mate",width)
        duet.locator(".settingsButton").click()
        duet.wait_for_selector(".pins .chip .flat")
        assert duet.locator(".chip > .duetBadge").count()==0,("badge shown in edit mode",width)
        remove=duet.locator(".pins .chip .flat").first
        rb=remove.bounding_box()
        assert rb and topmost(rb["x"]+rb["width"]/2,rb["y"]+rb["height"]/2,'.pins .chip .flat'),("remove button not reachable in edit mode",width,rb)
        before=duet.evaluate("db.preferences.pins.length")
        if before>1:
            remove.click()
            duet.wait_for_function(f"db.preferences.pins.length==={before-1}")
        duet.close()
    duet=browser.new_page(locale="zh-TW",viewport=dict(width=320,height=800))
    duet.add_init_script(fixture+";window.duetReply={ok:false,message:'noWorkspace',text:'REASON-NO-WORKSPACE-測試',state:'off'}")
    duet.goto((Path(__file__).parent/"src/dashboard.html").resolve().as_uri()+"#saved")
    duet.wait_for_selector(".duetBadge")
    duet.locator(".duetBadge").first.click()
    duet.wait_for_function("document.querySelector('.duetReason')?.textContent==='REASON-NO-WORKSPACE-測試'")
    duet.evaluate("document.activeElement?.blur()")
    duet.locator(".duetBadge").first.focus()
    assert duet.locator(".duetReason").is_visible()
    duet.evaluate("window.duetReply={ok:false,message:'noWorkspace',text:'很長的原因'.repeat(40),state:'off'}")
    duet.locator(".duetBadge").first.click()
    duet.wait_for_function("document.querySelector('.duetReason')?.textContent.length>=200")
    assert duet.locator(".duetReason").evaluate(FIT)=="",duet.locator(".duetReason").evaluate(FIT)
    duet.evaluate("window.duetReply={ok:true,state:'starting'}")
    duet.locator(".duetBadge").first.click()
    duet.wait_for_function("!document.querySelector('.duetReason').textContent")
    assert duet.locator(".duetReason").is_hidden()
    assert duet.evaluate("document.querySelector('.duetReason').getBoundingClientRect().height")==0
    duet.evaluate("window.duetReply={ok:false,message:'noWorkspace',text:'再次失敗',state:'off'}")
    duet.locator(".duetBadge").first.click()
    duet.wait_for_function("document.querySelector('.duetReason')?.textContent==='再次失敗'")
    duet.evaluate("otherListeners['captain.duet']({state:'starting'})")
    duet.wait_for_function("!document.querySelector('.duetReason').textContent")
    # An empty reason row must not stay visible: no text, no button, no child, not visible.
    duet.evaluate("otherListeners['captain.duet']({state:'starting',confirm:null,notice:null})")
    assert not duet.locator(".duetReason").is_visible(),"empty reason row stays visible"
    assert duet.evaluate("document.querySelector('.duetReason').children.length")==0,"empty reason row keeps a child"
    # The confirm button in the reason row shows its own focus ring, normally and in forced colours.
    duet.evaluate("otherListeners['captain.duet']({state:'missing',confirm:'keep',notice:null})")
    duet.wait_for_selector(".duetReason button")
    duet.evaluate("otherListeners['captain.duet']({state:'starting',confirm:null,notice:null})")
    # Reopening the dashboard must not show an off badge before the first snapshot.
    waiting=browser.new_page(locale='zh-TW',viewport=dict(width=320,height=800))
    waiting.add_init_script(fixture.replace('if(k==="captain.duet.state")return {state:"off"};',
        'if(k==="captain.duet.state")return new Promise(resolve=>window.resumeDuet=resolve);'))
    waiting.goto((Path(__file__).parent/"src/dashboard.html").resolve().as_uri()+"#saved")
    waiting.wait_for_selector(".duetBadge")
    assert waiting.locator('.duetBadge').first.get_attribute('data-duet')=='starting'
    waiting.evaluate("resumeDuet({state:'off'})")
    waiting.wait_for_selector('.duetBadge[data-duet="off"]')
    waiting.close()
    # Drive the real channel with a local host and replay its events in publication order.
    import subprocess
    events,normal=json.loads(subprocess.check_output([node,"--no-warnings","--input-type=module","-e",r'''
      import {registerHooks} from 'node:module'
      registerHooks({resolve(specifier,context,next){
        return next(['./duet-state','./duet-guard'].includes(specifier)?specifier+'.ts':specifier,context)
      }})
      const {createDuetChannel}=await import('./src/duet-channel.ts')
      const events=[], normal=[]
      let line='', closed=false
      const c=createDuetChannel({
        storageGet:async()=>null,storageSet:async()=>{},post:p=>events.push(p),
        orcaPath:()=>'/fake',writeGuard:()=>({dir:'virtual',settings:'virtual/settings.json'}),
        wait:()=>new Promise(()=>{}),
        call:async m=>({
          'settings.get':{settings:{duetWorkspace:'w',duetBossBot:'example'}},
          'workspace.list':{workspaces:[{id:'1',name:'w'}]},
          'terminal.list':{terminals:[{id:'1'}],truncated:false},
          'terminal.read':{lines:[line]},
          'terminal.create':{terminalId:'1'},'terminal.close':{closed}
        })[m]
      })
      const snapshot=async()=>normal.push({state:await c.refresh(),...await c.panelNow()})
      await snapshot()
      await c.open()
      await snapshot()
      line='Trust this folder?'
      await snapshot()
      line='https://claude.ai/code/live'
      await snapshot()
      closed=true
      await c.close()
      await snapshot()
      events.length=0
      closed=false
      await c.open()
      await c.close()
      console.log(JSON.stringify([events,normal]))
    '''],cwd=Path(__file__).parent))
    assert len(normal)==5
    for theme in ['light','dark']:
        duet.evaluate('v=>document.documentElement.className=v',theme)
        colors=[]
        for i,(event,look,text) in enumerate(zip(normal,['off','starting','waiting','ready','off'],
                ['未開','啟動中','等你回答','已連線','未開'])):
            duet.evaluate("p=>otherListeners['captain.duet'](p)",event)
            badge=duet.locator('.duetBadge').first
            assert badge.get_attribute('data-duet')==look
            assert text in badge.get_attribute('aria-label')
            color=badge.locator('.duetDot').evaluate('n=>getComputedStyle(n).backgroundColor')
            colors.append(color)
            reason=duet.locator('.duetReason')
            assert reason.locator('.duetConfirm,.duetConfirmNote').count()==0
            if look=='waiting':
                assert '↓ 選 Yes' in reason.inner_text() and 'Enter' in reason.inner_text()
            else:
                assert reason.inner_text().strip()==('' if look=='off' else '關閉')
            if look=='starting':
                assert badge.locator('.duetDot').evaluate('n=>getComputedStyle(n).outlineStyle')=='dashed'
            assert reason.locator('.duetClose').count()==int(look!='off')
            assert not reason.evaluate("n=>n.classList.contains('alert')")
            duet.screenshot(path=out/f'duet-{theme}-{i}-{look}.png')
        assert len(set(colors))==4 and colors[0]==colors[-1],colors
        assert colors[2:4]==['rgb(216, 150, 20)','rgb(46, 158, 91)'],colors
    duet.evaluate("window.duetReply={ok:false,text:'PREVIOUS-CLOSED',state:'off',canClose:false,notice:null,confirm:null}")
    duet.locator('.duetBadge').first.click()
    duet.wait_for_function("document.querySelector('.duetReason').innerText.includes('PREVIOUS-CLOSED')")
    duet.evaluate("p=>otherListeners['captain.duet'](p)",normal[1])
    assert 'PREVIOUS-CLOSED' not in duet.locator('.duetReason').inner_text()
    assert events[-1]['notice']=='closeFailed'
    for event in events:
        duet.evaluate("p=>otherListeners['captain.duet'](p)",event)
        if event['notice']=='closing':
            reason=duet.locator('.duetReason')
            assert '正在關閉' in reason.inner_text()
            assert not reason.evaluate("n=>n.classList.contains('alert')")
            assert reason.locator('.duetConfirm,.duetConfirmNote').count()==0
            duet.evaluate("duetFailure='STALE';repaintDuet()")
    assert duet.locator('.duetReason').evaluate("n=>n.classList.contains('alert')")
    duet.locator('.duetConfirm').focus()
    duet.evaluate("p=>otherListeners['captain.duet'](p)",events[-1])
    assert duet.evaluate("document.activeElement.classList.contains('duetConfirm')")
    assert 'STALE' not in duet.locator('.duetReason').inner_text()
    assert duet.locator('.duetClose').is_visible()
    assert duet.locator('.duetBadge').first.get_attribute('data-duet')=='failed'
    duet.close()
    # Drag-sort: a pin released over the first mate's badge completes the sort and does not open the channel.
    duet=browser.new_page(locale="zh-TW",viewport=dict(width=900,height=800))
    duet.add_init_script(fixture+";window.duetReply={ok:true,state:'starting'}")
    duet.goto((Path(__file__).parent/"src/dashboard.html").resolve().as_uri()+"#saved")
    duet.wait_for_selector(".duetBadge")
    assert duet.locator(".pins .chip").count()>=2,"drag test needs two pins"
    dragged=duet.locator(".pins .chip").nth(1).locator("button").first
    badge=duet.locator(".chip > .duetBadge").first
    before=duet.evaluate("db.preferences.pins.slice()")
    s=dragged.bounding_box(); d=badge.bounding_box()
    sx,sy=s["x"]+s["width"]/2,s["y"]+s["height"]/2
    dx,dy=d["x"]+d["width"]/2,d["y"]+d["height"]/2
    duet.mouse.move(sx,sy); duet.mouse.down()
    duet.mouse.move(sx+6,sy+6,steps=2)
    duet.mouse.move(dx,dy,steps=12)
    duet.mouse.up()
    duet.wait_for_function("db.preferences.pins[0]==="+json.dumps(before[1]),timeout=10000)
    assert duet.evaluate("(window.duetOpenCalls||0)===0"),"release over the badge opened the channel"
    duet.close()
    # Focus ring on the badge, with and without forced colours. The keypress makes :focus-visible apply.
    duet=browser.new_page(locale="zh-TW",viewport=dict(width=900,height=800))
    duet.add_init_script(fixture+";window.duetReply={ok:true,state:'starting'}")
    duet.goto((Path(__file__).parent/"src/dashboard.html").resolve().as_uri()+"#saved")
    duet.wait_for_selector(".duetBadge")
    ring="()=>{const n=document.activeElement;const s=getComputedStyle(n);return [n.matches(':focus-visible'),s.outlineStyle,s.outlineWidth]}"
    for forced in ("none","active"):
        duet.emulate_media(forced_colors=forced)
        duet.keyboard.press("Shift")
        duet.locator(".duetBadge").first.focus()
        look=duet.evaluate(ring)
        assert look[0] and look[1]!='none' and look[2]!='0px',("badge focus ring missing",forced,look)
        duet.evaluate("otherListeners['captain.duet']({state:'missing',confirm:'keep',notice:null})")
        duet.wait_for_selector(".duetReason button")
        duet.keyboard.press("Shift")
        duet.locator(".duetReason button").first.focus()
        look=duet.evaluate(ring)
        assert look[0] and look[1]!='none' and look[2]!='0px',("reason button focus ring missing",forced,look)
        duet.evaluate("otherListeners['captain.duet']({state:'starting',confirm:null,notice:null})")
    duet.emulate_media(forced_colors="none")
    duet.close()
    browser.close()
    assert not failures,failures
    print("PASS")
