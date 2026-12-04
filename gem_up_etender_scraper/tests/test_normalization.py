from app.normalization import map_fields, normalize_status, parse_number

def test_normalizes_basic_tender():
    x=map_fields({"Bid Number":"GEM/2026/B/12345","Bid Title":"Supply of computers","Bid End Date":"20/12/2026 15:00","Estimated Value":"₹ 12,50,000","Status":"Active"},"GEM")
    assert x["tender_id"]=="GEM/2026/B/12345"
    assert x["title"]=="Supply of computers"
    assert x["estimated_value"]==1250000
    assert x["closing_date"] is not None

def test_status_and_numbers():
    assert normalize_status("Corrigendum issued")=="Corrigendum"
    assert parse_number("INR 2,50,000")==250000
