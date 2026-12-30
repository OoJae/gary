"""Answers like the one Pinecone search we use, on this machine, with the same model Pinecone hosts. For development only.
   python3 evals/pinecone-local.py [port]"""
import hashlib, json, re, sys, pathlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import torch
from transformers import AutoModel, AutoTokenizer
NAME = "intfloat/multilingual-e5-large"
tok = AutoTokenizer.from_pretrained(NAME, local_files_only=True); model = AutoModel.from_pretrained(NAME, local_files_only=True).eval()
@torch.no_grad()
def embed(texts, kind):
    out = []
    for i in range(0, len(texts), 32):
        b = tok([f"{kind}: {t}" for t in texts[i:i+32]], padding=True, truncation=True, max_length=96, return_tensors="pt")
        h = model(**b).last_hidden_state; m = b["attention_mask"][..., None].float(); out.append(torch.nn.functional.normalize((h * m).sum(1) / m.sum(1), dim=1))
    return torch.cat(out)
lines = [l.strip() for l in (pathlib.Path(__file__).parent.parent / "packages/mind/data/people.txt").read_text().splitlines()]
people = [l for l in lines if l and not l.startswith("# ")]
ids = [hashlib.sha256(p.encode()).hexdigest()[:10] for p in people]; vectors = embed([f"someone {p}" for p in people], "passage")
class H(BaseHTTPRequestHandler):
    def do_POST(self):
        q = json.loads(self.rfile.read(int(self.headers["content-length"])))
        if not re.fullmatch(r"/namespaces/people/documents/search", self.path): return self.reply(404, {"error": "not here"})
        s = vectors @ embed([q["score_by"][0]["query"]], "query")[0]; top = torch.topk(s, min(q["top_k"], len(ids)))
        self.reply(200, {"matches": [{"_id": ids[i], "_score": round(float(v), 4)} for v, i in zip(top.values, top.indices)], "namespace": "people", "usage": {"read_units": 1}})
    def reply(self, code, body):
        b = json.dumps(body).encode(); self.send_response(code); self.send_header("content-type", "application/json"); self.send_header("content-length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def log_message(self, *a): pass
print(f"{len(people)} people ready", flush=True)
ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1]) if len(sys.argv) > 1 else 8099), H).serve_forever()
