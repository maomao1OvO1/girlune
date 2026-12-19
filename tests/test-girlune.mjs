// End-to-end browser tests for the redesigned Girlune prototype.
// Runs real Chrome (headless) over CDP at 390x844 and 1440x1000.
import { launchChrome } from "./cdp.mjs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdirSync, writeFileSync, existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

// Portable: everything is resolved from this file's location. Artifacts go to tests/.artifacts.
const here = dirname(fileURLToPath(import.meta.url));
const project = resolve(here, "..");
const root = join(here, ".artifacts", "regression");
const shots = join(root, "shots");
const downloads = join(root, "downloads");
const profile = join(root, "profile-full");
mkdirSync(shots, { recursive: true });
mkdirSync(downloads, { recursive: true });
const URL = pathToFileURL(join(project, "Girlune.html")).href;
const INDEX_URL = pathToFileURL(join(project, "index.html")).href;
const KEY = "girlune-app-v3";

const b = await launchChrome(profile, downloads);
await b.init();
await b.viewport(390, 844, true, 2);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, "0");
const parseD = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const addDays = (s, n) => { const d = new Date(parseD(s).getTime() + n * 86400000); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
const diffDays = (a, b) => Math.round((parseD(b) - parseD(a)) / 86400000);
const MD = (s) => { const d = parseD(s); return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`; };
const MONTH = (s) => s.slice(0, 8) + "01";
const WD = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const weekday = (s) => WD[parseD(s).getUTCDay()];
const monthTitleNum = (t) => { const m = t.match(/(\d+)年\s*(\d+)月/); return m ? `${m[1]}年${m[2]}月` : ""; };

let TODAY = "";
let passed = 0;
let sectionName = "";
let sectionStart = 0;
function section(name) {
  if (sectionName) console.log(`   [${sectionName}] ${passed - sectionStart} 项通过`);
  sectionName = name;
  sectionStart = passed;
  console.log(`\n=== ${name} ===`);
}
function fail(msg, detail) {
  const e = new Error(`[${sectionName}] ${msg}${detail ? " :: " + detail : ""}`);
  throw e;
}
function check(cond, msg, detail) { if (!cond) fail(msg, detail); passed++; }
function eq(actual, expected, msg) { check(actual === expected, msg, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`); }
function deepEq(actual, expected, msg) { const a = JSON.stringify(actual), e = JSON.stringify(expected); check(a === e, msg, `expected ${e}, got ${a}`); }
function includes(hay, needle, msg) { const s = String(hay); check(s.includes(needle), msg, `missing ${JSON.stringify(needle)} in: ${s.replace(/\s+/g, " ").slice(0, 520)}`); }
function excludes(hay, needle, msg) { const s = String(hay); check(!s.includes(needle), msg, `unexpected ${JSON.stringify(needle)} in: ${s.replace(/\s+/g, " ").slice(0, 520)}`); }
function matches(hay, re, msg) { check(re.test(String(hay)), msg, `no match ${re} in: ${String(hay).slice(0, 500)}`); }
async function shot(name) { await wait(420); await b.screenshot(join(shots, name)); }

const exists = (sel) => b.eval(`Boolean(document.querySelector(${JSON.stringify(sel)}))`);
async function getState() { return JSON.parse(await b.eval(`localStorage.getItem(${JSON.stringify(KEY)}) || "null"`)); }
async function reset() {
  await b.eval("localStorage.clear(); if (location.hash) location.hash = '';");
  await wait(90);
  await b.reload();
}
async function tab(name) { await b.click(`.tab[data-view="${name}"]`); await wait(60); }
async function click(sel) { await b.click(sel); }
function monthISOFromTitle(t) {
  const m = String(t).match(/(\d+)年\s*(\d+)月/);
  return m ? `${m[1]}-${pad(Number(m[2]))}-01` : "";
}
async function monthOf(sel) { return monthISOFromTitle(await b.text(sel)); }
async function gotoMainMonth(target) {
  for (let i = 0; i < 48; i++) {
    const cur = await monthOf("#cal-month");
    if (cur === target) return;
    await click(cur > target ? '[data-action="cal-prev"]' : '[data-action="cal-next"]');
  }
  fail("main calendar could not reach month " + target);
}
async function gotoEndMonth(target) {
  for (let i = 0; i < 24; i++) {
    const cur = await monthOf("#end-mini-cal .mini-cal-title");
    if (cur === target) return;
    await click(cur > target ? '#end-mini-cal [data-action="end-cal-prev"]' : '#end-mini-cal [data-action="end-cal-next"]');
  }
  fail("end-picker could not reach month " + target);
}
async function gotoPickerMonth(target) {
  for (let i = 0; i < 36; i++) {
    const cur = await monthOf("#date-picker .mini-cal-title");
    if (cur === target) return;
    await click(cur > target ? '#date-picker [data-action="picker-prev"]' : '#date-picker [data-action="picker-next"]');
  }
  fail("editor picker could not reach month " + target);
}
async function selectDate(ds) {
  await tab("calendar");
  await gotoMainMonth(MONTH(ds));
  await click(`#cal-grid [data-action="select-day"][data-date="${ds}"]`);
  await wait(50);
}
async function addPeriod(start, end, opts = {}) {
  await tab("calendar");
  await click('#view-calendar [data-action="backfill-add"]');
  await gotoPickerMonth(MONTH(start));
  await click(`#date-picker [data-action="pick-editor-date"][data-date="${start}"]`);
  if (opts.ongoing) {
    await click('#day-card [data-action="toggle-ongoing"]');
  } else {
    await gotoPickerMonth(MONTH(end));
    await click(`#date-picker [data-action="pick-editor-date"][data-date="${end}"]`);
  }
  await click('#day-card [data-action="save-editor"]');
  await wait(70);
}
async function pickEnd(ds) {
  const quick = `#today-actions [data-action="pick-end-date"][data-date="${ds}"]`;
  if (await exists(quick)) { await click(quick); return; }
  if (!(await exists("#end-mini-cal"))) await click('#today-actions [data-action="toggle-end-cal"]');
  await gotoEndMonth(MONTH(ds));
  await click(quick);
}
async function pressChip(scope, date, field, value) {
  await click(`${scope} .chip[data-action="toggle-log"][data-date="${date}"][data-field="${field}"][data-value="${value}"]`);
}
const pressed = (scope, date, field, value) => b.eval(`(() => { const e = document.querySelector(${JSON.stringify(`${scope} .chip[data-action="toggle-log"][data-date="${date}"][data-field="${field}"][data-value="${value}"]`)}); return e ? e.getAttribute('aria-pressed') : null; })()`);
async function assertNoXOverflow(label) {
  const m = await b.eval(`(() => { const c = document.getElementById('content'); const a = document.getElementById('app').getBoundingClientRect(); return { iw: innerWidth, ih: innerHeight, docW: document.documentElement.scrollWidth, appW: Math.round(a.width), appH: Math.round(a.height), contentW: c.clientWidth, contentScrollW: c.scrollWidth }; })()`);
  check(m.docW <= m.iw + 1, label + ": no page horizontal overflow", JSON.stringify(m));
  check(m.contentScrollW <= m.contentW + 1, label + ": content has no horizontal overflow", JSON.stringify(m));
}
async function updateHashFreeReload() {
  await b.eval("try { if (location.hash) history.replaceState(null, '', location.pathname + location.search); } catch (e) { if (location.hash) location.hash = ''; }");
  await wait(60);
}

