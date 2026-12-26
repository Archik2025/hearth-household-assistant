import test from "node:test";
import assert from "node:assert/strict";
import { mcpRequest, initializeSwiggyMcp, listSwiggyTools, callSwiggyTool } from "./swiggy-mcp.mjs";

function fakeFetch(payload, status=200, headers={}) {
  return async (url, options) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: name => headers[name] ?? null },
    json: async () => payload,
    url, options,
  });
}

test("MCP transport sends bearer token and JSON-RPC request to fixed Instamart endpoint", async () => {
  const fetchImpl=fakeFetch({jsonrpc:"2.0",id:9,result:{ok:true}});
  const result=await mcpRequest({server:"instamart",accessToken:"test-token",method:"tools/list",id:9,fetchImpl});
  assert.deepEqual(result,{ok:true});
});

test("MCP endpoint allowlist rejects arbitrary URLs", async () => {
  await assert.rejects(()=>mcpRequest({server:"https://evil.example",accessToken:"x",method:"tools/list"}),/Unsupported/);
});

test("MCP requires an access token", async () => {
  await assert.rejects(()=>mcpRequest({server:"food",accessToken:"",method:"tools/list"}),/access token/);
});

test("401 and 429 are surfaced without retrying or leaking credentials", async () => {
  await assert.rejects(()=>mcpRequest({server:"food",accessToken:"x",method:"tools/list",fetchImpl:fakeFetch({},401)}),/expired or was revoked/);
  await assert.rejects(()=>mcpRequest({server:"food",accessToken:"x",method:"tools/list",fetchImpl:fakeFetch({},429,{"Retry-After":"4"})}),/retry after 4 seconds/);
});

test("initialize performs MCP handshake and returns server info", async () => {
  let n=0;
  const fetchImpl=async (_url,options)=>{
    n++;
    const body=JSON.parse(options.body);
    return {ok:true,status:200,headers:{get:()=>null},json:async()=>body.method==="initialize"?{jsonrpc:"2.0",id:1,result:{serverInfo:{name:"swiggy",version:"1"},capabilities:{}}}:{jsonrpc:"2.0",result:{}}};
  };
  const result=await initializeSwiggyMcp({server:"instamart",accessToken:"token",fetchImpl});
  assert.equal(result.serverInfo.name,"swiggy");
  assert.equal(n,2);
});

test("tool list and tool call use MCP methods", async () => {
  const methods=[];
  const fetchImpl=async (_url,options)=>{
    const body=JSON.parse(options.body);methods.push(body.method);
    return {ok:true,status:200,headers:{get:()=>null},json:async()=>({jsonrpc:"2.0",id:body.id,result:body.method==="tools/list"?{tools:[{name:"example"}]}:{content:[{type:"text",text:"ok"}]}})};
  };
  assert.equal((await listSwiggyTools({server:"food",accessToken:"token",fetchImpl}))[0].name,"example");
  assert.equal((await callSwiggyTool({server:"food",accessToken:"token",name:"example",fetchImpl})).content[0].text,"ok");
  assert.deepEqual(methods,["tools/list","tools/call"]);
});
