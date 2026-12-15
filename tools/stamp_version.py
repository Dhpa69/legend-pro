"""Stamp a content-based version into index.html (?v=...) and version.json.
The version is a hash of the JS/CSS/players files, so it changes exactly when those files change.
Run automatically by .github/workflows/version.yml on every push; can also be run by hand."""
import hashlib, json, re, os
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
files = ['official.js', 'bbl-core.js', 'matchup.js', 'app.js', 'style.css', 'players.json']
h = hashlib.sha1()
for f in files:
    h.update(f.encode()); h.update(open(f, 'rb').read())
v = h.hexdigest()[:10]
html = open('index.html').read()
html = re.sub(r'(href|src)="(style\.css|official\.js|bbl-core\.js|matchup\.js|app\.js)(\?v=[^"]*)?"', lambda m: f'{m.group(1)}="{m.group(2)}?v={v}"', html)
if 'name="app-version"' in html:
    html = re.sub(r'<meta name="app-version" content="[^"]*">', f'<meta name="app-version" content="{v}">', html)
else:
    html = html.replace('<meta charset="utf-8">', f'<meta charset="utf-8">\n<meta name="app-version" content="{v}">', 1)
open('index.html', 'w').write(html)
json.dump({'version': v}, open('version.json', 'w'))
print('version', v)
