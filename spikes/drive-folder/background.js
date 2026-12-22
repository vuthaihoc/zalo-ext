import { runSilent, session } from "./steps.js";

const arm = async () => { if (!(await chrome.alarms.get("auto"))) await chrome.alarms.create("auto", { periodInMinutes: 30 }); };
chrome.runtime.onInstalled.addListener(arm);
chrome.runtime.onStartup.addListener(async () => { await session(); await arm(); await runSilent("startup"); });
chrome.alarms.onAlarm.addListener(() => runSilent("alarm"));
chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: "page.html" }));
