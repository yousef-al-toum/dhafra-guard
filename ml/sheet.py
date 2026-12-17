import sys, os, random, numpy as np, cv2
sys.path.insert(0, os.path.dirname(__file__))
from data import Sampler
random.seed(int(sys.argv[2]) if len(sys.argv) > 2 else 3); np.random.seed(3)
s = Sampler(); print('train photos', len(s.items), 'cutouts', len(s.cuts), 'backgrounds', len(s.bgs))
tiles = []
for i in range(16):
    img, b = s.sample(); img = img.copy()
    for x1, y1, x2, y2 in b.astype(int): cv2.rectangle(img, (x1 - 2, y1 - 2), (x2 + 2, y2 + 2), (255, 60, 40), 2)
    tiles.append(img)
rows = [np.concatenate(tiles[r * 4:(r + 1) * 4], 1) for r in range(4)]
cv2.imwrite(sys.argv[1], cv2.cvtColor(np.concatenate(rows, 0), cv2.COLOR_RGB2BGR))
