"""Run the unsigned Release app on disposable GitHub Actions simulators."""
import json
import re
import subprocess
import time
from pathlib import Path

OUTPUT = Path("build/ios-smoke")
MODELS = {
    "iphone": r"iPhone (16|17)",
    "iphone-max": r"iPhone (16|17|18) Pro Max",
    "ipad": r"iPad (Air 11-inch|\(A16\)).*",
    "ipad-pro": r"iPad Pro 13-inch.*",
    "iphone-duo": r"iPhone Duo",
}


def sim(*args):
    return subprocess.check_output(["xcrun", "simctl", *args], text=True, timeout=150).strip()


def smoke(label, model, runtime, app, bundle):
    device = sim("create", "Ducat-" + label, model["identifier"], runtime)
    try:
        sim("boot", device)
        sim("bootstatus", device, "-b")
        sim("install", device, str(app))
        pid = sim("launch", device, bundle).split(":")[-1].strip()
        if not pid.isdigit():
            raise RuntimeError("Missing simulator app PID")
        for appearance in ("light", "dark"):
            sim("ui", device, "appearance", appearance)
            time.sleep(6)
            sim("io", device, "screenshot", str(OUTPUT / f"{label}-{appearance}.png"))
            processes = sim("spawn", device, "launchctl", "list")
            if not re.search(rf"^{pid}\s+.*{re.escape(bundle)}", processes, re.M):
                raise RuntimeError("App stopped after launch")
    finally:
        try:
            sim("shutdown", device)
        finally:
            sim("delete", device)


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    app, = Path("build/Build/Products/Release-iphonesimulator").glob("*.app")
    bundle = json.loads(Path("capacitor.config.json").read_text())["appId"]
    inventory = json.loads(sim("list", "--json"))
    runtime = max((r for r in inventory["runtimes"] if r["isAvailable"]
                   and r["name"].startswith("iOS 27.")),
                  key=lambda r: tuple(map(int, r["version"].split("."))))
    failed = []
    for label, pattern in MODELS.items():
        matches = [m for m in inventory["devicetypes"] if re.fullmatch(pattern, m["name"])]
        if not matches:
            print(f"::error::Missing simulator type for {label} on {runtime['name']}")
            failed.append(label)
            continue
        model = max(matches, key=lambda m: m["name"])
        print(model["name"], runtime["name"], flush=True)
        try:
            smoke(label, model, runtime["identifier"], app, bundle)
        except (RuntimeError, subprocess.SubprocessError) as error:
            print(f"::error::{label} failed: {error}")
            failed.append(label)
    if failed:
        raise SystemExit("Failed simulator checks: " + ", ".join(failed))


if __name__ == "__main__":
    main()
