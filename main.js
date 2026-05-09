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

    div.innerHTML = `
      <span class="${role}">${role === 'user' ? 'You' : 'Assistant'}:</span>
      <div class="message-content" dir="auto">${formatTextContent(escapeHtml(text))}</div>
    `;

    chat.appendChild(div);
    chat.scrollTop = chat.scrollHeight;

    return div;
}

function escapeHtml(str) {
    return str
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;');
}

function formatTextContent(text) {
    if (!text) return '';
    
    const lines = text.split('\n');
    const resultElements = [];
    
    let inCodeBlock = false;
    let codeLanguage = '';
    let codeLines = [];
    
    let normalTextLines = [];
    
    const flushNormalText = () => {
        if (normalTextLines.length === 0) return;
        
        let formattedText = normalTextLines.join('\n');
        
        // Normalize and clean up messy bullet patterns:
        formattedText = formattedText.replace(/^\s*([\*\-\u2022]|&amp;)\s+([\*\-\u2022]|&amp;)\s+/gm, '✦ ');
        formattedText = formattedText.replace(/^\s*\*\*\s+([\*\-\u2022]|&amp;)\s+/gm, '✦ ');
        formattedText = formattedText.replace(/^\s*([\*\-\u2022]|&amp;)\s+/gm, '✦ ');

        // Organize list items: consecutive lines starting with '✦' are grouped together 
        // and merged into a single beautiful horizontal list line, separated by a sleek spacer '✦'
        let subLines = formattedText.split('\n');
        let organizedLines = [];
        let currentListGroup = [];

        const flushListGroup = () => {
            if (currentListGroup.length > 0) {
                organizedLines.push(`<div class="single-line-list">${currentListGroup.join(' <span class="list-separator">✦</span> ')}</div>`);
                currentListGroup = [];
            }
        };

        for (let i = 0; i < subLines.length; i++) {
            let line = subLines[i];
            let trimmed = line.trim();

            if (trimmed.startsWith('✦')) {
                let itemContent = trimmed.substring(1).trim();
                if (itemContent) {
                    currentListGroup.push(itemContent);
                }
            } else {
                flushListGroup();
                organizedLines.push(line);
            }
        }
        flushListGroup();

        formattedText = organizedLines.join('\n');

        // Parse bold markdown formatting: **text** -> <strong>text</strong>
        formattedText = formattedText.replace(/\*\*([^\*]+)\*\*/g, '<strong>$1</strong>');
        
        // Parse italic markdown formatting: *text* -> <em>text</em>
        formattedText = formattedText.replace(/\*([^\*]+)\*/g, '<em>$1</em>');
        
        // Parse inline code formatting: `code` -> <code class="inline-code">code</code>
        formattedText = formattedText.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
        
        resultElements.push(formattedText);
        normalTextLines = [];
    };
    
    const flushCodeBlock = () => {
        const lang = codeLanguage || 'code';
        const codeText = codeLines.join('\n');
        const codeBlockHtml = `
<div class="code-block-container" dir="ltr">
    <div class="code-block-header">
        <span class="code-language">${lang}</span>
        <button class="copy-code-btn" type="button">Copy</button>
    </div>
    <pre class="code-block-pre"><code class="code-block-code">${codeText}</code></pre>
</div>`;
        resultElements.push(codeBlockHtml);
        codeLines = [];
        codeLanguage = '';
    };

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();
        
        if (trimmed.startsWith('```')) {
            if (inCodeBlock) {
                flushCodeBlock();
                inCodeBlock = false;
            } else {
                flushNormalText();
                inCodeBlock = true;
                codeLanguage = trimmed.substring(3).trim();
            }
        } else {
            if (inCodeBlock) {
                codeLines.push(line);
            } else {
                normalTextLines.push(line);
            }
        }
    }
    
    if (inCodeBlock) {
        flushCodeBlock();
    } else {
        flushNormalText();
    }
    
    return resultElements.join('\n');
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
                stream: true
            })
        });

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();

        let assistantText = '';

        const assistantEl = document.createElement('div');
        assistantEl.className = 'message assistant';
        assistantEl.innerHTML = `
            <span class="assistant">Assistant:</span>
            <div class="message-content" dir="auto"></div>
        `;
        chat.appendChild(assistantEl);
        chat.scrollTop = chat.scrollHeight;

        const contentEl = assistantEl.querySelector('.message-content');

        while (true) {
            const { value, done } = await reader.read();
            if (done) break;

            const chunk = decoder.decode(value, { stream: true });
            const lines = chunk.split('\n').filter(Boolean);

            for (const line of lines) {
                const data = JSON.parse(line);

                if (data.response) {
                    assistantText += data.response;
                    const isAtBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 50;
                    
                    const savedSel = getSelectionCharacterOffsetWithin(contentEl);
                    contentEl.innerHTML = formatTextContent(escapeHtml(assistantText));
                    if (savedSel) {
                        restoreSelectionCharacterOffsetWithin(contentEl, savedSel);
                    }
                    
                    if (isAtBottom) {
                        chat.scrollTop = chat.scrollHeight;
                    }
                }

                if (data.done) {
                    conversation.push({
                        role: 'user',
                        content: prompt
                    });

                    conversation.push({
                        role: 'assistant',
                        content: assistantText
                    });
                }
            }
        }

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

