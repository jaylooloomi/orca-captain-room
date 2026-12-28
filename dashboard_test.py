from pathlib import Path
from playwright.sync_api import sync_playwright
import tempfile

out = Path(tempfile.mkdtemp(prefix="captain-"))
print(out)
with sync_playwright() as engine:
    browser = engine.chromium.launch(channel="msedge")
    page = browser.new_page(locale="zh-TW", viewport={"width":700,"height":800})
    page.set_default_timeout(2500)
    page.on("pageerror",lambda error:print(error))
    page.add_init_script("""
    const projects=Array.from({length:6},(_,i)=>"Project "+(i+1))
    const bots=Array.from({length:13},(_,i)=>({id:"b"+i,name:i===4?"04 特別長的測試名稱".repeat(6):"0"+i+" "+["設計","編輯","工程","企劃"][i%4],reachable:true,avatarKey:"mascot:"+["A1","B1","D1","E1","F1","G1","H1"][i%7],workers:i%2?[]:[{state:"working",agent:"Agent",sessionId:"s"+i,botName:"bot",title:"測試工作 "+i,project:projects[i%5]}]}))
    const groups=["創意部","製作部","開發部"].map((name,i)=>({name,members:bots.slice(i*4,i*4+4)}))
    const mail=Array.from({length:20},(_,i)=>({key:"k"+i,botName:bots[i%13].name,text:i%3?"確認下一次更新內容":"測試超長內容".repeat(20),agent:"Agent",project:projects[i%5],status:i<2?"needs-you":i===2?"failed":i<17?"in-progress":"done",updatedAt:Date.now(),open:{kind:"bot",botName:bots[i%13].name}}))
    window.data={projects,bots,mail,groups,unassigned:[]}
    window.db={}
    window.orca={storage:{get:async k=>db[k],set:async(k,v)=>db[k]=structuredClone(v)},plugin:{on:(k,f)=>window.update=f,request:async(k,v)=>{
    if(k==="captain.snapshot"){if(!data)throw Error();return data}
    window.last=v;return {ok:true}
    }}}
    """)
    page.goto((Path(__file__).parent/"plugin/src/dashboard.html").resolve().as_uri())
    def click(name):
        page.get_by_role("button",name=name,exact=True).first.click()
    def shot(name):
        assert page.evaluate("['body','main','header','section','.list','form'].every(s=>{const n=document.querySelector(s);return !n||n.scrollWidth<=n.clientWidth})"),name
        page.screenshot(path=out/(name+".png"))
    page.select_option("select","b0")
    shot("guide1")
    click("下一步")
    shot("guide2")
    click("下一步")
    assert not page.locator("input:checked").count()
    click("全部顯示")
    shot("guide3")
    click("進入船長室")
    click("設定")
    page.locator("input").nth(3).check()
    page.locator("input").nth(4).check()
    click("儲存")
    assert page.evaluate("db.preferences.pins.length")==2
    assert page.locator(".row").count()==20
    for width in [360,700,960]:
        page.set_viewport_size(dict(width=width,height=800))
        for theme in ["light","dark"]:
            page.evaluate("x=>document.documentElement.className=x",theme)
            for i,name in enumerate(["群組模式","全員模式","專案模式"]):
                click(name)
                shot(f"{width}-{theme}-{i}")
    click("群組模式")
    for selector,kind in [(".pins button","bot"),(".heading","group"),(".task","worker")]:
        page.locator(selector).first.click()
        assert page.evaluate("last.kind")==kind
    click("等我回覆")
    page.locator(".row").first.click()
    click("專案模式")
    assert page.locator(".row").count()==2
    click("剛完成")
    page.locator(".row").first.click()
    assert page.locator(".row.muted").count()==1 and page.locator(".row").count()==3
    click("全部")
    click("群組模式")
    page.evaluate("async()=>{data.notice='資料已過期，顯示上次結果';await update()}")
    shot("stale")
    page.set_viewport_size(dict(width=320,height=680))
    assert page.locator("body").evaluate("n=>n.scrollWidth===320")
    page.evaluate("async()=>{data={groups:[],bots:[],unassigned:[],mail:[]};await update()}")
    shot("empty")
    page.evaluate("async()=>{data=null;await update()}")
    shot("error")
    english=browser.new_page(locale="en-US",viewport={"width":320,"height":680})
    english.add_init_script("window.orca={storage:{get:async()=>null},plugin:{on(){},request:async()=>({bots:[],groups:[],mail:[],unassigned:[]})}}")
    english.goto(page.url)
    english.get_by_text("Choose first mate",exact=False).first.wait_for()
    page.set_viewport_size(dict(width=320,height=680))
    assert page.locator("body").evaluate("n=>n.scrollWidth===320")
    browser.close()
