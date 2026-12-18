import base64,json,os,secrets,sys
case=sys.argv[1] if len(sys.argv)>1 else 'success'
assert case in ('success','lost-reply','calculation-refused')
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
import urllib.request,urllib.error
class HTTP:
 def __init__(self,url,method,headers,body):
  assert url.startswith(('http://127.0.0.1:19099/','http://127.0.0.1:18089/'))
  req=urllib.request.Request(url,method=method,headers={'Content-Type':'application/json',**headers},data=json.dumps(body).encode() if body else None)
  try:
   with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req,timeout=25) as res:self.status_code=res.status;self.body=res.read()
  except urllib.error.HTTPError as exc:self.status_code=exc.code;self.body=exc.read()
 def raise_for_status(self):assert self.status_code<300,self.status_code
 def json(self):return json.loads(self.body)
class Local:
 def __getattr__(self,m):return lambda url,json=None,headers={},timeout=5:HTTP(url,m.upper(),headers,json)
project="demo-beyrate-isolated"
db="http://127.0.0.1:18089/v1/projects/"+project+"/databases/(default)/documents/"
auth="http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key"
session=Local()
login="fixture"+secrets.token_hex(5)
pw=secrets.token_urlsafe(16)
uid=session.post(auth,json={"email":login+"@rate-sen.invalid","password":pw,"returnSecureToken":True},timeout=5).json()["localId"]
def put(doc,fields):
 r=session.patch(db+doc,json={"fields":fields},headers={"Authorization":"Bearer owner"},timeout=5)
 r.raise_for_status()
def getdraft():
 r=session.get(db+"workspace-drafts/"+uid,headers={"Authorization":"Bearer owner"},timeout=5)
 if r.status_code==404:return None
 r.raise_for_status()
 return r.json()["fields"]