function getSelectionCharacterOffsetWithin(element) {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) {
        return null;
    }
    const range = selection.getRangeAt(0);
    if (!element.contains(range.startContainer) || !element.contains(range.endContainer)) {
        return null;
    }
    
    const preSelectionRange = range.cloneRange();
    preSelectionRange.selectNodeContents(element);
    preSelectionRange.setEnd(range.startContainer, range.startOffset);
    const start = preSelectionRange.toString().length;
    
    return {
        start: start,
        end: start + range.toString().length
    };
}

function restoreSelectionCharacterOffsetWithin(element, selectionState) {
    if (!selectionState) return;
    const selection = window.getSelection();
    if (!selection) return;
    
    let charIndex = 0;
    const range = document.createRange();
    range.setStart(element, 0);
    range.collapse(true);
    
    const nodeStack = [element];
    let foundStart = false;
    let foundEnd = false;
    
    while (nodeStack.length > 0) {
        const node = nodeStack.pop();
        
        if (node.nodeType === Node.TEXT_NODE) {
            const nextCharIndex = charIndex + node.length;
            if (!foundStart && selectionState.start >= charIndex && selectionState.start <= nextCharIndex) {
                range.setStart(node, selectionState.start - charIndex);
                foundStart = true;
            }
            if (!foundEnd && selectionState.end >= charIndex && selectionState.end <= nextCharIndex) {
                range.setEnd(node, selectionState.end - charIndex);
                foundEnd = true;
            }
            charIndex = nextCharIndex;
        } else {
            let i = node.childNodes.length;
            while (i--) {
                nodeStack.push(node.childNodes[i]);
            }
        }
        
        if (foundStart && foundEnd) {
            break;
        }
    }
    
    if (foundStart) {
        if (!foundEnd) {
            range.setEnd(element, element.childNodes.length);
        }
        selection.removeAllRanges();
        selection.addRange(range);
    }
}

chat.addEventListener('click', (event) => {
    if (event.target && event.target.classList.contains('copy-code-btn')) {
        const button = event.target;
        const container = button.closest('.code-block-container');
        const codeEl = container.querySelector('.code-block-code');
        const textToCopy = codeEl.textContent;

        navigator.clipboard.writeText(textToCopy).then(() => {
            button.textContent = 'Copied!';
            button.classList.add('copied');
            setTimeout(() => {
                button.textContent = 'Copy';
                button.classList.remove('copied');
            }, 2000);
        }).catch(err => {
            console.error('Failed to copy text: ', err);
        });
    }
});