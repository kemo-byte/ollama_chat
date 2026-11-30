# 🦙 Ollama Chat

A premium, lightweight, and responsive web-based interface for interacting with local Large Language Models (LLMs) via **Ollama**. This chat interface features live streaming responses, active local model discovery, dark/light theme options, and customized rendering optimization for both English (LTR) and Arabic (RTL) typography.

---

## ✨ Features

*   **Dynamic Model Selector**: Automatically queries your local Ollama server, lists all pulled models, and lets you hot-swap models mid-conversation.
*   **Live Stream Rendering**: Stream responses word-by-word in real time (with resilient chunked NDJSON buffering over Wi-Fi/hotspot and a Stop button to cancel mid-generation).
*   **Mobile Wi-Fi & Hotspot Support**: Includes a zero-dependency local server & reverse proxy (`server.js`) plus responsive mobile UI so you can chat from your phone over the same Wi-Fi or mobile hotspot without touching Ollama CORS settings.
*   **Bilingual Alignment (LTR & RTL)**: Features automated text-direction detection (`dir="auto"`) on message contents, allowing Arabic and English text to render with perfect alignment and native word wrap.
*   **Clean Markdown & List Normalization**: 
    *   Formats bold (`**`) and italic (`*`) text into clean HTML typography.
    *   Eliminates messy/cluttered bullets (like `** *`, `* *`, or raw `&`) and transforms vertical lists of items into an elegant, horizontal, space-saving single-line list with beautiful starry dividers (`✦`).
*   **Sleek Dark & Light Themes**: Sophisticated UI options designed for visual comfort.

---

## 🚀 Getting Started

Follow these simple steps to set up Ollama, pull models, and launch your chat interface.

### Step 1: Install Ollama

Ollama runs LLMs locally on your machine. Install it based on your operating system:

#### 🐧 Linux (Recommended)
Open your terminal and run the official install script:
```bash
curl -fsSL https://ollama.com/install.sh | sh
```

#### 🍎 macOS
Download and run the installer from the [Ollama website](https://ollama.com/download/mac).

#### 🪟 Windows
Download and execute the installer from the [Ollama website](https://ollama.com/download/windows).

---

### Step 2: Start the Ollama Service

Ensure the Ollama backend service is running.

*   On **Linux**, the service usually starts automatically. If not, start it manually with:
    ```bash
    ollama serve
    ```
*   On **macOS/Windows**, launch the **Ollama application** from your Applications/Start Menu.

> [!TIP]
> **CORS Resolution Note:** If your browser blocks fetch requests to your local Ollama API, start Ollama with CORS origins enabled:
> *   **Linux/macOS:** `OLLAMA_ORIGINS="*" ollama serve`
> *   **Windows (Command Prompt):** `set OLLAMA_ORIGINS=* && ollama serve`

---

### Step 3: Pull Your Models

Before you can chat, you need to download (pull) models locally. The application is configured to look for **`deepseek-coder:1.3b`** by default, but any pulled model will be automatically detected!

Open your terminal and run:
```bash
# Pull the default DeepSeek Coder model
ollama pull deepseek-coder:1.3b

# You can also pull any other models (e.g. Llama 3, Mistral, Qwen, etc.)
ollama pull llama3
ollama pull qwen2:1.5b
```

To see a list of all your currently pulled local models, run:
```bash
ollama list
```

---

### Step 4: Run the Web App

#### Method A: Built-in Server for Desktop + Mobile Wi-Fi / Hotspot (Recommended)
The included zero-dependency Node.js server (`server.js`) serves the web interface on all network interfaces (`0.0.0.0:8000`) and proxies `/api/*` straight to your local Ollama instance—so **no `OLLAMA_HOST` or `OLLAMA_ORIGINS` changes are needed**.

1. Connect your phone and computer to the **same Wi-Fi network** or **mobile hotspot** (either phone hotspot or PC hotspot).
2. In the project directory, run:
   ```bash
   node server.js
   ```
   *(Or `npm start`. Optional flags: `--port 8080`, `--ollama http://127.0.0.1:11434`.)*
3. The terminal prints your **Wi-Fi / LAN / Hotspot** URLs (for example `http://192.168.1.24:8000`). Open one on your phone's browser—or click **Connect** in the desktop header to view and copy the mobile URLs anytime.

> [!NOTE]
> **Firewall Tip:** If your phone cannot reach the printed URL over Wi-Fi or hotspot, allow TCP port `8000` in your firewall (e.g., `sudo ufw allow 8000/tcp` on Ubuntu/Debian, or allow Node.js in Windows Defender Firewall).

#### Method B: Open Directly (Desktop Only)
Simply double-click or drag and drop `index.html` into your browser (`file://`), assuming Ollama is running on `http://localhost:11434` with `OLLAMA_ORIGINS="*"`.

#### Method C: Other Static Servers (PHP / Live Server / Python)
If you use a plain static server instead of `server.js` and want mobile access, bind it to `0.0.0.0` (for example `php -S 0.0.0.0:8000` or `python3 -m http.server 8000 --bind 0.0.0.0`) and expose Ollama with CORS enabled:
```bash
OLLAMA_HOST=0.0.0.0 OLLAMA_ORIGINS="*" ollama serve
```
The frontend automatically detects your host IP (`http://<host-ip>:11434`) or lets you configure a custom endpoint via the **Connect** dialog.

---

## 🛠️ Project Structure

*   `index.html`: The HTML structure of the chat interface, mobile viewport meta tags, and connection/mobile access dialog.
*   `main.js`: Core logic handling automatic/custom Ollama endpoint resolution, chunk-safe NDJSON streaming, abort/stop controls, conversation state, text parsing, clipboard fallback, and RTL auto-detection.
*   `style.css`: Responsive dark/light CSS styling with mobile full-screen layout, safe-area support, and logical text direction rules.
*   `server.js`: Zero-dependency Node.js static server and streaming `/api/*` reverse proxy with automatic Wi-Fi/hotspot IP discovery (`/__server-info`).
*   `package.json`: Project metadata and `start` / `test` scripts.

---

## 💡 Usage Tips

1.  **Switching Models**: Changing models in the dropdown header automatically ends your current session and starts a clean conversation context for the new model.
2.  **Clear Conversations**: To start fresh, reload the page or switch models in the header.
3.  **Typing in Arabic**: If you start typing in Arabic, the system will render the chat bubbles aligned dynamically to the right side with native punctuation support, ensuring clean reading layout.
