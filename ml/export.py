"""Export the trained detector to ONNX (any input size, multiple of 32) and check it against PyTorch."""
import os, sys, numpy as np, torch
sys.path.insert(0, os.path.dirname(__file__))
from dgnet import DGNet

run_dir, out = sys.argv[1], sys.argv[2]
m = DGNet(pretrained=False); m.load_state_dict(torch.load(f'{run_dir}/model.pt', map_location='cpu')); m.eval()


class Wrapped(torch.nn.Module):
    """Takes RGB 0..255 so the browser does no maths: normalises inside, returns sigmoid heatmap."""
    def __init__(self, net):
        super().__init__(); self.net = net
        self.register_buffer('mean', torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1) * 255)
        self.register_buffer('std', torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1) * 255)
    def forward(self, x):
        hm, wh, off = self.net((x - self.mean) / self.std)
        heat = torch.sigmoid(hm)
        peak = torch.nn.functional.max_pool2d(heat, 3, 1, 1)
        return heat, peak, wh, off


w = Wrapped(m).eval()
x = torch.rand(1, 3, 576, 1024) * 255
torch.onnx.export(w, x, out, input_names=['image'], output_names=['heat', 'peak', 'wh', 'off'], opset_version=17,
                  dynamic_axes={'image': {2: 'h', 3: 'w'}, 'heat': {2: 'h4', 3: 'w4'}, 'peak': {2: 'h4', 3: 'w4'}, 'wh': {2: 'h4', 3: 'w4'}, 'off': {2: 'h4', 3: 'w4'}}, dynamo=False)
import onnxruntime as ort
sess = ort.InferenceSession(out)
for shape in [(1, 3, 576, 1024), (1, 3, 384, 640)]:
    x = torch.rand(*shape) * 255
    a = sess.run(None, {'image': x.numpy()})
    with torch.no_grad(): b = w(x)
    print(shape, 'max diff', max(float(np.abs(p - q.numpy()).max()) for p, q in zip(a, b)))
print('size MB', round(os.path.getsize(out) / 1e6, 2))
