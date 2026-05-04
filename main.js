const chat = document.getElementById('chat');
const promptInput = document.getElementById('prompt');
const status = document.getElementById('status');

function appendMessage(role, text, className = '') {
  const div = document.createElement('div');
  div.className = `message ${className}`;
  div.innerHTML = `<span class="${role}">${role === 'user' ? 'You' : 'Assistant'}:</span> ${escapeHtml(text)}`;
  chat.appendChild(div);
  chat.scrollTop = chat.scrollHeight;
}

function escapeHtml(str) {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

async function sendPrompt() {
  const prompt = promptInput.value.trim();
  if (!prompt) return;

  appendMessage('user', prompt);
  promptInput.value = '';
  promptInput.disabled = true;
  status.textContent = 'Waiting for response...';

  try {
    const response = await fetch('http://localhost:11434/api/generate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'deepseek-coder:1.3b',
        prompt: prompt,
        stream: false
      })
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();

    appendMessage(
      'assistant',
      data.response || '[No response returned]'
    );
  } catch (error) {
    appendMessage(
      'assistant',
      `Request failed: ${error.message}`,
      'error'
    );
  } finally {
    promptInput.disabled = false;
    promptInput.focus();
    status.textContent = '';
  }
}

promptInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    sendPrompt();
  }
});

appendMessage(
  'assistant',
  'Ready. Type a prompt and press Enter.'
);

promptInput.focus();