import json
import subprocess

from .config import WSL_DISTRO


class CommandError(RuntimeError):
    pass


def _run(command: list[str], timeout: int = 30) -> str:
    try:
        result = subprocess.run(
            command, capture_output=True, text=True, encoding="utf-8",
            errors="replace", timeout=timeout, shell=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise CommandError(f"Command timed out after {timeout} seconds") from exc

    output = (result.stdout or "").replace("\x00", "").strip()
    error = (result.stderr or "").replace("\x00", "").strip()
    if result.returncode:
        detail = error or output or f"Command failed ({result.returncode})"
        if "password is required" in detail.lower() or "a terminal is required" in detail.lower():
            detail = (
                "Docker service control needs the limited sudoers rule described "
                "in the Docker service permissions section of README.md."
            )
        elif "permission denied" in detail.lower() or "docker.sock" in detail.lower():
            detail = (
                "Docker permission denied. In Ubuntu, verify docker ps works "
                "without sudo. See the Docker access section in README.md."
            )
        raise CommandError(detail)
    return output


def run_wsl(args: list[str], timeout: int = 30) -> str:
    return _run(["wsl.exe", "-d", WSL_DISTRO, "--", *args], timeout)


def run_wsl_control(args: list[str], timeout: int = 30) -> str:
    return _run(["wsl.exe", *args], timeout)


def docker(args: list[str], timeout: int = 30) -> str:
    return run_wsl(["docker", *args], timeout)


def docker_json_lines(args: list[str]) -> list[dict]:
    raw = docker(args)
    if not raw:
        return []
    try:
        return [json.loads(line) for line in raw.splitlines() if line.strip()]
    except json.JSONDecodeError as exc:
        raise CommandError(f"Docker returned unexpected JSON: {raw[:250]}") from exc
