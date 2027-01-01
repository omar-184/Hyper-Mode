"""Maintainer's script: copies the installed mod and the workshop into this repository, then builds the release files in dist/.

    python tools/build.py [path to the workshop's index.html]

tools/sources.json says where each design skill comes from, and which may only be linked.
"""
import json, pathlib, re, shutil, sys, zipfile
ROOT = pathlib.Path(__file__).resolve().parent.parent
MODS = pathlib.Path.home() / '.claude/mods'
LIVE, MOD, DIST = MODS / 'hyper-mode', ROOT / 'hyper-mode', ROOT / 'dist'
LICENCE = re.compile(r'(licen[sc]e|copying)(\..*)?$', re.I)
MAX = 50_000_000  # claude.ai refuses a larger plugin, unpacked
# Left out of every skill: what is not needed to use it, or what may belong to somebody other than its author.
CUT = re.compile(r'/(node_modules|\.git|__pycache__|\.next|dist-types|tests?|__tests__|fixtures|evals?|vendor|third[_-]party|_?demo|_lab|real-world-examples)/'
                 r'|^/logo-design/assets/library/'
                 r'|\.(map|pyc|exe|dll|so|node|off|zip|gz|wasm|wav|mp3|ogg|mp4|webm|mov|webp|jpe?g|gif|png|ico|avif|pdf|psd|glb|hdr|ttf|otf|woff2?|ttc)$'
                 r'|\.min\.js$|\.test\.|package-lock\.json$|pnpm-lock', re.I)

sources = json.loads((ROOT / 'tools/sources.json').read_text('utf-8'))
index = json.loads((LIVE / 'design-library/index.json').read_text('utf-8'))
by = {s['name']: s for s in sources}
missing = [i['name'] for i in index if i['name'] not in by]
if missing:
    sys.exit(f'Not in tools/sources.json, so their licence is unchecked: {missing}')

# ---- the mod ----
if MOD.exists():
    shutil.rmtree(MOD)
for part in ('hooks', 'tests', 'types'):
    shutil.copytree(LIVE / part, MOD / part)
(MOD / '.claude-plugin').mkdir()
shutil.copy(LIVE / '.claude-plugin/plugin.json', MOD / '.claude-plugin')
shutil.copy(LIVE / 'tsconfig.json', MOD)
shutil.copy(ROOT / 'LICENSE', MOD)
shutil.copy(ROOT / 'tools/mod-readme.md', MOD / 'README.md')
# The maintainer's own copy starts each chat with ADHD mode on. In the public one it starts off: it tells Claude the person has ADHD.
for file, old, new in [
    ('hooks/state.ts', 'isAdhd: true', 'isAdhd: false'),
    ('hooks/text.ts', 'On in every chat unless you stop it there.', 'Only in this chat: a new one starts with it off.'),
    ('hooks/text.ts', 'the person has ADHD and wants it in every chat.', 'the person has ADHD and switched it on in this chat.'),
    ('hooks/text.ts', 'ADHD is on everywhere, so it is not named.', 'ADHD is not named: its own switch shows it.'),
    ('types/index.d.ts', 'On in every chat until the person stops it in that one.', 'Off in a new chat until the person switches it on.'),
    ('tests/flow.test.tsx', "test('starts on in a new chat'", "test('starts off in a new chat'"),
    ('tests/flow.test.tsx', "includes('ADHD mode is on')).toBe(true)", "includes('ADHD mode is on')).toBe(false)"),
    ('tests/words.test.ts', 'and ADHD is on without being named', 'and ADHD is not named'),
]:
    text = (MOD / file).read_text('utf-8')
    assert text.count(old) == 1, f'{file} changed: {old}'
    (MOD / file).write_text(text.replace(old, new), 'utf-8', newline='')
kept = [i for i in index if 'linkOnly' not in by[i['name']]]
for item in kept:
    name = item['name']
    root = LIVE / 'design-library/skills' / name
    for p in root.rglob('*'):
        at = f'/{name}/{p.relative_to(root).as_posix()}'
        if p.is_file() and (at == f'/{name}/SKILL.md' or (not CUT.search(at) and at.count('/') <= 10 and re.fullmatch(r'[\w .\-/@+]+', at, re.A))):
            to = MOD / 'design-library/skills' / at[1:]
            to.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(p, to)
    to = MOD / 'design-library/skills' / name
    if not any(LICENCE.match(p.name) for p in to.iterdir()):
        shutil.copy(ROOT / 'tools/licences' / (by[name]['repo'].replace('/', '__') + '.txt'), to / 'LICENSE.txt')
