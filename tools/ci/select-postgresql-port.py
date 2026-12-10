import errno
import os
import random
import socket
from pathlib import Path

kernel = Path("/proc/sys/net/ipv4")
low, high = map(int, (kernel / "ip_local_port_range").read_text().split())
if not 1 <= low <= high <= 65535:
    raise SystemExit("Invalid runner local port range")

reserved = set(range(57320, 57328))
for span in (kernel / "ip_local_reserved_ports").read_text().strip().split(","):
    if span:
        start, _, end = span.partition("-")
        reserved.update(range(int(start), int(end or start) + 1))

eligible = [port for port in range(20000, 65536)
            if not low <= port <= high and port not in reserved]
seed = f"{os.environ['GITHUB_RUN_ID']}:{os.environ['GITHUB_RUN_ATTEMPT']}"
for port in random.Random(seed).sample(eligible, min(32, len(eligible))):
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            probe.bind(("0.0.0.0", port))
    except OSError as error:
        if error.errno != errno.EADDRINUSE:
            raise
        continue
    break
else:
    raise SystemExit("No bindable CI database port found outside the automatic range")

with open(os.environ["GITHUB_ENV"], "a", encoding="utf-8") as env_file:
    env_file.write(f"SUPABASE_DB_PORT={port}\n")
print(f"Selected CI PostgreSQL port {port}; automatic range {low}-{high}")
