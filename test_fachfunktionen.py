import tempfile
import unittest
from pathlib import Path
import xml.etree.ElementTree as ET
import fachrechner as f
import store
import dokumente
import betriebsfunktionen as b

class Fachtests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.db=Path(self.tmp.name)/"test.sqlite3"
        store.init(self.db)
    def tearDown(self): self.tmp.cleanup()
    def test_all_calculators(self):
        for key,(_,fields) in f.CATALOG.items():
            with self.subTest(key=key):
                result=f.calculate(key,dict.fromkeys(fields.split(),1))
                self.assertIn("unit",result)
        self.assertAlmostEqual(f.calculate("abgleich",{"power_W":1163,"delta_K":10})["value"],100)
        self.assertEqual(f.calculate("wp",{"heat_kWh":12000,"jaz":4})["value"],3000)
    def test_bad_values(self):
        for val in ("nan","inf",-1,None):
            with self.assertRaises(ValueError): f.calculate("wp",{"heat_kWh":100,"jaz":val})
        with self.assertRaises(ValueError): f.calculate("wp",{"heat_kWh":100,"jaz":0})
        with self.assertRaises(ValueError): f.calculate("marge",{"cost_EUR":10,"margin_percent":100})
    def test_room_bounds(self):
        room=store.create(self.db,"rooms",dict(name="Bad",length="3",width="2",height="2.5"))
        store.create(self.db,"bath",dict(name="WC",room=room,fixture="WC",length=".7",width=".4",x="1",y="1"))
        with self.assertRaises(ValueError):
            store.create(self.db,"bath",dict(name="Badewanne",room=room,fixture="Badewanne",length="3",width="1",x="1",y="0"))
    def test_monitoring(self):
        asset=store.create(self.db,"assets",{"name":"WP"})
        store.create(self.db,"readings",dict(asset=asset,date="2026-01-01T10:00",metric="Druck bar",value="1",low="2"))
        self.assertEqual(len(b.insights(store.list_all(self.db))),1)
        store.create(self.db,"readings",dict(asset=asset,date="2026-01-02T10:00",metric="Druck bar",value="3",low="2"))
        self.assertEqual(b.insights(store.list_all(self.db)),[])
        with self.assertRaises(ValueError):
            store.create(self.db,"readings",dict(asset=asset,date="2026-01-01T10:00",metric="Druck bar",value="3",low="5",high="2"))
    def test_trip(self):
        v=store.create(self.db,"vehicles",{"name":"Transporter"})
        with self.assertRaises(ValueError):
            store.create(self.db,"trips",dict(vehicle=v,date="2026-01-01",start_km=20,end_km=10,**{"from":"A","to":"B","purpose":"Montage","type":"Dienstlich"}))
    def test_documents_and_costing(self):
        c=store.create(self.db,"customers",{"name":"Kunde","address":"Straße 1"})
        p=store.create(self.db,"projects",{"name":"Projekt","customer":c})
        i=store.create(self.db,"invoices",dict(name="Rechnung",customer=c,project=p,tax=19,due="2027-01-01",lines=[dict(name="Arbeit",qty=2,price=50)]))
        store.transition(self.db,"invoices",i,"Gebucht")
        cost=store.create(self.db,"costs",dict(name="Material",project=p,type="Material",amount=30))
        store.transition(self.db,"costs",cost,"Freigegeben")
        with store.dbopen(self.db) as db: invoice=store.get(db,"invoices",i)
        self.assertTrue(dokumente.pdf(invoice,{},{"name":"Kunde"}).startswith(b"%PDF"))
        xml=dokumente.ubl_draft(invoice,{"company":"MAAS","address":"A"},{"name":"Kunde","address":"B"})
        self.assertTrue(ET.fromstring(xml).tag.endswith("Invoice"))
        rows=store.list_all(self.db)
        for r in rows:
            if "lines" in r["data"]: r["totals"]=store.totals(r["data"])
        self.assertEqual(b.costing(rows,p),dict(revenue=10000,costs=3000,result=7000))
    def test_absence(self):
        e=store.create(self.db,"employees",{"name":"Test"})
        with self.assertRaises(ValueError): store.create(self.db,"absences",dict(employee=e,type="Urlaub",start="2027-02-02",end="2027-01-01"))

if __name__=="__main__":unittest.main()
