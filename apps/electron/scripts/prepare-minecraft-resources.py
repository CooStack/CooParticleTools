"""Build the pinned, resource-only archive used by the Electron preview."""

import argparse
import hashlib
import io
import json
import os
import re
import tempfile
import urllib.request
import zipfile
from pathlib import Path

ELECTRON_ROOT = Path(__file__).resolve().parents[1]
LOCK = json.loads((ELECTRON_ROOT / 'src/minecraft-builtin-lock.json').read_text(encoding='utf-8'))
ZH_NAME = 'assets/minecraft/lang/zh_cn.json'
RESOURCE = re.compile(
    r'assets/minecraft/(?:lang/en_us\.json|(?:blockstates|models/(?:block|item))/[a-z0-9_/]+\.json'
    r'|textures/(?:block|item|trims/items)/[a-z0-9_/]+\.png(?:\.mcmeta)?'
    # The entity atlases read by special.ts, not the general entity texture library.
    r'|textures/entity/(?:bed/[a-z_]+|signs/(?:hanging/)?[a-z_]+|shulker/shulker(?:_[a-z_]+)?'
    r'|chest/(?:normal|trapped)(?:_left|_right)?|chest/ender|skeleton/(?:skeleton|wither_skeleton)'
    r'|zombie/zombie|creeper/creeper|player/wide/steve|piglin/piglin|enderdragon/dragon'
    r'|conduit/base|decorated_pot/decorated_pot_(?:base|side)|end_portal|banner_base|shield_base_nopattern|trident)\.png)'
)


def read_pinned(local, entry):
    if local is not None and not local.is_file():
        raise ValueError(f'不是普通文件：{local}')
    with (local.open('rb') if local is not None else urllib.request.urlopen(entry['url'], timeout=30)) as source:
        data = source.read(entry['size'] + 1)
    if len(data) != entry['size'] or hashlib.sha256(data).hexdigest() != entry['sha256']:
        raise ValueError(f'大小或 SHA-256 不匹配：{local if local is not None else entry["url"]}')
    return data


def write_pack(output, client, chinese):
    with zipfile.ZipFile(io.BytesIO(client)) as source, zipfile.ZipFile(output, 'w') as archive:
        names = ['version.json', *(name for name in source.namelist() if RESOURCE.fullmatch(name)), ZH_NAME]
        if len(set(names)) != len(names):
            raise ValueError('原版包内存在重复资源。')
        for name in sorted(names):
            # 固定 ZIP 元数据并避免依赖 zlib 版本，使产物摘要跨平台可复现。
            info = zipfile.ZipInfo(name)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, chinese if name == ZH_NAME else source.read(name))
        return len(names)


def matches_archive(path):
    try:
        with path.open('rb') as file:
            digest = hashlib.sha256()
            for chunk in iter(lambda: file.read(1024 * 1024), b''):
                digest.update(chunk)
        return digest.hexdigest() == LOCK['sha256']
    except FileNotFoundError:
        return False


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--client', type=Path, default=os.environ.get('COO_MINECRAFT_CLIENT_JAR'))
    parser.add_argument('--zh-cn', type=Path, default=os.environ.get('COO_MINECRAFT_ZH_CN'))
    args = parser.parse_args()
    output = ELECTRON_ROOT / 'build/minecraft' / LOCK['archive']
    try:
        if args.client is None and args.zh_cn is None and matches_archive(output):
            print(f'[minecraft-resources] Ready: {output}')
            return
        client = read_pinned(args.client, LOCK['client'])
        chinese = read_pinned(args.zh_cn, LOCK['zh_cn'])
        output.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=output.parent, prefix=f'{output.name}.', suffix='.tmp', delete=False) as file:
            temporary = Path(file.name)
            try:
                count = write_pack(file, client, chinese)
                file.close()
                if not matches_archive(temporary):
                    raise ValueError('生成的资源包 SHA-256 不匹配；未替换现有产物。')
                temporary.replace(output)
            finally:
                file.close()
                temporary.unlink(missing_ok=True)
        print(f'[minecraft-resources] Built {count} entries: {output}')
    except (OSError, ValueError, zipfile.BadZipFile) as error:
        parser.exit(1, f'[minecraft-resources] {error}\n'
                       '提供 --client 与 --zh-cn 可从已校验的本地输入离线生成。\n')


if __name__ == '__main__':
    main()
