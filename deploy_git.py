#!/usr/bin/env python3
"""Deploy the Meopix React app from GitHub to the meowpixai Vercel project.
Vercel builds from git (Vite) so the 1MB JS bundle never passes through the CLI."""
import json
import subprocess
import sys

PROJECT_ID = "prj_pMLLcEdxNUPJyBIg2W6Sg29PcOR7"
TEAM_ID = "team_62exBr4n9Wj6gXE6J4HsZmYF"
COMMIT = "789de81a55afe84e1d83288cfd08fba5d3a0faa0"

def main():
    args = {
        "projectId": PROJECT_ID,
        "teamId": TEAM_ID,
        "requestBody": {
            "name": "meowpixai",
            "project": PROJECT_ID,
            "target": "production",
            "gitSource": {
                "type": "github",
                "org": "MeowSamOPDZN",
                "repo": "meowpix",
                "ref": "main",
                "sha": COMMIT,
            },
            "projectSettings": {"framework": "vite"},
        },
    }
    cmd = [
        "/opt/hatch/bin/vercel",
        "call-tool",
        "--name",
        "create_deployment",
        "--arguments-json",
        json.dumps(args),
    ]
    print("calling vercel create_deployment (git source) ...")
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    print("STDOUT:", res.stdout[:4000])
    print("STDERR:", res.stderr[:2000])
    print("exit:", res.returncode)
    return res.returncode

if __name__ == "__main__":
    raise SystemExit(main())
