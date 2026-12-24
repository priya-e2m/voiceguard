"""Compatibility entry point for the HTTP workspace seed."""
import os
import time
import json
from urllib.request import Request, urlopen

base=os.environ.get("VOICEGUARD_API_URL","https://voiceguard-production-5216b7cb.up.railway.app")
with urlopen(Request(base+"/setup",method="POST")) as response:
    state=json.load(response)
while any(c["status"] not in ("completed","failed") for c in state["clients"]):
    time.sleep(2)
    with urlopen(base+"/setup") as response:state=json.load(response)
for client in state["clients"]:print(client["name"],client["status"])
raise SystemExit(any(c["status"]=="failed" for c in state["clients"]))
