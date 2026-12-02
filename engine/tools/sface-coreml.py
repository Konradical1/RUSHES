# SFace (OpenCV Zoo, ONNX) to Core ML, once, for tools/sense.swift faceprints. Run by tools/get-face-model.sh in a throwaway venv
# (coremltools, onnx, numpy). The graph is a plain chain of 7 op types, so it is rebuilt op by op with coremltools' MIL builder (coremltools
# no longer reads ONNX). Its first two ops ((x - 127.5) / 128) become the image input's scale and bias; the last BatchNormalization is
# folded into the fully connected layer before it.  usage: python -I sface-coreml.py model.onnx out.mlpackage
import sys
import numpy as np
import onnx
import coremltools as ct
from onnx import numpy_helper
from coremltools.converters.mil import Builder as mb

src, dst = sys.argv[1:3]
g = onnx.load(src).graph
w = {t.name: numpy_helper.to_array(t).astype(np.float32) for t in g.initializer}
attr = lambda n: {a.name: onnx.helper.get_attribute_value(a) for a in n.attribute}
nodes = list(g.node)
assert [n.op_type for n in nodes[:2]] == ['Sub', 'Mul'] and w[nodes[0].input[1]][0] == 127.5 and w[nodes[1].input[1]][0] == 1 / 128


@mb.program(input_specs=[mb.TensorSpec(shape=(1, 3, 112, 112))], opset_version=ct.target.iOS16)
def prog(data):
    x, folded = data, set()
    for n in nodes[2:]:
        a, op = attr(n), n.op_type
        if op == 'Conv':
            p = a['pads']  # ONNX: top, left, bottom, right; MIL: top, bottom, left, right
            x = mb.conv(x=x, weight=w[n.input[1]], strides=a['strides'], pad_type='custom', pad=[p[0], p[2], p[1], p[3]], dilations=a['dilations'], groups=a['group'])
        elif op == 'BatchNormalization' and n.output[0] not in folded:
            x = mb.batch_norm(x=x, mean=w[n.input[3]], variance=w[n.input[4]], gamma=w[n.input[1]], beta=w[n.input[2]], epsilon=a['epsilon'])
        elif op == 'PRelu':
            x = mb.prelu(x=x, alpha=w[n.input[1]].reshape(-1))
        elif op == 'Flatten':
            x = mb.reshape(x=x, shape=[1, -1])
        elif op == 'Gemm':
            assert a.get('transB') == 1
            bn = next(m for m in nodes if m.input[0] == n.output[0] and m.op_type == 'BatchNormalization')
            folded.add(bn.output[0])
            s = w[bn.input[1]] / np.sqrt(w[bn.input[4]] + attr(bn)['epsilon'])
            x = mb.linear(x=x, weight=w[n.input[1]] * s[:, None], bias=(w[n.input[2]] - w[bn.input[3]]) * s + w[bn.input[2]], name='embedding')
        elif op not in ('Dropout', 'BatchNormalization'):
            sys.exit(f'unexpected op {op}')
    return x


model = ct.convert(prog, inputs=[ct.ImageType(name='data', shape=(1, 3, 112, 112), scale=1 / 128, bias=[-127.5 / 128] * 3, color_layout=ct.colorlayout.RGB)],
                   minimum_deployment_target=ct.target.iOS16, compute_precision=ct.precision.FLOAT16)
model.short_description = 'SFace face recognition (OpenCV Zoo, Apache-2.0): 112x112 aligned face in, 128 numbers out'
model.save(dst)
