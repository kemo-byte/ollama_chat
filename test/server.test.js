const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');

const {
    createAppServer,
    getNetworkAddresses,
    normalizeOllamaTarget,
    resolveStaticFilePath
} = require('../server.js');

const ROOT_DIR = path.resolve(__dirname, '..');

function listen(server, host = '127.0.0.1') {
    return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, host, () => {
            const addr = server.address();
            resolve(addr.port);
        });
    });
}

function closeServer(server) {
    return new Promise((resolve) => server.close(() => resolve()));
}

test('normalizeOllamaTarget handles defaults, wildcard hosts, and ports', () => {
    assert.equal(normalizeOllamaTarget(''), 'http://127.0.0.1:11434');
    assert.equal(normalizeOllamaTarget('0.0.0.0'), 'http://127.0.0.1:11434');
    assert.equal(normalizeOllamaTarget('0.0.0.0:11434'), 'http://127.0.0.1:11434');
    assert.equal(normalizeOllamaTarget(':11434'), 'http://127.0.0.1:11434');
    assert.equal(normalizeOllamaTarget('192.168.1.20'), 'http://192.168.1.20:11434');
    assert.equal(normalizeOllamaTarget('http://192.168.1.20:8080/'), 'http://192.168.1.20:8080');
    assert.equal(normalizeOllamaTarget('https://ollama.example.com/'), 'https://ollama.example.com');
});

test('getNetworkAddresses filters loopback/docker/link-local and prioritizes wireless/hotspot', () => {
    const mockInterfaces = {
        lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
        docker0: [{ address: '172.17.0.1', family: 'IPv4', internal: false }],
        veth1234: [{ address: '172.18.0.1', family: 4, internal: false }],
        eth0: [{ address: '192.168.1.50', family: 'IPv4', internal: false }],
        ap0: [{ address: '192.168.43.1', family: 4, internal: false }],
        wlan0: [
            { address: '192.168.1.24', family: 'IPv4', internal: false },
            { address: 'fe80::1', family: 'IPv6', internal: false },
            { address: '169.254.10.2', family: 'IPv4', internal: false }
        ]
    };

    const result = getNetworkAddresses(mockInterfaces);
    assert.deepEqual(result, [
        { interface: 'ap0', address: '192.168.43.1' },
        { interface: 'wlan0', address: '192.168.1.24' },
        { interface: 'eth0', address: '192.168.1.50' }
    ]);
});

test('resolveStaticFilePath blocks path traversal and hidden files', () => {
    assert.equal(resolveStaticFilePath(ROOT_DIR, '/'), path.join(ROOT_DIR, 'index.html'));
    assert.equal(resolveStaticFilePath(ROOT_DIR, '/main.js'), path.join(ROOT_DIR, 'main.js'));
    assert.equal(resolveStaticFilePath(ROOT_DIR, '/../etc/passwd'), null);
    assert.equal(resolveStaticFilePath(ROOT_DIR, '/%2e%2e/etc/passwd'), null);
    assert.equal(resolveStaticFilePath(ROOT_DIR, '/.git/HEAD'), null);
    assert.equal(resolveStaticFilePath(ROOT_DIR, '/.env'), null);
    assert.equal(resolveStaticFilePath(ROOT_DIR, '/bad\0path'), null);
});

test('server serves static files, blocks dotfiles, and exposes /__server-info', async (t) => {
    const appServer = createAppServer({ rootDir: ROOT_DIR });
    t.after(() => closeServer(appServer));
    const port = await listen(appServer);

    const indexRes = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(indexRes.status, 200);
    assert.match(indexRes.headers.get('content-type') || '', /text\/html/);
    assert.equal(indexRes.headers.get('cache-control'), 'no-cache');
    const html = await indexRes.text();
    assert.match(html, /Ollama Chat/);

    const gitRes = await fetch(`http://127.0.0.1:${port}/.git/HEAD`);
    assert.equal(gitRes.status, 403);

    const infoRes = await fetch(`http://127.0.0.1:${port}/__server-info`);
    assert.equal(infoRes.status, 200);
    const info = await infoRes.json();
    assert.equal(info.port, port);
    assert.ok(Array.isArray(info.networkUrls));
});

