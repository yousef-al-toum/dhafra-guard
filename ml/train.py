import os, sys, time, math, random, json
import numpy as np, torch, torch.nn.functional as F
sys.path.insert(0, os.path.dirname(__file__))
from dgnet import DGNet, focal_loss
from data import Sampler, targets

MEAN = torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1) * 255
STD = torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1) * 255
OUT = os.environ.get('DG_OUT', os.path.join(os.environ.get('DG_ML_ROOT', 'ml-data'), 'run1'))
INIT = os.environ.get('DG_INIT')
LR = float(os.environ.get('DG_LR', '1.5e-3'))


class Stream(torch.utils.data.IterableDataset):
    def __iter__(self):
        wi = torch.utils.data.get_worker_info()
        torch.set_num_threads(1)
        import cv2; cv2.setNumThreads(1)
        random.seed(1234 + (wi.id if wi else 0) + int(time.time()))
        np.random.seed(random.randint(0, 2**31 - 1))
        s = Sampler()
        while True:
            img, b = s.sample()
            hm, wh, off, m = targets(b)
            yield torch.from_numpy(np.ascontiguousarray(img)).permute(2, 0, 1), torch.from_numpy(hm), torch.from_numpy(wh), torch.from_numpy(off), torch.from_numpy(m)


def main():
    iters = int(sys.argv[1]) if len(sys.argv) > 1 else 3000
    os.makedirs(OUT, exist_ok=True)
    torch.set_num_threads(6)
    model = DGNet()
    if INIT: model.load_state_dict(torch.load(INIT, map_location='cpu'))
    frozen = list(model.c2.parameters()) + list(model.c3.parameters())
    for p in frozen: p.requires_grad = False
    opt = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=LR, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=LR, total_steps=iters, pct_start=0.08)
    dl = torch.utils.data.DataLoader(Stream(), batch_size=12, num_workers=2, persistent_workers=True, prefetch_factor=4)
    it = iter(dl); t0 = time.time(); log = open(f'{OUT}/log.txt', 'a')
    model.train(); model.c2.eval(); model.c3.eval()
    for step in range(1, iters + 1):
        x, hm, wh, off, m = next(it)
        x = (x.float() - MEAN) / STD
        p_hm, p_wh, p_off = model(x)
        l_hm = focal_loss(p_hm, hm)
        n = m.sum().clamp(min=1)
        l_wh = (F.l1_loss(p_wh, wh, reduction='none').sum(1) * m).sum() / n
        l_off = (F.l1_loss(p_off, off, reduction='none').sum(1) * m).sum() / n
        loss = l_hm + 0.5 * l_wh + l_off
        opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(model.parameters(), 10.0); opt.step(); sched.step()
        if step % 10 == 0:
            msg = f'{step} loss {loss.item():.3f} hm {l_hm.item():.3f} wh {l_wh.item():.3f} off {l_off.item():.3f} {(time.time() - t0) / step:.2f}s/it'
            print(msg, flush=True); log.write(msg + '\n'); log.flush()
        if step % 500 == 0 or step == iters:
            torch.save(model.state_dict(), f'{OUT}/model.pt')
    print('done', flush=True)


if __name__ == '__main__':
    main()
