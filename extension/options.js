import { board } from './board.js';

const input = document.querySelector('input'), output = document.querySelector('output');
const say = (text, bad) => { output.textContent = text; output.className = bad ? 'bad' : ''; };

chrome.storage.local.get(['tbToken', 'tbAuthToken']).then((s) => { if (s.tbToken || s.tbAuthToken) say('Connected'); });
document.querySelector('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const token = input.value.trim();
  if (!token) return;
  try {
    const right = await board({ local: chrome.storage.local, session: chrome.storage.session }).use(token);
    say(right ? 'Connected' : 'Wrong token', !right);
    if (right) input.value = '';
  } catch { say('No connection', true); }
});
