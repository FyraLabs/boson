#!/bin/bash -x
set -euo pipefail

DEST_DIR="${DEST_DIR:-$PWD/build}"
echo "DEST_DIR: ${DEST_DIR}"

# This script downloads the Electron build bundled with Boson, and the Greenworks build for it.

# When updating Electron, make sure that there is a Greenworks build for its ABI version:
# https://github.com/ElectronForConstruct/greenworks-prebuilds/releases

ELECTRON_VERSION="32.2.7"
ELECTRON_SHA256="98007545e1d3700b32de5cb5eebcc10b9d105fb0dad6396155fdab1b40abb638"
ELECTRON_URL="https://github.com/electron/electron/releases/download/v${ELECTRON_VERSION}/electron-v${ELECTRON_VERSION}-linux-x64.zip"

GREENWORKS_SHA256="4526efe1c1858012a8936f114bdb3c3d64427e2cba38121e29caa8cadeda2fa3"
GREENWORKS_FILE="greenworks-electron-v128-linux-x64.node"
GREENWORKS_URL="https://github.com/ElectronForConstruct/greenworks-prebuilds/releases/download/v0.10.0/${GREENWORKS_FILE}"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

function fetch_electron {
  if [ "$(cat "${DEST_DIR}/electron/version" 2>/dev/null)" == "${ELECTRON_VERSION}" ]; then
    return
  fi
  curl -fL --retry 3 -o "${TMP_DIR}/electron.zip" "${ELECTRON_URL}"
  echo "${ELECTRON_SHA256}  ${TMP_DIR}/electron.zip" | sha256sum -c -
  rm -rf "${DEST_DIR}/electron"
  mkdir -p "${DEST_DIR}/electron"
  unzip -q "${TMP_DIR}/electron.zip" -d "${DEST_DIR}/electron"
  # Games only show their own text, so only keep the English translations of Electron's own UI
  find "${DEST_DIR}/electron/locales" -name '*.pak' ! -name 'en-US.pak' -delete
}

function fetch_greenworks {
  if [ -f "${DEST_DIR}/lib/napi/${GREENWORKS_FILE}" ]; then
    return
  fi
  curl -fL --retry 3 -o "${TMP_DIR}/${GREENWORKS_FILE}" "${GREENWORKS_URL}"
  echo "${GREENWORKS_SHA256}  ${TMP_DIR}/${GREENWORKS_FILE}" | sha256sum -c -
  mkdir -p "${DEST_DIR}/lib/napi"
  cp "${TMP_DIR}/${GREENWORKS_FILE}" "${DEST_DIR}/lib/napi/"
}

fetch_electron

fetch_greenworks
