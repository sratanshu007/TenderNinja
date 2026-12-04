import argparse, logging
from app.database import init_db
from app.service import run_collector

if __name__=="__main__":
    logging.basicConfig(level=logging.INFO,format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    p=argparse.ArgumentParser(); p.add_argument("portal",choices=["GEM","UP_ETENDER"]); p.add_argument("--keywords",default=""); p.add_argument("--max-pages",type=int,default=10); p.add_argument("--headless",action=argparse.BooleanOptionalAction,default=None)
    a=p.parse_args(); init_db(); terms=[x.strip() for x in a.keywords.split(",") if x.strip()] or None
    print(run_collector(a.portal,terms,a.max_pages,a.headless))
