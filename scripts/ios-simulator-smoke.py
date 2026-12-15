"""Run the Release app on disposable GitHub Actions simulators."""
import json
import os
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


def sim(*args, timeout=150):
    print("simctl", *args)
    return subprocess.check_output(["xcrun", "simctl", *args], text=True, timeout=timeout).strip()


def smoke(label, model, app, bundle, inventory):
    # The runner has separate standard and Duo runtime images.
    version = "27.1" if label == "iphone-duo" else "27.0"
    runtime = next((r["identifier"] for r in inventory["runtimes"]
                    if r["isAvailable"] and r["name"] == "iOS " + version), None)
    device = sim("create", "Ducat-" + label, model["identifier"], *([runtime] if runtime else []))
    try:
        status = subprocess.check_output(["xcrun", "simctl", "bootstatus", device, "-b"],
                                         text=True, timeout=300)
        print(status[-500:])
        if "Migration Failed" in status:
            raise RuntimeError("Simulator data migration failed")
        sim("install", device, str(app), timeout=420)
        pid = sim("launch", device, bundle).split(":")[-1].strip()
        if not pid.isdigit():
            raise RuntimeError("Missing simulator app PID")
        capture = os.getenv("SCREENSHOTS") == "true"
        for appearance in (("light", "dark") if capture else (None,)):
            if capture:
                sim("ui", device, "appearance", appearance)
            time.sleep(6)
            if capture:
                # The iOS 27.1 Duo runtime exposes two displays. The inactive
                # display can be black, so preserve both for visual inspection.
                if label == "iphone-duo":
                    for display, side in ((3, "inner"), (1, "outer")):
                        sim("io", device, "screenshot", f"--display={display}",
                            str(OUTPUT / f"{label}-{side}-{appearance}.png"))
                else:
                    sim("io", device, "screenshot", str(OUTPUT / f"{label}-{appearance}.png"))
            processes = sim("spawn", device, "launchctl", "list")
            if not re.search(rf"^{pid}\s+.*{re.escape(bundle)}", processes, re.M):
                raise RuntimeError("App stopped after launch")
    finally:
        for operation in ("shutdown", "delete"):
            try:
                subprocess.run(["xcrun", "simctl", operation, device], check=True, timeout=45)
            except subprocess.SubprocessError as error:
                print(f"::warning::Cleanup of {label} failed: {error}")


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    app = Path("Ducat.app").resolve(strict=True)
    bundle = json.loads(Path("capacitor.config.json").read_text())["appId"]
    inventory = json.loads(sim("list", "--json"))
    label = os.environ["DEVICE"]
    matches = [m for m in inventory["devicetypes"] if re.fullmatch(MODELS[label], m["name"])]
    if not matches:
        raise SystemExit(f"Missing simulator type for {label}")
    model = max(matches, key=lambda m: m["name"])
    print(model["name"], flush=True)
    smoke(label, model, app, bundle, inventory)


if __name__ == "__main__":
    main()
