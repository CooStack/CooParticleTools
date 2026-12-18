"""Regenerate the factual registry table from `npm pack minecraft-data@3.120.0` (MIT)."""

import hashlib
import json
import sys
import tarfile
from pathlib import Path


def main() -> None:
    package = Path(sys.argv[1])
    with package.open('rb') as stream:
        checksum = hashlib.file_digest(stream, 'sha512').hexdigest()
    expected = '60887da61dcb01b7a8e8b66b40f8154c8eb7a2e37e461fea37b2c3f4668e2cc5482c55f64cb50708064b2223dda5357458246298e4d397536f4517f6325a7205'
    if checksum != expected:
        raise SystemExit('Expected minecraft-data 3.120.0; archive checksum differs')

    source = 'package/minecraft-data/data/pc/1.21.1/'
    with tarfile.open(package) as archive:
        blocks = json.load(archive.extractfile(source + 'blocks.json'))
        items = json.load(archive.extractfile(source + 'items.json'))

    block_states = {}
    for block in blocks:
        index = block['defaultState'] - block['minStateId']
        properties = {}
        for prop in reversed(block['states']):
            values = prop.get('values') or ['true', 'false']
            index, default = divmod(index, len(values))
            properties[prop['name']] = [values[default], values]
        if index != 0:
            raise ValueError(f"Invalid default state for {block['name']}")
        block_states[block['name']] = dict(sorted(properties.items()))

    target = Path(__file__).resolve().parent.parent / 'src' / 'minecraft-1.21.1-registry.json'
    text = '{\n  "source": "PrismarineJS/minecraft-data 3.120.0, data/pc/1.21.1 (MIT)",\n  "block": {\n'
    text += ',\n'.join(f'    {json.dumps(name)}: {json.dumps(states, separators=(",", ":"))}'
                       for name, states in block_states.items())
    text += '\n  },\n  "item": [\n'
    text += ',\n'.join('    ' + ', '.join(json.dumps(item['name']) for item in items[start:start + 8])
                       for start in range(0, len(items), 8))
    text += '\n  ]\n}\n'
    if '--check' in sys.argv:
        if target.read_text(encoding='utf-8') != text:
            raise SystemExit('Committed registry differs from the pinned source')
    else:
        target.write_text(text, encoding='utf-8', newline='\n')


if __name__ == '__main__':
    main()
