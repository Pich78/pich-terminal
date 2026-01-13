import sys
import asyncio
import serial
import serial.tools.list_ports
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Request
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from threading import Thread, Event
import time

app = FastAPI()

# Mount the static folder to serve CSS and JS
app.mount("/static", StaticFiles(directory="static"), name="static")
templates = Jinja2Templates(directory="static")

# --- Serial Manager ---
class SerialHandler:
    def __init__(self):
        self.ser = None
        self.is_reading = False
        self.loop = None  # Reference to the main event loop
        self.read_thread = None
        self.stop_event = Event()

    def set_loop(self, loop):
        """Set the event loop reference from the main async context."""
        self.loop = loop

    def get_ports(self):
        """Returns list of dicts with port device and description."""
        ports = []
        for p in serial.tools.list_ports.comports():
            # Build a verbose description
            desc_parts = [p.device]
            if p.description and p.description != p.device:
                desc_parts.append(p.description)
            if p.manufacturer:
                desc_parts.append(f"[{p.manufacturer}]")
            
            ports.append({
                "device": p.device,
                "description": " - ".join(desc_parts),
                "hwid": p.hwid or ""
            })
        return ports

    def connect(self, port, baudrate):
        # Stop any existing read thread first
        self._stop_reading()
        
        # Close existing connection
        if self.ser:
            try:
                if self.ser.is_open:
                    self.ser.close()
            except:
                pass
            self.ser = None
        
        try:
            self.ser = serial.Serial(port, baudrate, timeout=0.1)
            self.is_reading = True
            self.stop_event.clear()
            
            # Start background thread for reading
            self.read_thread = Thread(target=self.read_serial_data, daemon=True)
            self.read_thread.start()
            return True, f"Connected to {port}"
        except Exception as e:
            return False, str(e)

    def _stop_reading(self):
        """Stop the reading thread and wait for it to finish."""
        self.is_reading = False
        self.stop_event.set()
        if self.read_thread and self.read_thread.is_alive():
            self.read_thread.join(timeout=1.0)  # Wait up to 1 second
        self.read_thread = None

    def disconnect(self):
        self._stop_reading()
        if self.ser:
            try:
                if self.ser.is_open:
                    self.ser.close()
            except:
                pass
            self.ser = None
        return "Disconnected"

    def write(self, data):
        if self.ser and self.ser.is_open:
            try:
                self.ser.write(data.encode('utf-8'))
            except OSError:
                pass  # Handle invalid handle gracefully
            except Exception as e:
                print(f"Write error: {e}")

    def read_serial_data(self):
        """ Runs in a separate thread to avoid blocking FastAPI """
        while self.is_reading and not self.stop_event.is_set():
            try:
                # Check if serial port is still valid
                if not self.ser or not self.ser.is_open:
                    break
                    
                if self.ser.in_waiting > 0:
                    data = self.ser.read(self.ser.in_waiting).decode('utf-8', errors='replace')
                    # Send data to all connected websockets via the main async loop
                    if data and self.loop:
                        asyncio.run_coroutine_threadsafe(manager.broadcast(data), self.loop)
            except OSError:
                # Handle invalid handle - port was closed
                break
            except Exception as e:
                print(f"Read Error: {e}")
                break
            
            # Sleep briefly to reduce CPU usage
            time.sleep(0.01)

    @property
    def is_connected(self):
        """Returns True if serial port is connected and open."""
        return self.ser is not None and self.ser.is_open

# --- WebSocket Manager ---
class ConnectionManager:
    def __init__(self):
        self.active_connections: list[WebSocket] = []

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket: WebSocket):
        self.active_connections.remove(websocket)

    async def broadcast(self, message: str):
        # This sends serial data to the browser
        for connection in self.active_connections:
            await connection.send_json({"type": "data", "content": message})

    async def send_status(self, websocket: WebSocket, message: str):
        await websocket.send_json({"type": "status", "content": message})

# Initialize Globals
serial_handler = SerialHandler()
manager = ConnectionManager()

# --- Routes ---

@app.get("/")
async def get(request: Request):
    # Pass initial list of ports to the template
    return templates.TemplateResponse("index.html", {"request": request, "ports": serial_handler.get_ports()})

@app.get("/api/ports")
async def get_ports():
    """Returns verbose port information for the dropdown."""
    return {"ports": serial_handler.get_ports()}

@app.get("/api/status")
async def get_status():
    """Returns current connection status."""
    return {
        "connected": serial_handler.is_connected,
        "port": serial_handler.ser.port if serial_handler.is_connected else None
    }

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await manager.connect(websocket)
    # Set the event loop for the serial handler to use for broadcasting
    serial_handler.set_loop(asyncio.get_running_loop())
    try:
        while True:
            # Wait for commands from the frontend
            data = await websocket.receive_json()
            
            command = data.get("command")
            
            if command == "connect":
                port = data.get("port")
                baud = int(data.get("baud"))
                success, msg = serial_handler.connect(port, baud)
                await manager.send_status(websocket, msg)
                await websocket.send_json({"type": "connection_state", "state": success})

            elif command == "disconnect":
                msg = serial_handler.disconnect()
                await manager.send_status(websocket, msg)
                await websocket.send_json({"type": "connection_state", "state": False})

            elif command == "send":
                text = data.get("text")
                # Convert escape sequences (HTML sends literal strings like \\n)
                if text:
                    text = text.replace('\\r\\n', '\r\n').replace('\\n', '\n').replace('\\r', '\r').replace('\\b', '\b')
                    serial_handler.write(text)

    except WebSocketDisconnect:
        if websocket in manager.active_connections:
            manager.disconnect(websocket)