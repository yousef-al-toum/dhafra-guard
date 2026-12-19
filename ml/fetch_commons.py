# Fetch openly licensed photos of natural beach objects from Wikimedia Commons (thumbnails, 512 px).
# Logs author, licence and source page for each file. Only CC0 / PD / CC BY / CC BY-SA are kept.
import json, os, re, sys, time, urllib.parse, urllib.request
OUT = sys.argv[1]
UA = {'User-Agent': 'beach-object-dataset-builder/1.0 (open-source research)'}
SEARCH = os.environ.get('SEARCH') == '1'
CATS = {
  'shell': ['Category:Seashells on beaches', 'Category:Seashells', 'Category:Shells of molluscs on beaches', 'Category:Cockle shells', 'Category:Conus shells'],
  'rock': ['Category:Rocks on beaches', 'Category:Pebble beaches', 'Category:Beach rock', 'Category:Pebbles'],
  'seaweed': ['Category:Seaweed on beaches', 'Category:Beach wrack', 'Category:Seagrass wrack'],
  'wood': ['Category:Driftwood', 'Category:Driftwood on beaches'],
  'coral': ['Category:Coral rubble', 'Category:Dead coral', 'Category:Coral fragments on beaches'],
  'crab': ['Category:Ghost crabs', 'Category:Crab burrows'],
  'mangrove': ['Category:Mangrove pneumatophores', 'Category:Mangrove propagules'],
}
OK = re.compile(r'^(cc0|pd|public domain|cc by(-sa)?( \d\.\d)?|cc-by(-sa)?-\d\.\d)', re.I)
def api(params):
    q = 'https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode({**params, 'format': 'json'})
    for i in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(q, headers=UA), timeout=30) as r: return json.load(r)
        except Exception as e: time.sleep(2 + i * 3)
    return {}
log = []
per = int(os.environ.get('PER_CLASS', '110'))
if SEARCH:
    CATS = {'seaweed': ['seaweed washed up beach', 'beach wrack seaweed', 'sargassum beach'], 'coral': ['dead coral rubble beach', 'coral fragments beach', 'bleached coral pieces shore'],
            'crab': ['ghost crab beach sand', 'Ocypode crab', 'crab on sand beach'], 'mangrove': ['mangrove pneumatophores', 'Avicennia marina roots', 'mangrove roots mud low tide']}
for cls, cats in CATS.items():
    os.makedirs(f'{OUT}/{cls}', exist_ok=True)
    got = 0
    for cat in cats:
        if got >= per: break
        cont = {}
        while got < per:
            gen = {'generator': 'search', 'gsrsearch': cat, 'gsrnamespace': 6, 'gsrlimit': 50} if SEARCH else {'generator': 'categorymembers', 'gcmtitle': cat, 'gcmtype': 'file', 'gcmlimit': 50}
            d = api({'action': 'query', **gen, 'prop': 'imageinfo', 'iiprop': 'url|extmetadata|mime', 'iiurlwidth': 512, **cont})
            pages = (d.get('query') or {}).get('pages', {})
            for p in pages.values():
                if got >= per: break
                ii = (p.get('imageinfo') or [{}])[0]
                if ii.get('mime') not in ('image/jpeg', 'image/png'): continue
                md = ii.get('extmetadata', {})
                lic = (md.get('LicenseShortName') or {}).get('value', '')
                if not OK.match(lic.strip()): continue
                fn = f"{cls}/{p['pageid']}.jpg"
                if os.path.exists(f'{OUT}/{fn}'): got += 1; continue
                try:
                    with urllib.request.urlopen(urllib.request.Request(ii['thumburl'], headers=UA), timeout=30) as r: data = r.read()
                except Exception: continue
                if len(data) > 3_000_000: continue
                open(f'{OUT}/{fn}', 'wb').write(data)
                artist = re.sub('<[^>]+>', '', (md.get('Artist') or {}).get('value', '')).strip()[:120]
                log.append({'file': fn, 'class': cls, 'title': p['title'], 'author': artist, 'licence': lic, 'source': ii.get('descriptionurl')})
                got += 1
                time.sleep(0.15)
            if 'continue' not in d: break
            cont = {k: v for k, v in d['continue'].items()}
    print(cls, got, flush=True)
json.dump(log, open(f"{OUT}/CREDITS{'-2' if SEARCH else ''}.json", 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
print('total', len(log))
