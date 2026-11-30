const chat = document.getElementById('chat');
const promptInput = document.getElementById('prompt');
const sendBtn = document.getElementById('sendBtn');
const status = document.getElementById('status');
const modelSelect = document.getElementById('modelSelect');
const themeToggle = document.getElementById('themeToggle');
const connectBtn = document.getElementById('connectBtn');
const connectionDot = document.getElementById('connectionDot');
const connectionModal = document.getElementById('connectionModal');
const closeModalBtn = document.getElementById('closeModalBtn');
const connectionSummary = document.getElementById('connectionSummary');
const ollamaUrlInput = document.getElementById('ollamaUrlInput');
const saveUrlBtn = document.getElementById('saveUrlBtn');
const autoUrlBtn = document.getElementById('autoUrlBtn');
const mobileAccessHint = document.getElementById('mobileAccessHint');
const mobileUrlList = document.getElementById('mobileUrlList');

const STORAGE_KEYS = {
    theme: 'theme',
    ollamaBaseUrl: 'ollamaBaseUrl'
};

let conversation = [];
let activeApiBase = null;
let activeController = null;
let isStreaming = false;
let loadedModelCount = 0;
let lastConnectionError = '';

function applyTheme(theme) {
    if (theme === 'light') {
        document.body.classList.add('light');
        themeToggle.textContent = 'Light';
    } else {
        document.body.classList.remove('light');
        themeToggle.textContent = 'Dark';
    }

    localStorage.setItem(STORAGE_KEYS.theme, theme);
}

themeToggle.addEventListener('click', () => {
    const isLight = document.body.classList.contains('light');
    applyTheme(isLight ? 'dark' : 'light');
});

function normalizeBaseUrl(rawUrl) {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) return '';

    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    const parsed = new URL(withProtocol);
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
}

function getSavedCustomUrl() {
    try {
        return localStorage.getItem(STORAGE_KEYS.ollamaBaseUrl) || '';
    } catch {
        return '';
    }
}

function setSavedCustomUrl(url) {
    try {
        if (url) {
            localStorage.setItem(STORAGE_KEYS.ollamaBaseUrl, url);
        } else {
            localStorage.removeItem(STORAGE_KEYS.ollamaBaseUrl);
        }
    } catch {
        // Ignore storage errors in restricted contexts
    }
}

function applyUrlQueryOverride() {
    if (window.location.protocol === 'file:') return;
    const params = new URLSearchParams(window.location.search);
    const ollamaParam = params.get('ollama');
    if (!ollamaParam) return;

    if (ollamaParam.toLowerCase() === 'auto') {
        setSavedCustomUrl('');
        return;
    }

    try {
        setSavedCustomUrl(normalizeBaseUrl(ollamaParam));
    } catch {
        // Ignore invalid query parameter
    }
}

function getCandidateBaseUrls() {
    const customUrl = getSavedCustomUrl();
    if (customUrl) {
        return [customUrl];
    }

    const protocol = window.location.protocol;
    if (protocol === 'http:' || protocol === 'https:') {
        const candidates = [''];
        if (protocol === 'http:') {
            const rawHost = window.location.hostname;
            const host = !rawHost || rawHost === '0.0.0.0' || rawHost === '[::]' ? 'localhost' : rawHost;
            candidates.push(`http://${host}:11434`);
        }
        return candidates;
    }

    return ['http://localhost:11434'];
}

function describeEndpoint(baseUrl) {
    if (baseUrl === '') return 'Same-origin proxy (/api)';
    return baseUrl || 'Not connected';
}

function setConnectionState(state, detail = '') {
    connectionDot.classList.remove('connected', 'connecting', 'error');
    if (state) {
        connectionDot.classList.add(state);
    }
    lastConnectionError = state === 'error' ? detail : '';
    updateConnectionSummary();
}

