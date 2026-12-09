#!/usr/bin/env python3
"""One line per make pulled into work/phone (report.json from App/phone-make.sh): set-up, seconds per stage, peak MB, thermal, battery,
network, SSIM against the Mac reel. usage: phone-summary.py <work/phone>"""
import json, pathlib, sys

root = pathlib.Path(sys.argv[1])
ORDER = ["sense", "notes", "finishNotes", "story", "voice", "prepare", "timeline", "renderPlan", "mix", "render"]
print("| make | set-up (notes/writer/voice) | " + " | ".join(ORDER) + " | total s | peak MB (pkg/app) | thermal start>end (worst) | battery | net | reel s | SSIM vs Mac | result |")
print("|" + "---|" * (len(ORDER) + 9))
for rep in sorted(root.glob("**/report.json")):
    if "mac" in rep.parts or "sim-O" in rep.parts:
        continue
    r = json.loads(rep.read_text())
    a = r.get("app", {})
    st = {s["stage"]: s["seconds"] for s in r.get("stages", [])}
    net = r.get("network", [])
    hosts = sorted({n.get("host", "?") for n in net})
    nets = f"{len(net)}x {','.join(hosts)} out {sum(n.get('bytesOut', 0) or 0 for n in net)} B" if net else "none"
    cmp = rep.parent / "compare.json"
    ssim = "-"
    if cmp.exists() and cmp.stat().st_size:
        c = json.loads(cmp.read_text())
        ssim = f"{c['ssim']['mean']:.3f} cuts {'=' if c['sameCuts'] else '!='}"
    setup = f"{r.get('notesMaker', '?')}/{r.get('writer', '?')}/{(r.get('voice') or 'none').split(' (')[0]}"
    reel = (r.get("extra") or {}).get("reel", {}).get("seconds", "-")
    batt = f"{a.get('batteryStart', -1):.2f}>{a.get('batteryEnd', -1):.2f} {a.get('batteryState', '')}"
    fb = len(r.get("fallbacks") or [])
    result = "ok" if a.get("ok") else f"FAILED: {(a.get('error') or r.get('error') or '?')[:80]}"
    print(f"| {rep.parent.relative_to(root)} | {setup} | " + " | ".join(f"{st[k]:.1f}" if k in st else "-" for k in ORDER)
          + f" | {r.get('totalSeconds', 0):.1f} | {r.get('memoryPeakMB', 0):.0f}/{a.get('footprintPeakMB', 0):.0f} | "
          f"{a.get('thermalStart', '?')}>{a.get('thermalEnd', '?')} ({a.get('thermalWorst', '?')}) | {batt} | {nets} | {reel} | {ssim} | {result}{f', {fb} fallbacks' if fb else ''} |")
