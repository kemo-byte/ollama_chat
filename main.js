const chat = document.getElementById('chat');
const promptInput = document.getElementById('prompt');
const status = document.getElementById('status');
const modelSelect = document.getElementById('modelSelect');
const themeToggle = document.getElementById('themeToggle');

let conversation = [];



function applyTheme(theme) {
    if (theme === 'light') {
        document.body.classList.add('light');
        themeToggle.textContent = 'Light';
    } else {
        document.body.classList.remove('light');
        themeToggle.textContent = 'Dark';
    }

    localStorage.setItem('theme', theme);
}

themeToggle.addEventListener('click', () => {
    const isLight = document.body.classList.contains('light');
    applyTheme(isLight ? 'dark' : 'light');
});



function buildPrompt(userMessage) {
    const history = conversation
        .map(item => `${item.role}: ${item.content}`)
        .join('\n');

    return history
        ? `${history}\nuser: ${userMessage}\nassistant:`
        : `user: ${userMessage}\nassistant:`;
}


async function loadModels() {
    try {
        const response = await fetch('http://localhost:11434/api/tags');

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        const data = await response.json();
        const models = data.models || [];

        modelSelect.innerHTML = '';

        if (!models.length) {
            const option = document.createElement('option');
            option.textContent = 'No models found';
            modelSelect.appendChild(option);
            return;
        }

        models.forEach((model, index) => {
            const option = document.createElement('option');
            option.value = model.name;
            option.textContent = model.name;

            if (model.name === 'deepseek-coder:1.3b') {
                option.selected = true;
            } else if (index === 0 && !models.some(m => m.name === 'deepseek-coder:1.3b')) {
                option.selected = true;
            }

            modelSelect.appendChild(option);
        });

    } catch (error) {
        modelSelect.innerHTML = '<option>Failed to load</option>';
        appendMessage('assistant', `Could not load models: ${error.message}`, 'error');
    }
}

modelSelect.addEventListener('change', () => {
    conversation = [];
    chat.innerHTML = '';

    appendMessage(
        'assistant',
        `Switched to ${modelSelect.value}. New conversation started.`
    );
});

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
    const finalPrompt = buildPrompt(prompt);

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
                model: modelSelect.value,
                prompt: finalPrompt,
                stream: false
            })
        });



        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        const data = await response.json();
        const assistantText = data.response || '[No response returned]';

        conversation.push({
            role: 'user',
            content: prompt
        });

        conversation.push({
            role: 'assistant',
            content: assistantText
        });

        appendMessage('assistant', assistantText);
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
    'Ready. Select a model and type a prompt.'
);

loadModels();
promptInput.focus();

applyTheme(localStorage.getItem('theme') || 'dark');