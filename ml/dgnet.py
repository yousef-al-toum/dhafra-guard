"""Dhafra Guard litter detector: a centre-point detector on a MobileNetV3 backbone.

Output at stride 4: a litter heatmap, the box size (log pixels) and a sub-cell offset.
Written for this project. Backbone weights: torchvision ImageNet (BSD-3-Clause).
"""
import math, torch, torch.nn as nn, torch.nn.functional as F, torchvision

STRIDE = 4

class DGNet(nn.Module):
    def __init__(self, classes=1, width=64, pretrained=True):
        super().__init__()
        f = torchvision.models.mobilenet_v3_large(weights='IMAGENET1K_V1' if pretrained else None).features
        self.c2, self.c3, self.c4, self.c5 = f[:4], f[4:7], f[7:13], f[13:16]
        self.l2, self.l3, self.l4, self.l5 = (nn.Conv2d(c, width, 1) for c in (24, 40, 112, 160))
        def smooth():
            return nn.Sequential(nn.Conv2d(width, width, 3, padding=1, groups=width, bias=False), nn.BatchNorm2d(width),
                                 nn.Conv2d(width, width, 1, bias=False), nn.BatchNorm2d(width), nn.ReLU(inplace=True))
        self.s4, self.s3, self.s2 = smooth(), smooth(), smooth()
        self.trunk = nn.Sequential(nn.Conv2d(width, width, 3, padding=1, groups=width, bias=False), nn.BatchNorm2d(width),
                                   nn.Conv2d(width, 48, 1), nn.ReLU(inplace=True))
        self.hm, self.wh, self.off = nn.Conv2d(48, classes, 1), nn.Conv2d(48, 2, 1), nn.Conv2d(48, 2, 1)
        nn.init.constant_(self.hm.bias, -2.19); nn.init.constant_(self.wh.bias, math.log(16 / STRIDE)); nn.init.zeros_(self.off.bias)

    def forward(self, x):
        c2 = self.c2(x); c3 = self.c3(c2); c4 = self.c4(c3); c5 = self.c5(c4)
        p = self.l5(c5)
        p = self.s4(self.l4(c4) + F.interpolate(p, scale_factor=2.0, mode='nearest'))
        p = self.s3(self.l3(c3) + F.interpolate(p, scale_factor=2.0, mode='nearest'))
        p = self.s2(self.l2(c2) + F.interpolate(p, scale_factor=2.0, mode='nearest'))
        t = self.trunk(p)
        return self.hm(t), self.wh(t), self.off(t)


def focal_loss(logits, target):
    p = torch.sigmoid(logits).clamp(1e-4, 1 - 1e-4)
    pos = target.eq(1).float(); neg = 1 - pos
    pl = torch.log(p) * (1 - p) ** 2 * pos
    nl = torch.log(1 - p) * p ** 2 * (1 - target) ** 4 * neg
    n = pos.sum()
    return -(pl.sum() + nl.sum()) / n.clamp(min=1)


def decode(hm_logits, wh, off, thresh=0.3, k=200):
    """Peaks of the heatmap -> boxes [x1, y1, x2, y2, score] in input pixels (single image)."""
    hm = torch.sigmoid(hm_logits[0, 0])
    peak = F.max_pool2d(hm[None, None], 3, 1, 1)[0, 0]
    keep = (hm == peak) & (hm >= thresh)
    ys, xs = torch.nonzero(keep, as_tuple=True)
    s = hm[ys, xs]
    if len(s) > k:
        top = s.topk(k).indices; ys, xs, s = ys[top], xs[top], s[top]
    w = torch.exp(wh[0, 0, ys, xs]) * STRIDE; h = torch.exp(wh[0, 1, ys, xs]) * STRIDE
    cx = (xs.float() + off[0, 0, ys, xs]) * STRIDE; cy = (ys.float() + off[0, 1, ys, xs]) * STRIDE
    return torch.stack([cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, s], 1)
