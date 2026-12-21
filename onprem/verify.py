"""Run on stdin in the workspace. Only a fixed test prompt goes to Apibond."""
import http.client
import json
from pathlib import Path
import socket
import subprocess
import sys
import tempfile


def require(condition, message):
    if not condition:
        sys.exit(message)


require([n for _, n in socket.if_nameindex()] == ["lo"], "Expected only loopback")
require(not Path("/var/run/docker.sock").exists(), "Unexpected Docker socket")
config = json.loads((Path.home() / ".clauding/config.json").read_text())
require(config["model"] == "qwen38-27b" and config["baseUrl"] == "http://127.0.0.1:18180",
        "Unexpected clauding configuration")
print("PASS: loopback only, local gateway, qwen38-27b", flush=True)
for path in ["/v1/models", "/v1/messages"]:
    conn = http.client.HTTPConnection("127.0.0.1", 18180, timeout=10)
    conn.request("POST", path, '{"model":"other"}', {"Content-Type": "application/json"})
    require(conn.getresponse().status == 403, "Expected relay rejection")
    conn.close()
print("PASS: relay rejects other routes and models", flush=True)
with tempfile.TemporaryDirectory() as folder:
    result = subprocess.run(
        ["clauding", "--", "-p", "Reply only OK.", "--no-session-persistence",
         "--tools", "", "--max-turns", "1", "--output-format", "json"],
        cwd=folder, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, text=True, timeout=180)
require(result.returncode == 0, "Clauding request failed. Check Apibond on port 18180.")
response = json.loads(result.stdout)
require(not response.get("is_error") and response.get("result", "").strip()
        and "qwen38-27b" in response.get("modelUsage", {}), "No Qwen response. Check Apibond.")
print("PASS: clauding -> Apibond -> qwen38-27b")
