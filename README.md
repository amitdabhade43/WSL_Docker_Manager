# WSL & Docker Manager

A localhost-only browser dashboard for managing WSL 2 distributions and Docker Engine inside WSL. Docker Desktop is not required.

## Features
- View WSL distributions and start, restart, or terminate the configured distribution.
- Check Docker Engine health and resource counts.
- List, start, stop, restart, inspect logs, and remove containers.
- List, pull, and remove images.
- Inspect and remove Docker volumes (destructive actions require UI confirmation).
- List Docker networks.
- Responsive admin-console dashboard with Overview, resource navigation, searchable/filterable tables, and status summaries.
- Midnight, Light, and OLED themes (saved in the browser), plus optional 20-second auto-refresh.

## Requirements
- Windows 10/11 with WSL 2.
- Ubuntu (or another configured WSL distribution).
- Docker Engine installed inside that distribution.
- Python 3.11+ on Windows.

## Docker access from WSL
The dashboard invokes a fixed set of Docker CLI commands through wsl.exe. The Windows user must be able to run docker ps inside the configured WSL distribution without an interactive sudo password.

Recommended convenience setup (membership in the docker group is effectively root-level access inside that WSL distribution):
```bash
sudo usermod -aG docker "$USER"
```
Then from Windows PowerShell:
```powershell
wsl --terminate Ubuntu
```
Open Ubuntu again and verify docker ps works without sudo. Do not expose an unauthenticated Docker TCP socket on the network; this app uses the Unix socket through the Docker CLI.

## Docker service permissions (for Start/Stop/Restart buttons)
The Docker group grants access to the Docker socket, but it does not grant permission to start or stop the system service. To enable only the three service actions exposed by this dashboard, run this inside Ubuntu:

```bash
printf '%s ALL=(root) NOPASSWD: /usr/bin/systemctl start docker, /usr/bin/systemctl stop docker, /usr/bin/systemctl restart docker\n' "$USER" | sudo tee /etc/sudoers.d/wsl-docker-manager
sudo chmod 440 /etc/sudoers.d/wsl-docker-manager
sudo visudo -cf /etc/sudoers.d/wsl-docker-manager
```

This grants passwordless permission only for start, stop, and restart of the Docker service. Do not replace it with unrestricted NOPASSWD sudo. If your systemctl path differs, check it with command -v systemctl and update the rule accordingly.

## Install on Windows
```powershell
git clone https://github.com/amitdabhade43/WSL_Docker_Manager.git C:\project2\WSL_Docker_Manager
cd C:\project2\WSL_Docker_Manager
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
Copy-Item .env.example .env
notepad .env
```
Set WSL_DISTRO=Ubuntu (or your exact distro name), save, then run:
```powershell
python -m uvicorn app.main:app --host 127.0.0.1 --port 8765
```
Open http://127.0.0.1:8765

## Security
- The server binds to loopback (127.0.0.1) by default and refuses non-loopback bind addresses.
- No arbitrary shell command endpoint is provided.
- Docker operations are allowlisted in the backend.
- Destructive UI actions ask for confirmation.
- This is a local administration tool, not an internet-facing service.

## Troubleshooting
If Docker is unavailable, start the distro in the WSL panel, then ensure Docker is running in Ubuntu:
```bash
sudo systemctl enable docker
sudo systemctl start docker
```
If Docker reports permission denied, verify docker ps works in Ubuntu without sudo. Reopen the distro after adding your user to the docker group.
If the distro is stopped, click Start WSL before checking Docker.
