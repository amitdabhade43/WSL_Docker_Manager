import os
from dotenv import load_dotenv

load_dotenv()
WSL_DISTRO = os.getenv("WSL_DISTRO", "Ubuntu")
HOST = os.getenv("HOST", "127.0.0.1")
PORT = int(os.getenv("PORT", "8765"))

if HOST not in {"127.0.0.1", "localhost", "::1"}:
    raise RuntimeError("For safety, the dashboard may only bind to localhost.")
