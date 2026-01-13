// Native WebSocket connection
const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
const ws = new WebSocket(`${protocol}://${window.location.host}/ws`);

// DOM Elements
const termWrapper = document.getElementById('terminal-wrapper');
const termOutput = document.getElementById('terminal-output');
const hiddenInput = document.getElementById('hidden-input');
const statusBar = document.getElementById('status-bar');

const btnConnect = document.getElementById('btn-connect');
const btnDisconnect = document.getElementById('btn-disconnect');
const btnClear = document.getElementById('btn-clear');
const btnRefresh = document.getElementById('btn-refresh');
const btnSend = document.getElementById('btn-send');
const portSelect = document.getElementById('port-select');
const baudSelect = document.getElementById('baud-select');
const commandInput = document.getElementById('command-input');
const lineEndingSelect = document.getElementById('line-ending');

// Sidebar elements
const btnMenu = document.getElementById('btn-menu');
const btnCloseSidebar = document.getElementById('btn-close-sidebar');
const settingsSidebar = document.getElementById('settings-sidebar');
const sidebarOverlay = document.getElementById('sidebar-overlay');
const commandBar = document.getElementById('command-bar');

// Settings state
let sendMode = 'direct'; // 'command' or 'direct'
let localEcho = false; // Local echo off by default (for devices that echo)

// Initialize UI on page load
document.addEventListener('DOMContentLoaded', async () => {
    updateSendMode(sendMode);

    // Sync connection state with Python backend
    try {
        const response = await fetch('/api/status');
        const status = await response.json();
        if (status.connected) {
            toggleUI(true);
            statusBar.textContent = `Connected to ${status.port}`;
        }
    } catch (e) {
        console.error('Failed to sync connection state:', e);
    }
});

// --- Sidebar Logic ---

function openSidebar() {
    settingsSidebar.classList.remove('hidden');
    sidebarOverlay.classList.remove('hidden');
}

function closeSidebar() {
    settingsSidebar.classList.add('hidden');
    sidebarOverlay.classList.add('hidden');
}

btnMenu.onclick = openSidebar;
btnCloseSidebar.onclick = closeSidebar;
sidebarOverlay.onclick = closeSidebar;

// --- Download Session Logic ---

const btnDownloadSession = document.getElementById('btn-download-session');

btnDownloadSession.onclick = () => {
    // Get all text content from terminal
    const sessionText = termOutput.textContent || termOutput.innerText;

    // Create blob and download link
    const blob = new Blob([sessionText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');

    // Generate filename with timestamp
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    a.href = url;
    a.download = `session_${timestamp}.log`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    closeSidebar();
};

// --- Collapsible Settings Logic ---

const btnToggleSettings = document.getElementById('btn-toggle-settings');
const settingsContent = document.getElementById('settings-content');
const chevron = btnToggleSettings.querySelector('.chevron');

btnToggleSettings.onclick = () => {
    settingsContent.classList.toggle('collapsed');
    chevron.classList.toggle('collapsed');
};

// --- Send Mode Logic ---

function updateSendMode(mode) {
    sendMode = mode;
    if (mode === 'command') {
        commandBar.style.display = 'flex';
    } else {
        commandBar.style.display = 'none';
    }
}

// Listen for send mode changes
document.querySelectorAll('input[name="send-mode"]').forEach(radio => {
    radio.addEventListener('change', (e) => {
        updateSendMode(e.target.value);
    });
});

// Listen for local echo changes
document.querySelectorAll('input[name="local-echo"]').forEach(radio => {
    radio.addEventListener('change', (e) => {
        localEcho = e.target.value === 'on';
    });
});

// --- WebSocket Event Handlers ---

ws.onopen = () => {
    statusBar.textContent = "System Ready (WebSocket Connected)";
};

ws.onclose = () => {
    statusBar.textContent = "Connection Lost - Please Refresh";
    statusBar.style.color = "red";
};

ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);

    if (msg.type === 'data') {
        // Append Serial Data with ANSI parsing
        appendToTerminal(msg.content);
    }
    else if (msg.type === 'status') {
        // Update Status Bar
        statusBar.textContent = msg.content;
    }
    else if (msg.type === 'connection_state') {
        // Toggle Buttons based on state
        toggleUI(msg.state);
    }
};