put("control-users/"+uid,{"enabled":{"booleanValue":True},"role":{"stringValue":"super-admin"},"login-id":{"stringValue":login}})
testkey=base64.b64encode(secrets.token_bytes(32)).decode()
put("private-config/private-data",{"active-key-id":{"stringValue":"test"},"keys":{"mapValue":{"fields":{"test":{"stringValue":testkey}}}}})
stamp="2026-01-01T00:00:00Z"
parts={"version":1,"updated-at":stamp,"parts":[],"categories":[]}
players=[{"management-id":str(i).zfill(4),"player-name":"合成選手"+str(i),"created-by-uid":uid,"is-active":True,"is-rating-participant":True,"is-anonymous":False,"is-login-enabled":False,"created-at":stamp,"updated-at":stamp,"login-id":"","firebase-uid":""} for i in range(1,3)]
history={"version":1,"checkpoints":[],"resets":[]}
import subprocess
from urllib.parse import parse_qs
server=subprocess.Popen(["node",str(Path(__file__).with_name("bridge.mjs"))],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
def invoke(path,body=None,revision=None):
 server.stdin.write(json.dumps({"path":path,"body":body,"revision":revision,"who":uid})+"\n")
 server.stdin.flush()
 reply=json.loads(server.stdout.readline())
 if 'failed' in reply:print('FAILED WORKER',reply);raise Exception(reply)
 return reply['data']
assert invoke("init",{"players":players,"history":history,"parts":parts,"key":testkey})
rev=7
requests_seen=[]
blocked=[]
errors=[]
site=Path(os.environ["E2E_SITE_DIR"])
origin="http://127.0.0.1:17838"
def route(r):
 global rev
 req=r.request
 u=urlparse(req.url)
 path=u.path
 if u.netloc in ("127.0.0.1:19099","127.0.0.1:18089") and u.scheme=="http":return r.continue_()
 if u.netloc=="127.0.0.1:17838" and (path=="/fixture-workspace" or path.startswith("/assets/")):
  f=site/("index.html" if path=="/fixture-workspace" else path[1:])
  assert site.resolve() in f.resolve().parents and f.is_file()
  return r.fulfill(path=str(f))
 if u.netloc!="fixture.invalid" or u.scheme!="https":
  blocked.append(u.netloc)
  return r.abort()
 headers={"access-control-allow-origin":origin,"access-control-allow-headers":"content-type,authorization","access-control-allow-methods":"GET,POST,OPTIONS"}
 if req.method=="OPTIONS":return r.fulfill(status=204,headers=headers)
 requests_seen.append(path)
 if path.startswith("/api/preview/static/"):
  assert req.headers.get("authorization","").startswith("Bearer ")
 body=req.post_data_json if req.method=="POST" else None
 if path.endswith("/tournament-commit"):
  lock=getdraft()
  assert lock["is-publishing"]["booleanValue"] and lock["commit-started"]["booleanValue"]
  assert lock["proposal-id"]["stringValue"]==body["proposal"]["draft-token"]
  assert body["proposal"]["tournament"]["tournament-id"]==tid
  print("VERIFIED LOCK AND ID")
 if case=="calculation-refused" and path.endswith("/tournament-calculation"):
  return r.fulfill(status=409,json={},headers=headers)
 try:data=invoke(path,body,parse_qs(u.query).get("revision",[None])[0])
 except Exception:
  errors.append("worker:"+path)
  return r.fulfill(status=500,json={},headers=headers)
 if case=="lost-reply" and path.endswith("/tournament-commit"):
  return r.abort("failed")
 return r.fulfill(json=data,headers=headers)
with sync_playwright() as pwright:
 browser=pwright.chromium.launch(executable_path=os.environ.get("CHROME_BIN","/usr/bin/chromium"),headless=True,args=["--disable-background-networking","--disable-component-update","--no-proxy-server","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
 def start():
  ctx=browser.new_context(service_workers="block",locale="ja-JP")
  ctx.route("**/*",route)
  ctx.route_web_socket("**/*",lambda ws: (blocked.append("WebSocket"),ws.close()))
  page=ctx.new_page()
  page.set_default_timeout(25000)
  page.on("dialog",lambda d:(print("dialog",d.message[:70]),d.accept()))
  page.on("pageerror",lambda e:errors.append(str(e)[:120]))
  page.goto(origin+"/fixture-workspace")
  page.locator("#login-id").fill(login)
  page.locator("#current-password").fill(pw)
  page.get_by_role("button",name="続行").click()
  return page
 def btn(label):return p.get_by_role("button",name=label,exact=True)
 def show():
  print(p.locator("body").inner_text()[-1300:])
  print("actions",p.locator("button:visible").all_inner_texts()[-35:])
  print("requests",requests_seen[-13:],"blocked",blocked,"errors",errors)
  draft=getdraft()
  if draft:print("draft",list(draft.keys()),draft["draft-kind"])
 p=start()
 try:
  btn("大会").click()
  p.get_by_label("大会名",exact=True).fill("隔離リーグ")
  p.get_by_label("開催日",exact=True).fill("2026-12-16")
  p.locator("label").filter(has_text="大会形式").locator("select").select_option("league-only")
  p.get_by_label("ベイのデータを収集する").set_checked(case=="success")
  for item in ["合成選手1","合成選手2"]:p.locator(".participant-option").filter(has_text=item).locator("input").check()
  btn("抽選して配置").click()
  btn("配置を確定して大会を作成").click()
  btn("一時保存").click()
  for i in range(40):
   p.wait_for_timeout(120)
   if getdraft():break
  saved=getdraft()
  assert saved and saved["draft-kind"]["stringValue"]=="tournament-drafts"
  tid=saved["target-id"]["stringValue"]
  print("SAVED",tid)
  p.context.close()
  p=start()
  btn("大会").click()
  p.locator(".score-card").wait_for()
  assert getdraft()["target-id"]["stringValue"]==tid
  print("RESTORED",tid)
  for side,score in [(1,"4"),(2,"0")]:p.get_by_role("group",name=f"対戦者{side}のスコア").get_by_role("button",name=score,exact=True).click()
  btn("結果を保存して次へ").click()
  p.get_by_text("1/1入力済み",exact=True).wait_for()
  btn("総当たり順位を確認・確定").click()
  btn("大会を確定してレートを更新").click()
  p.get_by_text("この大会は確定済みです。",exact=True).wait_for()
  btn("公開").click()
  if case=="calculation-refused":
   p.get_by_text("公開処理が競合しています",exact=False).first.wait_for()
   assert getdraft()["target-id"]["stringValue"]==tid
   assert not getdraft()["is-publishing"]["booleanValue"] and not getdraft()["commit-started"]["booleanValue"]
   assert invoke("counts")=={"rev":7,"creates":0}
   assert not any(path.endswith("/tournament-commit") for path in requests_seen)
   assert not errors and set(blocked)<= {"accounts.google.com"}
   print("PASS: calculation refused; same draft preserved; unlocked; no commit; revision unchanged")
   sys.exit(0)
  if case=="lost-reply":
   p.get_by_text("公開結果を確認できません",exact=False).first.wait_for()
   assert getdraft()["commit-started"]["booleanValue"]
   assert invoke("counts")=={"rev":8,"creates":1}
   btn("大会の公開を再試行").click()
   for _ in range(60):
    p.wait_for_timeout(100)
    if getdraft() is None:break
   print("Lost-reply recovery checked")
  else:
   p.get_by_text("公開リビジョン 8 の配信が完了しました。",exact=False).first.wait_for(timeout=10000)
  assert getdraft() is None
  assert requests_seen.count("/api/preview/static/tournament-commit")==1
  assert requests_seen.count("/api/preview/static/tournament-calculation")==1
  assert invoke("counts")=={"rev":8,"creates":1}
  actual=invoke("/api/preview/static/tournaments/"+tid,revision=8)
  assert actual["matches"][0]["player-1-score"]==4 and actual["matches"][0]["player-2-score"]==0
  assert actual["tournament"]["tournament-name"]=="隔離リーグ"
  assert not errors and set(blocked)<= {"accounts.google.com"}
  print("PASS: one commit; revision 7 to 8; draft deleted; decrypted snapshot read-back 4-0")
  print("Blocked external script requests:",len(blocked))
  if case=="success":
   index=invoke("/data/tournaments/index.json")
   assert index["publish-revision"]==8
   entry=next(e for e in index["tournaments"] if e["tournament-id"]==tid)
   detail=invoke(entry["asset-path"])
   assert detail["tournament-id"]==tid and detail["held-on"]==entry["held-on"]
   win=actual["matches"][0]["player-1-management-id"]
   lose=actual["matches"][0]["player-2-management-id"]
   names={v["management-id"]:v["player-name"] for v in players}
   expected={win:"1",lose:"2"}
   guest_context=browser.new_context(service_workers="block")
   public_root=(site/"public").resolve()
   def public_route(r):
    request=r.request
    url=urlparse(request.url)
    if url.netloc=="127.0.0.1:17838" and (url.path=="/" or url.path.startswith("/assets/")):
     path=public_root/("index.html" if url.path=="/" else url.path[1:])
     assert public_root in path.resolve().parents and path.is_file()
     return r.fulfill(path=str(path))
    if url.netloc=="fixture.invalid" and url.path.startswith("/data/") and request.method=="GET":
     data=invoke(url.path)
     return r.fulfill(json=data,headers={"access-control-allow-origin":origin})
    return r.abort()
   guest_context.route("**/*",public_route)
   guest=guest_context.new_page()
   guest.set_default_timeout(8500)
   guest.on("pageerror",lambda error: print("PUBLIC PAGE ERROR",error))
   try:
    guest.goto(origin+"/#ranking")
    for player,position in expected.items():
     row=guest.get_by_role("row").filter(has_text=names[player])
     cells=row.first.locator("td")
     assert cells.first.inner_text().strip()==position, cells.all_text_contents()
    print("PUBLIC RANKING PASS")
    guest.goto(origin+"/#tournament-history")
    guest.get_by_text("隔離リーグ",exact=True).first.wait_for()
    guest.locator("summary").filter(has_text="大会詳細").first.click()
    guest.locator("details[open] .rating-change-table").get_by_text(names[win],exact=True).first.wait_for()
    guest.locator("details[open] .rating-change-table").get_by_text(names[lose],exact=True).first.wait_for()
    print("PUBLIC DETAIL PASS")
    guest.goto(origin+"/#statistics")
    for label in ("大会別","月別","累計"):
     guest.get_by_role("button",name=label,exact=True).click()
     card=guest.locator(".statistics-summary-grid article").filter(has_text="勝敗確定試合")
     assert card.locator("strong").inner_text().strip()=="1", card.inner_text()
     print("PUBLIC STATISTICS PASS", label)
   except Exception:
    print("PUBLIC DUMP",guest.url,guest.locator("body").inner_text()[:2300])
    raise
   finally:
    guest_context.close()

 except Exception:
  show()
  raise
 finally:
  browser.close()
  server.stdin.close()
  server.wait(timeout=5)
