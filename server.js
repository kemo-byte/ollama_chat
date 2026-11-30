const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const DEFAULT_PORT = 8000;
const DEFAULT_HOST = '0.0.0.0';
const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.ico': 'image/x-icon',
    '.txt': 'text/plain; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8'
};

const HOP_BY_HOP_HEADERS = new Set([
    'connection',
    'keep-alive',
    'proxy-authenticate',
    'proxy-authorization',
    'proxy-connection',
    'te',
    'trailer',
    'transfer-encoding',
    'upgrade',
    'host',
    'origin',
    'referer'
]);

const IGNORED_INTERFACE_PATTERNS = [
    /^docker\d*$/i,
    /^veth/i,
    /^virbr/i
];

function getInterfacePriority(name) {
    if (/(wlan|wlp|wlo|wi-fi|wifi|^ap\d*|uap\d*|hotspot)/i.test(name)) return 0;
    if (/(usb|rndis|tether)/i.test(name)) return 1;
    if (/^(en|eth|ethernet)/i.test(name)) return 2;
    return 3;
}

/**
 * Normalize an Ollama target URL so 0.0.0.0 is converted to 127.0.0.1
 * for outbound proxy connections and trailing slashes are removed.
 */
function normalizeOllamaTarget(rawUrl) {
    let trimmed = String(rawUrl || '').trim();
    if (!trimmed) return DEFAULT_OLLAMA_URL;
    if (trimmed.startsWith(':')) {
        trimmed = `127.0.0.1${trimmed}`;
    }

    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    const parsed = new URL(withProtocol);

    if (parsed.hostname === '0.0.0.0' || parsed.hostname === '[::]' || parsed.hostname === '::') {
        parsed.hostname = '127.0.0.1';
    }
    if (!parsed.port && parsed.protocol === 'http:') {
        const hostOnly = trimmed.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
        const hasExplicitPort = /:\d+$/.test(hostOnly);
        if (!hasExplicitPort) {
            parsed.port = '11434';
        }
    }

    return parsed.origin;
}

/**
 * Collect non-internal IPv4 addresses suitable for Wi-Fi / hotspot access.
 */
function getNetworkAddresses(interfaces = os.networkInterfaces()) {
    const results = [];

    for (const [name, entries] of Object.entries(interfaces || {})) {
        if (!entries || IGNORED_INTERFACE_PATTERNS.some((re) => re.test(name))) {
            continue;
        }

        for (const entry of entries) {
            const isIpv4 = entry.family === 'IPv4' || entry.family === 4;
            if (!isIpv4 || entry.internal) continue;
            if (entry.address.startsWith('169.254.')) continue;

            results.push({
                interface: name,
                address: entry.address,
                priority: getInterfacePriority(name)
            });
        }
    }

    results.sort((a, b) => a.priority - b.priority || a.interface.localeCompare(b.interface));
    return results.map(({ interface: iface, address }) => ({ interface: iface, address }));
}

function parseArgs(argv) {
    const options = {
        port: Number.parseInt(process.env.PORT || '', 10) || DEFAULT_PORT,
        host: process.env.HOST || DEFAULT_HOST,
        ollamaTarget: normalizeOllamaTarget(process.env.OLLAMA_URL || process.env.OLLAMA_HOST || DEFAULT_OLLAMA_URL),
        help: false
    };

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--help' || arg === '-h') {
            options.help = true;
        } else if ((arg === '--port' || arg === '-p') && argv[i + 1]) {
            options.port = Number.parseInt(argv[++i], 10);
        } else if (arg.startsWith('--port=')) {
            options.port = Number.parseInt(arg.slice('--port='.length), 10);
        } else if ((arg === '--host' || arg === '-H') && argv[i + 1]) {
            options.host = argv[++i];
        } else if (arg.startsWith('--host=')) {
            options.host = arg.slice('--host='.length);
        } else if ((arg === '--ollama' || arg === '-o') && argv[i + 1]) {
            options.ollamaTarget = normalizeOllamaTarget(argv[++i]);
        } else if (arg.startsWith('--ollama=')) {
            options.ollamaTarget = normalizeOllamaTarget(arg.slice('--ollama='.length));
        }
    }

    if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) {
        throw new Error(`Invalid port number: ${options.port}`);
    }

    return options;
}

/**
 * Safely resolve a request pathname inside rootDir while blocking dotfiles and traversal.
 */
function resolveStaticFilePath(rootDir, rawPathname) {
    let decoded;
    try {
        decoded = decodeURIComponent(rawPathname);
    } catch {
        return null;
    }

    if (decoded.includes('\0')) return null;

    const normalizedPath = decoded === '/' ? '/index.html' : decoded;
    const segments = normalizedPath.split('/').filter(Boolean);
    if (segments.some((seg) => seg === '..' || seg === '.' || seg.startsWith('.'))) {
        return null;
    }

    const resolvedRoot = path.resolve(rootDir);
    const candidate = path.resolve(resolvedRoot, ...segments);
    if (candidate !== resolvedRoot && !candidate.startsWith(resolvedRoot + path.sep)) {
        return null;
    }

    return candidate;
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
    const body = JSON.stringify(payload);
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        ...extraHeaders
    });
    res.end(body);
}

function serveStaticFile(req, res, rootDir, rawPathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' });
        res.end('Method Not Allowed');
        return;
    }

    const filePath = resolveStaticFilePath(rootDir, rawPathname);
    if (!filePath) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
    }

    fs.stat(filePath, (statErr, stats) => {
        if (statErr || !stats.isFile()) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Not Found');
            return;
        }

        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';

        res.writeHead(200, {
            'Content-Type': contentType,
            'Content-Length': stats.size,
            'Cache-Control': 'no-cache'
        });

        if (req.method === 'HEAD') {
            res.end();
            return;
        }

        const stream = fs.createReadStream(filePath);
        stream.on('error', () => {
            if (!res.headersSent) {
                res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            }
            res.end('Internal Server Error');
        });
        stream.pipe(res);
    });
}

