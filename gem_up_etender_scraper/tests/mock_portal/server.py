"""Tiny fake GeM + UP GePNIC portal for end-to-end collector tests (no internet needed)."""
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

PER_PAGE = 3


def gem_docs(keyword, page):
    allbids = [
        {"b_id": [9000 + i], "b_bid_number": [f"GEM/2026/B/{700000 + i}"],
         "b_category_name": [("Laptop - Notebook" if i % 2 else "Desktop Computers") + f" lot {i}"],
         "b_total_quantity": [i + 1], "ba_official_details_minName": ["Ministry of Railways"],
         "ba_official_details_deptName": ["Indian Railways"],
         "final_start_date_sort": ["2026-12-01T10:00:00Z"], "final_end_date_sort": ["2026-12-25T15:00:00Z"]}
        for i in range(8)
    ]
    if keyword:
        allbids = [d for d in allbids if keyword.lower() in d["b_category_name"][0].lower()]
    start = (page - 1) * PER_PAGE
    return {"code": 200, "status": 1, "response": {"response": {
        "numFound": len(allbids), "start": start, "docs": allbids[start:start + PER_PAGE]}}}


GEM_PAGE = """<!doctype html><html><head><title>All Bids | GeM</title></head><body>
<input id="searchBid" placeholder="Search Bid">
<div id="bidCard"></div><ul id="light-pagination"></ul>
<script>
let cur=1, kw="";
async function load(p){
  const body=new URLSearchParams({payload: JSON.stringify({param:{searchBid:kw},page:p}), csrf_bd_gem_nk:"x"});
  const r=await fetch('/all-bids-data',{method:'POST',body});
  const j=await r.json(); const res=j.response.response; cur=p;
  document.getElementById('bidCard').innerHTML=res.docs.map(d=>`<div class="card"><div class="card-header">
   <a href="/showbidDocument/${d.b_id[0]}">BID NO: ${d.b_bid_number[0]}</a></div><div class="card-body">
   <div>Items: ${d.b_category_name[0]}</div><div>Quantity: ${d.b_total_quantity[0]}</div>
   <div>Department Name And Address: ${d.ba_official_details_minName[0]} ${d.ba_official_details_deptName[0]}</div>
   <div>Start Date: 01-12-2026 10:00 AM</div><div>End Date: 25-12-2026 3:00 PM</div></div></div>`).join('');
  const more = res.start + res.docs.length < res.numFound;
  document.getElementById('light-pagination').innerHTML = more ? '<li><a href="#" class="page-link next">Next</a></li>' : '';
}
document.getElementById('light-pagination').addEventListener('click',e=>{e.preventDefault(); if(e.target.matches('a.next')) load(cur+1);});
document.getElementById('searchBid').addEventListener('keydown',e=>{if(e.key==='Enter'){kw=e.target.value; load(1);}});
load(1);
</script></body></html>"""


def up_rows(page):
    rows = []
    for i in range((page - 1) * PER_PAGE, min(page * PER_PAGE, 7)):
        work = "Construction of CC road" if i % 2 == 0 else "Supply of computer hardware"
        tid = f"2026_UPPWD_{880000 + i}_1"
        rows.append(f"""<tr class="even"><td>{i + 1}.</td><td>01-Dec-2026 10:00 AM</td><td>20-Dec-2026 03:00 PM</td>
<td>21-Dec-2026 03:30 PM</td><td><a id="DirectLink_{i}" href="/nicgep/app?component=%24DirectLink&page=FrontEndLatestActiveTenders&sp=S{i}">
[{work} ward {i}]</a> [{i}/EE/2026-27] [{tid}]</td><td>Public Works Department||Kanpur Division</td></tr>""")
    return "".join(rows)


def up_list(page):
    nxt = f'<a id="linkFwd" href="/nicgep/app?page=FrontEndLatestActiveTenders&service=page&p={page + 1}">Next &gt;</a>' if page * PER_PAGE < 7 else ""
    return f"""<html><head><title>eProcurement System Government of Uttar Pradesh</title></head><body>
<table width="100%"><tr><td>layout header</td></tr><tr><td>
<table class="list_table" id="table"><tbody>
<tr class="list_header"><td>S.No</td><td>e-Published Date</td><td>Closing Date</td><td>Opening Date</td>
<td>Title and Ref.No./Tender ID</td><td>Organisation Chain</td></tr>{up_rows(page)}
</tbody></table>{nxt}</td></tr></table></body></html>"""


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, body, ctype="text/html"):
        data = body.encode()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)
        if u.path == "/all-bids":
            return self._send(GEM_PAGE)
        if u.path == "/nicgep/app":
            if q.get("page", [""])[0] == "FrontEndLatestActiveTenders":
                return self._send(up_list(int(q.get("p", ["1"])[0])))
            return self._send("<html><body><a href='/nicgep/app?page=FrontEndLatestActiveTenders&service=page'>Latest Active Tenders</a></body></html>")
        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        if self.path.startswith("/all-bids-data"):
            n = int(self.headers.get("Content-Length", 0))
            form = parse_qs(self.rfile.read(n).decode())
            payload = json.loads(form["payload"][0])
            return self._send(json.dumps(gem_docs(payload["param"]["searchBid"], payload["page"])), "application/json")
        self.send_response(404)
        self.end_headers()


def start():
    srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}"
