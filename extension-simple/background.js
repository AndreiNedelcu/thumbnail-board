import { sendToBoard } from './send.js';

const MENU = 'tb-send';
const BADGE = {
  added:       ['✓', '#2e9e4f', 'Sent to the board'],
  exists:      ['✓', '#6b6b6b', 'Already on the board (or deleted from it before)'],
  'not-video': ['?', '#b7791f', 'This is not a YouTube video'],
  'bad-token': ['!', '#c53030', 'Wrong token: paste it again in the options'],
  error:       ['!', '#c53030', 'Could not send'],
};

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU,
    title: 'Send to Thumbnail Board',
    contexts: ['link', 'image', 'page'],
    documentUrlPatterns: ['https://*.youtube.com/*'],
  });
});

async function send(url, tab) {
  const { tbToken } = await chrome.storage.local.get('tbToken');
  const tabId = tab?.id;
  if (tabId !== undefined) {
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#6b6b6b' });
    chrome.action.setBadgeText({ tabId, text: '…' });
  }
  const result = await sendToBoard({ url, token: tbToken });
  if (result.status === 'no-token' || result.status === 'bad-token') chrome.runtime.openOptionsPage();
  if (tabId === undefined) return;
  const [text, color, title] = BADGE[result.status] || BADGE.error;
  chrome.action.setBadgeBackgroundColor({ tabId, color });
  chrome.action.setBadgeText({ tabId, text: result.status === 'no-token' ? '' : text });
  chrome.action.setTitle({ tabId, title: [title, result.title, result.msg].filter(Boolean).join(' · ') });
  setTimeout(() => {
    chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
    chrome.action.setTitle({ tabId, title: 'Send this video to the board' }).catch(() => {});
  }, 4000);
}

// The toolbar button sends the video that is open in the tab.
chrome.action.onClicked.addListener(tab => send(tab.url || '', tab));

// Right-click any thumbnail or video link on YouTube to send it without opening it.
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU) send(info.linkUrl || info.srcUrl || info.pageUrl || '', tab);
});
