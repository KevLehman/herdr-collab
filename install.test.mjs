import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const id = "herdr-collab";
test("install a single mod alongside the stock layout and preserve existing files", t => {
  const dir = mkdtempSync(join(tmpdir(),"herdr-install-"));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  const layouts = join(dir, "layouts");
  mkdirSync(layouts);
  const stock = JSON.stringify({children:[{id:"sidebar", children:[
    {id:"sidebar-lists", children:[{id:"spaces"}, {id:"agents", content:{mod:"sheet-side"}}]}
  ]}]});
  writeFileSync(join(layouts,"main.json"), stock);
  const install = () => spawnSync(process.execPath, [fileURLToPath(new URL("./install.mjs",import.meta.url))], {
    env:{...process.env, HERDR_APP_HOME:dir}, encoding:"utf8"
  });
  const first = install();
  assert.equal(first.status,0,first.stderr);
  assert.equal(readFileSync(join(layouts,"main.json"),"utf8"),stock);
  assert.deepEqual(readdirSync(join(dir,"mods")),[id]);
  const files = readdirSync(join(dir,"mods",id), {recursive:true});
  assert.deepEqual(files.filter(f=>f.endsWith("mod.json")),["mod.json"]);
  assert.ok(files.includes("main.js"));
  assert.ok(files.every(f=>!f.includes(".test.") && !f.endsWith(".d.ts")));
  const layout = readFileSync(join(layouts,id.slice(6)+".json"),"utf8");
  assert.ok(layout.includes(id));
  for (const m of layout.matchAll(/"mod": "([^"]+)"/g)) assert.ok([id,"sheet-side"].includes(m[1]));
  assert.notEqual(install().status,0);
  assert.equal(readFileSync(join(layouts,id.slice(6)+".json"),"utf8"),layout);
});