function updateConnectionSummary() {
    const customUrl = getSavedCustomUrl();
    const modeLabel = customUrl ? `Custom (${customUrl})` : 'Auto';

    if (activeApiBase !== null) {
        connectionSummary.textContent = `Connected via ${describeEndpoint(activeApiBase)} • Mode: ${modeLabel} • ${loadedModelCount} model${loadedModelCount === 1 ? '' : 's'} available`;
    } else if (lastConnectionError) {
        connectionSummary.textContent = `Disconnected (${modeLabel}) — ${lastConnectionError}`;
    } else {
        connectionSummary.textContent = `Connecting (${modeLabel})...`;
    }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 5000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        return await fetch(url, {
            ...options,
            signal: controller.signal
        });
    } finally {
        clearTimeout(timer);
    }
}

async function probeModelsEndpoint(baseUrl) {
    const response = await fetchWithTimeout(`${baseUrl}/api/tags`, {}, 5000);
    const isProxy = response.headers.get('x-ollama-proxy') === '1';

    let data = null;
    try {
        data = await response.json();
    } catch {
        data = null;
    }

    if (!response.ok) {
        const detail = data && data.error ? data.error : `HTTP ${response.status}`;
        return { ok: false, isProxy, error: detail };
    }

    if (!data || !Array.isArray(data.models)) {
        return { ok: false, isProxy, error: 'Invalid response from Ollama /api/tags' };
    }

    return { ok: true, isProxy, models: data.models };
}

function buildPrompt(userMessage) {
    const history = conversation
        .map(item => `${item.role}: ${item.content}`)
        .join('\n');

    return history
        ? `${history}\nuser: ${userMessage}\nassistant:`
        : `user: ${userMessage}\nassistant:`;
}

function populateModelSelect(models) {
    const previousValue = modelSelect.value;
    modelSelect.innerHTML = '';

    if (!models.length) {
        const option = document.createElement('option');
        option.value = '';
        option.textContent = 'No models found';
        modelSelect.appendChild(option);
        return;
    }

    const hasPrevious = previousValue && models.some(m => m.name === previousValue);
    const hasDefault = models.some(m => m.name === 'deepseek-coder:1.3b');

    models.forEach((model, index) => {
        const option = document.createElement('option');
        option.value = model.name;
        option.textContent = model.name;

        if (hasPrevious && model.name === previousValue) {
            option.selected = true;
        } else if (!hasPrevious && hasDefault && model.name === 'deepseek-coder:1.3b') {
            option.selected = true;
        } else if (!hasPrevious && !hasDefault && index === 0) {
            option.selected = true;
        }

        modelSelect.appendChild(option);
    });
}

function appendConnectionError(errorMessage, { reachedProxy = false } = {}) {
    let hint;
    if (reachedProxy) {
        hint = 'The web server proxy is active, so just make sure Ollama is running on the host computer (`ollama serve`).';
    } else if (window.location.protocol === 'file:') {
        hint = 'Make sure Ollama is running locally (`ollama serve`).';
    } else {
        hint = 'Run `node server.js` on the host computer (recommended for Wi-Fi/hotspot), or configure Ollama with `OLLAMA_HOST=0.0.0.0` and `OLLAMA_ORIGINS="*"`.';
    }

    const div = appendMessage('assistant', `Could not load models: ${errorMessage}\n${hint}`, 'error');
    const actions = document.createElement('div');
    actions.className = 'error-actions';

    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'inline-action-btn';
    retryBtn.textContent = 'Retry';
    retryBtn.addEventListener('click', () => {
        loadModels();
    });

    const settingsBtn = document.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.className = 'inline-action-btn';
    settingsBtn.textContent = 'Connection Settings';
    settingsBtn.addEventListener('click', () => {
        openConnectionModal();
    });

    actions.appendChild(retryBtn);
    actions.appendChild(settingsBtn);
    div.appendChild(actions);
    chat.scrollTop = chat.scrollHeight;
}

