"""Cut the Al Dhafra frames used as copy-paste backgrounds and as held-out tests.

train/     clean coast frames (after clean-up re-checks, open coast, sheen, birds, dolphins, turtle)
hardneg/   wildlife footage with no litter used in training, so animals are not called litter
neg_test/  other wildlife clips with no litter, never used in training: oryx and dugongs
pos_test/  litter footage never used in training, judged by eye
Usage: python ml/make_backgrounds.py   (run from the repo root; needs ffmpeg on PATH or imageio-ffmpeg)
"""
import os, shutil, subprocess

ROOT = os.environ.get('DG_ML_ROOT', 'ml-data')
MEDIA = 'assets/media'
SPLITS = {
    'train': {
        'stills': ['beach-tideline-a-clean', 'corniche-b-clean', 'mangrove-edge-b-clean', 'mangrove-bags-recheck', 'pier-nets-recheck',
                   'sabkha-dumping-recheck', 'coast-golden-a', 'coast-golden-b', 'moreeb-dune-rise', 'mugheirah-bay-sunrise',
                   'khor-al-bazam-channels', 'sheen-nadir', 'sheen-oblique', 'wildlife-cormorants', 'beach-bbq-litter-recheck'],
        'videos': ['coast-golden-long', 'sheen-drift-long', 'sheen-survey-long', 'wildlife-cormorants-long', 'wildlife-dolphins-long', 'wildlife-turtle-long'],
        'fps': 1,
    },
    'hardneg': {'stills': [], 'videos': ['wildlife-oryx-long', 'wildlife-dugongs-long'], 'fps': 2},
    'neg_test': {'stills': ['wildlife-oryx-dunes', 'wildlife-dugongs-marawah'], 'videos': ['oryx-herd-live', 'dugong-pair-live'], 'fps': 2},
    'pos_test': {'stills': ['beach-tideline-a', 'corniche-b', 'mangrove-bags', 'tar-balls', 'pier-nets'], 'videos': ['litter-pile-live', 'litter-rocks-live', 'litter-shore-live', 'mangrove-nets-live'], 'fps': 1},
}


def ffmpeg():
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        return 'ffmpeg'


for split, spec in SPLITS.items():
    out = os.path.join(ROOT, 'bg', split)
    os.makedirs(out, exist_ok=True)
    for s in spec['stills']:
        src = os.path.join(MEDIA, 'stills', f'{s}.jpg')
        if os.path.exists(src): shutil.copy(src, out)
    for v in spec['videos']:
        subprocess.run([ffmpeg(), '-loglevel', 'error', '-y', '-i', os.path.join(MEDIA, 'video', f'{v}.mp4'), '-vf', f"fps={spec['fps']},scale=1280:-2", '-q:v', '3', os.path.join(out, f'{v}_%02d.jpg')], check=True)
    print(split, len(os.listdir(out)), 'frames')
