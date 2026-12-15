// Install a single mod and compose a separate layout from Herdr's stock main layout.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const name = "herdr-collab";
const home = process.env.HERDR_APP_HOME || join(homedir(), ".config/herdr-app");
const path = (...parts) => join(home, ...parts);
const [desk, sessions, collab] = ["herdr-agent-desk", "herdr-sessions", "herdr-collab"];
const has = id => id === name || existsSync(path("mods", id, "mod.json"));
const target = path("mods", name);
const layoutName = [desk, sessions, collab].filter(has).map(id => id.slice(6)).join("-");
const output = path("layouts", layoutName + ".json");
if (existsSync(target) || existsSync(output)) {
  throw Error("Mod or layout already exists. Move your previous copy aside before installing.");
}

const layout = JSON.parse(readFileSync(path("layouts", "main.json"), "utf8"));
const sidebar = layout.children.find(n => n.id === "sidebar");
const lists = sidebar?.children.find(n => n.id === "sidebar-lists");
const agents = lists?.children.find(n => n.id === "agents");
if (!agents) throw Error("Expected the stock Herdr main sidebar. No files installed.");
const block = (mod, part, px, props = {}) => ({
  id: mod + "-" + part, type: "block", size: px ? {px} : {weight: 1},
  content: {mod, props: {part, ...props}}
});

const above = [], buttons = [], below = [];
if (has(desk)) {
  layout.toast = desk;
  agents.content = {mod: desk, props: {part:"agents"}};
  agents.size = {weight: 3};
  buttons.push(block(desk, "inbox", 0, {button:true}));
  below.push(block(desk, "details", 210));
}
if (has(sessions)) above.push(block(sessions, "button", 36));
if (has(collab)) buttons.push(block(collab, "conflicts", 0, {button:true}));
if (has(sessions)) buttons.push(block(sessions, "history", 0, {button:true}));
if (has(desk)) buttons.push(block(desk, "usage", 0, {button:true}));
if (has(collab) && !has(desk)) buttons.push(block(collab, "reviewButton", 0));
above.push({id:"agent-tools", type:"row", size:{px:30}, children:buttons});
sidebar.size = {px: 328};
sidebar.children.splice(sidebar.children.indexOf(lists), 1, ...above, lists, ...below);

mkdirSync(path("data", name), {recursive:true, mode:0o700});
cpSync(fileURLToPath(new URL("./mods/" + name, import.meta.url)), target, {
  recursive:true, force:false, errorOnExist:true,
  filter: file => !/\.test\.(mjs|rb)$|\.d\.ts$|\/jsconfig\.json$/.test(file)
});
writeFileSync(output, JSON.stringify(layout, null, 2) + "\n", {flag:"wx"});
console.log("Installed " + name + ". Select " + layoutName + " in Herdr or run");
console.log("herdr-app do layout.switch --name " + layoutName);
console.log("Optional agent questions · Open Set up agent skill in Herdr’s command palette to enable Codex or Claude Code.");
