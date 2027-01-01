"""Packs Hyper Mode for claude.ai: the mod plus a design library cut to fit its limits (50 MB, 12 folders deep)."""
import json, os, pathlib, re, sys, zipfile, collections
M = pathlib.Path(__file__).parent / 'hyper-mode'; L = M / 'design-library'
OUT = pathlib.Path(__file__).parent / 'hyper-mode.plugin'; MAX = 47_000_000
CUTS = [('build leftovers', r'/(node_modules|\.git|__pycache__|\.next|dist-types)/|\.(map|pyc|exe|dll|so|node|off|zip|gz)$|package-lock\.json$|pnpm-lock'),
        ('tests', r'/(tests?|__tests__|fixtures|evals?)/|\.test\.'),
        ('sound, video and pictures', r'\.(wav|mp3|ogg|mp4|webm|mov|webp|jpe?g|gif|png|ico|avif|pdf|psd|glb|hdr)$'),
        ('fonts', r'\.(ttf|otf|woff2?|ttc)$'),
        ('bundled third-party code', r'/(vendor|third[_-]party)/|\.wasm$|\.min\.js$'),
        ('bulk logo and icon sets', r'^/(logo-design/assets/library|kubai-icons/(packages|icons-line))/'),
        ('demos and galleries', r'/(examples?|demos?|gallery|screenshots|showcase|site|website|real-world-examples)/')]
OMIT = {'ppt-master', 'archify'}  # Whole programs; together a third of the library. They stay on the PC.
idx = [i for i in json.loads((L / 'index.json').read_text('utf-8')) if i['name'] not in OMIT]; keep = {f"{i['name']}/SKILL.md" for i in idx}
files = []; n = 0
for r, _, fs in os.walk(L / 'skills'):
    if pathlib.Path(r).relative_to(L / 'skills').parts[:1] and pathlib.Path(r).relative_to(L / 'skills').parts[0] in OMIT: continue
    for f in fs:
        p = os.path.join(r, f); a = os.path.relpath(p, L / 'skills').replace('\\', '/'); files.append((a, os.stat(p).st_size, p))
assert keep <= {a for a, _, _ in files}, 'library is missing skills'
mb = lambda: f'{sum(s for _, s, _ in files)/1e6:.1f} MB, {len(files)} files'
print('full', mb())
files = [x for x in files if x[0] in keep or (x[0].count('/') <= 9 and re.fullmatch(r'[\w .\-/@+]+', x[0], re.A))]; print('- odd or too deep paths', mb())
for name, rx in CUTS:
    if sum(s for _, s, _ in files) < MAX: break
    files = [x for x in files if x[0] in keep or not re.search(rx, '/' + x[0], re.I)]; print('-', name, mb())
c = collections.Counter()
for a, s, _ in files: c['/'.join(a.split('/')[:2])] += s
if sum(s for _, s, _ in files) >= MAX:
    sys.exit('still too big: ' + str([(k, round(v/1e6, 1)) for k, v in c.most_common(45)]))
with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as z:
    for pat in ('LICENSE', 'README.md', 'tsconfig.json', '.claude-plugin/plugin.json', 'hooks/*', 'tests/*', 'types/index.d.ts'):
        for p in M.glob(pat): z.write(p, p.relative_to(M).as_posix())
    z.writestr('design-library/index.json', json.dumps(idx, ensure_ascii=False))
    for a, _, p in files: z.write(p, 'design-library/skills/' + a)
print('packed', round(OUT.stat().st_size / 1e6, 1), 'MB zip')
