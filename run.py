import uvicorn
import webbrowser
from threading import Timer

# Configuration
HOST = "127.0.0.1"
PORT = 8002

def open_browser():
    # Wait 1.5 seconds and then open the browser
    webbrowser.open(f"http://{HOST}:{PORT}")

if __name__ == "__main__":
    # Schedule the browser to open
    Timer(1.5, open_browser).start()
    
    # Start the server on port 8002
    uvicorn.run("main:app", host=HOST, port=PORT, reload=True)