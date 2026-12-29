"""Retention: newest backup for each of the last 7 days, 4 weeks and 12 months.

Usage: prune.py <directory-or-rclone-remote> [...]
"""
import os
import re
import subprocess
import sys
from datetime import datetime

NAME = re.compile(r"^mymoney-(\d{8}T\d{6}Z)\.tar\.age$")


def to_delete(names):
    dated = sorted(
        ((datetime.strptime(m[1], "%Y%m%dT%H%M%SZ"), n) for n in names if (m := NAME.match(n))),
        reverse=True,
    )
    keep = set()
    for bucket, limit in (
        (lambda d: d.date(), 7),
        (lambda d: tuple(d.isocalendar()[:2]), 4),
        (lambda d: (d.year, d.month), 12),
    ):
        seen = []
        for when, name in dated:
            key = bucket(when)
            if key not in seen and len(seen) < limit:
                seen.append(key)
                keep.add(name)
    return [name for _, name in dated if name not in keep]


def main(targets):
    for target in targets:
        if os.path.isdir(target):
            for name in to_delete(os.listdir(target)):
                os.remove(os.path.join(target, name))
        else:
            listing = subprocess.run(["rclone", "lsf", target], check=True, capture_output=True, text=True)
            for name in to_delete(listing.stdout.split()):
                subprocess.run(["rclone", "deletefile", f"{target}/{name}"], check=True)


if __name__ == "__main__":
    main(sys.argv[1:])
