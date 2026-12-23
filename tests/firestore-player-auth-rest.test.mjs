import { readFile } from "node:fs/promises";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { createMockUserToken } from "@firebase/util";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { updatePlayerAuthentication } from "../cloudflare-data/auth/player-auth-transaction.mjs";

// Emulator専用。Firestore RESTの実際のJSON形式とRulesを同時に検証する。
const project = "demo-beyrate-player-auth-rest";
const emulated = "http://127.0.0.1:8080";
const prefix = "https://firestore.googleapis.com/v1/projects/" + project + "/databases/(default)/documents";
const writer = "fixture-writer";
const admin = {uid:"fixture-owner",role:"admin"};
const token = createMockUserToken({sub:writer,"player-auth-writer":true},project);
const date = "2026-11-01T00:00:00Z";
const player = id=>({"management-id":id,"created-by-uid":admin.uid,"login-id":"shared","firebase-uid":"fixture-uid","is-login-enabled":true,"updated-at":date});
const master = id=>({"management-id":id,"created-by-uid":admin.uid});
const request = (id,login)=>({"player-id":id,"login-id":login,"is-login-enabled":true,"expected-auth":null});
const reader = (url,options)=>{
  if(!url.startsWith(prefix)) throw Error("Emulator外のアクセス禁止");
  return fetch(emulated + url.slice("https://firestore.googleapis.com".length),{...options,signal:AbortSignal.timeout(10000)});
};
let environment;
async function seed(fn){return environment.withSecurityRulesDisabled(c=>fn(c.firestore()));}
async function load(path){
 const db=environment.authenticatedContext(writer,{"player-auth-writer":true}).firestore();
 const snap=await getDoc(doc(db,path));
 return snap.exists()?snap.data():null;
}
describe("選手認証: Firestore RESTとSecurity Rulesの結合",()=>{
 beforeAll(async()=>{
  environment=await initializeTestEnvironment({projectId:project,firestore:{host:"127.0.0.1",port:8080,rules:await readFile(new URL("../firestore.rules",import.meta.url),"utf8")}});
 });
 beforeEach(async()=>{
  await environment.clearFirestore();
  await seed(async db=>{
   await setDoc(doc(db,"control-users",admin.uid),{enabled:true,role:"admin"});
   await setDoc(doc(db,"system-config/player-auth-mode"),{"writer-uid":writer,phase:"active"});
   await setDoc(doc(db,"system-config/player-auth-registry"),{"player-ids":["0001","0002"],"last-added-id":""});
   await setDoc(doc(db,"players/0001"),player("0001"));
   await setDoc(doc(db,"players/0002"),player("0002"));
   await setDoc(doc(db,"accounts/fixture-uid"),{"player-id":"0001",enabled:true,"updated-at":date});
  });
 });
 afterAll(async()=>{await environment?.cleanup();});
 it("新規ログインIDを登録し、既存の選手やアカウントを変えない",async()=>{
  const r=await updatePlayerAuthentication(admin,master("0003"),token,project,request("0003","fresh"),reader);
  expect(r.changed).toBe(true);
  expect(await load("players/0003")).toMatchObject({"login-id":"fresh","firebase-uid":""});
  expect(await load("system-config/player-auth-registry")).toEqual({"player-ids":["0001","0002","0003"],"last-added-id":"0003"});
  expect(await load("players/0001")).toEqual(player("0001"));
  expect(await load("players/0002")).toEqual(player("0002"));
 });
 it("実運用規模の50件でも全原本を版条件付きで照合して発行する",async()=>{
  const ids=Array.from({length:48},(_,i)=>String(i+10).padStart(4,"0"));
  await seed(async db=>{
   for(const id of ids) await setDoc(doc(db,"players",id),{...player(id),"login-id":"login-"+id,"firebase-uid":""});
   await setDoc(doc(db,"system-config/player-auth-registry"),{"player-ids":["0001","0002",...ids],"last-added-id":""});
  });
  const r=await updatePlayerAuthentication(admin,master("0003"),token,project,request("0003","fresh"),reader);
  expect(r.changed).toBe(true);
  expect((await load("system-config/player-auth-registry"))["player-ids"]).toHaveLength(51);
  expect(await load("players/0003")).toMatchObject({"login-id":"fresh","firebase-uid":""});
 });
 it("共有ログインを追加し、既存UIDと代表選手を維持する",async()=>{
  const r=await updatePlayerAuthentication(admin,master("0003"),token,project,request("0003","shared"),reader);
  expect(r.player["firebase-uid"]).toBe("fixture-uid");
  expect(await load("accounts/fixture-uid")).toEqual({"player-id":"0001",enabled:true,"updated-at":date});
 });
 it("取得後の管理者権限取消しは新規ID取得・登録を原子的に拒否する",async()=>{
  await expect(updatePlayerAuthentication(admin,master("0003"),token,project,request("0003","fresh"),reader,async()=>{
   await seed(db=>setDoc(doc(db,"control-users",admin.uid),{enabled:false,role:"admin"}));
  })).rejects.toThrow();
  expect(await load("players/0003")).toBeNull();
  expect((await load("system-config/player-auth-registry"))["player-ids"]).toEqual(["0001","0002"]);
 });
 it("取得後に別の選手が変更された場合、登録を原子的に拒否する",async()=>{
  await expect(updatePlayerAuthentication(admin,master("0003"),token,project,request("0003","fresh"),reader,async()=>{
   await seed(db=>setDoc(doc(db,"players/0002"),{"updated-at":"2026-11-02T00:00:00Z"},{merge:true}));
  })).rejects.toThrow();
  expect(await load("players/0003")).toBeNull();
  expect((await load("system-config/player-auth-registry"))["player-ids"]).toEqual(["0001","0002"]);
 });
});