async function loadModels({ silentError = false } = {}) {
    const candidates = getCandidateBaseUrls();
    setConnectionState('connecting');

    let lastError = 'Connection failed';
    let reachedProxy = false;

    for (const candidate of candidates) {
        try {
            const result = await probeModelsEndpoint(candidate);
            if (result.ok) {
                activeApiBase = candidate;
                loadedModelCount = result.models.length;
                populateModelSelect(result.models);
                setConnectionState('connected');
                return true;
            }

            lastError = result.error;
            if (result.isProxy) {
                reachedProxy = true;
                // Proxy reached, but Ollama itself is unavailable on the host PC
                break;
            }
        } catch (err) {
            lastError = err.name === 'AbortError' ? 'Connection timed out' : err.message;
        }
    }

    activeApiBase = null;
    loadedModelCount = 0;
    modelSelect.innerHTML = '<option value="">Failed to load</option>';
    setConnectionState('error', lastError);

    if (!silentError) {
        appendConnectionError(lastError, { reachedProxy });
    }

    return false;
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
    div.className = `message ${className}`.trim();

    div.innerHTML = `
      <span class="${role}">${role === 'user' ? 'You' : 'Assistant'}:</span>
      <div class="message-content" dir="auto">${formatTextContent(escapeHtml(text))}</div>
    `;

    chat.appendChild(div);
    chat.scrollTop = chat.scrollHeight;

    return div;
}

function escapeHtml(str) {
    return String(str)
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

        // Merge consecutive bullet lines into a horizontal list separated by ✦
        const subLines = formattedText.split('\n');
        const organizedLines = [];
        let currentListGroup = [];

        const flushListGroup = () => {
            if (currentListGroup.length > 0) {
                organizedLines.push(`<div class="single-line-list">${currentListGroup.join(' <span class="list-separator">✦</span> ')}</div>`);
                currentListGroup = [];
            }
        };

        for (let i = 0; i < subLines.length; i++) {
            const line = subLines[i];
            const trimmed = line.trim();

            if (trimmed.startsWith('✦')) {
                const itemContent = trimmed.substring(1).trim();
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
        } else if (inCodeBlock) {
            codeLines.push(line);
        } else {
            normalTextLines.push(line);
        }
    }

    if (inCodeBlock) {
        flushCodeBlock();
    } else {
        flushNormalText();
    }

    return resultElements.join('\n');
}

/**
 * Parse an NDJSON ReadableStream safely across chunk boundaries (common over Wi-Fi/hotspot).
 */
async function consumeNdjsonStream(body, onRecord) {
    if (!body) return;

    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const processLine = (rawLine) => {
        const trimmed = rawLine.trim();
        if (!trimmed) return;
        const data = JSON.parse(trimmed);
        if (data && data.error) {
            throw new Error(data.error);
        }
        onRecord(data);
    };

    while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
            processLine(line);
        }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
        processLine(buffer);
    }
}

function resizePromptInput() {
    promptInput.style.height = 'auto';
    promptInput.style.height = `${Math.min(promptInput.scrollHeight, 140)}px`;
}

function setStreamingUi(streaming) {
    isStreaming = streaming;
    promptInput.disabled = streaming;

    if (streaming) {
        sendBtn.textContent = 'Stop';
        sendBtn.classList.add('is-streaming');
        sendBtn.disabled = false;
    } else {
        sendBtn.textContent = 'Send';
        sendBtn.classList.remove('is-streaming');
        sendBtn.disabled = false;
    }
}

