#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
if [[ ! -x .venv/bin/python ]]; then
    printf '%s\n' '请先按 README.md 安装 Python 依赖。'
    exit 1
fi
exec env -u PYTHONPATH .venv/bin/python run.py "$@"
