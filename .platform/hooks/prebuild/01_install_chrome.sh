#!/bin/bash
# Installs Google Chrome (stable) and its runtime libraries on the EB
# instance so Puppeteer has a real browser to drive. Runs as root, before
# `npm install`, on every deploy.
#
# Amazon Linux 2023 has no `chromium` package in its own repos, so this
# pulls Google's official rpm instead. That rpm is x86_64-only — this
# environment's instances must be x86_64 (t3.*), not arm64/Graviton
# (t4g.*).
set -euo pipefail

if command -v google-chrome-stable >/dev/null 2>&1; then
  echo "google-chrome-stable already installed, skipping."
  exit 0
fi

# Belt-and-suspenders: install libraries Chrome's own rpm dependencies
# sometimes miss on a minimal AL2023 instance (reported gaps: atk/at-spi2,
# cups, X11 extension libs, GBM for headless rendering).
dnf install -y \
  at-spi2-atk \
  cups-libs \
  gtk3 \
  libXcomposite \
  libXcursor \
  libXdamage \
  libXext \
  libXi \
  libXrandr \
  libXScrnSaver \
  libXtst \
  pango \
  alsa-lib \
  mesa-libgbm \
  liberation-fonts \
  nss

dnf install -y https://dl.google.com/linux/direct/google-chrome-stable_current_x86_64.rpm

echo "google-chrome-stable installed at: $(command -v google-chrome-stable)"