test('proxy forwards /api/* while stripping Origin/Referer and streaming NDJSON chunks', async (t) => {
    let seenHeaders = null;
    let upstreamAborted = false;

    const mockOllama = http.createServer((req, res) => {
        seenHeaders = req.headers;

        if (req.url === '/api/tags') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ models: [{ name: 'deepseek-coder:1.3b' }] }));
            return;
        }

        if (req.url === '/api/generate') {
            res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
            res.write('{"response":"Hello "}\n');
            setTimeout(() => {
                if (!res.destroyed) {
                    res.write('{"response":"mobile!","done":true}\n');
                    res.end();
                }
            }, 30);
            return;
        }

        if (req.url === '/api/slow') {
            res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
            res.write('{"response":"start"}\n');
            const timer = setTimeout(() => {
                if (!res.destroyed) res.end();
            }, 5000);
            req.on('close', () => {
                clearTimeout(timer);
                upstreamAborted = true;
            });
        }
    });

    t.after(() => closeServer(mockOllama));
    const ollamaPort = await listen(mockOllama);

    const appServer = createAppServer({
        rootDir: ROOT_DIR,
        ollamaTarget: `http://127.0.0.1:${ollamaPort}`
    });
    t.after(() => closeServer(appServer));
    const appPort = await listen(appServer);

    // 1. Proxy /api/tags and verify Origin/Referer stripped
    const tagsRes = await fetch(`http://127.0.0.1:${appPort}/api/tags`, {
        headers: {
            Origin: 'http://192.168.43.5:8000',
            Referer: 'http://192.168.43.5:8000/'
        }
    });
    assert.equal(tagsRes.status, 200);
    assert.equal(tagsRes.headers.get('x-ollama-proxy'), '1');
    assert.equal(seenHeaders.origin, undefined);
    assert.equal(seenHeaders.referer, undefined);
    const tagsData = await tagsRes.json();
    assert.equal(tagsData.models[0].name, 'deepseek-coder:1.3b');

    // 2. Proxy streaming /api/generate
    const genRes = await fetch(`http://127.0.0.1:${appPort}/api/generate`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Origin: 'http://192.168.1.24:8000'
        },
        body: JSON.stringify({ model: 'deepseek-coder:1.3b', prompt: 'hi', stream: true })
    });
    assert.equal(genRes.status, 200);
    assert.equal(seenHeaders.origin, undefined);
    const bodyText = await genRes.text();
    assert.match(bodyText, /Hello /);
    assert.match(bodyText, /mobile!/);

    // 3. Client abort cancels upstream request
    const abortController = new AbortController();
    const slowRes = await fetch(`http://127.0.0.1:${appPort}/api/slow`, {
        signal: abortController.signal
    });
    const reader = slowRes.body.getReader();
    await reader.read();
    abortController.abort();
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(upstreamAborted, true);
});

test('proxy returns 502 JSON with proxy header when Ollama is down', async (t) => {
    const unusedServer = http.createServer();
    const deadPort = await listen(unusedServer);
    await closeServer(unusedServer);

    const appServer = createAppServer({
        rootDir: ROOT_DIR,
        ollamaTarget: `http://127.0.0.1:${deadPort}`
    });
    t.after(() => closeServer(appServer));
    const appPort = await listen(appServer);

    const res = await fetch(`http://127.0.0.1:${appPort}/api/tags`);
    assert.equal(res.status, 502);
    assert.equal(res.headers.get('x-ollama-proxy'), '1');
    const data = await res.json();
    assert.match(data.error, /Cannot reach Ollama/);
});