try {
  // ═══════════════ A. Blank first launch, start, daily logs ═══════════════
  section("A 首次打开完全为空、开始确认、撤销、每日可选记录、刷新持久化");
  await b.goto(URL);
  TODAY = await b.eval("(() => { const d = new Date(); const p = n => String(n).padStart(2,'0'); return d.getFullYear() + '-' + p(d.getMonth()+1) + '-' + p(d.getDate()); })()");
  console.log("   browser today =", TODAY);
  await reset();
  eq(await getState(), null, "首次打开 localStorage 没有旧数据/默认值");
  let hero = await b.text("#hero");
  includes(hero, "还没有记录", "空首页大字：还没有记录");
  includes(hero, "今天来月经了吗", "空首页提问");
  includes(hero, "记录太少，暂时不预测", "空首页直接说明记录太少，不预测");
  excludes(hero, "经期中", "空首页没有假的经期状态");
  includes(hero, `今天（${MD(TODAY)}）来月经了`, "主按钮写明今天日期");
  includes(await b.text("#today-line"), `${MD(TODAY)} · ${weekday(TODAY)}`, "首页日期正确");
  eq(await b.text("#today-feel"), "", "空首页没有经量/疼痛/备注输入区");
  const dayBody = await b.text("#view-today");
  excludes(dayBody, "28 天", "空首页没有默认28天");
  excludes(dayBody, "中等", "空首页没有默认中等经量");
  excludes(dayBody, "默认周期", "空首页没有默认周期字样");
  eq(await b.eval(`document.querySelectorAll('#cal-grid .is-period, #cal-grid .is-predicted').length`), 0, "空日历没有任何经期或预计标记");
  let review = await b.text("#review-body");
  includes(review, "还没有记录", "空回顾只有空状态");
  excludes(review, "平均经期", "空回顾不摆统计仪表");
  eq(await exists('#review-body [data-action="copy-summary"]'), false, "空回顾不显示导出工具");
  eq(await exists('#review-body [data-action="clear-all"]'), false, "空回顾不显示清空");
  await assertNoXOverflow("空首页");
  const layoutA = await b.eval(`(() => { const a = document.getElementById('app').getBoundingClientRect(); const btn = document.querySelector('#hero .btn').getBoundingClientRect(); const tab = document.querySelector('.tabbar').getBoundingClientRect(); return { aw: Math.round(a.width), ah: Math.round(a.height), btnH: Math.round(btn.height), btnW: Math.round(btn.width), tabBottom: Math.round(tab.bottom), ih: innerHeight }; })()`);
  eq(layoutA.aw, 390, "390×844：app 宽度为 390");
  eq(layoutA.ah, 844, "390×844：app 高度为 844");
  check(layoutA.btnH >= 52, "主按钮至少 52px 高", JSON.stringify(layoutA));
  check(layoutA.btnW >= 280, "主按钮足够宽", JSON.stringify(layoutA));
  eq(layoutA.tabBottom, layoutA.ih, "底栏贴底");
  await shot("01-empty.png");

  await click('#hero [data-action="start-today"]');
  await wait(250);
  let confirm = await b.text("#start-confirm");
  includes(confirm, `把 ${MD(TODAY)}（今天） 记作这次出血的第一天？`, "开始前确认写明今天的日期与含义");
  includes(confirm, "只记开始日。经量、不舒服不用现在填。", "开始确认说明不会预填经量");
  eq(await getState(), null, "点开始后未确认前不写入数据");
  excludes(await b.text("#hero"), "经期中", "未确认时首页仍未变成经期中");
  await shot("02-start-confirm.png");
  await click('#start-confirm [data-action="cancel-start"]');
  eq(await exists("#start-confirm"), false, "先不记会关闭确认");
  eq(await getState(), null, "先不记不写入任何数据");

  await click('#hero [data-action="start-today"]');
  await click('#start-confirm [data-action="confirm-start"]');
  await wait(150);
  let st = await getState();
  eq(st.version, 3, "保存为新版数据结构");
  eq(st.periods.length, 1, "确认后只有一段经期");
  eq(st.periods[0].start, TODAY, "开始日=今天");
  eq(st.periods[0].end, null, "结束日暂时为空");
  deepEq(st.logs, {}, "开始时不写任何经量/疼痛/备注");
  hero = await b.text("#hero");
  includes(hero, "经期中", "确认后大卡显示经期中");
  includes(hero, "第 1 天", "确认后大卡显示第1天");
  includes(hero, "还没有记结束", "经期中不编造结束");
  includes(hero, "月经结束了，记下最后一天", "经期中主按钮含义明确");
  const feel = await b.text("#today-feel");
  includes(feel, "今天的感觉", "经期中出现今天的感觉卡");
  includes(feel, "经量", "有经量组");
  includes(feel, "不舒服", "有不舒服组");
  includes(feel, "备注", "有备注");
  eq(await b.eval(`document.querySelectorAll('#today-feel .chip[aria-pressed="true"]').length`), 0, "经量/不舒服所有选项均未预选");
  eq(await b.eval(`document.querySelector('#note-today').value`), "", "备注为空");
  includes(await b.text("#undo-bar"), `已记下：${MD(TODAY)}是第一天`, "底部出现可撤销提示");
  eq(await b.eval(`document.getElementById('undo-bar').hidden`), false, "撤销条可见");
  await shot("03-first-day.png");

  await click('#hero [data-action="open-end"]');
  await wait(250);
  const endOnlyToday = await b.text("#end-panel");
  includes(endOnlyToday, "哪一天是最后一天还有血？", "结束面板直接问最后一天");
  includes(endOnlyToday, "选还有血的那一天；干净后的第一天不算。", "结束面板解释最后一天的含义");
  eq(await b.eval(`document.querySelectorAll('#end-panel .date-choice').length`), 1, "刚开始第1天时只允许选今天");
  includes(await b.text("#end-panel .date-choice"), "今天", "快捷按钮写今天");
  excludes(await b.text("#end-panel .quick-dates"), "昨天", "第1天不提供不合法的昨天");
  eq(await exists('#end-panel [data-action="toggle-end-cal"]'), false, "没有更早的合法日期时不出日历入口");
  eq(await b.eval(`document.querySelector('#end-panel [data-action="confirm-end"]').disabled`), true, "未选日期前不能确认结束");
  await click('#end-panel [data-action="cancel-end"]');
  await wait(150);
  includes(await b.text("#hero"), "经期中", "先不记后仍是经期中");
  eq((await getState()).periods[0].end, null, "先不记不改结束日");

  await click('#undo-btn');
  await wait(150);
  st = await getState();
  eq(st.periods.length, 0, "撤销开始：经期清空");
  deepEq(st.logs, {}, "撤销开始：不留任何日志");
  excludes(await b.text("#hero"), "经期中", "撤销后首页回到还没有记录");
  includes(await b.text("#hero"), "还没有记录", "撤销后首页显示空状态");
  eq(await exists("#today-feel .chip"), false, "撤销后今天的感觉卡收起");
  eq(await b.eval(`document.getElementById('undo-bar').hidden`), true, "撤销后撤销条收起");

  // daily optional logging on a real active period
  await click('#hero [data-action="start-today"]');
  await click('#start-confirm [data-action="confirm-start"]');
  await wait(100);
  const flowSel = (v) => `#today-feel .chip[data-action="toggle-log"][data-date="${TODAY}"][data-field="flow"][data-value="${v}"]`;
  await click(flowSel("light"));
  st = await getState();
  deepEq(st.logs[TODAY], { flow: "light" }, "只记经量：仅保存 flow，不存 pain/note");
  eq(await pressed("#today-feel", TODAY, "flow", "light"), "true", "经量·少高亮");
  eq(await b.eval(`document.querySelectorAll('#today-feel .chip[aria-pressed="true"]').length`), 1, "只高亮点过的一个");
  includes(await b.text("#undo-text"), "已记下经量：少", "点选后出现撤销提示");
  await click(flowSel("light"));
  st = await getState();
  deepEq(st.logs, {}, "再点一次取消经量，日志不留空壳");
  eq(await pressed("#today-feel", TODAY, "flow", "light"), "false", "取消后不高亮");
  await click('#today-feel .chip[data-field="pain"][data-value="mild"]');
  st = await getState();
  deepEq(st.logs[TODAY], { pain: "mild" }, "只记不舒服：不顺手写经量");
  await click(flowSel("medium"));
  st = await getState();
  deepEq(st.logs[TODAY], { flow: "medium", pain: "mild" }, "经量+不舒服分别保存，无 note 字段");
  eq(await pressed("#today-feel", TODAY, "pain", "mild"), "true", "不舒服·轻微高亮");

  await b.eval(`document.querySelector('#note-today').focus()`);
  await b.send("Input.insertText", { text: "今天有点累" });
  await wait(120);
  st = await getState();
  eq(st.logs[TODAY].note, "今天有点累", "备注可自由输入并自动保存");
  eq(st.logs[TODAY].flow, "medium", "写备注不影响已选经量");
  includes(await b.text("#note-today + .note-count, .note-count"), "5/60", "备注字数同步");
  includes(await b.text("#undo-text"), "已改好备注", "备注改动可撤销");
  await b.eval(`document.querySelector('#note-today').blur()`);

  await updateHashFreeReload();
  await b.reload(); await wait(220);
  st = await getState();
  eq(st.logs[TODAY].note, "今天有点累", "刷新后备注仍在");
  eq(st.logs[TODAY].flow, "medium", "刷新后经量仍在");
  eq(st.logs[TODAY].pain, "mild", "刷新后不舒服仍在");
  eq(await pressed("#today-feel", TODAY, "flow", "medium"), "true", "刷新后经量仍高亮");
  eq(await pressed("#today-feel", TODAY, "pain", "mild"), "true", "刷新后不舒服仍高亮");
  eq(await b.eval(`document.querySelector('#note-today').value`), "今天有点累", "刷新后备注文本仍在");
  includes(await b.text("#hero"), "经期中", "刷新后首页仍是经期中");
  eq(await b.eval(`document.getElementById('undo-bar').hidden`), true, "刷新后不保留旧的撤销条");

  await b.eval(`(() => { const el = document.querySelector('#note-today'); el.focus(); el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); el.blur(); })()`);
  await wait(100);
  st = await getState();
  eq(Object.prototype.hasOwnProperty.call(st.logs[TODAY], "note"), false, "清空备注后不保留空备注字段");
  eq(st.logs[TODAY].flow, "medium", "清空备注不影响经量");
  eq(st.logs[TODAY].pain, "mild", "清空备注不影响不舒服");
  eq(await b.eval(`document.querySelector('.note-count').textContent`), "0/60", "备注字数回到0/60");

  await tab("calendar");
  eq(await pressed("#day-card", TODAY, "flow", "medium"), "true", "日历里同一天显示相同经量");
  eq(await pressed("#day-card", TODAY, "pain", "mild"), "true", "日历里同一天显示相同不舒服");
  eq(await b.eval(`document.querySelector('#day-card .note-input').value`), "", "日历里备注也同步为空");
  includes(await b.text("#day-card"), "这次经期从", "经期中日历详情说明还没记结束");
  includes(await b.text("#day-card"), "经期第 1 天", "日历当天是经期第1天");
  await assertNoXOverflow("经期中日历");
  console.log(`   [${sectionName}] ${passed - sectionStart} 项通过`);

  // ═══════════════ B. Ending: yesterday / today / earlier / cancel / undo ═══════════════
  section("B 结束流程：今天/昨天/更早、预览、移出附注、取消与撤销");
  await reset();
  const bStart = addDays(TODAY, -4);
  const bYest = addDays(TODAY, -1);
  await addPeriod(bStart, null, { ongoing: true });
  st = await getState();
  eq(st.periods.length, 1, "补记进行中的经期");
  eq(st.periods[0].start, bStart, "补记开始日正确");
  eq(st.periods[0].end, null, "还在出血则结束日保持为空");
  deepEq(st.logs, {}, "补记经期不写任何日记录");
  includes(await b.text("#day-card"), "这次经期从", "补记后日历显示进行中");
  await tab("today");
  hero = await b.text("#hero");
  includes(hero, "经期中", "补记过去开始日结束后首页进入经期中");
  includes(hero, "第 5 天", "经期中天数=今天-开始+1");
  includes(hero, `从 ${MD(bStart)} 开始记的`, "首页写明开始日");
  includes(hero, "还没有记结束", "prediction paused while open");

  // today's optional log must be removed if yesterday is chosen as last bleeding day
  await pressChip("#today-feel", TODAY, "flow", "heavy");
  await pressChip("#today-feel", TODAY, "pain", "severe");
  await click('#hero [data-action="open-end"]');
  await wait(280);
  const endPanel = await b.text("#end-panel");
  includes(endPanel, "哪一天是最后一天还有血？", "结束问题清楚");
  eq(await b.eval(`document.querySelectorAll('#end-panel .date-choice').length`), 2, "经期第5天可选今天或昨天");
  includes(await b.text("#end-panel .date-choice[data-date=\"" + TODAY + "\"]"), "今天", "快捷今天");
  includes(await b.text("#end-panel .date-choice[data-date=\"" + bYest + "\"]"), "昨天", "快捷昨天");
  includes(await b.text('#end-panel [data-action="confirm-end"]'), "确定，记下了", "确认按钮文字");
  eq(await b.eval(`document.querySelector('#end-panel [data-action="confirm-end"]').disabled`), true, "未选日期前确定按钮禁用");
  includes(await b.text("#end-panel .preview-box"), "先点一天", "未选时提示先点一天");
  eq((await getState()).periods[0].end, null, "打开结束面板不改数据");
  await pickEnd(bYest);
  await wait(120);
  let preview = await b.text("#end-panel .preview-box");
  includes(preview, `最后一天：昨天（${MD(bYest)}）`, "预览标明选的是昨天");
  includes(preview, `这次经期：${MD(bStart)} 到 ${MD(bYest)}，一共 4 天`, "预览实算 4 天");
  includes(preview, `${MD(TODAY)}之后记过的经量、不舒服和备注会一起移除`, "选昨天时预先提示今天的附注会被移除");
  eq(await b.eval(`document.querySelector('#end-panel [data-action="confirm-end"]').disabled`), false, "选好日期后可确认");
  eq((await getState()).periods[0].end, null, "预览阶段尚未写入结束日");
  eq((await getState()).logs[TODAY].flow, "heavy", "预览阶段尚未删日志");
  await shot("04-end-preview-yesterday.png");

  await click('#end-panel [data-action="cancel-end"]');
  await wait(120);
  eq((await getState()).periods[0].end, null, "先不记不改结束日");
  includes((await getState()).logs[TODAY].flow, "heavy", "先不记不删任何日志");
  includes(await b.text("#today-feel"), "今天的感觉", "先不记回到经期中并显示今天的感觉");

  await click('#hero [data-action="open-end"]');
  await wait(120);
  await pickEnd(bYest);
  await click('#end-panel [data-action="confirm-end"]');
  await wait(180);
  st = await getState();
  eq(st.periods[0].end, bYest, "选择昨天：结束日=昨天");
  eq(diffDays(st.periods[0].start, st.periods[0].end) + 1, 4, "昨天结束时经期长度=4天");
  deepEq(st.logs, {}, "选昨天为最后一天后，今天的经量/疼痛附注一并移除");
  hero = await b.text("#hero");
  includes(hero, "今天不在经期", "昨天已最后一天：今天不在经期");
  includes(hero, "上次经期", "首页显示上次经期摘要");
  includes(hero, `${MD(bStart)} — ${MD(bYest)}`, "首页上次经期起止与记录一致");
  includes(hero, "共 4 天", "首页上次经期天数正确");
  includes(hero, "记录太少，暂时不预测", "数据不足时结束又回到记录太少不预测");
  excludes(hero, "经期中", "结束后不再是经期中");
  eq(await b.text("#today-feel"), "", "结束后今天的感觉卡收起");
  includes(await b.text("#undo-text"), `已记下最后一天：${MD(bYest)}`, "结束操作有可撤销提示");
  await tab("calendar");
  eq(await b.eval(`document.querySelectorAll('#cal-grid .is-period').length`), 4, "日历只标开始日到yesterday共4天");
  eq(await b.eval(`document.querySelector('#cal-grid [data-date="${bStart}"]').classList.contains('is-period')`), true, "日历开始日标记");
  eq(await b.eval(`document.querySelector('#cal-grid [data-date="${bYest}"]').classList.contains('is-period')`), true, "日历结束日标记");
  eq(await b.eval(`document.querySelector('#cal-grid [data-date="${TODAY}"]').classList.contains('is-period')`), false, "今天不再被标成经期");
  eq(await b.eval(`document.querySelector('#cal-grid [data-date="${TODAY}"] .day-today-mark') !== null`), true, "今天仍以“今”字文字标识");
  includes(await b.text("#cal-grid [data-date=\"" + TODAY + "\"].is-today"), "今", "今天标记有非颜色线索");
  await tab("review");
  review = await b.text("#review-body");
  includes(review, `已记 ${st.periods.length} 次`.replace("已记 1 次", "已记 1 次"), "回顾已记录次数出现");
  includes(review, "共 4 天", "回顾清单显示共4天");
  includes(review, `${MD(bStart)} — ${MD(bYest)}`, "回顾日期范围与首页同步");
  await shot("05-review-one-period.png");

  await tab("today");
  await click("#undo-btn");
  await wait(150);
  st = await getState();
  eq(st.periods[0].end, null, "撤销结束：结束日恢复为空");
  eq(st.logs[TODAY].flow, "heavy", "撤销结束：今天的经量恢复");
  eq(st.logs[TODAY].pain, "severe", "撤销结束：今天的不舒服恢复");
  includes(await b.text("#hero"), "经期中", "撤销结束回到经期中");

  // end with today -> completed-today state, log retained
  await click('#hero [data-action="open-end"]');
  await wait(120);
  await pickEnd(TODAY);
  await wait(100);
  preview = await b.text("#end-panel .preview-box");
  includes(preview, `最后一天：今天（${MD(TODAY)}）`, "选今天预览标明今天");
  includes(preview, `一共 5 天`, "选今天预览共5天");
  excludes(preview, "会一起移除", "选今天不会移除任何已记日期");
  await shot("06-end-preview-today.png");
  await click('#end-panel [data-action="confirm-end"]');
  await wait(180);
  st = await getState();
  eq(st.periods[0].end, TODAY, "选择今天：结束日=今天");
  eq(st.logs[TODAY].flow, "heavy", "选今天为最后一天保留今天已记经量");
  eq(st.logs[TODAY].pain, "severe", "选今天为最后一天保留今天已记不舒服");
  hero = await b.text("#hero");
  includes(hero, "这次记好了", "今天为最后一天的完成状态");
  includes(hero, "这次经期 5 天", "完成后大字显示本次共5天");
  includes(hero, "今天是最后一天", "完成后说明今天就是最后一天");
  excludes(hero, "今天不在经期", "最后一天就是今天时不说今天不在经期");
  excludes(hero, "今天（" + MD(TODAY) + "）来月经了", "完成状态不提供同一天再次开始");
  eq(await b.text("#today-feel"), "", "完成后首页输入区收起");
  includes(hero, "记录太少，暂时不预测", "只有一次经期不预测下次");
  await shot("07-ended-today-home.png");
  await tab("calendar");
  eq(await b.eval(`document.querySelectorAll('#cal-grid .is-period').length`), 5, "结束在今天：日历标5天含今天");
  await tab("today");
  await click("#undo-btn");
  await wait(120);
  eq((await getState()).periods[0].end, null, "撤销今天结束");
  eq((await getState()).logs[TODAY].flow, "heavy", "撤销后日志仍在");

  // cancel close undo bar
  await pressChip("#today-feel", TODAY, "flow", "light");
  eq(await b.eval(`document.getElementById('undo-bar').hidden`), false, "新的点选又出现撤销提示");
  await click('#undo-bar [data-action="undo-close"]');
  eq(await b.eval(`document.getElementById('undo-bar').hidden`), true, "关闭撤销提示后条隐藏");
  eq((await getState()).periods[0].end, null, "关闭提示不改经期数据");
  eq((await getState()).logs[TODAY].flow, "light", "关闭提示不改已点选的记录");

  // end with an earlier date via inline calendar
  await reset();
  const b2Start = addDays(TODAY, -5);
  const b2End = addDays(TODAY, -3);
  await addPeriod(b2Start, null, { ongoing: true });
  await tab("today");
  await click('#hero [data-action="open-end"]');
  await wait(120);
  includes(await b.text("#end-panel [data-action=\"toggle-end-cal\"]"), "从日历选更早的一天", "更早日期入口清楚");
  await click('#end-panel [data-action="toggle-end-cal"]');
  await wait(250);
  eq(await exists("#end-mini-cal"), true, "展开月历选更早的最后一天");
  await gotoEndMonth(MONTH(b2End));
  eq(await b.eval(`document.querySelector('#end-mini-cal [data-action="pick-end-date"][data-date="${TODAY}"]').disabled`), false, "今天在可选范围内");
  eq(await b.eval(`document.querySelector('#end-mini-cal [data-action="pick-end-date"][data-date="${addDays(b2Start, -1)}"]').disabled`), true, "开始日前一天不可选");
  eq(await b.eval(`document.querySelector('#end-mini-cal [data-action="pick-end-date"][data-date="${addDays(TODAY, 1)}"]').disabled`), true, "未来日期在日历中禁用不可选");
  await click(`#end-mini-cal [data-action="pick-end-date"][data-date="${b2End}"]`);
  await wait(120);
  preview = await b.text("#end-panel .preview-box");
  includes(preview, `最后一天：${MD(b2End)} · ${weekday(b2End)}`, "更早日期预览标明具体日期");
  includes(preview, `${MD(b2Start)} 到 ${MD(b2End)}，一共 3 天`, "更早日期预览共3天");
  eq(await b.eval(`document.querySelector('#end-panel [data-action="confirm-end"]').disabled`), false, "选更早日期后可确认");
  await click('#end-panel [data-action="confirm-end"]');
  await wait(150);
  st = await getState();
  eq(st.periods[0].end, b2End, "更早结束日正确保存");
  eq(diffDays(st.periods[0].start, st.periods[0].end) + 1, 3, "更早结束时经期长度=3天");
  hero = await b.text("#hero");
  includes(hero, "今天不在经期", "更早结束：首页显示今天不在经期");
  includes(hero, `${MD(b2Start)} — ${MD(b2End)}`, "更早结束首页范围同步");
  includes(hero, "共 3 天", "更早结束首页共3天");
  await tab("calendar");
  eq(await b.eval(`document.querySelectorAll('#cal-grid .is-period').length`), 3, "更早结束日历只标3天");
  eq(await b.text("#cal-month"), `${parseD(MONTH(b2End)).getUTCFullYear()}年${parseD(MONTH(b2End)).getUTCMonth() + 1}月`, "日历月份显示正常");

  console.log(`   [${sectionName}] ${passed - sectionStart} 项通过`);

  // ═══════════════ C. Calendar inspect / backfill / edit / delete / undo ═══════════════
  section("C 日历直接查看、补记过去、修改起止、重叠校验、删除整段与撤销");
  await reset();
  const cStart = addDays(TODAY, -10);
  const cEnd = addDays(TODAY, -7);
  const cNewEnd = addDays(TODAY, -8);
  const cNewStart = addDays(TODAY, -9);
  await addPeriod(cStart, cEnd);
  st = await getState();
  eq(st.periods.length, 1, "完整补记一段经期");
  eq(st.periods[0].start, cStart, "补记开始日正确");
  eq(st.periods[0].end, cEnd, "补记最后一天正确");
  deepEq(st.logs, {}, "补记不产生默认附注");
  includes(await b.text("#day-card"), `共 4 天`, "补记后日历详情显示4天");
  await tab("calendar");
  eq(await b.eval(`document.querySelectorAll('#cal-grid .is-period').length`), 4, "补记后日历出现连续4个实心标记");
  await assertNoXOverflow("已记经期的日历");
  await shot("08-calendar-filled.png");

  // direct daily logging on a past period day (no "edit this day" step)
  await pressChip("#day-card", cStart, "flow", "light");
  await pressChip("#day-card", cStart, "pain", "mild");
  await b.eval(`(() => { const el = document.querySelector('#day-card .note-input'); el.focus(); el.value = '有点累，早睡了'; el.dispatchEvent(new Event('input', { bubbles: true })); el.blur(); })()`);
  await wait(100);
  st = await getState();
  deepEq(st.logs[cStart], { flow: "light", pain: "mild", note: "有点累，早睡了" }, "日历里直接给过去某天补经量/不舒服/备注");
  eq(await exists("#edit-day-btn"), false, "没有旧的“编辑这一天”按钮");
  await selectDate(cEnd);
  includes(await b.text("#day-card"), "经期第 4 天", "点最后一天显示经期第4天");
  eq(await b.eval(`document.querySelectorAll('#day-card .chip[aria-pressed="true"]').length`), 0, "没记过的日子所有选项仍未选");
  await pressChip("#day-card", cEnd, "pain", "moderate");
  st = await getState();
  deepEq(st.logs[cEnd], { pain: "moderate" }, "最后一天只记不舒服，不写默认经量");
  await pressChip("#day-card", cEnd, "pain", "moderate");
  st = await getState();
  eq(Object.prototype.hasOwnProperty.call(st.logs, cEnd), false, "再点取消后该日日志移除");
  await pressChip("#day-card", cEnd, "pain", "moderate");

  // non-period past day -> inline backfill with selected date prefilled
  const cGap = addDays(TODAY, -6);
  await selectDate(cGap);
  let dc = await b.text("#day-card");
  includes(dc, "这一天没有经期记录", "点非经期过去日期，直接说明没有经期记录");
  includes(dc, "补记这次经期", "非经期过去日提供补记入口");
  await click('#day-card [data-action="backfill-from-day"]');
  await wait(150);
  dc = await b.text("#day-card");
  includes(dc, "补记一次经期", "打开补记表单");
  includes(dc, `出血第一天 ${MD(cGap)} · ${weekday(cGap)}`, "补记开始日预填为所选日期");
  includes(dc, "选最后一天还有血的日子", "补记自动进入选最后一天");
  includes(dc, "还在出血，先不填最后一天", "补记可标记仍在出血");
  eq((await b.text("#day-card")).includes("保存修改"), false, "新增表单按钮为记下这一次");
  await assertNoXOverflow("补记表单");
  await shot("09-editor-add.png");
  await click('#day-card [data-action="cancel-editor"]');
  await wait(100);
  includes(await b.text("#day-card"), "这一天没有经期记录", "先不记了返回日期详情且不写入");
  eq((await getState()).periods.length, 1, "取消补记不新增经期");

  // future date
  let future = addDays(TODAY, 2);
  await selectDate(future);
  dc = await b.text("#day-card");
  includes(dc, "还没到这一天", "未来日期不可补记");
  excludes(dc, "补记这次经期", "未来日期没有补记按钮");
  eq(await exists('#day-card [data-action="edit-period"]'), false, "未来日期没有修改入口");

  // edit end earlier -> preview, warning, save
  await selectDate(addDays(TODAY, -9));
  includes(await b.text("#day-card"), "经期第 2 天", "经期中普通一天显示第几天");
  await click('#day-card [data-action="edit-period"]');
  await wait(180);
  let ed = await b.text("#day-card");
  includes(ed, "修改这次经期", "修改经期标题");
  includes(ed, `出血第一天 ${MD(cStart)} · ${weekday(cStart)}`, "编辑表单回填开始日");
  includes(ed, `最后一天还有血 ${MD(cEnd)} · ${weekday(cEnd)}`, "编辑表单回填最后一天");
  includes(ed, `${MD(cStart)} — ${MD(cEnd)}，一共 4 天。`, "编辑表单实时显示原范围与天数");
  includes(ed, "删除这次经期", "删除入口在修改面板底部");
  await shot("10-editor-edit.png");
  await click('#day-card [data-action="editor-field"][data-field="end"]');
  await wait(100);
  includes(await b.text("#date-picker .picker-title"), "选最后一天还有血的日子", "点最后一天打开日期选择");
  await gotoPickerMonth(MONTH(cNewEnd));
  await click(`#date-picker [data-action="pick-editor-date"][data-date="${cNewEnd}"]`);
  await wait(120);
  ed = await b.text("#day-card");
  includes(ed, `${MD(cStart)} — ${MD(cNewEnd)}，一共 3 天。`, "改短最后一天后实时预览共3天");
  includes(ed, `${MD(cEnd)}记过的经量、不舒服和备注会一起移除`, "提前提示最后一天的附注会被移除");
  eq((await getState()).logs[cStart].flow, "light", "仅预览新日期时尚未改动原日记录");
  await click('#day-card [data-action="save-editor"]');
  await wait(180);
  st = await getState();
  eq(st.periods[0].end, cNewEnd, "保存后最后一天改为新日期");
  eq(diffDays(st.periods[0].start, st.periods[0].end) + 1, 3, "改短后经期长度=3天");
  eq(Object.prototype.hasOwnProperty.call(st.logs, cEnd), false, "移出新范围的最后一天附注被移除");
  eq(st.logs[cStart].flow, "light", "新范围内保留的附注不变");
  eq(await b.eval(`document.querySelectorAll('#cal-grid .is-period').length`), 3, "保存后日历同步只剩3天");
  includes(await b.text("#day-card"), "共 3 天", "保存后日历详情同步共3天");
  includes(await b.text("#undo-text"), "已保存修改", "保存修改可撤销");
  await tab("review");
  review = await b.text("#review-body");
  includes(review, "共 3 天", "回顾列表同步新的经期天数");
  // stats should read 3 days, not stale 4
  includes(await b.text("#review-body .stat-grid .stat:first-child"), "3 天", "回顾经期平均按新长度3天计算");
  await tab("today");
  hero = await b.text("#hero");
  includes(hero, `${MD(cStart)} — ${MD(cNewEnd)}`, "首页上次经期范围同步");
  includes(hero, "共 3 天", "首页上次经期天数同步");

  await click("#undo-btn");
  await wait(150);
  st = await getState();
  eq(st.periods[0].end, cEnd, "撤销改日期：最后一天恢复");
  deepEq(st.logs[cEnd], { pain: "moderate" }, "撤销改日期：被移除的最后一天附注恢复");
  eq(st.logs[cStart].note, "有点累，早睡了", "撤销后开始日备注仍在");

  // edit start later -> warning for moved-out first day logs, save, undo
  await selectDate(cStart);
  await click('#day-card [data-action="edit-period"]');
  await wait(120);
  await click('#day-card [data-action="editor-field"][data-field="start"]');
  await wait(100);
  includes(await b.text("#date-picker .picker-title"), "选出血第一天", "点出血第一天打开日期选择");
  await gotoPickerMonth(MONTH(cNewStart));
  await click(`#date-picker [data-action="pick-editor-date"][data-date="${cNewStart}"]`);
  await wait(100);
  ed = await b.text("#day-card");
  includes(ed, `${MD(cNewStart)} — ${MD(cEnd)}，一共 3 天。`, "后移开始日后预览共3天");
  includes(ed, `${MD(cStart)}记过的经量、不舒服和备注会一起移除`, "预先提示开始日移出会移除那天附注");
  await click('#day-card [data-action="save-editor"]');
  await wait(150);
  st = await getState();
  eq(st.periods[0].start, cNewStart, "保存后开始日改为新日期");
  eq(st.periods[0].end, cEnd, "只改开始日不影响结束日");
  eq(diffDays(st.periods[0].start, st.periods[0].end) + 1, 3, "开始日后移后长度=3天");
  eq(Object.prototype.hasOwnProperty.call(st.logs, cStart), false, "被移出范围的开始日附注移除");
  eq(st.logs[cEnd].pain, "moderate", "仍在范围内的附注保留");
  eq(await b.eval(`document.querySelectorAll('#cal-grid .is-period').length`), 3, "开始日后移后日历同步3天");
  await click("#undo-btn");
  await wait(150);
  st = await getState();
  eq(st.periods[0].start, cStart, "撤销开始日修改恢复");
  eq(st.logs[cStart].flow, "light", "撤销恢复开始日的经量");
  eq(st.logs[cStart].pain, "mild", "撤销恢复开始日的不舒服");
  eq(st.logs[cStart].note, "有点累，早睡了", "撤销恢复开始日备注");

  // validation: try extending this period into a second existing period
  const cP2Start = addDays(TODAY, -5);
  const cP2End = addDays(TODAY, -3);
  await addPeriod(cP2Start, cP2End);
  st = await getState();
  eq(st.periods.length, 2, "再加入第二段历史经期");
  // make sure the two starts are 5 days apart -> one complete cycle
  await selectDate(cStart);
  await click('#day-card [data-action="edit-period"]');
  await wait(100);
  await click('#day-card [data-action="editor-field"][data-field="end"]');
  await wait(80);
  await gotoPickerMonth(MONTH(addDays(cP2Start, 1)));
  await click(`#date-picker [data-action="pick-editor-date"][data-date="${addDays(cP2Start, 1)}"]`);
  await wait(80);
  await click('#day-card [data-action="save-editor"]');
  await wait(120);
  let err = await b.text("#day-card .form-error");
  includes(err, "重叠了", "保存时发现和另一段经期重叠");
  includes(err, MD(cP2Start), "错误提示指出冲突的经期日期");
  st = await getState();
  eq(st.periods.find((p) => p.start === cStart).end, cEnd, "校验失败不会改动原结束日");
  eq(st.periods.length, 2, "校验失败不会新增/删除经期");
  eq(await exists("#day-card .editor-title"), true, "校验失败仍停留在编辑表单，可修改日期");
  await click('#day-card [data-action="cancel-editor"]');
  await wait(80);
  includes(await b.text("#day-card"), "共 4 天", "取消编辑回到未改动的详情");

  // add validation with a new period whose start is inside existing one
  await click('#view-calendar [data-action="backfill-add"]');
  await gotoPickerMonth(MONTH(addDays(cStart, 1)));
  await click(`#date-picker [data-action="pick-editor-date"][data-date="${addDays(cStart, 1)}"]`);
  await gotoPickerMonth(MONTH(addDays(cStart, 2)));
  await click(`#date-picker [data-action="pick-editor-date"][data-date="${addDays(cStart, 2)}"]`);
  await click('#day-card [data-action="save-editor"]');
  await wait(100);
  err = await b.text("#day-card .form-error");
  includes(err, "已经在另一次经期里了", "补记的开始日落在已有经期内时明确拒绝");
  eq((await getState()).periods.length, 2, "非法补记没有写入");
  await click('#day-card [data-action="cancel-editor"]');

  // a log on the second period must survive deleting the first one
  const cP2LogDay = addDays(TODAY, -4);
  await selectDate(cP2LogDay);
  await pressChip("#day-card", cP2LogDay, "flow", "medium");
  eq((await getState()).logs[cP2LogDay].flow, "medium", "第二段经期记录了一个经量用于验证删除范围");

  // delete whole period: cancel, escape, confirm, undo
  await selectDate(cStart);
  await click('#day-card [data-action="edit-period"]');
  await wait(100);
  await click('#day-card [data-action="delete-period"]');
  await wait(100);
  eq(await b.eval(`document.getElementById('modal-backdrop').hidden`), false, "删除整段先弹出确认");
  let modal = await b.text(".modal");
  includes(modal, "删除这次经期？", "确认标题明确");
  includes(modal, `${MD(cStart)} — ${MD(cEnd)}，共 4 天。`, "确认里再次写明要删的日期和天数");
  includes(modal, "经量、不舒服和备注（如果有）也会一起删除", "确认说明附注会一并删除");
  eq((await getState()).periods.length, 2, "确认前不删除");
  await shot("11-delete-confirm.png");
  await click('#modal-cancel');
  await wait(80);
  eq(await b.eval(`document.getElementById('modal-backdrop').hidden`), true, "先不删关闭确认");
  eq((await getState()).periods.length, 2, "先不删不改数据");
  await click('#day-card [data-action="delete-period"]');
  await wait(80);
  await b.eval("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
  await wait(80);
  eq(await b.eval(`document.getElementById('modal-backdrop').hidden`), true, "Esc 可取消删除确认");
  eq((await getState()).periods.length, 2, "Esc 取消不改数据");
  await click('#day-card [data-action="delete-period"]');
  await wait(80);
  await click('#modal-confirm');
  await wait(180);
  st = await getState();
  eq(st.periods.length, 1, "确认删除：整段经期移除，另一段保留");
  eq(st.periods.some((p) => p.start === cStart), false, "被删经期不再存在");
  eq(Object.prototype.hasOwnProperty.call(st.logs, cStart), false, "被删经期的经量/不舒服/备注一并删除");
  eq(st.logs[cP2LogDay].flow, "medium", "未被删除的另一段经期日志保留");
  eq(Object.prototype.hasOwnProperty.call(st.logs, cEnd), false, "被删除经期结束日的附注一并移除");
  eq(await b.eval(`document.querySelectorAll('#cal-grid .is-period').length`), 3, "删除后日历只剩另一段的3天标记");
  includes(await b.text("#day-card"), "没有经期记录", "删除后所选日期显示没有经期记录");
  includes(await b.text("#undo-text"), "已删除这次经期", "删除后提供撤销");
  await tab("review");
  review = await b.text("#review-body");
  includes(review, "已记 1 次", "回顾次数同步为1次");
  excludes(review, `${MD(cStart)} — ${MD(cEnd)}`, "回顾不再列出已删除的那一段");
  // after deleting one of two starts only one cycle remains -> still no prediction
  includes(review, "记录太少，暂时不预测", "删除后退回记录太少不预测");
  eq(await b.text("#review-body .stat-grid .stat:nth-child(2)").then((t) => t.includes("已经记下 1 个完整周期")), false, "删除第一段后只剩一段开始日，不再声称有1个完整周期");
  await click("#undo-btn");
  await wait(150);
  st = await getState();
  eq(st.periods.length, 2, "撤销删除恢复两段经期");
  eq(st.periods.find((p) => p.start === cStart).end, cEnd, "撤销删除恢复原起止日期");
  deepEq(st.logs[cStart], { flow: "light", pain: "mild", note: "有点累，早睡了" }, "撤销删除恢复该段所有附注");
  deepEq(st.logs[cEnd], { pain: "moderate" }, "撤销删除恢复结束日附注");
  eq(st.logs[cP2LogDay].flow, "medium", "撤销删除保留另一段的原有附注");
  review = await b.text("#review-body");
  includes(review, "已记 2 次", "撤销后回顾回到2次");
  console.log(`   [${sectionName}] ${passed - sectionStart} 项通过`);

  // ═══════════════ G. Forecast gates, average math, overdue, open pause ═══════════════
  section("G 预测门槛、平均算法、日历预计圈、过期文案、经期中暂停预测");
  await reset();
  const g1s = addDays(TODAY, -60), g1e = addDays(TODAY, -56);
  const g2s = addDays(TODAY, -30), g2e = addDays(TODAY, -27);
  const g3s = addDays(TODAY, -16), g3e = addDays(TODAY, -12);
  const gPred = addDays(g3s, 22); // cycles 30 & 14 -> avg 22 -> TODAY+6
  await addPeriod(g1s, g1e);
  await tab("today");
  hero = await b.text("#hero");
  includes(hero, "今天不在经期", "1段经期结束：首页显示今天不在经期");
  includes(hero, "记录太少，暂时不预测", "只有第1次开始记录：不预测");
  let appText = await b.text("#app");
  excludes(appText, "28 天", "1段经期时不出现默认28天");
  await tab("calendar");
  await gotoMainMonth(MONTH(gPred));
  eq(await b.eval(`document.querySelectorAll('#cal-grid .is-predicted').length`), 0, "数据不足：日历没有预计圈");
  await tab("review");
  review = await b.text("#review-body");
  includes(review, "按已结束的 1 次", "1段已结束：说明按已结束次数计算");
  includes(review, "经期计算", "1段已结束：说明是经期天数计算");
  includes(review, "记录太少，暂时不预测", "回顾同样不预测");
  includes(review, "暂时算不出", "不足2周期：不显示平均周期数字");

  await addPeriod(g2s, g2e);
  await tab("today");
  hero = await b.text("#hero");
  includes(hero, "记录太少，暂时不预测", "只有2次开始(仅1个完整周期)：仍不预测");
  excludes(hero, `${MD(gPred)}`, "只有1个完整周期时首页不显示估算日期");
  await tab("calendar");
  await gotoMainMonth(MONTH(gPred));
  eq(await b.eval(`document.querySelectorAll('#cal-grid .is-predicted').length`), 0, "只有1个完整周期：日历仍无预计圈");
  await tab("review");
  review = await b.text("#review-body");
  includes(review, "已经记下 1 个完整周期（30 天），再记 1 次开始日期就能估算", "回顾说明还差1次开始日期");
  includes(review, "记录太少，暂时不预测", "1个完整周期时预览区仍写记录太少不预测");
  includes(review, "暂时算不出", "1个完整周期不算平均周期");
  let statPeriod = await b.text("#review-body .stat-grid .stat:first-child");
  includes(statPeriod, "5 天", "两次已结束经期(5天和4天)平均四舍五入为5天");
  includes(statPeriod, "按已结束的 2 次", "平均经期说明来源次数");
  includes(statPeriod, "取平均", "平均经期标明取平均");

  await addPeriod(g3s, g3e);
  await tab("calendar");
  await gotoMainMonth(MONTH(gPred));
  eq(await b.eval(`document.querySelectorAll('#cal-grid .is-predicted').length`), 1, "达到2个完整周期：日历恰好标1个预计开始日");
  eq(await b.eval(`document.querySelector('#cal-grid [data-date="${gPred}"]').classList.contains('is-predicted')`), true, "预计圈位置=最近开始日+平均周期");
  eq(await b.eval(`document.querySelector('#cal-grid [data-date="${addDays(gPred, 1)}"]').classList.contains('is-predicted')`), false, "不把预计的后续日子涂成预计经期");
  includes(await b.text("#cal-grid [data-date=\"" + gPred + "\"]"), String(parseD(gPred).getUTCDate()), "预计圈仍有日期数字");
  includes(await b.text("#cal-note"), "只供参考", "日历预计标记旁有参考提示");
  eq(await b.eval(`document.querySelector('#cal-grid [data-date="${gPred}"]').getAttribute('aria-label').includes('预计开始')`), true, "预计日的无障碍标签写明预计开始");
  await assertNoXOverflow("含预计圈的日历");
  await shot("12-calendar-prediction.png");
  await tab("today");
  hero = await b.text("#hero");
  includes(hero, "今天不在经期", "三段结束后今天不在经期");
  includes(hero, `${MD(gPred)} 前后`, "首页显示下次大概日期");
  includes(hero, "下次大概", "首页预测标签");
  excludes(hero, "还有", "首页不显示倒计时");
  excludes(hero, "推迟", "首页不显示推迟几天");
  includes(await b.text("#view-today .soft-foot"), "不能用于避孕", "首页预测旁有不能避孕说明");
  includes(await b.text("#view-today .soft-foot"), "不能代替医生诊断", "首页预测旁有不能诊断说明");
  await shot("13-home-prediction.png");
  await tab("review");
  review = await b.text("#review-body");
  let statCycle = await b.text("#review-body .stat-grid .stat:nth-child(2)");
  includes(statCycle, "22 天", "周期平均=(30+14)/2=22天");
  includes(statCycle, "按 2 个完整周期", "平均周期说明按2个完整周期");
  includes(statCycle, "取平均", "平均周期标明取平均");
  includes(review, "大概在 " + MD(gPred) + " 前后", "回顾显示与首页一致的估算日期");
  includes(review, "按平均 22 天估算，只作参考", "回顾说明估算来源");
  includes(review, "不能用于避孕，也不能代替医生诊断", "回顾预测旁有完整免责声明");
  excludes(review, "排卵", "无排卵预测");
  excludes(review, "怀孕几率", "无怀孕几率");
  includes(await b.text("#review-body .list-card"), MD(g3s), "回顾列出第三段经期");
  includes(await b.text("#review-body .list-card"), "共 5 天", "回顾列出每段共几天");
  await assertNoXOverflow("有预测的回顾");
  await shot("14-review-prediction.png");

  // predicted future day info
  await selectDate(gPred);
  includes(await b.text("#day-card"), "还没到这一天", "未来预计日也不允许提前记录");

  // delete third period -> insufficient again, undo restores
  await selectDate(g3s);
  await click('#day-card [data-action="edit-period"]');
  await wait(100);
  await click('#day-card [data-action="delete-period"]');
  await wait(80);
  await click('#modal-confirm');
  await wait(150);
  st = await getState();
  eq(st.periods.length, 2, "删除第三段后剩两段开始记录");
  await tab("today");
  hero = await b.text("#hero");
  includes(hero, "记录太少，暂时不预测", "删除后不足2个完整周期：首页退回不预测");
  excludes(hero, `${MD(gPred)} 前后`, "删除后不再显示旧预测日期");
  await tab("calendar");
  await gotoMainMonth(MONTH(gPred));
  eq(await b.eval(`document.querySelectorAll('#cal-grid .is-predicted').length`), 0, "删除后日历预计圈消失");
  await tab("review");
  includes(await b.text("#review-body .predict-box"), "记录太少，暂时不预测", "删除后回顾退回不预测");
  await click("#undo-btn");
  await wait(150);
  st = await getState();
  eq(st.periods.length, 3, "撤销删除恢复第三段");
  await tab("today");
  includes(await b.text("#hero"), `${MD(gPred)} 前后`, "撤销删除后预测日期恢复");
  await tab("calendar");
  await gotoMainMonth(MONTH(gPred));
  eq(await b.eval(`document.querySelectorAll('#cal-grid .is-predicted').length`), 1, "撤销删除后日历预计圈恢复");

  // rounding + predicted today
  await reset();
  const r1 = addDays(TODAY, -47), r2 = addDays(TODAY, -32), r3 = addDays(TODAY, -16);
  await addPeriod(r1, addDays(r1, 2));
  await addPeriod(r2, addDays(r2, 2));
  await addPeriod(r3, addDays(r3, 2));
  await tab("review");
  statCycle = await b.text("#review-body .stat-grid .stat:nth-child(2)");
  includes(statCycle, "16 天", "周期15天和16天平均15.5四舍五入为16天");
  await tab("today");
  hero = await b.text("#hero");
  includes(hero, `${MD(TODAY)} 前后`, "平均周期落到今天时显示今天前后");
  await tab("calendar");
  await gotoMainMonth(MONTH(TODAY));
  eq(await b.eval(`document.querySelector('#cal-grid [data-date="${TODAY}"]').classList.contains('is-predicted')`), true, "预计日落今天：仍只作预计标记，不伪造成已记经期");
  eq(await b.eval(`document.querySelector('#cal-grid [data-date="${TODAY}"]').classList.contains('is-period')`), false, "预计日落今天：没有真实经期实心标记");

  // overdue case
  await reset();
  const o1 = addDays(TODAY, -60), o2 = addDays(TODAY, -45), o3 = addDays(TODAY, -30);
  const oPast = addDays(o3, 15);
  await addPeriod(o1, addDays(o1, 1));
  await addPeriod(o2, addDays(o2, 1));
  await addPeriod(o3, addDays(o3, 1));
  await tab("today");
  hero = await b.text("#hero");
  includes(hero, "今天不在经期", "过期场景仍是今天不在经期");
  includes(hero, `原来估在 ${MD(oPast)} 前后`, "预计日已过：温和标明原来估的日期");
  includes(hero, "日子过了还没来，也常见", "预计日已过：不制造焦虑");
  excludes(await b.text("#view-today"), "推迟", "过期文案不写推迟");
  excludes(await b.text("#view-today"), "晚了", "过期文案不写晚了几天");
  await tab("calendar");
  await gotoMainMonth(MONTH(oPast));
  eq(await b.eval(`document.querySelectorAll('#cal-grid .is-predicted').length`), 0, "预计日已过：日历不再标记过期预计");
  await tab("review");
  review = await b.text("#review-body");
  includes(review, `原来估在 ${MD(oPast)} 前后`, "回顾同样温和显示过期估算");
  includes(review, "日子过了还没来，也常见，不用紧张", "回顾不责怪不焦虑");
  excludes(review, "推迟", "回顾不显示推迟");
  excludes(review, "晚了", "回顾不显示晚了");
  await shot("15-review-overdue.png");

  // enough data + currently open -> pause forecast; ending reveals it
  await reset();
  await addPeriod(addDays(TODAY, -60), addDays(TODAY, -56));
  await addPeriod(addDays(TODAY, -32), addDays(TODAY, -28));
  await addPeriod(addDays(TODAY, -16), addDays(TODAY, -12));
  const oStart = addDays(TODAY, -2);
  await addPeriod(oStart, null, { ongoing: true });
  st = await getState();
  eq(st.periods.length, 4, "足够历史数据基础上再进行中一段");
  const starts = [addDays(TODAY, -60), addDays(TODAY, -32), addDays(TODAY, -16), oStart];
  const cyc = [diffDays(starts[0], starts[1]), diffDays(starts[1], starts[2]), diffDays(starts[2], starts[3])];
  const avg = Math.round((cyc[0] + cyc[1] + cyc[2]) / 3);
  const nextPred = addDays(oStart, avg);
  await tab("today");
  hero = await b.text("#hero");
  includes(hero, "经期中", "历史数据足够但正在进行：首页聚焦本次经期");
  includes(hero, "第 3 天", "进行中天数正确");
  excludes(hero, "下次大概", "正在经期时首页不显示下次预测");
  await tab("calendar");
  await gotoMainMonth(MONTH(nextPred));
  eq(await b.eval(`document.querySelectorAll('#cal-grid .is-predicted').length`), 0, "正在经期时日历不显示预计圈");
  await tab("review");
  review = await b.text("#review-body");
  includes(await b.text("#review-body .predict-box"), "这次还在经期", "正在经期且数据够：回顾说明这次还在经期，不估下次");
  includes(await b.text("#review-body .predict-box"), "记下最后一天后，再看下次大概的日期", "回顾提示结束后再看下次");
  includes(await b.text("#review-body .period-list"), "进行中", "回顾清单把本次标成进行中");
  includes(await b.text("#review-body .period-list"), "还在经期，今天是第 3 天", "进行中不写成已完成天数");
  statCycle = await b.text("#review-body .stat-grid .stat:nth-child(2)");
  includes(statCycle, `${avg} 天`, "有完整周期数据时仍如实显示平均周期");
  includes(statCycle, "按 3 个完整周期", "平均周期按所有完整周期计算(含进行中开始日)");
  includes(statCycle, "取平均", "平均周期标明按3个完整周期取平均");
  await shot("16-review-open.png");
  await tab("today");
  await click('#hero [data-action="open-end"]');
  await wait(120);
  await pickEnd(TODAY);
  await click('#end-panel [data-action="confirm-end"]');
  await wait(180);
  hero = await b.text("#hero");
  includes(hero, "这次记好了", "数据足够时结束于今天显示记好了");
  includes(hero, "下次大概", "结束后且数据足够：首页出现下次预测");
  includes(hero, `${MD(nextPred)} 前后`, "结束本次后预测日期=本次开始+平均周期");
  await tab("calendar");
  await gotoMainMonth(MONTH(nextPred));
  eq(await b.eval(`document.querySelectorAll('#cal-grid .is-predicted').length`), 1, "结束后日历出现预计圈");
  eq(await b.eval(`document.querySelector('#cal-grid [data-date="${nextPred}"]').classList.contains('is-predicted')`), true, "结束后预计圈位置正确");
  await tab("today");
  await click("#undo-btn");
  await wait(150);
  eq((await getState()).periods.find((p) => p.start === oStart).end, null, "撤销本次结束恢复进行中");
  includes(await b.text("#hero"), "经期中", "撤销结束回到经期中");
  excludes(await b.text("#hero"), "下次大概", "撤销结束又暂停预测");
  console.log(`   [${sectionName}] ${passed - sectionStart} 项通过`);

  // ═══════════════ H. Summary / CSV / clear / undo / persistence ═══════════════
  section("H 复制小结、导出 CSV、清空全部、撤销与持久化");
  await reset();
  const hStart = addDays(TODAY, -4);
  const hEnd = addDays(TODAY, -1);
  await addPeriod(hStart, hEnd);
  await selectDate(hStart);
  await pressChip("#day-card", hStart, "flow", "light");
  await pressChip("#day-card", hStart, "pain", "none");
  await b.eval(`(() => { const el = document.querySelector('#day-card .note-input'); el.focus(); el.value = '有点累，"早睡"'; el.dispatchEvent(new Event('input', { bubbles: true })); el.blur(); })()`);
  await wait(100);
  await selectDate(addDays(TODAY, -3));
  await pressChip("#day-card", addDays(TODAY, -3), "flow", "heavy");
  st = await getState();
  deepEq(st.logs[hStart], { flow: "light", pain: "none", note: '有点累，"早睡"' }, "导出前：经量/不舒服/带引号备注已保存");
  deepEq(st.logs[addDays(TODAY, -3)], { flow: "heavy" }, "导出前：只选了较多经量，不预填其他");
  eq(Object.prototype.hasOwnProperty.call(st.logs, addDays(TODAY, -2)), false, "没点的日子不产生日志");

  await tab("review");
  await b.eval(`window.__copied = null; window.__saved = null; window.GirluneNative = { copyText: function (t) { window.__copied = t; }, saveCsv: function (n, c) { window.__saved = { n: n, c: c }; } };`);
  await click('#review-body [data-action="copy-summary"]');
  await wait(80);
  const copied = await b.eval("window.__copied");
  includes(copied, "GIRLUNE · 经期记录小结", "小结标题");
  includes(copied, "已记录经期：1 次", "小结记录次数");
  includes(copied, "经期时长：平均 4 天（按已结束的 1 次经期算）", "小结按新规则给出平均经期");
  includes(copied, "平均周期：记录太少，暂时算不出", "小结不足周期时如实说明");
  includes(copied, "下次大概：记录太少，暂时不预测", "小结数据不足不预测");
  includes(copied, `- ${hStart} 至 ${hEnd}（共 4 天）`, "小结列出起止与共4天");
  includes(copied, "不能用于避孕", "小结带免责说明");
  excludes(copied, "默认值", "小结不再输出默认值说明");
  excludes(copied, "排卵", "小结无排卵内容");
  includes(await b.text("#toast"), "小结已复制", "复制成功提示");

  await click('#review-body [data-action="export-csv"]');
  await wait(100);
  const saved = await b.eval("window.__saved");
  eq(saved.n, `GIRLUNE-经期记录-${TODAY}.csv`, "CSV 文件名带整理日期");
  check(saved.c.charCodeAt(0) === 0xFEFF, "CSV 带 UTF-8 BOM");
  const csvLines = saved.c.replace(/^\uFEFF/, "").split("\r\n");
  eq(csvLines.length, 5, "CSV 表头+4天记录=5行");
  eq(csvLines[0], "日期,经期状态,经量,不舒服,备注", "CSV 表头");
  eq(csvLines[1], `"${hStart}","经期第1天","少","不痛","有点累，""早睡"""`, "CSV 正确转义引号并导出已选值");
  eq(csvLines[2], `"${addDays(TODAY, -3)}","经期第2天","较多","",""`, "CSV 未选项保持空白，不写默认");
  eq(csvLines[3], `"${addDays(TODAY, -2)}","经期第3天","","",""`, "CSV 完全没记的一天不预填经量/不舒服/备注");
  eq(csvLines[4], `"${hEnd}","经期第4天","","",""`, "CSV 最后一天未记录附注也保持空白");
  includes(await b.text("#toast"), "已保存到手机的 Download 文件夹", "原生保存提示");

  // browser download fallback (no native bridge)
  await b.eval("try { delete window.GirluneNative; } catch (e) { window.GirluneNative = undefined; }");
  for (const f of readdirSync(downloads)) { try { rmSync(join(downloads, f)); } catch (e) {} }
  await click('#review-body [data-action="export-csv"]');
  await wait(1200);
  const downloaded = readdirSync(downloads).filter((f) => f.endsWith(".csv"));
  if (downloaded.length) {
    const text = readFileSync(join(downloads, downloaded[0]), "utf8");
    check(text.includes("日期,经期状态,经量,不舒服,备注"), "桌面浏览器 Blob 下载的 CSV 内容完整");
    console.log("   browser fallback download:", downloaded.join(", "));
  } else {
    console.log("   (browser fallback download not captured by headless; native bridge contract verified)");
  }

  // refresh keeps everything
  await updateHashFreeReload();
  await b.reload(); await wait(220);
  st = await getState();
  eq(st.periods[0].start, hStart, "刷新后经期仍在");
  eq(st.periods[0].end, hEnd, "刷新后结束日仍在");
  eq(st.logs[hStart].note, '有点累，"早睡"', "刷新后备注含标点引号完整保留");

  // clear all: cancel / confirm / undo
  await tab("review");
  await click('#review-body [data-action="clear-all"]');
  await wait(100);
  eq(await b.eval(`document.getElementById('modal-backdrop').hidden`), false, "清空全部先弹出确认");
  modal = await b.text(".modal");
  includes(modal, "清空全部记录？", "清空确认标题");
  includes(modal, "经期日期、经量、不舒服和备注都会清空", "清空确认说明范围");
  await click('#modal-cancel');
  await wait(80);
  eq((await getState()).periods.length, 1, "先不清空不改数据");
  await click('#review-body [data-action="clear-all"]');
  await wait(80);
  await click('#modal-confirm');
  await wait(180);
  st = await getState();
  deepEq(st, { version: 3, periods: [], logs: {} }, "确认清空后本机存储回到完全空状态");
  includes(await b.text("#review-body"), "还没有记录", "清空后回顾回到空状态");
  eq(await exists('#review-body [data-action="copy-summary"]'), false, "清空后工具收起");
  includes(await b.text("#undo-text"), "已清空全部记录", "清空后提供撤销");
  await tab("today");
  hero = await b.text("#hero");
  includes(hero, "还没有记录", "清空后首页回到还没有记录");
  includes(hero, "记录太少，暂时不预测", "清空后首页不残留预测");
  excludes(hero, "经期中", "清空后不残留经期中");
  await tab("calendar");
  eq(await b.eval(`document.querySelectorAll('#cal-grid .is-period, #cal-grid .is-predicted').length`), 0, "清空后日历无标记");
  await tab("review");
  await click("#undo-btn");
  await wait(180);
  st = await getState();
  eq(st.periods.length, 1, "撤销清空恢复经期");
  eq(st.periods[0].start, hStart, "撤销清空恢复原开始日");
  eq(st.logs[hStart].flow, "light", "撤销清空恢复日志");
  eq(st.logs[hStart].note, '有点累，"早睡"', "撤销清空恢复备注");
  review = await b.text("#review-body");
  includes(review, "共 4 天", "撤销清空后回顾恢复记录");
  eq(await exists('#review-body [data-action="copy-summary"]'), true, "撤销清空后工具恢复");

  // real clear persists across reload
  await click('#review-body [data-action="clear-all"]');
  await wait(80);
  await click('#modal-confirm');
  await wait(150);
  await updateHashFreeReload();
  await b.reload(); await wait(220);
  st = await getState();
  deepEq(st, { version: 3, periods: [], logs: {} }, "清空后刷新仍是空，不会复活旧数据");
  includes(await b.text("#hero"), "还没有记录", "清空刷新后首页空状态");
  console.log(`   [${sectionName}] ${passed - sectionStart} 项通过`);

  // ═══════════════ D. Desktop browser layout & basic interaction ═══════════════
  section("D 桌面浏览器（1440×1000）：居中手机框、侧栏品牌、真实交互");
  await tab("today");
  await b.viewport(1440, 1000, false, 1);
  await wait(200);
  await reset();
  let dl = await b.eval(`(() => { const side = document.querySelector('.side-copy'); const frame = document.getElementById('app').getBoundingClientRect(); const sr = side.getBoundingClientRect(); const img = document.querySelector('.brand-mark'); return { sideDisplay: getComputedStyle(side).display, sideW: Math.round(sr.width), frameX: Math.round(frame.x), frameY: Math.round(frame.y), frameW: Math.round(frame.width), frameH: Math.round(frame.height), gap: Math.round(frame.x - sr.right), docW: document.documentElement.scrollWidth, iw: innerWidth, ih: innerHeight, imgOk: img.complete && img.naturalWidth > 0 }; })()`);
  eq(dl.sideDisplay, "block", "桌面显示左侧品牌介绍");
  check(dl.sideW >= 300, "侧栏有足够宽度", JSON.stringify(dl));
  eq(dl.frameW, 438, "桌面手机预览框宽438");
  eq(dl.frameH, 900, "桌面手机预览框高900（视口1000内）");
  check(dl.gap >= 30, "侧栏和手机框留有间距不相交", JSON.stringify(dl));
  check(dl.frameX > dl.sideW, "手机框位于侧栏右侧居中", JSON.stringify(dl));
  check(dl.docW <= dl.iw, "桌面无横向溢出", JSON.stringify(dl));
  check(dl.imgOk, "粉色图标正确加载");
  includes(await b.text(".side-copy"), "Girlune", "桌面侧栏保留 Girlune 品牌");
  includes(await b.text(".side-copy"), "MIT 开源", "桌面侧栏标注 MIT 开源");
  eq(await b.eval(`(() => { const a = document.getElementById('app').getBoundingClientRect(); const btn = document.querySelector('#hero .btn').getBoundingClientRect(); return Math.round(a.left) === Math.round(a.right) ? true : (btn.width > 0); })()`), true, "桌面主按钮正常布局");
  await shot("17-desktop-empty.png");

  // desktop interaction using real Input.dispatchMouseEvent on primary button
  const btnCenter = await b.eval(`(() => { const r = document.querySelector('#hero [data-action="start-today"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x: btnCenter.x, y: btnCenter.y, button: "left", clickCount: 1 });
  await b.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: btnCenter.x, y: btnCenter.y, button: "left", clickCount: 1 });
  await wait(180);
  eq(await exists("#start-confirm"), true, "桌面真实鼠标点击主按钮可打开开始确认");
  await click('#start-confirm [data-action="confirm-start"]');
  await wait(180);
  st = await getState();
  eq(st.periods.length, 1, "桌面确认后写入本机经期记录");
  includes(await b.text("#hero"), "经期中", "桌面首页同步经期中");
  await shot("18-desktop-active.png");

  // index.html (development source with icon.svg) at mobile size works too
  section("E 源文件 index.html（390×844）与成品结构核验");
  await b.viewport(390, 844, true, 2);
  await reset();
  await b.goto(INDEX_URL); await wait(200);
  includes(await b.text("#hero"), "还没有记录", "index.html 同样首次打开为空");
  eq(await b.eval(`(() => { const img = document.querySelector('.brand-mark'); return img.complete && img.naturalWidth > 0; })()`), true, "index.html 外链 icon.svg 可加载");
  await assertNoXOverflow("index.html 空首页");
  await click('#hero [data-action="start-today"]');
  await click('#start-confirm [data-action="confirm-start"]');
  st = await getState();
  eq(st.periods.length, 1, "index.html 功能一致");
  // packaged file has embedded icon
  await b.goto(URL); await wait(200);
  const imgInfo = await b.eval(`(() => { const img = document.querySelector('.brand-mark'); const link = document.querySelector('link[rel="icon"]'); return { src: img.getAttribute('src').slice(0, 34), href: link.getAttribute('href').slice(0, 34), ok: img.complete && img.naturalWidth > 0, rawRefs: document.documentElement.outerHTML.includes('="icon.svg"') }; })()`);
  check(imgInfo.src.startsWith("data:image/svg+xml;base64,"), "成品 Girlune.html 的图标内嵌为 data URI", JSON.stringify(imgInfo));
  check(imgInfo.href.startsWith("data:image/svg+xml;base64,"), "成品 favicon 同样内嵌", JSON.stringify(imgInfo));
  check(imgInfo.ok, "成品内嵌图标可正常渲染");
  eq(imgInfo.rawRefs, false, "成品不再引用外部 icon.svg");

  // ═══════════════ Final console / runtime check ═══════════════
  section("Z 运行时错误检查");
  eq(b.events.exceptions.length, 0, "全程没有未捕获 JS 异常", JSON.stringify(b.events.exceptions));
  eq(b.events.consoleErrors.length, 0, "全程没有 console.error", JSON.stringify(b.events.consoleErrors));
  eq(b.events.logErrors.length, 0, "全程没有浏览器 error 日志", JSON.stringify(b.events.logErrors));
  console.log(`   [${sectionName}] ${passed - sectionStart} 项通过`);

  writeFileSync(join(root, "test-summary.json"), JSON.stringify({ ok: true, assertions: passed, today: TODAY, shots }, null, 2));
  console.log(`\nALL PASSED — ${passed} assertions`);
} catch (err) {
  console.error("\nTEST FAILED:", err.message);
  try {
    await shot("failure.png");
    console.error("URL:", await b.eval("location.href"));
    console.error("State:", await b.eval("localStorage.getItem('girlune-app-v3')"));
    console.error("Hero:", await b.text("#hero"));
    console.error("Events:", JSON.stringify(b.events));
  } catch (e) { console.error("Could not collect failure snapshot:", e.message); }
  process.exitCode = 1;
} finally {
  await b.close();
}
