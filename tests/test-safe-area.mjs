// Verify CSS safe-area spacing with simulated notch (top), side cutouts and gesture bar (bottom).
import { launchChrome } from "./cdp.mjs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const project = resolve(here, "..");
const out = join(here, ".artifacts", "safe-area");
mkdirSync(out, { recursive: true });
const URL = pathToFileURL(join(project, "Girlune.html")).href;
const b = await launchChrome(join(out, "profile"), out);
await b.init();
await b.viewport(390, 844, true, 2);
await b.goto(URL);
await b.eval("localStorage.clear(); location.hash = '';");
await new Promise((r) => setTimeout(r, 90));
await b.reload();

let passed = 0;
function eq(actual, expected, msg) { if (actual !== expected) throw new Error(`${msg}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`); passed++; }
function check(cond, msg, detail) { if (!cond) throw new Error(msg + (detail ? " :: " + JSON.stringify(detail) : "")); passed++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 0) Default: env() resolves to 0px in a regular viewport; layout keeps original metrics.
const base = await b.eval(`(() => { const cs = (sel) => getComputedStyle(document.querySelector(sel)); return { top: cs('.topbar').paddingTop, topL: cs('.topbar').paddingLeft, contentB: cs('.content').paddingBottom, tabB: cs('.tabbar').paddingBottom, undoB: cs('.undo-bar').bottom, toastB: cs('.toast').bottom, modalT: cs('.modal-backdrop').paddingTop }; })()`);
eq(base.top, "20px", "default top padding is 20px");
eq(base.topL, "22px", "default topbar side padding is 22px");
eq(base.contentB, "126px", "default content bottom padding is 126px");
eq(base.tabB, "9px", "default tabbar bottom padding is 9px");
eq(base.undoB, "84px", "default undo offset is 84px");
eq(base.toastB, "156px", "default toast offset is 156px");
eq(base.modalT, "22px", "default modal padding is 22px");

// 1) Portrait notch + gesture bar: safe-top 47px, safe-bottom 34px.
await b.eval("for (const [k,v] of [['--safe-top','47px'],['--safe-right','0px'],['--safe-bottom','34px'],['--safe-left','0px']]) document.documentElement.style.setProperty(k,v);");
await sleep(80);
const portrait = await b.eval(`(() => { const cs = (sel) => getComputedStyle(document.querySelector(sel)); const r = (sel) => document.querySelector(sel).getBoundingClientRect(); const topbar = r('.topbar'), tabbar = r('.tabbar'), hero = r('#hero'), frame = r('#app'), content = document.getElementById('content'); return { top: cs('.topbar').paddingTop, topL: cs('.topbar').paddingLeft, topR: cs('.topbar').paddingRight, contentT: cs('.content').paddingTop, contentB: cs('.content').paddingBottom, contentL: cs('.content').paddingLeft, tabPT: cs('.tabbar').paddingTop, tabPB: cs('.tabbar').paddingBottom, tabTop: tabbar.top, tabBottom: tabbar.bottom, topbarBottom: topbar.bottom, heroTop: hero.top, frameTop: frame.top, frameBottom: frame.bottom, docW: document.documentElement.scrollWidth, iw: innerWidth, contentSW: content.scrollWidth, contentCW: content.clientWidth }; })()`);
eq(portrait.top, "67px", "notch: topbar padding-top = 20 + 47");
eq(portrait.topL, "22px", "notch: left padding untouched");
eq(portrait.topR, "22px", "notch: right padding untouched");
eq(portrait.contentB, "160px", "gesture bar: content bottom padding = 126 + 34");
eq(portrait.tabPB, "43px", "gesture bar: tabbar bottom padding = 9 + 34");
eq(portrait.tabTop, 734, "gesture bar: tabbar raised above 34px inset (top 734 including 1px border)");
eq(portrait.tabBottom, 844, "gesture bar: tabbar background still reaches screen bottom");
eq(portrait.topbarBottom, 129, "notch: topbar grows by 47px (87 + 47)");
check(portrait.heroTop >= portrait.topbarBottom, "notch: hero starts below the padded topbar", portrait);
eq(portrait.docW <= portrait.iw, true, "notch: no horizontal overflow");
eq(portrait.contentSW <= portrait.contentCW + 1, true, "notch: content has no horizontal overflow");

// active period -> undo bar must sit above the raised tabbar and inside the gesture safe area
await b.click('#hero [data-action="start-today"]');
await b.click('#start-confirm [data-action="confirm-start"]');
await sleep(120);
const undo = await b.eval(`(() => { const cs = (sel) => getComputedStyle(document.querySelector(sel)); const u = document.querySelector('#undo-bar').getBoundingClientRect(); const t = document.querySelector('.tabbar').getBoundingClientRect(); return { hidden: document.getElementById('undo-bar').hidden, bottom: cs('.undo-bar').bottom, uBottom: u.bottom, tTop: t.top, gap: t.top - u.bottom, toastB: cs('.toast').bottom, contentB: cs('.content').paddingBottom, hasUndo: document.getElementById('app').classList.contains('has-undo') }; })()`);
eq(undo.hidden, false, "notch: undo bar visible after action");
eq(undo.bottom, "118px", "gesture bar: undo bottom offset = 84 + 34");
eq(undo.hasUndo, true, "undo class applied for extra bottom padding");
eq(undo.contentB, "228px", "gesture bar: content with undo bottom padding = 194 + 34");
check(undo.gap >= 7 && undo.uBottom < undo.tTop, "gesture bar: undo bar clears raised tabbar", undo);
eq(undo.toastB, "190px", "gesture bar: toast offset includes safe bottom");

