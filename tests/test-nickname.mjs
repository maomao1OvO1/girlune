// End-to-end tests for the customizable greeting name (Girlune v0.2.2).
import { launchChrome } from "./cdp.mjs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const project = resolve(here, "..");
const root = join(here, ".artifacts");
const out = join(root, "nickname");
mkdirSync(out, { recursive: true });
const URL = pathToFileURL(join(project, "Girlune.html")).href;
const KEY = "girlune-app-v3";
const PREFS = "girlune-prefs-v1";
const PRESETS = ["妈妈", "姐姐", "阿姨", "美女", "小仙女"];
const DEFAULT_NICK = "___";
const b = await launchChrome(join(out, "profile"), join(out, "downloads"));
await b.init();
await b.viewport(390, 844, true, 2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
function eq(actual, expected, msg) { if (actual !== expected) throw new Error(`${msg}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`); passed++; }
function check(cond, msg, detail) { if (!cond) throw new Error(msg + (detail ? " :: " + JSON.stringify(detail) : "")); passed++; }
function includes(hay, needle, msg) { if (!String(hay).includes(needle)) throw new Error(`${msg}: missing ${JSON.stringify(needle)} in ${String(hay).slice(0, 400)}`); passed++; }
const exists = (sel) => b.eval(`Boolean(document.querySelector(${JSON.stringify(sel)}))`);
const st = async (key) => JSON.parse(await b.eval(`localStorage.getItem(${JSON.stringify(key)}) || "null"`));
const prefs = () => st(PREFS);
const greeting = () => b.text("#hello-line");
async function click(sel) { await b.click(sel); await wait(40); }
async function shot(name) { await wait(450); await b.screenshot(join(out, name)); }
async function setInput(value) {
  await b.eval(`(() => { const el = document.querySelector('#nickname-input'); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await wait(50);
}
async function noOverflow(label) {
  const m = await b.eval(`(() => { const c = document.getElementById('content'); const h = document.querySelector('#hello-line').getBoundingClientRect(); const btn = document.querySelector('#edit-nickname-btn').getBoundingClientRect(); return { iw: innerWidth, docW: document.documentElement.scrollWidth, contentCW: c.clientWidth, contentSW: c.scrollWidth, helloLeft: h.left, helloRight: h.right, btnRight: btn.right, btnTop: btn.top, btnBottom: btn.bottom }; })()`);
  check(m.docW <= m.iw, label + ": no page horizontal overflow", m);
  check(m.contentSW <= m.contentCW + 1, label + ": content has no horizontal overflow", m);
  check(m.helloLeft >= 0 && m.helloRight <= m.iw + 1, label + ": greeting stays inside viewport", m);
  check(m.btnRight <= m.iw - 8, label + ": nickname button stays inside viewport", m);
}

try {
  await b.goto(URL);
  await b.eval("localStorage.clear(); if (location.hash) location.hash = '';");
  await wait(80); await b.reload(); await wait(150);
  const prefix = await b.eval("(() => { const h = new Date().getHours(); return h < 11 ? '早上好' : h < 18 ? '下午好' : '晚上好'; })()");

  console.log("=== 默认称呼：下划线占位，不叫妈妈 ===");
  eq(await b.eval(`localStorage.getItem(${JSON.stringify(PREFS)})`), null, "首次打开没有称呼偏好记录");
  eq(await greeting(), `${prefix}，${DEFAULT_NICK}`, "默认问候显示下划线占位");
  check(!(await greeting()).includes("妈妈"), "默认问候不出现“妈妈”");
  eq(await b.text("#edit-nickname-btn"), "改称呼", "日期旁有改称呼按钮");
  eq(await b.eval(`document.querySelector('#edit-nickname-btn').getAttribute('aria-expanded')`), "false", "默认未展开改称呼面板");
  const btnH = await b.eval(`Math.round(document.querySelector('#edit-nickname-btn').getBoundingClientRect().height)`);
  check(btnH >= 44, "改称呼按钮触控高度 ≥44px", btnH);
  eq(await b.text("#nickname-editor"), "", "默认不显示编辑面板");
  eq(await st(KEY), null, "改称呼相关代码未写入经期记录");
  await noOverflow("默认主页");
  await shot("nickname-01-default.png");

  console.log("=== 预设与功能面板 ===");
  await click('#edit-nickname-btn');
  eq(await b.text("#nickname-editor h2"), "希望怎么称呼你？", "面板标题");
  const hint = await b.text(".nickname-hint");
  includes(hint, "最多 8 个字", "说明长度上限");
  includes(hint, "不写就用下划线占位", "说明留空回退默认");
  includes(hint, "只保存在这台设备上", "说明本机保存");
  includes(await b.text(".nickname-custom-label"), "自己写一个", "有自定义输入标签");
  const presetInfo = await b.eval(`Array.from(document.querySelectorAll('.nickname-presets .preset-chip')).map(e => ({ text: e.innerText.trim(), pressed: e.getAttribute('aria-pressed'), h: Math.round(e.getBoundingClientRect().height) }))`);
  eq(presetInfo.map((x) => x.text).join("|"), PRESETS.join("|"), "预设选项齐全且顺序稳定");
  for (const p of presetInfo) { eq(p.pressed, "false", `默认未选中预设 ${p.text}`); check(p.h >= 44, `预设 ${p.text} 触控高度 ≥44px`, p); }
  eq(await b.eval(`document.querySelector('#nickname-input').value`), DEFAULT_NICK, "自定义框预填当前占位");
  eq(await b.eval(`document.activeElement && document.activeElement.id`), "nickname-input", "打开面板后自动聚焦输入框");
  eq(await b.eval(`(() => { const i = document.querySelector('#nickname-input'); return i.selectionStart === 0 && i.selectionEnd === ${DEFAULT_NICK.length}; })()`), true, "打开面板时全选当前称呼便于直接改写");
  eq(await b.eval(`document.querySelector('#edit-nickname-btn').getAttribute('aria-expanded')`), "true", "展开后 aria-expanded=true");
  await noOverflow("称呼编辑面板");
  await shot("nickname-02-editor.png");

  console.log("=== 点预设 -> 保存 -> 问候与持久化 ===");
  await click('.preset-chip[data-nickname="小仙女"]');
  eq(await b.eval(`document.querySelector('#nickname-input').value`), "小仙女", "点预设填入输入框");
  eq(await b.eval(`document.querySelector('.preset-chip[data-nickname="小仙女"]').getAttribute('aria-pressed')`), "true", "选中的预设高亮");
  eq(await b.eval(`document.querySelectorAll('.preset-chip[aria-pressed="true"]').length`), 1, "只高亮一个预设");
  eq(await greeting(), `${prefix}，${DEFAULT_NICK}`, "未保存前问候保持原样");
  eq(await st(PREFS), null, "未保存前不写偏好");
  await click('#nickname-editor [data-action="save-nickname"]');
  eq(await greeting(), `${prefix}，小仙女`, "保存后问候使用预设称呼");
  eq((await prefs()).nickname, "小仙女", "称呼写入本机偏好");
  eq(await st(KEY), null, "只改称呼，不写经期记录");
  eq(await b.text("#nickname-editor"), "", "保存后面板收起");
  eq(await b.eval(`document.querySelector('#edit-nickname-btn').getAttribute('aria-expanded')`), "false", "保存后 aria-expanded=false");
  includes(await b.text("#toast"), "称呼已保存", "保存后有提示");
  await noOverflow("保存预设后主页");
  await shot("nickname-03-preset-saved.png");

  await b.reload(); await wait(220);
  eq(await greeting(), `${prefix}，小仙女`, "刷新后称呼仍保留");
  eq((await prefs()).nickname, "小仙女", "刷新后偏好仍在本地");
  eq(await st(KEY), null, "刷新后没有意外写入经期数据");

  console.log("=== 预设回选妈妈 & 自定义输入 ===");
  await click('#edit-nickname-btn');
  eq(await b.eval(`document.querySelector('.preset-chip[data-nickname="小仙女"]').getAttribute('aria-pressed')`), "true", "再次打开时当前称呼对应预设高亮");
  eq(await b.eval(`document.querySelector('#nickname-input').value`), "小仙女", "再次打开时输入框回填当前称呼");
  await click('.preset-chip[data-nickname="妈妈"]');
  eq(await b.eval(`document.querySelector('#nickname-input').value`), "妈妈", "可以选回妈妈预设");
  await click('#nickname-editor [data-action="save-nickname"]');
  eq(await greeting(), `${prefix}，妈妈`, "保存妈妈预设生效");
  eq((await prefs()).nickname, "妈妈", "妈妈预设立即写入");

  await click('#edit-nickname-btn');
  await b.eval(`(() => { const el = document.querySelector('#nickname-input'); el.focus(); el.select(); })()`);
  await b.send("Input.insertText", { text: "宝贝" });
  await wait(100);
  eq(await b.eval(`document.querySelector('#nickname-input').value`), "宝贝", "真实键盘输入替换为自定义称呼");
  eq(await b.eval(`document.querySelectorAll('.preset-chip[aria-pressed="true"]').length`), 0, "自定义称呼不匹配预设时没有高亮");
  await click('#nickname-editor [data-action="save-nickname"]');
  eq(await greeting(), `${prefix}，宝贝`, "自定义称呼保存到问候");
  eq((await prefs()).nickname, "宝贝", "自定义称呼写入本机偏好");

  console.log("=== 超长截断、长称呼排版、留空回退 ===");
  await click('#edit-nickname-btn');
  await setInput("亲爱的漂亮妈妈宝贝呀");
  eq(await b.eval(`document.querySelector('#nickname-input').value`), "亲爱的漂亮妈妈宝贝呀".slice(0, 8), "输入框最多保留 8 个字");
  await click('#nickname-editor [data-action="save-nickname"]');
  const eight = "亲爱的漂亮妈妈宝";
  eq(await greeting(), `${prefix}，${eight}`, "超过 8 个字自动截到 8 个");
  eq((await prefs()).nickname, eight, "保存的称呼最多 8 个字");
  eq(await b.eval(`document.querySelector('#hello-line').classList.contains('is-long')`), true, "较长称呼使用紧凑字号");
  eq(await b.eval(`getComputedStyle(document.querySelector('#hello-line')).fontSize`), "26px", "长称呼字号降到 26px");
  await noOverflow("8 字长称呼主页");
  await shot("nickname-04-long.png");

  await click('#edit-nickname-btn');
  await setInput("   ");
  await click('#nickname-editor [data-action="save-nickname"]');
  eq(await greeting(), `${prefix}，${DEFAULT_NICK}`, "只填空格保存后回到下划线占位");
  eq((await prefs()).nickname, DEFAULT_NICK, "留空保存写入下划线默认");
  eq(await b.eval(`document.querySelector('#hello-line').classList.contains('is-long')`), false, "回到短默认后字号恢复");

  console.log("=== 先不改、回车保存、特殊字符安全 ===");
  await click('#edit-nickname-btn');
  await click('.preset-chip[data-nickname="姐姐"]');
  await click('#nickname-editor [data-action="cancel-nickname"]');
  eq(await greeting(), `${prefix}，${DEFAULT_NICK}`, "先不改不改变当前称呼");
  eq((await prefs()).nickname, DEFAULT_NICK, "先不改不写入预设");
  eq(await b.text("#nickname-editor"), "", "先不改收起面板");

  await click('#edit-nickname-btn');
  await setInput("女神");
  await b.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await wait(120);
  eq(await greeting(), `${prefix}，女神`, "在输入框按回车也能保存");
  eq((await prefs()).nickname, "女神", "回车保存写入偏好");
  eq(await b.text("#nickname-editor"), "", "回车保存后面板收起");

  await click('#edit-nickname-btn');
  await setInput("<b>妈</b>");
  await click('#nickname-editor [data-action="save-nickname"]');
  eq(await greeting(), `${prefix}，<b>妈</b>`, "特殊字符称呼按纯文本显示");
  eq(await b.eval(`document.querySelector('#hello-line b') === null`), true, "称呼不会被当作 HTML 注入");
  eq((await prefs()).nickname, "<b>妈</b>", "特殊字符原样保存在本地偏好");
  await click('#edit-nickname-btn');
  eq(await b.eval(`document.querySelector('#nickname-input').value`), "<b>妈</b>", "重新编辑时回填特殊字符称呼");
  await click('#nickname-editor [data-action="cancel-nickname"]');

  console.log("=== 改称呼不影响经期记录；清空记录不清称呼 ===");
  await click('#edit-nickname-btn');
  await click('.preset-chip[data-nickname="姐姐"]');
  await click('#nickname-editor [data-action="save-nickname"]');
  eq(await greeting(), `${prefix}，姐姐`, "切回姐姐预设");
  await click('#hero [data-action="start-today"]');
  await click('#start-confirm [data-action="confirm-start"]');
  await wait(120);
  let data = await st(KEY);
  eq(data.periods.length, 1, "改称呼后开始经期功能正常");
  eq((await prefs()).nickname, "姐姐", "写经期记录不改称呼");
  await click('.tab[data-view="review"]');
  await wait(80);
  await click('#review-body [data-action="clear-all"]');
  await wait(80);
  await click('#modal-confirm');
  await wait(120);
  data = await st(KEY);
  eq(data.periods.length, 0, "清空全部记录生效");
  eq(Object.keys(data.logs).length, 0, "清空后日志为空");
  eq((await prefs()).nickname, "姐姐", "清空经期记录不会清掉称呼");
  eq(await b.eval(`localStorage.getItem(${JSON.stringify(PREFS)}) !== null`), true, "称呼偏好仍在 localStorage");
  await click('.tab[data-view="today"]');
  await wait(80);
  eq(await greeting(), `${prefix}，姐姐`, "清空记录回到今天仍称姐姐");
  await noOverflow("清空后主页");

  const exc = b.events.exceptions.length, ce = b.events.consoleErrors.length;
  eq(exc, 0, "全程无未捕获 JS 异常");
  eq(ce, 0, "全程无 console.error");
  console.log(`\nNICKNAME PASSED — ${passed} assertions`);
} catch (err) {
  console.error("\nNICKNAME TEST FAILED:", err.message);
  try { await shot("nickname-failure.png"); console.error("URL", await b.eval("location.href")); console.error("Greeting", await greeting()); console.error("Prefs", JSON.stringify(await prefs())); console.error("Events", JSON.stringify(b.events)); } catch (e) { console.error(e.message); }
  process.exitCode = 1;
} finally {
  await b.close();
}
