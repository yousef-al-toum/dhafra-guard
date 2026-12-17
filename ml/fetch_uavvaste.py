"""Download the UAVVaste photos (CC BY 4.0) listed in its annotations file, slowly enough to respect the host.
Usage: python fetch_uavvaste.py <folder with annotations.json from github.com/PUTvision/UAVVaste>
"""
import json, os, sys, time, urllib.request, urllib.error
root = sys.argv[1]
d = json.load(open(os.path.join(root, 'annotations.json')))
ok = 0
for im in d['images']:
    p = os.path.join(root, 'images', im['file_name'])
    if os.path.exists(p): continue
    for attempt in range(6):
        try:
            with urllib.request.urlopen(urllib.request.Request(im['flickr_url'], headers={'User-Agent': 'dataset-fetch/1.0'}), timeout=60) as r: b = r.read()
            open(p, 'wb').write(b); ok += 1; break
        except urllib.error.HTTPError as e:
            if e.code == 429: time.sleep(45 * (attempt + 1)); continue
            break
        except Exception: time.sleep(10)
    time.sleep(2.5)
    if ok % 25 == 0: print(ok, flush=True)
print('done', ok)
