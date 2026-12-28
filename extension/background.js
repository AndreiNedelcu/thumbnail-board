import { board } from './board.js';

const { local, session } = chrome.storage;
const tb = board({ local, session });

chrome.runtime.onMessage.addListener((message, _, reply) => {
  if (!['state', 'seen', 'pictures', 'save'].includes(message.type)) return;
  tb[message.type](message).then((answer) => {
    if (answer?.token) chrome.runtime.openOptionsPage();
    reply(answer);
  });
  return true; // the answer comes later
});

/** Saving happens in the page. A tab that was open before the extension gets the scripts now. */
async function capture(tab, url) {
  if (!tab?.id || !/^https:\/\/www\.youtube\.com\//.test(tab.url || '')) return;
  const message = { type: 'capture', url };
  try { await chrome.tabs.sendMessage(tab.id, message); } catch {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['youtube.js', 'content.js'] });
    await chrome.tabs.sendMessage(tab.id, message);
  }
}

chrome.runtime.onInstalled.addListener(({ reason }) => {
  chrome.contextMenus.create({ id: 'save', title: 'Save thumbnail', contexts: ['link', 'image'], documentUrlPatterns: ['https://www.youtube.com/*'] });
  if (reason === 'install') local.get(['tbToken', 'tbAuthToken']).then((s) => { if (!s.tbToken && !s.tbAuthToken) chrome.runtime.openOptionsPage(); });
});
chrome.contextMenus.onClicked.addListener((info, tab) => capture(tab, info.srcUrl || info.linkUrl));
chrome.action.onClicked.addListener((tab) => capture(tab, tab.url));
