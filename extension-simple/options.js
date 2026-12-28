const input = document.getElementById('token');
const status = document.getElementById('status');

chrome.storage.local.get('tbToken').then(({ tbToken }) => { if (tbToken) input.placeholder = 'Saved. Paste a new one to replace it'; });

document.getElementById('save').addEventListener('click', async () => {
  const tbToken = input.value.trim();
  if (!tbToken) return;
  await chrome.storage.local.set({ tbToken });
  input.value = '';
  input.placeholder = 'Saved. Paste a new one to replace it';
  status.textContent = 'Saved. Click the button on a YouTube video.';
});
