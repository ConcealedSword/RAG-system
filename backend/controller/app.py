"""Tiny restart helper. It is the ONLY container that holds the Docker socket,
and it will only restart containers named in CONTROLLER_ALLOWED. It publishes
no port to the host; only the API container reaches it on the compose network."""
import os

import httpx
from fastapi import FastAPI, HTTPException

ALLOWED = {n.strip() for n in os.environ.get("CONTROLLER_ALLOWED", "").split(",") if n.strip()}

app = FastAPI()


@app.get("/health")
def health():
    return {"ok": True, "allowed": sorted(ALLOWED)}


@app.post("/restart/{name}")
def restart(name: str):
    if name not in ALLOWED:
        raise HTTPException(status_code=403, detail=f"'{name}' is not on the restart allow-list")
    transport = httpx.HTTPTransport(uds="/var/run/docker.sock")
    try:
        with httpx.Client(transport=transport, base_url="http://docker", timeout=120) as c:
            r = c.post(f"/containers/{name}/restart", params={"t": 10})
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Could not reach Docker: {exc}")
    if r.status_code == 204:
        return {"restarted": name}
    if r.status_code == 404:
        raise HTTPException(status_code=404, detail=f"Container '{name}' does not exist")
    raise HTTPException(status_code=502, detail=f"Docker answered {r.status_code}: {r.text[:200]}")
