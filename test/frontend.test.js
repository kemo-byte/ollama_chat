const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MAIN_JS_PATH = path.resolve(__dirname, '..', 'main.js');
const MAIN_JS_SOURCE = fs.readFileSync(MAIN_JS_PATH, 'utf8');

function createMockElement(tagName = 'div') {
    const classes = new Set();
    const el = {
        tagName: tagName.toUpperCase(),
        children: [],
        style: {},
        value: '',
        textContent: '',
        innerHTML: '',
        disabled: false,
        hidden: false,
        scrollHeight: 100,
        scrollTop: 0,
        clientHeight: 100,
        classList: {
            add: (...names) => names.forEach((n) => classes.add(n)),
            remove: (...names) => names.forEach((n) => classes.delete(n)),
            contains: (name) => classes.has(name)
        },
        appendChild(child) {
            this.children.push(child);
            return child;
        },
        removeChild(child) {
            this.children = this.children.filter((c) => c !== child);
        },
        setAttribute() {},
        addEventListener() {},
        focus() {},
        select() {},
        setSelectionRange() {},
        querySelector() {
            return createMockElement('div');
        },
        closest() {
            return null;
        }
    };
    return el;
}

function loadFrontendHarness({
    locationUrl = 'http://192.168.43.10:8000/',
    fetchImpl
} = {}) {
    const parsedLocation = new URL(locationUrl);
    const storage = new Map();
    const elements = new Map();

    const getEl = (id) => {
        if (!elements.has(id)) {
            elements.set(id, createMockElement(id === 'modelSelect' ? 'select' : 'div'));
        }
        return elements.get(id);
    };

    const document = {
        body: createMockElement('body'),
        getElementById: (id) => getEl(id),
        createElement: (tag) => createMockElement(tag),
        addEventListener() {},
        execCommand: () => true
    };

    const localStorage = {
        getItem: (k) => (storage.has(k) ? storage.get(k) : null),
        setItem: (k, v) => storage.set(k, String(v)),
        removeItem: (k) => storage.delete(k)
    };

    const defaultFetch = async () => ({
        ok: true,
        status: 200,
        headers: new Headers({ 'x-ollama-proxy': '1' }),
        json: async () => ({ models: [{ name: 'deepseek-coder:1.3b' }] })
    });

    const context = {
        window: {
            location: parsedLocation,
            isSecureContext: false,
            matchMedia: () => ({ matches: false }),
            getSelection: () => null
        },
        location: parsedLocation,
        document,
        localStorage,
        navigator: {},
        URL,
        URLSearchParams,
        Headers,
        AbortController,
        TextDecoder,
        TextEncoder,
        Node: { TEXT_NODE: 3 },
        console,
        setTimeout,
        clearTimeout,
        fetch: fetchImpl || defaultFetch
    };
    context.window.localStorage = localStorage;

    vm.createContext(context);
    vm.runInContext(MAIN_JS_SOURCE, context, { filename: 'main.js' });

    return { context, elements, storage };
}

test('normalizeBaseUrl and getCandidateBaseUrls handle LAN, HTTPS, file://, and custom URLs', () => {
    const lan = loadFrontendHarness({ locationUrl: 'http://192.168.43.10:8000/' });
    assert.equal(lan.context.normalizeBaseUrl('192.168.1.50:11434/'), 'http://192.168.1.50:11434');
    assert.equal(lan.context.normalizeBaseUrl('https://ollama.lan/proxy/'), 'https://ollama.lan/proxy');
    assert.deepEqual(
        Array.from(lan.context.getCandidateBaseUrls()),
        ['', 'http://192.168.43.10:11434']
    );

    lan.context.setSavedCustomUrl('http://10.0.0.5:11434');
    assert.deepEqual(
        Array.from(lan.context.getCandidateBaseUrls()),
        ['http://10.0.0.5:11434']
    );

    const httpsHost = loadFrontendHarness({ locationUrl: 'https://chat.local/' });
    assert.deepEqual(Array.from(httpsHost.context.getCandidateBaseUrls()), ['']);

    const fileHost = loadFrontendHarness({ locationUrl: 'file:///home/user/index.html' });
    assert.deepEqual(Array.from(fileHost.context.getCandidateBaseUrls()), ['http://localhost:11434']);
});