function updateAssistantContent(contentEl, assistantText) {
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

async function sendPrompt() {
    if (isStreaming) {
        if (activeController) {
            activeController.abort();
        }
        return;
    }

    const prompt = promptInput.value.trim();
    if (!prompt) return;

    if (activeApiBase === null || !modelSelect.value) {
        status.textContent = 'Connecting to Ollama...';
        const connected = await loadModels();
        if (!connected) {
            status.textContent = '';
            return;
        }
        if (!modelSelect.value) {
            status.textContent = '';
            appendMessage(
                'assistant',
                'No models found in Ollama. Run `ollama pull <model>` on the host computer, then click Retry.',
                'error'
            );
            return;
        }
    }

    const finalPrompt = buildPrompt(prompt);
    const selectedModel = modelSelect.value;

    appendMessage('user', prompt);
    promptInput.value = '';
    resizePromptInput();
    setStreamingUi(true);
    status.textContent = 'Waiting for response...';

    let assistantText = '';
    let savedTurn = false;

    const saveTurnIfNeeded = () => {
        if (savedTurn) return;
        if (assistantText.trim()) {
            conversation.push({ role: 'user', content: prompt });
            conversation.push({ role: 'assistant', content: assistantText });
            savedTurn = true;
        }
    };

    try {
        activeController = new AbortController();

        const response = await fetch(`${activeApiBase}/api/generate`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                model: selectedModel,
                prompt: finalPrompt,
                stream: true
            }),
            signal: activeController.signal
        });

        if (!response.ok) {
            let errDetail = `HTTP ${response.status}`;
            try {
                const errJson = await response.json();
                if (errJson && errJson.error) errDetail = errJson.error;
            } catch {
                // Keep HTTP status fallback
            }
            throw new Error(errDetail);
        }

        const assistantEl = document.createElement('div');
        assistantEl.className = 'message assistant';
        assistantEl.innerHTML = `
            <span class="assistant">Assistant:</span>
            <div class="message-content" dir="auto"></div>
        `;
        chat.appendChild(assistantEl);
        chat.scrollTop = chat.scrollHeight;

        const contentEl = assistantEl.querySelector('.message-content');

        await consumeNdjsonStream(response.body, (data) => {
            if (data.response) {
                if (status.textContent === 'Waiting for response...') {
                    status.textContent = 'Generating...';
                }
                assistantText += data.response;
                updateAssistantContent(contentEl, assistantText);
            }

            if (data.done) {
                saveTurnIfNeeded();
            }
        });

        saveTurnIfNeeded();
    } catch (error) {
        if (error.name === 'AbortError') {
            saveTurnIfNeeded();
            status.textContent = 'Generation stopped.';
            setTimeout(() => {
                if (!isStreaming && status.textContent === 'Generation stopped.') {
                    status.textContent = '';
                }
            }, 2000);
        } else {
            appendMessage(
                'assistant',
                `Request failed: ${error.message}`,
                'error'
            );
        }
    } finally {
        activeController = null;
        setStreamingUi(false);
        if (status.textContent !== 'Generation stopped.') {
            status.textContent = '';
        }
        if (window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
            promptInput.focus();
        }
    }
}

promptInput.addEventListener('input', resizePromptInput);

promptInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        sendPrompt();
    }
});

sendBtn.addEventListener('click', () => {
    sendPrompt();
});

async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
        try {
            await navigator.clipboard.writeText(text);
            return;
        } catch {
            // Fall back to execCommand below for restricted HTTP contexts
        }
    }

    const helper = document.createElement('textarea');
    helper.value = text;
    helper.setAttribute('readonly', '');
    helper.style.position = 'fixed';
    helper.style.left = '-9999px';
    helper.style.top = '0';
    helper.style.fontSize = '16px';
    document.body.appendChild(helper);
    helper.focus();
    helper.select();
    helper.setSelectionRange(0, text.length);

    const copied = document.execCommand('copy');
    document.body.removeChild(helper);
    if (!copied) {
        throw new Error('Clipboard copy failed');
    }
}