// --- ANSI Escape Code Parser ---

// Current ANSI state
let ansiState = {
    bold: false,
    dim: false,
    italic: false,
    underline: false,
    blink: false,
    reverse: false,
    hidden: false,
    strikethrough: false,
    fgColor: null,
    bgColor: null
};

// ANSI color map
const ansiColors = {
    30: 'black', 31: 'red', 32: 'green', 33: 'yellow',
    34: 'blue', 35: 'magenta', 36: 'cyan', 37: 'white',
    90: 'bright-black', 91: 'bright-red', 92: 'bright-green', 93: 'bright-yellow',
    94: 'bright-blue', 95: 'bright-magenta', 96: 'bright-cyan', 97: 'bright-white'
};

const ansiBgColors = {
    40: 'black', 41: 'red', 42: 'green', 43: 'yellow',
    44: 'blue', 45: 'magenta', 46: 'cyan', 47: 'white',
    100: 'bright-black', 101: 'bright-red', 102: 'bright-green', 103: 'bright-yellow',
    104: 'bright-blue', 105: 'bright-magenta', 106: 'bright-cyan', 107: 'bright-white'
};

function parseAnsiCode(code) {
    const num = parseInt(code, 10);

    if (num === 0) {
        // Reset all
        ansiState = {
            bold: false, dim: false, italic: false, underline: false,
            blink: false, reverse: false, hidden: false, strikethrough: false,
            fgColor: null, bgColor: null
        };
    } else if (num === 1) ansiState.bold = true;
    else if (num === 2) ansiState.dim = true;
    else if (num === 3) ansiState.italic = true;
    else if (num === 4) ansiState.underline = true;
    else if (num === 5) ansiState.blink = true;
    else if (num === 7) ansiState.reverse = true;
    else if (num === 8) ansiState.hidden = true;
    else if (num === 9) ansiState.strikethrough = true;
    else if (num === 22) { ansiState.bold = false; ansiState.dim = false; }
    else if (num === 23) ansiState.italic = false;
    else if (num === 24) ansiState.underline = false;
    else if (num === 25) ansiState.blink = false;
    else if (num === 27) ansiState.reverse = false;
    else if (num === 28) ansiState.hidden = false;
    else if (num === 29) ansiState.strikethrough = false;
    else if (num === 39) ansiState.fgColor = null;
    else if (num === 49) ansiState.bgColor = null;
    else if (ansiColors[num]) ansiState.fgColor = ansiColors[num];
    else if (ansiBgColors[num]) ansiState.bgColor = ansiBgColors[num];
}

function getAnsiClasses() {
    const classes = [];
    if (ansiState.bold) classes.push('ansi-bold');
    if (ansiState.dim) classes.push('ansi-dim');
    if (ansiState.italic) classes.push('ansi-italic');
    if (ansiState.underline) classes.push('ansi-underline');
    if (ansiState.blink) classes.push('ansi-blink');
    if (ansiState.reverse) classes.push('ansi-reverse');
    if (ansiState.hidden) classes.push('ansi-hidden');
    if (ansiState.strikethrough) classes.push('ansi-strikethrough');
    if (ansiState.fgColor) classes.push('ansi-fg-' + ansiState.fgColor);
    if (ansiState.bgColor) classes.push('ansi-bg-' + ansiState.bgColor);
    return classes.join(' ');
}

