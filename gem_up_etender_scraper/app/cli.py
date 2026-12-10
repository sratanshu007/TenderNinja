import argparse, json, logging
from datetime import datetime, timezone
from pathlib import Path
from sqlalchemy import or_, select
from app.database import SessionLocal, init_db
from app.exports import FIELDS
from app.models import Tender
from app.service import purge_closed, run_collector

if __name__=="__main__":
    logging.basicConfig(level=logging.INFO,format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    p=argparse.ArgumentParser(); p.add_argument("portal",choices=["GEM","UP_ETENDER"]); p.add_argument("--keywords",default=""); p.add_argument("--max-pages",type=int,default=10); p.add_argument("--max-minutes",type=int,default=0); p.add_argument("--headless",action=argparse.BooleanOptionalAction,default=None); p.add_argument("--dump-json",default=""); p.add_argument("--purge-closed",action="store_true")
    a=p.parse_args(); init_db(); terms=[x.strip() for x in a.keywords.split(",") if x.strip()] or None
    out=run_collector(a.portal,terms,a.max_pages,a.headless,max_seconds=a.max_minutes*60 if a.max_minutes else None)
    if a.purge_closed:
        purged=purge_closed(a.portal)
        out["purged_closed"]=purged
    if a.dump_json:
        json_fields=FIELDS+["raw_data"]
        now=datetime.now(timezone.utc)
        with SessionLocal() as db:
            rows=db.scalars(select(Tender).where(Tender.portal==a.portal,Tender.status=="Active",or_(Tender.closing_date.is_(None),Tender.closing_date>=now)).order_by(Tender.scraped_at.desc().nullslast()).limit(500)).all()
            payload=[]
            for obj in rows:
                d={k:getattr(obj,k) for k in json_fields}
                for k,v in d.items():
                    if hasattr(v,"isoformat"): d[k]=v.isoformat()
                payload.append(d)
            Path(a.dump_json).write_text(json.dumps(payload,ensure_ascii=False),encoding="utf-8")
    print(out)