(MOD / 'design-library/index.json').write_text(json.dumps(kept, ensure_ascii=False, indent=1), 'utf-8', newline='\n')

# ---- credits ----
def row(s):
    at = f"/tree/{s.get('commit', 'HEAD')}/{s['path']}" if s['path'] else ''
    how = f"Link only: {s['linkOnly']}" if 'linkOnly' in s else 'Included' + (f"; {s['changed']}" if 'changed' in s else '')
    return f"| {s['name']} | [{s['repo']}](https://github.com/{s['repo']}{at}) | {s['licence']} | {how} |"
text = f"""# Design skills: authors and licences

Hyper Mode's Design switch lists skills other people wrote. Thank you to all of them. Each one belongs to its author and keeps its own licence, which is in the skill's folder.

- {len(kept)} skills are included, because their licence allows it.
- {len(sources) - len(kept)} skills are link only. Get them from their author's repository.
- Pictures, sounds, video, fonts, bundled third-party code, tests, demos and logo collections were left out of every copy. Nothing else was changed unless the table says so.
- Checked on 1 January 2027 by comparing the files with each repository's history. Brand names and logos belong to their owners.

Is something of yours here that should not be? [Open an issue](https://github.com/omar-184/Hyper-Mode/issues) and it will be taken out.

| Skill | From | Licence | In this copy |
|---|---|---|---|
""" + '\n'.join(row(s) for s in sorted(sources, key=lambda s: (s['repo'].lower(), s['name']))) + '\n'
(ROOT / 'THIRD-PARTY.md').write_text(text, 'utf-8', newline='\n')
(MOD / 'design-library/THIRD-PARTY.md').write_text(text, 'utf-8', newline='\n')

# ---- the workshop and its pack script ----
if len(sys.argv) > 1:
    shutil.copy(sys.argv[1], ROOT / 'workshop/index.html')
pack = (MODS / 'pack-hyper-mode.py').read_text('utf-8')
pack, n = re.subn(r"OUT = pathlib\.Path\('[^']+'\)", "OUT = pathlib.Path(__file__).parent / 'hyper-mode.plugin'", pack)
assert n == 1, 'pack script changed'
(ROOT / 'workshop/pack-hyper-mode.py').write_text(pack, 'utf-8', newline='\n')

# ---- release files ----
DIST.mkdir(exist_ok=True)
files = [p for p in sorted(MOD.rglob('*')) if p.is_file()]
size = sum(p.stat().st_size for p in files)
assert size < MAX, f'{size} bytes is over the plugin limit'
def pack_zip(name, entries):
    with zipfile.ZipFile(DIST / name, 'w', zipfile.ZIP_DEFLATED) as z:
        for p, at in entries:
            z.write(p, at)
    print(name, round((DIST / name).stat().st_size / 1e6, 1), 'MB')
pack_zip('hyper-mode.plugin', [(p, p.relative_to(MOD).as_posix()) for p in files])
pack_zip('hyper-mode-windows-installer.zip', [(p, p.relative_to(ROOT).as_posix()) for p in files] + [
    (ROOT / 'installer/Install Hyper Mode.cmd', 'Install Hyper Mode.cmd'), (ROOT / 'installer/Uninstall Hyper Mode.cmd', 'Uninstall Hyper Mode.cmd'),
    (ROOT / 'installer/install.ps1', 'install.ps1'), (ROOT / 'workshop/pack-hyper-mode.py', 'pack-hyper-mode.py'), (ROOT / 'LICENSE', 'LICENSE')])
pack_zip('hyper-mode-workshop.zip', [(ROOT / 'workshop/index.html', 'index.html'), (ROOT / 'workshop/README.md', 'README.md'), (ROOT / 'LICENSE', 'LICENSE')])
print(len(kept), 'skills,', len(files), 'files,', round(size / 1e6, 1), 'MB unpacked')
