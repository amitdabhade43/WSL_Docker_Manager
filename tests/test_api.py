from fastapi.testclient import TestClient

from app import main


client = TestClient(main.app, base_url="http://127.0.0.1:8765")


def test_health_is_local():
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["ok"] is True


def test_container_logs_route(monkeypatch):
    monkeypatch.setattr(main, "docker", lambda args, timeout=30: "sample log line")
    response = client.get("/api/containers/abcd/logs")
    assert response.status_code == 200
    assert response.json()["logs"] == "sample log line"


def test_cross_origin_admin_action_is_blocked():
    response = client.post(
        "/api/wsl/stop",
        headers={"Origin": "https://attacker.example"},
    )
    assert response.status_code == 403


def test_unsupported_container_action_is_rejected(monkeypatch):
    monkeypatch.setattr(main, "docker", lambda *args, **kwargs: "should not run")
    response = client.post("/api/containers/abcd/exec")
    assert response.status_code == 400


def test_docker_service_action_uses_fixed_systemctl_command(monkeypatch):
    captured = {}

    def fake_run_wsl(args, timeout=30):
        captured["args"] = args
        captured["timeout"] = timeout
        return ""

    monkeypatch.setattr(main, "run_wsl", fake_run_wsl)
    response = client.post("/api/docker/restart")

    assert response.status_code == 200
    assert captured["args"] == [
        "sudo", "-n", "/usr/bin/systemctl", "restart", "docker"
    ]
