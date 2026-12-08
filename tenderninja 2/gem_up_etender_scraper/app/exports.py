import csv, io, json
from sqlalchemy import select
from app.models import Tender

FIELDS=["portal","tender_id","title","description","department","ministry","location","state","district","category","quantity","estimated_value","estimated_value_raw","emd","published_date","closing_date","opening_date","status","detail_url","attachment_urls","scraped_at","last_seen_at"]

def rows_for(db, portal=None):
    stmt=select(Tender).order_by(Tender.closing_date.asc().nullslast())
    if portal: stmt=stmt.where(Tender.portal==portal)
    return db.scalars(stmt).all()

def export_csv(db, portal=None):
    f=io.StringIO(); writer=csv.DictWriter(f,fieldnames=FIELDS); writer.writeheader()
    for obj in rows_for(db,portal):
        d={k:getattr(obj,k) for k in FIELDS}
        for k,v in d.items():
            if hasattr(v,"isoformat"): d[k]=v.isoformat()
            elif isinstance(v,(dict,list)): d[k]=json.dumps(v,ensure_ascii=False)
        writer.writerow(d)
    return f.getvalue()

def export_json(db, portal=None):
    result=[]
    json_fields=FIELDS+["raw_data"]
    for obj in rows_for(db,portal):
        d={k:getattr(obj,k) for k in json_fields}
        for k,v in d.items():
            if hasattr(v,"isoformat"): d[k]=v.isoformat()
        result.append(d)
    return json.dumps(result,ensure_ascii=False,indent=2)
