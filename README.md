# 🦙 Ollama Chat

A premium, lightweight, and responsive web-based interface for interacting with local Large Language Models (LLMs) via **Ollama**. This chat interface features live streaming responses, active local model discovery, dark/light theme options, and customized rendering optimization for both English (LTR) and Arabic (RTL) typography.

---

## ✨ Features

*   **Dynamic Model Selector**: Automatically queries your local Ollama server, lists all pulled models, and lets you hot-swap models mid-conversation.
*   **Live Stream Rendering**: Stream responses word-by-word in real time.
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

Since this is a lightweight static web app, running it is simple.

#### Method A: Open Directly (Quickest)
Simply double-click or drag and drop the `index.html` file into your preferred modern web browser.

#### Method B: Run a Local Server (Recommended)
Serving the files locally is the best way to avoid local security warnings or origin CORS issues. You can use either **Live Server** or **PHP**:

##### ⚡ Option 1: Live Server (VS Code Extension)
1. Install the **Live Server** extension in VS Code.
2. Open the project folder in VS Code.
3. Click the **"Go Live"** button in the status bar at the bottom right, or right-click `index.html` and select **"Open with Live Server"**.
4. The application will open automatically in your browser (usually at `http://127.0.0.1:5500`).

##### 🐘 Option 2: PHP Built-in Server
If you have PHP installed, you can start a local development server directly from your terminal:
1. Open your terminal in the project directory.
2. Start the server on port 8000:
   ```bash
   php -S localhost:8000
   ```
3. Open your browser and navigate to:
   ```text
   http://localhost:8000
   ```

---

## 🛠️ Project Structure

*   `index.html`: The HTML structure of the chat interface, containing the model selectors and messaging viewport.
*   `main.js`: Core logic handling Ollama server connection, model list polling, event listeners, user session states, text parsing, and RTL auto-detection.
*   `style.css`: Sleek CSS styling featuring glassmorphic attributes, dark/light theme settings, responsive layouts, and logical CSS properties to handle layout directions.

---

## 💡 Usage Tips

1.  **Switching Models**: Changing models in the dropdown header automatically ends your current session and starts a clean conversation context for the new model.
2.  **Clear Conversations**: To start fresh, reload the page or switch models in the header.
3.  **Typing in Arabic**: If you start typing in Arabic, the system will render the chat bubbles aligned dynamically to the right side with native punctuation support, ensuring clean reading layout.