async function refreshMobileUrls() {
    mobileUrlList.innerHTML = '';

    if (window.location.protocol === 'file:') {
        mobileAccessHint.textContent = 'You opened index.html directly. To access from a phone over Wi-Fi or hotspot, run the included server on your computer:';
        const item = document.createElement('div');
        item.className = 'mobile-url-item';
        item.innerHTML = '<div class="mobile-url-meta"><span class="mobile-url-iface">Terminal Command</span><span class="mobile-url-link">node server.js</span></div>';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mobile-url-copy';
        btn.textContent = 'Copy';
        btn.addEventListener('click', () => copyWithFeedback(btn, 'node server.js'));
        item.appendChild(btn);
        mobileUrlList.appendChild(item);
        return;
    }

    try {
        const res = await fetchWithTimeout('/__server-info', {}, 2500);
        if (!res.ok) throw new Error('No server info');
        const info = await res.json();

        if (!info.networkUrls || info.networkUrls.length === 0) {
            mobileAccessHint.textContent = 'No Wi-Fi or hotspot IPv4 address was detected yet. Connect this computer to Wi-Fi or a hotspot and reopen this dialog.';
            return;
        }

        mobileAccessHint.textContent = 'Connect your phone to the same Wi-Fi or hotspot and open one of these URLs:';
        info.networkUrls.forEach((entry) => {
            const item = document.createElement('div');
            item.className = 'mobile-url-item';

            const meta = document.createElement('div');
            meta.className = 'mobile-url-meta';

            const iface = document.createElement('span');
            iface.className = 'mobile-url-iface';
            iface.textContent = entry.interface;

            const link = document.createElement('a');
            link.className = 'mobile-url-link';
            link.href = entry.url;
            link.textContent = entry.url;

            meta.appendChild(iface);
            meta.appendChild(link);

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'mobile-url-copy';
            btn.textContent = 'Copy';
            btn.addEventListener('click', () => copyWithFeedback(btn, entry.url));

            item.appendChild(meta);
            item.appendChild(btn);
            mobileUrlList.appendChild(item);
        });
    } catch {
        const currentUrl = window.location.origin;
        const isLoopback = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(window.location.hostname);
        mobileAccessHint.textContent = isLoopback
            ? 'For effortless Wi-Fi & hotspot mobile access (with built-in Ollama proxy), run `node server.js` in the project folder.'
            : 'Share this page URL with other devices on the same Wi-Fi or hotspot:';

        if (!isLoopback) {
            const item = document.createElement('div');
            item.className = 'mobile-url-item';
            const meta = document.createElement('div');
            meta.className = 'mobile-url-meta';
            const link = document.createElement('span');
            link.className = 'mobile-url-link';
            link.textContent = currentUrl;
            meta.appendChild(link);

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'mobile-url-copy';
            btn.textContent = 'Copy';
            btn.addEventListener('click', () => copyWithFeedback(btn, currentUrl));

            item.appendChild(meta);
            item.appendChild(btn);
            mobileUrlList.appendChild(item);
        }
    }
}

function copyWithFeedback(button, text) {
    const original = button.textContent;
    copyText(text).then(() => {
        button.textContent = 'Copied!';
        button.classList.add('copied');
        setTimeout(() => {
            button.textContent = original;
            button.classList.remove('copied');
        }, 2000);
    }).catch(err => {
        console.error('Failed to copy text: ', err);
    });
}

function openConnectionModal() {
    ollamaUrlInput.value = getSavedCustomUrl();
    updateConnectionSummary();
    refreshMobileUrls();
    connectionModal.hidden = false;
}

function closeConnectionModal() {
    connectionModal.hidden = true;
}

connectBtn.addEventListener('click', openConnectionModal);
closeModalBtn.addEventListener('click', closeConnectionModal);
connectionModal.addEventListener('click', (event) => {
    if (event.target === connectionModal) {
        closeConnectionModal();
    }
});

document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !connectionModal.hidden) {
        closeConnectionModal();
    }
});

saveUrlBtn.addEventListener('click', async () => {
    const raw = ollamaUrlInput.value.trim();
    if (!raw) {
        setSavedCustomUrl('');
    } else {
        try {
            const normalized = normalizeBaseUrl(raw);
            setSavedCustomUrl(normalized);
            ollamaUrlInput.value = normalized;
        } catch {
            connectionSummary.textContent = 'Invalid URL. Example: http://192.168.1.24:11434';
            return;
        }
    }

    const ok = await loadModels();
    if (ok) {
        closeConnectionModal();
    }
});

autoUrlBtn.addEventListener('click', async () => {
    setSavedCustomUrl('');
    ollamaUrlInput.value = '';
    const ok = await loadModels();
    if (ok) {
        closeConnectionModal();
    }
});

function getSelectionCharacterOffsetWithin(element) {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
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
        copyWithFeedback(button, codeEl.textContent);
    }
});

applyUrlQueryOverride();
appendMessage(
    'assistant',
    'Ready. Select a model and type a prompt.'
);

loadModels();
if (window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
    promptInput.focus();
}

applyTheme(localStorage.getItem(STORAGE_KEYS.theme) || 'dark');