test('loadModels falls back to host:11434 when static server returns 404 for /api/tags', async () => {
    const requestedUrls = [];
    const harness = loadFrontendHarness({
        locationUrl: 'http://192.168.1.24:8000/',
        fetchImpl: async (url) => {
            requestedUrls.push(url);
            if (url === '/api/tags') {
                return {
                    ok: false,
                    status: 404,
                    headers: new Headers(),
                    json: async () => { throw new Error('not json'); }
                };
            }
            if (url === 'http://192.168.1.24:11434/api/tags') {
                return {
                    ok: true,
                    status: 200,
                    headers: new Headers(),
                    json: async () => ({ models: [{ name: 'llama3:latest' }] })
                };
            }
            throw new Error(`Unexpected url ${url}`);
        }
    });

    // Wait for initial async loadModels() triggered on script boot
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(requestedUrls, ['/api/tags', 'http://192.168.1.24:11434/api/tags']);
    assert.equal(harness.elements.get('modelSelect').children[0].value, 'llama3:latest');
    assert.equal(harness.elements.get('connectionDot').classList.contains('connected'), true);
});

test('loadModels stops immediately when proxy returns 502 with x-ollama-proxy header', async () => {
    const requestedUrls = [];
    const harness = loadFrontendHarness({
        locationUrl: 'http://192.168.1.24:8000/',
        fetchImpl: async (url) => {
            requestedUrls.push(url);
            return {
                ok: false,
                status: 502,
                headers: new Headers({ 'x-ollama-proxy': '1' }),
                json: async () => ({ error: 'Cannot reach Ollama at http://127.0.0.1:11434' })
            };
        }
    });

    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(requestedUrls, ['/api/tags']);
    assert.equal(harness.elements.get('connectionDot').classList.contains('error'), true);
});

test('consumeNdjsonStream handles split JSON lines and split UTF-8 bytes across chunks', async () => {
    const { context } = loadFrontendHarness();
    const encoder = new TextEncoder();
    const fullPayload = encoder.encode(
        '{"response":"Hello "}\n{"response":"مرحبا"}\n{"response":"!","done":true}\n'
    );

    // Split inside JSON keys and inside multi-byte Arabic UTF-8 sequence
    const chunks = [
        fullPayload.slice(0, 11),
        fullPayload.slice(11, 36),
        fullPayload.slice(36, 42),
        fullPayload.slice(42)
    ];

    let idx = 0;
    const mockBody = {
        getReader() {
            return {
                async read() {
                    if (idx < chunks.length) {
                        return { value: chunks[idx++], done: false };
                    }
                    return { value: undefined, done: true };
                }
            };
        }
    };

    const records = [];
    await context.consumeNdjsonStream(mockBody, (rec) => records.push(rec));
    assert.deepEqual(
        records.map((r) => r.response),
        ['Hello ', 'مرحبا', '!']
    );
    assert.equal(records[2].done, true);
});

test('formatTextContent preserves code blocks, inline markdown, and horizontal lists', () => {
    const { context } = loadFrontendHarness();
    const input = context.escapeHtml('* One\n* Two\n**Bold** `code`\n```js\nconst a = 1 < 2;\n```');
    const html = context.formatTextContent(input);

    assert.match(html, /<div class="single-line-list">One <span class="list-separator">✦<\/span> Two<\/div>/);
    assert.match(html, /<strong>Bold<\/strong>/);
    assert.match(html, /<code class="inline-code">code<\/code>/);
    assert.match(html, /<div class="code-block-container" dir="ltr">/);
    assert.match(html, /const a = 1 &lt; 2;/);
});
