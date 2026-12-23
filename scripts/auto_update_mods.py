#!/usr/bin/env python3
"""
Fully automated mod updater for Onter Modpack (manifest.json + GitHub Release assets).

Sources:
1. Aslain's public Mod Manager XML feed:
   https://repo.aslain.com/wot_modmanager/<wotVersion>/Configuration
   Covers 23/33 mods (including all OpenWG, OldSkool, CHAMPi, Sagtary, Gravity,
   Pruszko, Zanju, 14th_ua, CritZoneDecals, ModMenu, ModsSettingsBridge).
2. Own mods (me.onter.*) and static/manual mods (PMOD, Gunmarks, Hyster,
   ClanRewardsAutoClaim, sixthsense_core) are left untouched for manual updates.

Usage:
  python3 scripts/auto_update_mods.py --dry-run
  python3 scripts/auto_update_mods.py --apply
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

USER_AGENT = "OnterModpack-AutoUpdater/1.0"
ASLAIN_ROOT = "https://repo.aslain.com/wot_modmanager"
REPO_SLUG = os.environ.get("GITHUB_REPOSITORY", "Fro-lov/onter-modpack-releases")
MANIFEST_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "manifest.json"
)

# Exact mapping of manifest mod IDs -> Aslain <Mod Id="..."> node
# (used when version is in the <Mod Version="..."> attribute and the first
# non-common <Package> or <Mod File="..."> is the mod archive).
ASLAIN_MOD_IDS = {
    "sagtary.fps_ping": "LAG_indicators_fps_ping_lag",
    "pruszko.responsive_reticle": "Camera_Sight_Responsive_Reticle",
    "aslain.hitmarkerpro": "crosshairs_HitmarkerPro",
    "champi.artyreadywarning": "AimHelpingMods_artyreadywarning",
    "oldskool.players_panel_hp": "Player_Panels_OldSkool",
    "sagtary.armor_hits": "GarageMods_armor_hits",
    "oldskool.masterys_in_hangar": "GarageMods_Garage_Mastery_OldSkool",
    "gravity.battle_timing_results": "GarageMods_Battle_Timing_Results",
    "com.14th_ua.garageprogressbar": "GarageMods_researchprogressbar_14th_ua",
    "zanju.campaigntracker": "GarageMods_campaigntracker",
    "gravity.crew_book_auto_claim": "GarageMods_Crew_Book_Auto_Claim",
    "pet.auto.claim": "GarageMods_Pet_Gift_Auto_Claim",
}

# Exact mapping of manifest mod IDs -> regex matching a <Package File="..."> entry
# across the XML (covers shared Common libraries & CritZoneDecals packages).
ASLAIN_PACKAGE_REGEX = {
    "aslain.modmenu": r"\.\./Files/Common/aslain\.modmenu_([0-9][0-9A-Za-z.\-]*)_[0-9a-f]+\.zip",
    "aslain.modssettingsbridge": r"\.\./Files/Common/aslain\.modssettingsbridge_([0-9][0-9A-Za-z.\-]*)_[0-9a-f]+\.zip",
    "oldskool.playerspanel_api": r"\.\./Files/Common/oldskool\.playerspanel_api_([0-9][0-9A-Za-z.\-]*)_[0-9a-f]+\.zip",
    "champi.settingsgui": r"\.\./Files/Common/champi\.settingsgui_([0-9][0-9A-Za-z.\-]*)_[0-9a-f]+\.zip",
    "net.openwg.gameface": r"\.\./Files/Common/net\.openwg\.gameface_([0-9][0-9A-Za-z.\-]*)_[0-9a-f]+\.zip",
    "net.openwg.common": r"\.\./Files/Common/net\.openwg\.common_([0-9][0-9A-Za-z.\-]*)_[0-9a-f]+\.zip",
    "net.openwg.fix.battleresultscache": r"\.\./Files/Common/net\.openwg\.fix\.battleresultscache_([0-9][0-9A-Za-z.\-]*)_[0-9a-f]+\.zip",
    "net.openwg.fix.battleresultsreplays": r"\.\./Files/Common/net\.openwg\.fix\.battleresultsreplays_([0-9][0-9A-Za-z.\-]*)_[0-9a-f]+\.zip",
    "aslain.critzonedecals": r"https://repo\.aslain\.com/WoT/CritZoneDecals_([0-9]+\.[0-9]+\.[0-9]+)_[0-9.]+\.7z",
    "aslain.critzonedecals.zones": r"https://repo\.aslain\.com/WoT/CritZoneDecals_zones_([0-9]+\.[0-9]+\.[0-9]+)\.7z",
    "critzonedecals.estet_data": r"https://repo\.aslain\.com/WoT/CritZoneDecals_estet_([0-9]+(?:\.[0-9]+)*)\.7z",
}

# Optional extra meta.xml <id> aliases when matching .wotmod inside an archive
META_ID_ALIASES = {
    "pet.auto.claim": ["gravity.pet_gift_auto_claim", "pet.auto.claim"],
    "aslain.critzonedecals.zones": ["aslain.critzonedecals.zones", "critzonedecals.zones"],
    "critzonedecals.estet_data": ["critzonedecals.estet_data", "critzonedecals.estet"],
}


def resolve_aslain_url(raw: str) -> str:
    if raw.startswith("http://") or raw.startswith("https://"):
        return raw
    if raw.startswith("../"):
        return f"{ASLAIN_ROOT}/{raw[3:]}"
    return f"{ASLAIN_ROOT}/{raw.lstrip('/')}"


def version_tuple(ver: str) -> tuple[int, ...]:
    nums = re.findall(r"\d+", ver or "")
    return tuple(int(n) for n in nums) if nums else (0,)


def is_newer(upstream: str, current: str) -> bool:
    u = (upstream or "").strip().lstrip("v")
    c = (current or "").strip().lstrip("v")
    if not u or u == c:
        return False
    ut, ct = version_tuple(u), version_tuple(c)
    max_len = max(len(ut), len(ct))
    ut += (0,) * (max_len - len(ut))
    ct += (0,) * (max_len - len(ct))
    return ut > ct


def http_get_bytes(url: str, timeout: int = 30, headers: dict | None = None) -> bytes:
    h = {"User-Agent": USER_AGENT}
    if headers:
        h.update(headers)
    req = urllib.request.Request(url, headers=h)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def sha256_file(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_wotmod_meta_id(wotmod_path: str) -> str:
    try:
        with zipfile.ZipFile(wotmod_path, "r") as zf:
            if "meta.xml" in zf.namelist():
                raw = zf.read("meta.xml").decode("utf-8", errors="replace")
                root = ET.fromstring(raw)
                node = root.find("id")
                if node is not None and node.text:
                    return node.text.strip().lower()
    except Exception:
        pass
    return ""


def find_primary_package(mod_node: ET.Element, xml_id: str) -> str:
    direct = (mod_node.attrib.get("File") or "").strip()
    if direct:
        return direct
    for pkg in mod_node.findall("Package"):
        pf = (pkg.attrib.get("File") or "").strip()
        if not pf or "/Common/" in pf:
            continue
        if xml_id.lower() in pf.lower():
            return pf
    for pkg in mod_node.findall("Package"):
        pf = (pkg.attrib.get("File") or "").strip()
        if pf and "/Common/" not in pf and "_part" not in pf.lower():
            return pf
    return ""


def collect_upstream(xml_bytes: bytes) -> dict[str, tuple[str, str]]:
    """Returns {mod_id: (version, full_archive_url)} for all matched mods."""
    xml_text = xml_bytes.decode("utf-8", errors="replace")
    root = ET.fromstring(xml_text)
    by_xml_id = {x.attrib.get("Id", ""): x for x in root.iter("Mod") if x.attrib.get("Id")}

    results: dict[str, tuple[str, str]] = {}

    for mod_id, xml_id in ASLAIN_MOD_IDS.items():
        node = by_xml_id.get(xml_id)
        if node is None:
            continue
        ver = (node.attrib.get("Version") or "").strip()
        pkg = find_primary_package(node, xml_id)
        if ver and pkg:
            results[mod_id] = (ver, resolve_aslain_url(pkg))

    # Extract all unique file references from XML once
    all_files = sorted(set(re.findall(r'(?:File)="([^"]+\.(?:zip|7z))"', xml_text)))
    for mod_id, pattern in ASLAIN_PACKAGE_REGEX.items():
        rx = re.compile(pattern, re.IGNORECASE)
        best: tuple[str, str] | None = None
        for fref in all_files:
            m = rx.search(fref)
            if not m:
                continue
            ver = m.group(1)
            if best is None or is_newer(ver, best[0]):
                best = (ver, resolve_aslain_url(fref))
        if best:
            results[mod_id] = best

    return results


def find_7z_binary() -> str | None:
    for candidate in ("7z", "7za", "7zz", r"C:\Program Files\7-Zip\7z.exe"):
        found = shutil.which(candidate) if not os.path.isabs(candidate) else (candidate if os.path.exists(candidate) else None)
        if found:
            return found
    return None


def extract_archive(archive_path: str, out_dir: str) -> None:
    lower = archive_path.lower()
    if lower.endswith(".zip"):
        with zipfile.ZipFile(archive_path, "r") as zf:
            zf.extractall(out_dir)
    elif lower.endswith(".7z"):
        seven_z = find_7z_binary()
        if not seven_z:
            raise RuntimeError("7z binary not found (install p7zip-full to extract .7z archives)")
        res = subprocess.run(
            [seven_z, "x", "-y", f"-o{out_dir}", archive_path],
            capture_output=True,
            text=True,
        )
        if res.returncode != 0:
            raise RuntimeError(f"7z failed ({res.returncode}): {res.stderr.strip()}")
    else:
        raise RuntimeError(f"Unsupported archive format: {archive_path}")


def pick_wotmod(out_dir: str, mod_id: str, current_file: str) -> str:
    wotmods: list[str] = []
    for dirpath, _, filenames in os.walk(out_dir):
        for fn in filenames:
            if fn.lower().endswith(".wotmod"):
                wotmods.append(os.path.join(dirpath, fn))
    if not wotmods:
        raise RuntimeError(f"No .wotmod files found in extracted archive for {mod_id}")
    if len(wotmods) == 1:
        return wotmods[0]

    # 1. Exact meta.xml <id> match
    want_ids = {mod_id.lower()} | {a.lower() for a in META_ID_ALIASES.get(mod_id, [])}
    for wm in wotmods:
        if read_wotmod_meta_id(wm) in want_ids:
            return wm

    # 2. Filename prefix match based on current file basename
    cur_base = os.path.basename(current_file)
    cur_prefix = re.sub(r"[_.]\d+(?:\.\d+)*.*\.wotmod$", "", cur_base).lower()
    for wm in wotmods:
        name = os.path.basename(wm).lower()
        if cur_prefix and name.startswith(cur_prefix):
            return wm

    raise RuntimeError(
        f"Multiple .wotmod files found for {mod_id} and none matched: "
        f"{[os.path.basename(w) for w in wotmods]}"
    )


def gh_api(method: str, url: str, token: str, data: bytes | None = None, content_type: str = "application/json"):
    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/vnd.github+json",
        "Authorization": f"Bearer {token}",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    if data is not None:
        headers["Content-Type"] = content_type
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=60) as resp:
        raw = resp.read()
        return json.loads(raw.decode("utf-8")) if raw else None


def upload_release_asset(tag: str, file_path: str, token: str) -> str:
    filename = os.path.basename(file_path)
    release = gh_api("GET", f"https://api.github.com/repos/{REPO_SLUG}/releases/tags/{tag}", token)

    # Delete existing asset with same name so overwrite succeeds cleanly
    for asset in release.get("assets", []):
        if asset.get("name") == filename:
            gh_api("DELETE", f"https://api.github.com/repos/{REPO_SLUG}/releases/assets/{asset['id']}", token)

    upload_base = release["upload_url"].split("{", 1)[0]
    upload_url = f"{upload_base}?name={urllib.parse.quote(filename)}"
    with open(file_path, "rb") as f:
        blob = f.read()
    asset = gh_api("POST", upload_url, token, data=blob, content_type="application/octet-stream")
    return asset["browser_download_url"]


def write_summary(updated: list[dict], up_to_date: int, errors: list[str], dry_run: bool) -> None:
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if not summary_path:
        return
    with open(summary_path, "a", encoding="utf-8") as s:
        mode = "DRY RUN" if dry_run else "AUTO UPDATE"
        s.write(f"## Onter Modpack — {mode}\n\n")
        if updated:
            s.write("| Мод | Было | Стало | Файл | SHA-256 |\n|---|---|---|---|---|\n")
            for u in updated:
                s.write(
                    f"| `{u['id']}` | `{u['old_ver']}` | **`{u['new_ver']}`** | `{u['file']}` | `{u['sha256'][:12]}...` |\n"
                )
        else:
            s.write(f"Все {up_to_date} отслеживаемых модов уже актуальны.\n")
        if errors:
            s.write("\n### Ошибки\n")
            for e in errors:
                s.write(f"- {e}\n")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true", help="Upload assets and update manifest.json")
    parser.add_argument("--dry-run", action="store_true", help="Check updates without uploading or modifying files")
    args = parser.parse_args()
    dry_run = not args.apply

    with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    wot_ver = manifest["wotVersion"]
    tag = f"mods-{wot_ver}"
    cfg_url = f"{ASLAIN_ROOT}/{wot_ver}/Configuration"

    print(f"Fetching Aslain catalog: {cfg_url}")
    xml_bytes = http_get_bytes(cfg_url, timeout=30)
    upstream = collect_upstream(xml_bytes)
    print(f"Matched {len(upstream)} mods in Aslain XML catalog.")

    token = os.environ.get("GITHUB_TOKEN", "")
    if args.apply and not token:
        print("ERROR: GITHUB_TOKEN is required for --apply", file=sys.stderr)
        return 2

    updated: list[dict] = []
    errors: list[str] = []
    up_to_date = 0

    for mod in manifest.get("mods", []):
        mid = mod["id"]
        if mid not in upstream:
            continue
        up_ver, up_url = upstream[mid]
        cur_ver = str(mod.get("version", ""))
        if not is_newer(up_ver, cur_ver):
            up_to_date += 1
            continue

        print(f"[UPDATE] {mid}: {cur_ver} -> {up_ver} ({up_url})")
        if dry_run:
            updated.append({"id": mid, "old_ver": cur_ver, "new_ver": up_ver, "file": "(dry-run)", "sha256": "0" * 12})
            continue

        try:
            with tempfile.TemporaryDirectory() as tmp:
                ext = ".7z" if up_url.lower().endswith(".7z") else ".zip"
                archive_path = os.path.join(tmp, f"pkg{ext}")
                extract_dir = os.path.join(tmp, "extracted")
                os.makedirs(extract_dir, exist_ok=True)

                blob = http_get_bytes(up_url, timeout=60)
                with open(archive_path, "wb") as af:
                    af.write(blob)

                extract_archive(archive_path, extract_dir)
                wotmod_path = pick_wotmod(extract_dir, mid, mod.get("file", ""))
                filename = os.path.basename(wotmod_path)
                size = os.path.getsize(wotmod_path)
                digest = sha256_file(wotmod_path)

                dl_url = upload_release_asset(tag, wotmod_path, token)
                mod["version"] = up_ver
                mod["file"] = filename
                mod["size"] = size
                mod["sha256"] = digest
                mod["downloadUrl"] = dl_url

                updated.append(
                    {"id": mid, "old_ver": cur_ver, "new_ver": up_ver, "file": filename, "sha256": digest}
                )
                print(f"  [OK] Uploaded {filename} ({size} B, sha256={digest[:12]}...)")
        except Exception as e:
            msg = f"`{mid}` ({cur_ver} -> {up_ver}): {e}"
            errors.append(msg)
            print(f"  [ERR] {msg}", file=sys.stderr)

    if args.apply and updated and any(u["file"] != "(dry-run)" for u in updated):
        manifest["updatedAt"] = dt.date.today().isoformat()
        with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
            json.dump(manifest, f, ensure_ascii=False, indent=4)
            f.write("\n")
        print(f"Updated {MANIFEST_PATH} ({len(updated)} mods).")

    write_summary(updated, up_to_date, errors, dry_run)
    print(f"Summary: updated={len(updated)}, up_to_date={up_to_date}, errors={len(errors)}")
    return 1 if (errors and not updated and args.apply) else 0


if __name__ == "__main__":
    sys.exit(main())
