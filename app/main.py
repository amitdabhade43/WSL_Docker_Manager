import json
import re
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .commands import CommandError, docker, docker_json_lines, run_wsl, run_wsl_control
from .config import HOST, PORT, WSL_DISTRO

STATIC = Path(__file__).parent / "static"
SAFE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$")
SAFE_ID = re.compile(r"^[A-Fa-f0-9]{4,64}$")


class PullRequest(BaseModel):
    image: str = Field(min_length=1, max_length=256)


app = FastAPI(title="WSL & Docker Manager", version="0.1.0")
app.mount("/static", StaticFiles(directory=STATIC), name="static")

@app.middleware("http")
async def local_browser_guard(request, call_next):
    # Block DNS-rebinding Host headers and cross-site form submissions to admin actions.
    try:
        host = urlsplit("//" + request.headers.get("host", "")).hostname
        host_port = urlsplit("//" + request.headers.get("host", "")).port
    except ValueError:
        return JSONResponse({"detail": "Invalid Host header"}, status_code=400)
    if host not in {"127.0.0.1", "localhost"} or host_port not in {None, PORT}:
        return JSONResponse({"detail": "Localhost access only"}, status_code=403)

    origin = request.headers.get("origin")
    if request.method in {"POST", "PUT", "PATCH", "DELETE"} and origin:
        parsed = urlsplit(origin)
        if parsed.scheme != "http" or parsed.hostname not in {"127.0.0.1", "localhost"} or parsed.port not in {None, PORT}:
            return JSONResponse({"detail": "Cross-origin management request blocked"}, status_code=403)
    return await call_next(request)



def call(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except CommandError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


def validate_identifier(value: str):
    if not (SAFE_NAME.fullmatch(value) or SAFE_ID.fullmatch(value)):
        raise HTTPException(400, "Invalid Docker resource identifier")
    return value


@app.get("/")
def home():
    return FileResponse(STATIC / "index.html")


@app.get("/api/health")
def health():
    return {"ok": True, "configured_distro": WSL_DISTRO}


@app.get("/api/wsl")
def wsl_list():
    output = call(run_wsl_control, ["--list", "--verbose"])
    distributions = []
    for line in output.splitlines():
        line = line.strip().replace("*", "").strip()
        match = re.match(r"^(.+?)\s+(Running|Stopped)\s+([12])$", line, re.I)
        if match:
            distributions.append({
                "name": match.group(1).strip(),
                "state": match.group(2).title(),
                "version": int(match.group(3)),
            })
    return {"configured": WSL_DISTRO, "distributions": distributions}


@app.post("/api/wsl/start")
def wsl_start():
    call(run_wsl_control, ["-d", WSL_DISTRO, "--", "true"], timeout=90)
    return {"ok": True, "message": f"{WSL_DISTRO} started"}


@app.post("/api/wsl/stop")
def wsl_stop():
    call(run_wsl_control, ["--terminate", WSL_DISTRO])
    return {"ok": True, "message": f"{WSL_DISTRO} terminated"}


@app.post("/api/wsl/restart")
def wsl_restart():
    call(run_wsl_control, ["--terminate", WSL_DISTRO])
    call(run_wsl_control, ["-d", WSL_DISTRO, "--", "true"], timeout=90)
    return {"ok": True, "message": f"{WSL_DISTRO} restarted"}


@app.get("/api/docker/status")
def docker_status():
    raw = call(docker, ["info", "--format", "{{json .}}"])
    try:
        info = json.loads(raw)
    except json.JSONDecodeError:
        info = {}
    return {
        "available": True, "name": info.get("Name"),
        "version": info.get("ServerVersion"), "containers": info.get("Containers"),
        "running": info.get("ContainersRunning"), "images": info.get("Images"),
        "driver": info.get("Driver"),
    }


@app.post("/api/docker/{action}")
def docker_service_action(action: str):
    if action not in {"start", "stop", "restart"}:
        raise HTTPException(400, "Unsupported Docker service action")
    call(
        run_wsl,
        ["sudo", "-n", "/usr/bin/systemctl", action, "docker"],
        timeout=90,
    )
    return {"ok": True, "message": f"Docker Engine {action} completed"}


@app.get("/api/containers")
def containers(all: bool = Query(default=True)):
    args = ["ps"]
    if all:
        args.append("--all")
    args.extend(["--no-trunc", "--format", "{{json .}}"])
    return {"items": call(docker_json_lines, args)}


@app.get("/api/containers/{resource_id}/logs")
def container_logs(resource_id: str, tail: int = Query(default=200, ge=1, le=2000)):
    validate_identifier(resource_id)
    return {"logs": call(docker, ["logs", "--tail", str(tail), resource_id])}


@app.post("/api/containers/{resource_id}/{action}")
def container_action(resource_id: str, action: str):
    validate_identifier(resource_id)
    actions = {
        "start": ["start"], "stop": ["stop"],
        "restart": ["restart"], "remove": ["rm", "-f"],
    }
    if action not in actions:
        raise HTTPException(400, "Unsupported container action")
    call(docker, [*actions[action], resource_id], timeout=90)
    return {"ok": True, "message": f"Container {action} completed"}


@app.get("/api/images")
def images():
    return {"items": call(docker_json_lines, ["images", "--no-trunc", "--format", "{{json .}}"])}


@app.post("/api/images/pull")
def pull_image(body: PullRequest):
    image = body.image.strip()
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._/:@-]{0,255}", image):
        raise HTTPException(400, "Invalid image reference")
    return {"output": call(docker, ["pull", image], timeout=900)}


@app.delete("/api/images/{image_id}")
def remove_image(image_id: str):
    if not re.fullmatch(r"(?:sha256:)?[A-Fa-f0-9]{12,64}", image_id):
        raise HTTPException(400, "Use a valid image ID")
    return {"output": call(docker, ["image", "rm", image_id], timeout=90)}


@app.get("/api/volumes")
def volumes():
    return {"items": call(docker_json_lines, ["volume", "ls", "--format", "{{json .}}"])}


@app.delete("/api/volumes/{name}")
def remove_volume(name: str):
    if not SAFE_NAME.fullmatch(name):
        raise HTTPException(400, "Invalid volume name")
    return {"output": call(docker, ["volume", "rm", name], timeout=90)}


@app.get("/api/networks")
def networks():
    return {"items": call(docker_json_lines, ["network", "ls", "--format", "{{json .}}"])}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host=HOST, port=PORT)