// modal respects all insets
await b.click('.tab[data-view="review"]');
await sleep(80);
await b.click('#review-body [data-action="clear-all"]');
await sleep(100);
const modal = await b.eval(`(() => { const cs = getComputedStyle(document.querySelector('.modal-backdrop')); const m = document.querySelector('.modal').getBoundingClientRect(); return { pt: cs.paddingTop, pr: cs.paddingRight, pb: cs.paddingBottom, pl: cs.paddingLeft, mTop: m.top, mBottom: m.bottom, mLeft: m.left, mRight: m.right }; })()`);
eq(modal.pt, "69px", "modal: top padding = 22 + 47");
eq(modal.pb, "56px", "modal: bottom padding = 22 + 34");
eq(modal.pl, "22px", "modal: left padding default");
eq(modal.pr, "22px", "modal: right padding default");
check(modal.mTop >= 69 && modal.mBottom <= 844 - 56 && modal.mLeft >= 22 && modal.mRight <= 390 - 22, "modal stays inside inset-safe viewport", modal);
await b.click('#modal-cancel');

await b.click('.tab[data-view="today"]');
await b.eval("document.getElementById('content').scrollTop = 0");
await sleep(420);
await b.screenshot(join(out, "safe-area-portrait.png"));

// 2) Side safe areas (e.g. cutout / curved edge on the left/right): 16px each side.
await b.eval("for (const [k,v] of [['--safe-top','0px'],['--safe-right','16px'],['--safe-bottom','0px'],['--safe-left','16px']]) document.documentElement.style.setProperty(k,v);");
await sleep(80);
const sides = await b.eval(`(() => { const cs = (sel) => getComputedStyle(document.querySelector(sel)); const c = document.getElementById('content'); const hero = document.querySelector('#hero').getBoundingClientRect(); const app = document.getElementById('app').getBoundingClientRect(); const tab = getComputedStyle(document.querySelector('.tabbar')); const undo = getComputedStyle(document.querySelector('.undo-bar')); return { topL: cs('.topbar').paddingLeft, topR: cs('.topbar').paddingRight, contentL: cs('.content').paddingLeft, contentR: cs('.content').paddingRight, tabL: tab.paddingLeft, tabR: tab.paddingRight, undoL: undo.left, undoR: undo.right, heroLeft: hero.left, heroRight: hero.right, appLeft: app.left, appRight: app.right, docW: document.documentElement.scrollWidth, iw: innerWidth, contentSW: c.scrollWidth, contentCW: c.clientWidth }; })()`);
eq(sides.topL, "38px", "sides: topbar left padding = 22 + 16");
eq(sides.topR, "38px", "sides: topbar right padding = 22 + 16");
eq(sides.contentL, "36px", "sides: content left padding = 20 + 16");
eq(sides.contentR, "36px", "sides: content right padding = 20 + 16");
eq(sides.tabL, "34px", "sides: tabbar left padding = 18 + 16");
eq(sides.tabR, "34px", "sides: tabbar right padding = 18 + 16");
eq(sides.undoL, "30px", "sides: undo left offset = 14 + 16");
eq(sides.undoR, "30px", "sides: undo right offset = 14 + 16");
check(sides.heroLeft >= sides.appLeft + 36 && sides.heroRight <= sides.appRight - 36, "sides: hero stays inside side insets", sides);
eq(sides.docW <= sides.iw, true, "sides: no page horizontal overflow");
eq(sides.contentSW <= sides.contentCW + 1, true, "sides: no content horizontal overflow");

// 3) All four insets together still no overflow (e.g. edge-to-edge standalone web app).
await b.eval("for (const [k,v] of [['--safe-top','47px'],['--safe-right','16px'],['--safe-bottom','34px'],['--safe-left','16px']]) document.documentElement.style.setProperty(k,v);");
await sleep(80);
const all = await b.eval(`(() => { const c = document.getElementById('content'); return { docW: document.documentElement.scrollWidth, iw: innerWidth, contentSW: c.scrollWidth, contentCW: c.clientWidth }; })()`);
eq(all.docW <= all.iw, true, "all insets: no page horizontal overflow");
eq(all.contentSW <= all.contentCW + 1, true, "all insets: no content horizontal overflow");

const exceptions = b.events.exceptions.length, consoleErrors = b.events.consoleErrors.length;
eq(exceptions, 0, "safe-area test: no runtime exceptions");
eq(consoleErrors, 0, "safe-area test: no console errors");
console.log(`SAFE AREA PASSED — ${passed} assertions`);
await b.close();