/**
 * Forward /api/* requests to Ollama while stripping browser Origin/Referer
 * headers so LAN/mobile clients never encounter Ollama 403 CORS rejections.
 */
function proxyOllamaRequest(req, res, ollamaTarget) {
    const targetUrl = new URL(req.url, ollamaTarget);
    const transport = targetUrl.protocol === 'https:' ? https : http;

    const forwardHeaders = {};
    for (const [key, value] of Object.entries(req.headers)) {
        if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase()) && value !== undefined) {
            forwardHeaders[key] = value;
        }
    }
    forwardHeaders.host = targetUrl.host;

    const proxyReq = transport.request(
        targetUrl,
        {
            method: req.method,
            headers: forwardHeaders
        },
        (proxyRes) => {
            const responseHeaders = { ...proxyRes.headers };
            delete responseHeaders['transfer-encoding'];
            delete responseHeaders['connection'];
            responseHeaders['x-ollama-proxy'] = '1';
            responseHeaders['x-accel-buffering'] = 'no';
            responseHeaders['cache-control'] = 'no-cache';

            res.writeHead(proxyRes.statusCode || 502, responseHeaders);
            proxyRes.pipe(res);
        }
    );

    proxyReq.setTimeout(0);

    proxyReq.on('error', (err) => {
        if (res.headersSent) {
            res.destroy(err);
            return;
        }
        sendJson(
            res,
            502,
            {
                error: `Cannot reach Ollama at ${ollamaTarget} (${err.code || err.message}). Make sure Ollama is running on this computer.`
            },
            { 'x-ollama-proxy': '1' }
        );
    });

    res.on('close', () => {
        if (!res.writableEnded) {
            proxyReq.destroy();
        }
    });

    req.pipe(proxyReq);
}

function createAppServer(options = {}) {
    const rootDir = options.rootDir || __dirname;
    const ollamaTarget = normalizeOllamaTarget(options.ollamaTarget || DEFAULT_OLLAMA_URL);

    const server = http.createServer((req, res) => {
        req.setTimeout(0);
        res.setTimeout(0);

        const parsedUrl = new URL(req.url || '/', 'http://localhost');
        const pathname = parsedUrl.pathname;

        if (pathname === '/__server-info') {
            const addressInfo = server.address();
            const actualPort = addressInfo && typeof addressInfo === 'object' ? addressInfo.port : (options.port || DEFAULT_PORT);
            const addresses = getNetworkAddresses();
            sendJson(res, 200, {
                port: actualPort,
                ollamaTarget,
                networkUrls: addresses.map((item) => ({
                    ...item,
                    url: `http://${item.address}:${actualPort}`
                }))
            });
            return;
        }

        if (pathname === '/api' || pathname.startsWith('/api/')) {
            proxyOllamaRequest(req, res, ollamaTarget);
            return;
        }

        serveStaticFile(req, res, rootDir, pathname);
    });

    // Disable 5-minute default timeout for long local LLM responses
    server.requestTimeout = 0;
    server.headersTimeout = 60000;

    return server;
}

function printStartupBanner(port, host, ollamaTarget) {
    const addresses = getNetworkAddresses();
    console.log('');
    console.log('Ollama Chat Server is running!');
    console.log(`  Local:        http://localhost:${port}`);
    if (addresses.length > 0) {
        addresses.forEach((item, idx) => {
            const label = idx === 0 ? 'Wi-Fi/LAN:   ' : 'Network:     ';
            console.log(`  ${label} http://${item.address}:${port}  (${item.interface})`);
        });
    } else {
        console.log('  Network:      No active Wi-Fi/hotspot IPv4 interface detected yet.');
        console.log(`                Bound to ${host}:${port} — connect Wi-Fi/hotspot and refresh /__server-info.`);
    }
    console.log(`  Ollama proxy: /api/* -> ${ollamaTarget}`);
    console.log('');
    console.log('Open one of the Network URLs above on your mobile phone (same Wi-Fi or hotspot).');
    console.log('Press Ctrl+C to stop.');
    console.log('');
}

function startServer(options) {
    const server = createAppServer(options);

    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            console.error(`Port ${options.port} is already in use. Try: PORT=${options.port + 1} node server.js`);
            process.exit(1);
        }
        console.error(`Server error: ${err.message}`);
        process.exit(1);
    });

    server.listen(options.port, options.host, () => {
        const address = server.address();
        const actualPort = address && typeof address === 'object' ? address.port : options.port;
        printStartupBanner(actualPort, options.host, options.ollamaTarget);
    });

    return server;
}

if (require.main === module) {
    let options;
    try {
        options = parseArgs(process.argv.slice(2));
    } catch (err) {
        console.error(err.message);
        process.exit(1);
    }

    if (options.help) {
        console.log(`Usage: node server.js [options]

Options:
  -p, --port <port>      Port to listen on (default: 8000, or PORT env)
  -H, --host <host>      Host interface to bind (default: 0.0.0.0, or HOST env)
  -o, --ollama <url>     Ollama API base URL (default: http://127.0.0.1:11434, or OLLAMA_URL env)
  -h, --help             Show this help message`);
        process.exit(0);
    }

    startServer(options);
}

module.exports = {
    createAppServer,
    getNetworkAddresses,
    normalizeOllamaTarget,
    parseArgs,
    resolveStaticFilePath
};