// Parse text with ANSI codes and append to terminal
function appendToTerminal(text) {
    // Regex to match ANSI escape sequences: ESC[ ... m
    const ansiRegex = /\x1b\[([0-9;]*)m/g;

    let lastIndex = 0;
    let match;

    while ((match = ansiRegex.exec(text)) !== null) {
        // Append text before this escape sequence
        if (match.index > lastIndex) {
            const textBefore = text.substring(lastIndex, match.index);
            appendSpan(textBefore);
        }

        // Parse the ANSI codes
        const codes = match[1].split(';');
        for (const code of codes) {
            if (code !== '') parseAnsiCode(code);
        }

        lastIndex = ansiRegex.lastIndex;
    }

    // Append remaining text after last escape sequence
    if (lastIndex < text.length) {
        appendSpan(text.substring(lastIndex));
    }

    termWrapper.scrollTop = termWrapper.scrollHeight;
}

function appendSpan(text) {
    if (!text) return;
    const span = document.createElement('span');
    const classes = getAnsiClasses();
    if (classes) span.className = classes;
    span.textContent = text;
    termOutput.appendChild(span);
}

// --- UI Interaction ---

function toggleUI(isConnected) {
    if (isConnected) {
        btnConnect.style.display = 'none';
        btnDisconnect.style.display = 'inline-block';
        portSelect.disabled = true;
        baudSelect.disabled = true;
        // Focus appropriate input based on mode
        if (sendMode === 'direct') {
            termWrapper.focus();
            hiddenInput.focus();
        } else {
            commandInput.focus();
        }
    } else {
        btnConnect.style.display = 'inline-block';
        btnDisconnect.style.display = 'none';
        portSelect.disabled = false;
        baudSelect.disabled = false;
    }
}

// Button Clicks
btnConnect.onclick = () => {
    const port = portSelect.value;
    const baud = baudSelect.value;
    ws.send(JSON.stringify({
        command: "connect",
        port: port,
        baud: baud
    }));
};

btnDisconnect.onclick = () => {
    ws.send(JSON.stringify({ command: "disconnect" }));
};

btnClear.onclick = () => {
    termOutput.innerHTML = "";
};

btnRefresh.onclick = async () => {
    try {
        const response = await fetch('/api/ports');
        const data = await response.json();
        portSelect.innerHTML = '';
        data.ports.forEach(port => {
            const opt = document.createElement('option');
            opt.value = port.device;
            opt.innerText = port.description;
            opt.title = port.hwid; // Show hardware ID on hover
            portSelect.appendChild(opt);
        });
    } catch (e) {
        statusBar.textContent = "Error refreshing ports";
    }
};

// --- Terminal Emulation Logic (Direct Mode) ---

// Focus hidden input when clicking terminal area (for direct mode)
// But only if user is not selecting text
termWrapper.addEventListener('click', () => {
    if (sendMode === 'direct') {
        // Don't steal focus if user is selecting text
        const selection = window.getSelection();
        if (!selection || selection.toString().length === 0) {
            hiddenInput.focus();
        }
    }
});

// Capture Typing (Direct Mode)
hiddenInput.addEventListener('input', (e) => {
    if (sendMode === 'direct' && e.inputType === 'insertText' && e.data) {
        // Local echo - show typed character in terminal
        if (localEcho) {
            appendToTerminal(e.data);
        }

        ws.send(JSON.stringify({
            command: "send",
            text: e.data
        }));
    }
    hiddenInput.value = ''; // Reset
});

// Capture Special Keys in Direct Mode (Enter, Backspace)
hiddenInput.addEventListener('keydown', (e) => {
    if (sendMode === 'direct') {
        if (e.key === 'Enter') {
            // Local echo - show newline in terminal
            if (localEcho) {
                appendToTerminal('\n');
            }

            const lineEnding = lineEndingSelect.value;
            ws.send(JSON.stringify({ command: "send", text: lineEnding }));
        }
        // Note: Backspace handling on local echo vs remote device varies. 
        // Usually you send ASCII DEL (127) or BS (8).
        else if (e.key === 'Backspace') {
            // Remove last character from terminal (find last text node) - only if local echo
            if (localEcho) {
                const lastChild = termOutput.lastChild;
                if (lastChild && lastChild.textContent) {
                    lastChild.textContent = lastChild.textContent.slice(0, -1);
                    if (lastChild.textContent === '') {
                        termOutput.removeChild(lastChild);
                    }
                }
                termWrapper.scrollTop = termWrapper.scrollHeight;
            }

            ws.send(JSON.stringify({ command: "send", text: "\b" }));
        }
    }
});

// --- Command Input Bar Logic (Command Mode) ---

function sendCommand() {
    const text = commandInput.value;
    if (text) {
        const lineEnding = lineEndingSelect.value;
        // Show sent command in terminal - only if local echo
        if (localEcho) {
            appendToTerminal(text + '\n');
        }

        ws.send(JSON.stringify({
            command: "send",
            text: text + lineEnding
        }));
        commandInput.value = ''; // Clear input after sending
    }
}

// Send button click
btnSend.onclick = sendCommand;

// Enter key in command input
commandInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        sendCommand();
    }
});