#!/usr/bin/env python3
"""Read-only local warm-up. Emit operational metadata only, never content/token."""
import json
import os
import sys
import urllib.error
import urllib.request

try:
    request = urllib.request.Request(
        "http://127.0.0.1:3010/api/review-dashboard/state?warm=1",
        headers={"Authorization": "Bearer " + os.environ["COCKPIT_SERVICE_TOKEN"]},
    )
    with urllib.request.urlopen(request, timeout=1200) as response:
        result = json.load(response)
    if result.get("ok") is not True or result.get("errors") != 0:
        raise RuntimeError("incomplete, %s source errors" % result.get("errors"))
    metadata = {key: result[key] for key in (
        "ok", "elapsedMs", "cancelloGeneratedAt", "houseGeneratedAt", "warnings", "errors"
    )}
    if isinstance(result.get("phases"), dict):
        metadata["phases"] = {key: result["phases"].get(key) for key in ("house", "cancello", "briefings")}
    if isinstance(result.get("briefings"), dict):
        metadata["briefings"] = {key: result["briefings"].get(key) for key in ("ready", "skipped", "unavailable")}
    print(json.dumps(metadata))
except urllib.error.HTTPError as error:
    # The status and the phase the route names; its body stays unread.
    print("Cockpit warm-up failed: HTTP %d during %s" % (error.code, error.headers.get("X-Warm-Phase") or "unknown"), file=sys.stderr)
    sys.exit(1)
except RuntimeError as error:
    print("Cockpit warm-up failed: %s" % error, file=sys.stderr)
    sys.exit(1)
except Exception as error:
    # Some HTTP error bodies may contain upstream details: do not print them.
    print("Cockpit warm-up failed: " + type(error).__name__, file=sys.stderr)
    sys.exit(1)
