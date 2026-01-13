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
        // Append Serial Data (received - yellow)
        appendToTerminal(msg.content, 'received');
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

// Helper function to append colored text to terminal
function appendToTerminal(text, type) {
    const span = document.createElement('span');
    span.className = type === 'sent' ? 'term-sent' : 'term-received';
    span.textContent = text;
    termOutput.appendChild(span);
    termWrapper.scrollTop = termWrapper.scrollHeight;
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
        // Local echo - show typed character in terminal (sent - green)
        if (localEcho) {
            appendToTerminal(e.data, 'sent');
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
            // Local echo - show newline in terminal (sent - green)
            if (localEcho) {
                appendToTerminal('\n', 'sent');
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
        // Show sent command in terminal (sent - green) - only if local echo
        if (localEcho) {
            appendToTerminal(text + '\n', 'sent');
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